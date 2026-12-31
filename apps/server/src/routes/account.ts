import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify'
import { eq } from 'drizzle-orm'
import { checkUserPassword, hasPassword, type Auth } from '@splootlabs/auth'
import {
  collectAccountExport,
  deleteAccount,
  errorChain,
  getDeletionPlan,
  schema,
  type AccountMode,
  type Db,
  type DeletionBlocker,
  type DeletionChoice,
  type DeletionResult,
} from '@splootlabs/db'
import { accountDeletedMail, sendAndLog, type Mailer, type MailLogger } from '@splootlabs/mail'
import type { AppConfig } from '@splootlabs/shared'
import { isLang, type Lang } from '@splootlabs/shared/i18n'
import { createAccountArchive } from '../account-export.js'
import { INTERNAL_ERROR_MESSAGE } from '../app.js'
import { langOf } from '../i18n/localize.js'
import { RATE_LIMITED } from '../principal.js'
import { requireUser } from '../require-user.js'
import { removeTenantMedia } from '../tenant-media.js'

/** Compte sans mot de passe : rien ne peut confirmer la suppression (400). */
export const PASSWORD_NOT_SET = 'PASSWORD_NOT_SET'
/** Mot de passe faux (403). */
export const WRONG_PASSWORD = 'WRONG_PASSWORD'
/** Suppression refusée, avec la liste des blocages (409). */
export const ACCOUNT_DELETION_BLOCKED = 'ACCOUNT_DELETION_BLOCKED'

/** 5 essais de mot de passe par 10 minutes et par compte. */
const DELETE_RATE_LIMIT = { name: 'account-delete', max: 5, timeWindow: '10 minutes' } as const
/** 5 exports par heure et par compte : chacun relit toutes les parties et toutes les images. */
const EXPORT_RATE_LIMIT = { name: 'account-export', max: 5, timeWindow: '1 hour' } as const

/** Bornes du corps : bien au-delà d'un usage réel, elles évitent de traiter des listes démesurées. */
const MAX_SPACES = 1000
const MAX_ID_LENGTH = 128
const MAX_PASSWORD_LENGTH = 1024

type Deps = { systemDb: Db; auth: Auth; config: AppConfig; mailer?: Mailer; mailLogger: MailLogger }

/**
 * Limite de débit par compte (clé `<name>:<userId>`), à appeler après `requireUser`. `null` : autorisé,
 * et l'essai est compté. Contrôle brut (`createRateLimit`), comme pour les invitations : le gestionnaire
 * `app.rateLimit()` ne s'exécute qu'une fois par requête, et la limite globale l'a déjà consommé. Active
 * aussi en test.
 */
function createAccountLimiter(
  app: FastifyInstance,
  { name, max, timeWindow }: { name: string; max: number; timeWindow: string },
): (request: FastifyRequest) => Promise<null | { retryAfterSeconds: number }> {
  const check = app.createRateLimit({
    max,
    timeWindow,
    keyGenerator: (request: FastifyRequest) => `${name}:${request.user.id}`,
  })
  return async (request) => {
    const result = await check(request)
    if (result.isAllowed || !result.isExceeded) return null
    return { retryAfterSeconds: result.ttlInSeconds }
  }
}

function tooManyAttempts(reply: FastifyReply, retryAfterSeconds: number): FastifyReply {
  return reply
    .code(429)
    .header('retry-after', retryAfterSeconds)
    .send({ error: 'Trop de tentatives. Patientez un instant puis réessayez.', code: RATE_LIMITED })
}

const isId = (value: unknown): value is string =>
  typeof value === 'string' && value.length > 0 && value.length <= MAX_ID_LENGTH

/** Successeurs désignés, ou `null` si la valeur est mal formée. Sans prototype : aucune clé n'est héritée. */
function parseSuccessors(value: unknown): Record<string, string> | null {
  const successors: Record<string, string> = Object.create(null)
  if (value === undefined) return successors
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return null
  const entries = Object.entries(value)
  if (entries.length > MAX_SPACES) return null
  for (const [tenantId, userId] of entries) {
    if (!isId(tenantId) || !isId(userId)) return null
    successors[tenantId] = userId
  }
  return successors
}

