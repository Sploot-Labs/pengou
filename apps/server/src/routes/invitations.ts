import type { FastifyInstance, FastifyRequest, preHandlerHookHandler } from 'fastify'
import { getInvitationByToken, acceptInvitation, InvitationError, type Db } from '@splootlabs/db'
import type { DnsResolver, Mailer, MailLogger } from '@splootlabs/mail'
import type { AppConfig } from '@splootlabs/shared'
import { langOf } from '../i18n/localize.js'
import { requireUser } from '../require-user.js'
import { requirePermission } from '../require-permission.js'
import { isInvitationEmailProofValid } from '../invitation-proof.js'
import {
  createInvitation,
  createInvitationLimiter,
  listInvitations,
  resendInvitation,
  revokeInvitation,
  type InvitationOpDeps,
  type WorkspaceActor,
} from '../operations/workspace.js'
import { sendOp } from '../operations/types.js'

export type InvitationDeps = {
  systemDb: Db
  appDb: Db
  config: AppConfig
  /** Absent : envoi désactivé, comme avec le mailer de repli. */
  mailer?: Mailer
  /** Journal des envois et du contrôle DNS ; par défaut celui de l'app. */
  mailLogger?: MailLogger
  /** Résolveur DNS injecté (tests : jamais de réseau). */
  resolver?: DnsResolver
  /** Limite de création et de renvoi par utilisateur ; par défaut active hors NODE_ENV=test. */
  invitationRateLimit?: boolean
  /** Limite déjà construite, partagée avec le MCP (un seul compteur) ; sinon construite ici. */
  invitationLimiter?: ReturnType<typeof createInvitationLimiter>
}

function mapAcceptError(code: string): { status: number; error: string } {
  switch (code) {
    case 'not_found':
      return { status: 404, error: 'Invitation introuvable.' }
    case 'not_pending':
      return { status: 409, error: 'Cette invitation a déjà été utilisée ou révoquée.' }
    case 'expired':
      return { status: 410, error: 'Cette invitation a expiré.' }
    case 'already_member':
      return { status: 409, error: 'Vous êtes déjà membre de ce workspace.' }
    case 'inviter_revoked':
      return { status: 409, error: "Cette invitation n'est plus valable." }
    default:
      return { status: 400, error: 'Invitation invalide.' }
  }
}

/** Vue publique (au porteur du token) d'une invitation. Ne divulgue que ce que le token autorise. */
function publicInvitation(inv: Awaited<ReturnType<typeof getInvitationByToken>>, nowMs: number) {
  if (!inv) return null
  return {
    email: inv.email,
    role: inv.role,
    status: inv.status,
    workspaceName: inv.workspaceName,
    workspaceSlug: inv.workspaceSlug,
    expired: inv.expiresAt.getTime() < nowMs,
    expiresAt: inv.expiresAt,
  }
}

/**
 * Invitations (Slice 3b). Endpoints de GESTION (`:tenantId`) gardés par
 * `requirePermission('members:manage')`, sur appDb+withTenantTx (RLS invitation). Endpoints par
 * TOKEN (preview/accept) gardés par `requireUser` seulement, sur systemDb (pré-contexte, le
 * destinataire n'est pas encore membre). La création et le renvoi envoient l'e-mail d'invitation
 * une fois l'invitation enregistrée (si un mailer est actif) et répondent `emailSent` ; la réponse
 * porte toujours le token, le client garde le lien copiable. En mode multi, un invitant à l'adresse
 * non confirmée n'envoie rien : `emailSkipped: 'inviter_unverified'`.
 */
