import type { FastifyInstance } from 'fastify'
import {
  countFeedbackSince,
  dismissFeedbackPrompt,
  feedbackPromptDue,
  FEEDBACK_MAX_PER_DAY,
  insertFeedback,
  type Db,
} from '@splootlabs/db'
import type { Mailer, MailLogger } from '@splootlabs/mail'
import type { AppConfig } from '@splootlabs/shared'
import {
  DAILY_LIMIT_MESSAGE,
  FEEDBACK_INVALID_CODE,
  FEEDBACK_RATE_LIMITED_CODE,
  parseFeedbackInput,
} from '../feedback-input.js'
import { notifyOperator } from '../feedback-notify.js'
import { requireUser } from '../require-user.js'

const DAY_MS = 86_400_000

/**
 * Avis des utilisateurs, côté connecté : état de l'encart de l'accueil, refus de l'encart et envoi
 * d'un avis. Session seule (pas de `config.scopes`, donc refus des clés API), hors OpenAPI, et
 * refus des comptes anonymes par `requireUser`. La notification de l'exploitant part après la réponse.
 */
export function registerFeedbackRoutes(
  app: FastifyInstance,
  deps: { systemDb: Db; config: AppConfig; mailer?: Mailer; mailLogger: MailLogger; now?: () => number },
): void {
  const { systemDb, config } = deps
  const clock = () => new Date(deps.now ? deps.now() : Date.now())

  app.get('/api/feedback/status', { preHandler: requireUser }, async (request) => ({
    prompt: await feedbackPromptDue(systemDb, request.user.id, clock()),
  }))

  app.post('/api/feedback/dismiss', { preHandler: requireUser }, async (request, reply) => {
    await dismissFeedbackPrompt(systemDb, request.user.id, clock())
    return reply.code(204).send()
  })

  app.post('/api/feedback', { preHandler: requireUser }, async (request, reply) => {
    const parsed = parseFeedbackInput(request.body, { withLangAndSource: true })
    if (!parsed.ok) return reply.code(400).send({ error: parsed.error, code: FEEDBACK_INVALID_CODE })
    const { rating, comment, lang, source } = parsed.value
    const now = clock()
    const recent = await countFeedbackSince(systemDb, request.user.id, new Date(now.getTime() - DAY_MS))
    if (recent >= FEEDBACK_MAX_PER_DAY) {
      return reply.code(429).send({ error: DAILY_LIMIT_MESSAGE, code: FEEDBACK_RATE_LIMITED_CODE })
    }
    const saved = await insertFeedback(systemDb, {
      userId: request.user.id,
      rating,
      comment,
      lang: lang!,
      source: source!,
      createdAt: now,
    })
    await reply.code(201).send({ ok: true })
    void notifyOperator(
      {
        mailer: deps.mailer,
        mailLogger: deps.mailLogger,
        transport: config.mail.transport,
        to: config.feedbackEmail,
        baseUrl: config.authUrl,
      },
      saved,
    )
    return reply
  })
}