/** Corps de `POST /api/account/delete`, ou `null` s'il est mal formé. */
function parseDeletion(body: unknown): { password: string; choice: DeletionChoice } | null {
  if (body === null || typeof body !== 'object') return null
  const { password, confirmedWipes, successors: rawSuccessors } = body as Record<string, unknown>
  if (typeof password !== 'string' || password === '' || password.length > MAX_PASSWORD_LENGTH) return null
  if (!Array.isArray(confirmedWipes) || confirmedWipes.length > MAX_SPACES || !confirmedWipes.every(isId)) return null
  const successors = parseSuccessors(rawSuccessors)
  if (!successors) return null
  return { password, choice: { confirmedWipes, successors } }
}

function blocked(reply: FastifyReply, blockers: DeletionBlocker[]): FastifyReply {
  return reply.code(409).send({
    error: 'Votre compte ne peut pas être supprimé pour le moment. Relisez le récapitulatif.',
    code: ACCOUNT_DELETION_BLOCKED,
    blockers,
  })
}

const errorName = (error: unknown): string => (error instanceof Error ? error.name : typeof error)

/**
 * Ce qu'un journal peut dire d'une erreur de base : le code (SQLSTATE) et la contrainte en cause, cherchés
 * dans la chaîne des causes. Jamais le message, la requête, ses paramètres ni le détail, qui citent des valeurs.
 */
function describeDbError(error: unknown): { err: string; code?: string; constraint?: string } {
  for (const link of errorChain(error)) {
    const { code, constraint_name: constraint } = link as { code?: unknown; constraint_name?: unknown }
    if (typeof code !== 'string') continue
    return { err: errorName(error), code, ...(typeof constraint === 'string' && { constraint }) }
  }
  return { err: errorName(error) }
}

/**
 * Export et suppression du compte par son titulaire. Session seule (pas de `config.scopes`, donc refus des
 * clés API), hors OpenAPI et MCP, refusés aux invités par `requireUser`. Ouverts malgré des CGU en attente :
 * refuser de nouvelles conditions ne doit empêcher ni de récupérer ses données ni de partir.
 *
 *  - `GET /api/account/deletion` : ce que la suppression ferait maintenant.
 *  - `POST /api/account/delete` : suppression immédiate et définitive, confirmée par le mot de passe et
 *    par la liste des espaces que l'écran a annoncés comme effacés (`confirmedWipes`).
 *  - `GET /api/account/export` : les données du compte dans un ZIP écrit au fil de l'eau.
 */