export function registerInvitationRoutes(app: FastifyInstance, deps: InvitationDeps): void {
  const { systemDb, appDb, config, mailer } = deps
  const mailLogger: MailLogger = deps.mailLogger ?? app.log
  // Même secret que Better Auth (cf. index.ts) : la preuve du lien e-mailé en dépend.
  const proofSecret = config.authSecret ?? config.sessionSecret
  const guard = {
    preHandler: [requireUser, requirePermission(systemDb, 'members:manage')],
    config: { scopes: ['workspace:manage' as const] },
  }

  const opDeps: InvitationOpDeps = {
    systemDb,
    appDb,
    config,
    mailEnabled: mailer?.enabled === true,
    mailer,
    mailLogger,
    resolver: deps.resolver,
  }
  // La langue de l'invitant accompagne l'acteur : le courriel d'invitation part dans cette langue.
  const actorOf = (request: FastifyRequest): WorkspaceActor => ({
    user: request.user,
    ...request.workspace!,
    lang: langOf(request),
  })

  // Limite propre à la création et au renvoi, en plus de la limite globale par IP. Un seul
  // compteur partagé par les deux routes. Le contrôle tourne en preHandler APRÈS requireUser, la
  // clé est donc l'utilisateur connecté. Désactivée en test, sauf dans les tests dédiés.
  const checkLimit =
    deps.invitationLimiter ?? createInvitationLimiter(app, deps.invitationRateLimit ?? config.nodeEnv !== 'test')
  const limitInvitations: preHandlerHookHandler = async (request, reply) => {
    if (reply.sent) return
    const refusal = await checkLimit(request)
    if (!refusal) return
    reply.header('retry-after', refusal.retryAfterSeconds)
    return reply.code(429).send({ error: "Trop d'invitations envoyées en une heure. Réessayez plus tard." })
  }
  const sendGuard = { preHandler: [...guard.preHandler, limitInvitations], config: guard.config }

  app.get<{ Params: { tenantId: string } }>('/api/workspaces/:tenantId/invitations', guard, async (request, reply) =>
    sendOp(reply, await listInvitations(opDeps, actorOf(request))),
  )

  app.post<{ Params: { tenantId: string } }>(
    '/api/workspaces/:tenantId/invitations',
    sendGuard,
    async (request, reply) =>
      sendOp(
        reply,
        await createInvitation(
          opDeps,
          actorOf(request),
          (request.body as { email?: unknown; role?: unknown } | undefined) ?? {},
        ),
        201,
      ),
  )

  app.post<{ Params: { tenantId: string; id: string } }>(
    '/api/workspaces/:tenantId/invitations/:id/resend',
    sendGuard,
    async (request, reply) => sendOp(reply, await resendInvitation(opDeps, actorOf(request), request.params.id)),
  )

  app.delete<{ Params: { tenantId: string; id: string } }>(
    '/api/workspaces/:tenantId/invitations/:id',
    guard,
    async (request, reply) => sendOp(reply, await revokeInvitation(opDeps, actorOf(request), request.params.id)),
  )

  // --- Endpoints par token (pré-contexte, systemDb) ---

  // Aperçu PUBLIC (pas de requireUser) : le token est la capacité (bearer). Permet à un invité qui
  // n'a pas encore de compte de voir dans quel workspace il est invité avant de s'inscrire. Ne
  // divulgue que le strict nécessaire (nom du workspace, e-mail invité, rôle, expiration).
  app.get<{ Params: { token: string } }>('/api/invitations/:token', async (request, reply) => {
    const inv = await getInvitationByToken(systemDb, request.params.token)
    const view = publicInvitation(inv, Date.now())
    if (!view) return reply.code(404).send({ error: 'Invitation introuvable.' })
    return view
  })

  app.post<{ Params: { token: string } }>(
    '/api/invitations/:token/accept',
    { preHandler: requireUser },
    async (request, reply) => {
      try {
        // `v` : preuve du lien e-mailé. Absente (lien copié) ou fausse, l'acceptation réussit mais ne
        // confirme pas l'adresse.
        const { token } = request.params
        const proof = (request.body as { v?: unknown } | undefined)?.v
        const result = await acceptInvitation(systemDb, {
          token,
          userId: request.user.id,
          emailProofValid: isInvitationEmailProofValid(proofSecret, token, proof),
        })
        return reply.code(200).send(result)
      } catch (e) {
        if (e instanceof InvitationError) {
          const { status, error } = mapAcceptError(e.code)
          return reply.code(status).send({ error })
        }
        throw e
      }
    },
  )
}
