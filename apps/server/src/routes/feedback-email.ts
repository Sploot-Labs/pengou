import type { FastifyInstance, FastifyReply } from 'fastify'
import {
  FEEDBACK_MAX_PER_DAY,
  getFeedbackEmailTokenState,
  optOutEmails,
  redeemFeedbackEmailToken,
  type Db,
} from '@splootlabs/db'
import type { Mailer, MailLogger } from '@splootlabs/mail'
import type { AppConfig } from '@splootlabs/shared'
import { FEEDBACK_TOKEN_FORMAT, hashFeedbackToken, verifyUnsubscribeToken } from '../email-tokens.js'
import {
  DAILY_LIMIT_MESSAGE,
  FEEDBACK_INVALID_CODE,
  FEEDBACK_RATE_LIMITED_CODE,
  parseFeedbackInput,
} from '../feedback-input.js'
import { notifyOperator } from '../feedback-notify.js'
import { UNSUBSCRIBE_PATH } from '../origin-guard.js'

const LINK_UNKNOWN_MESSAGE = 'Ce lien est introuvable.'
const LINK_USED_MESSAGE = 'Votre avis a déjà été enregistré avec ce lien.'
const LINK_EXPIRED_MESSAGE = 'Ce lien a expiré.'
const UNSUBSCRIBE_INVALID_MESSAGE = 'Lien de désinscription invalide.'

/** Routes portées par un jeton, appelées par des messageries et des robots : 20 requêtes par minute et par IP. */
const TOKEN_ROUTE_RATE_LIMIT = { rateLimit: { max: 20, timeWindow: '1 minute' } }

/** Jeton d'avis du chemin : son empreinte s'il a le bon format, sinon null (inconnu sans requête en base). */
function tokenHashOf(params: unknown): string | null {
  const token = (params as { token?: unknown } | null)?.token
  return typeof token === 'string' && FEEDBACK_TOKEN_FORMAT.test(token) ? hashFeedbackToken(token) : null
}

function unknownLink(reply: FastifyReply) {
  return reply.code(404).send({ error: LINK_UNKNOWN_MESSAGE, code: 'FEEDBACK_LINK_UNKNOWN' })
}

/**
 * Routes publiques de l'e-mail d'avis et de la désinscription : sans session, la capacité est portée
 * par le jeton. Aucune réponse ne dit quoi que ce soit du compte (ni adresse, ni nom, ni identifiant),
 * et le jeton n'apparaît pas dans les journaux (URL assainie, voir request-log.ts).
 *
 * `GET /api/feedback/email/:token` ne fait que lire l'état du jeton : un robot d'analyse de liens qui
 * l'appelle n'enregistre rien. `POST` consomme le jeton et enregistre l'avis dans une transaction.
 */
export function registerFeedbackEmailRoutes(
  app: FastifyInstance,
  deps: { systemDb: Db; config: AppConfig; mailer?: Mailer; mailLogger: MailLogger; now?: () => number },
): void {
  const { systemDb, config } = deps
  const clock = () => new Date(deps.now ? deps.now() : Date.now())
  // Même secret que la preuve d'invitation : celui de l'authentification, à défaut celui des sessions.
  const secret = config.authSecret ?? config.sessionSecret

  app.get('/api/feedback/email/:token', { config: TOKEN_ROUTE_RATE_LIMIT }, async (request, reply) => {
    const tokenHash = tokenHashOf(request.params)
    const state = tokenHash ? await getFeedbackEmailTokenState(systemDb, tokenHash, clock()) : null
    if (!state) return unknownLink(reply)
    return { state }
  })

  app.post('/api/feedback/email/:token', { config: TOKEN_ROUTE_RATE_LIMIT }, async (request, reply) => {
    const tokenHash = tokenHashOf(request.params)
    if (!tokenHash) return unknownLink(reply)
    const parsed = parseFeedbackInput(request.body, { withLangAndSource: false })
    if (!parsed.ok) return reply.code(400).send({ error: parsed.error, code: FEEDBACK_INVALID_CODE })
    const result = await redeemFeedbackEmailToken(
      systemDb,
      tokenHash,
      clock(),
      { rating: parsed.value.rating, comment: parsed.value.comment },
      { maxPerDay: FEEDBACK_MAX_PER_DAY },
    )
    if (!result.ok) {
      switch (result.reason) {
        case 'unknown':
          return unknownLink(reply)
        case 'used':
          return reply.code(409).send({ error: LINK_USED_MESSAGE, code: 'FEEDBACK_LINK_USED' })
        case 'expired':
          return reply.code(410).send({ error: LINK_EXPIRED_MESSAGE, code: 'FEEDBACK_LINK_EXPIRED' })
        case 'rate_limited':
          return reply.code(429).send({ error: DAILY_LIMIT_MESSAGE, code: FEEDBACK_RATE_LIMITED_CODE })
      }
    }
    await reply.code(201).send({ ok: true })
    void notifyOperator(
      {
        mailer: deps.mailer,
        mailLogger: deps.mailLogger,
        transport: config.mail.transport,
        to: config.feedbackEmail,
        baseUrl: config.authUrl,
      },
      result.feedback,
    )
    return reply
  })

  // Désinscription (RFC 8058) : une messagerie envoie `List-Unsubscribe=One-Click` en formulaire
  // (`application/x-www-form-urlencoded` ou `multipart/form-data`), la page de confirmation de
  // l'application envoie un POST sans corps. Le corps n'est pas lu : seul le jeton compte. Les
  // analyseurs de formulaire sont posés dans ce contexte encapsulé, le reste de l'API ne les
  // accepte pas.
  app.register(async (scope) => {
    const ignoreBody = (_request: unknown, _body: unknown, done: (err: null, body: null) => void) => done(null, null)
    scope.addContentTypeParser('application/x-www-form-urlencoded', { parseAs: 'string', bodyLimit: 4096 }, ignoreBody)
    scope.addContentTypeParser('multipart/form-data', { parseAs: 'string', bodyLimit: 4096 }, ignoreBody)

    scope.post(UNSUBSCRIBE_PATH, { config: TOKEN_ROUTE_RATE_LIMIT }, async (request, reply) => {
      const token = (request.query as { token?: unknown } | null)?.token
      const userId = typeof token === 'string' ? verifyUnsubscribeToken(secret, token) : null
      if (!userId) {
        return reply.code(400).send({ error: UNSUBSCRIBE_INVALID_MESSAGE, code: 'UNSUBSCRIBE_LINK_INVALID' })
      }
      await optOutEmails(systemDb, userId, clock())
      return reply.code(204).send()
    })
  })
}