export function registerAccountRoutes(app: FastifyInstance, deps: Deps): void {
  const { systemDb, auth, config } = deps
  const mode: AccountMode = { tenancyMode: config.tenancyMode, signupClosed: config.disableSignup }
  const limitDeletion = createAccountLimiter(app, DELETE_RATE_LIMIT)
  const limitExport = createAccountLimiter(app, EXPORT_RATE_LIMIT)
  const access = { preHandler: requireUser, config: { pendingTermsAllowed: true } }

  app.get('/api/account/deletion', access, async (request) => ({
    ...(await getDeletionPlan(systemDb, request.user.id, mode)),
    hasPassword: await hasPassword(systemDb, request.user.id),
    // Mode single : l'espace unique porte un nom interne, que l'écran ne doit pas montrer.
    singleSpace: config.tenancyMode === 'single',
  }))

  app.post('/api/account/delete', access, async (request, reply) => {
    const parsed = parseDeletion(request.body)
    if (!parsed) return reply.code(400).send({ error: 'La demande est invalide.' })

    const refusal = await limitDeletion(request)
    if (refusal) return tooManyAttempts(reply, refusal.retryAfterSeconds)

    const userId = request.user.id
    const verdict = await checkUserPassword(auth, systemDb, userId, parsed.password)
    if (verdict === 'wrong') return reply.code(403).send({ error: 'Mot de passe incorrect.', code: WRONG_PASSWORD })

    // Lues ici, tant que le compte existe, pour le dernier e-mail.
    const [person] = await systemDb
      .select({ email: schema.user.email, lang: schema.user.lang })
      .from(schema.user)
      .where(eq(schema.user.id, userId))
      .limit(1)
    // Supprimé depuis un autre onglet : à vérifier avant `none`, qui en serait la conséquence.
    if (!person) return blocked(reply, [])
    if (verdict === 'none') {
      return reply
        .code(400)
        .send({ error: "Votre compte n'a pas de mot de passe. Définissez-en un d'abord.", code: PASSWORD_NOT_SET })
    }

    let result: DeletionResult
    try {
      result = await deleteAccount(systemDb, userId, mode, parsed.choice)
    } catch (error) {
      // Le message d'une erreur Drizzle cite les paramètres de la requête, dont l'adresse : l'erreur ne
      // remonte pas au gestionnaire général, qui l'écrirait en entier.
      request.log.error(
        { event: 'account.deletion-failed', ...describeDbError(error) },
        'Suppression du compte en échec',
      )
      return reply.code(500).send({ error: INTERNAL_ERROR_MESSAGE })
    }
    if (!result.ok) return blocked(reply, 'blockers' in result ? result.blockers : [])

    // Le compte n'existe plus : à partir d'ici, rien ne doit faire échouer la réponse.
    request.log.info({ event: 'account.deleted', wipedSpaces: result.wipedTenantIds.length }, 'Compte supprimé')
    void notifyDeleted(deps, person.email, isLang(person.lang) ? person.lang : langOf(request))
    for (const tenantId of result.wipedTenantIds) {
      try {
        await removeTenantMedia(config.mediaDir, tenantId)
      } catch (error) {
        const err = (error as NodeJS.ErrnoException | null)?.code ?? errorName(error)
        request.log.error(
          { event: 'account.media-cleanup-failed', tenantId, err },
          "Dossier d'images d'un espace supprimé non effacé",
        )
      }
    }
    return reply.code(204).send()
  })

  // Sans route HEAD : elle produirait tout l'export pour n'en rien envoyer.
  app.get('/api/account/export', { ...access, exposeHeadRoute: false }, async (request, reply) => {
    const refusal = await limitExport(request)
    if (refusal) {
      return reply
        .code(429)
        .header('retry-after', refusal.retryAfterSeconds)
        .send({ error: "Trop d'exports en une heure. Réessayez plus tard.", code: RATE_LIMITED })
    }
    const userId = request.user.id
    const now = new Date()
    const data = await collectAccountExport(systemDb, userId)
    const archive = await createAccountArchive({
      db: systemDb,
      userId,
      data,
      mediaDir: config.mediaDir,
      lang: langOf(request),
      now,
    })
    // En-têtes posés en dernier : une panne survenue plus haut donne une réponse d'erreur ordinaire. Après
    // le premier octet, Fastify coupe la connexion, et détruit l'archive si c'est le client qui part.
    return reply
      .header('content-type', 'application/zip')
      .header('content-disposition', `attachment; filename="pengou-export-${now.toISOString().slice(0, 10)}.zip"`)
      .header('cache-control', 'no-store')
      .send(archive)
  })
}

/** Dernier e-mail, si l'envoi est actif. Ne lève jamais : un échec est journalisé sans l'adresse. */
async function notifyDeleted({ mailer, mailLogger, config }: Deps, to: string, lang: Lang): Promise<void> {
  if (!mailer?.enabled) return
  try {
    const rendered = accountDeletedMail({ baseUrl: config.authUrl, lang })
    await sendAndLog(mailer, { ...rendered, to, kind: 'account-deleted' }, mailLogger, config.mail.transport)
  } catch (error) {
    mailLogger.error({ kind: 'account-deleted', err: errorName(error) }, "Échec du rendu de l'e-mail")
  }
}
