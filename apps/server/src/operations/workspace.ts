import type { FastifyInstance, FastifyRequest } from 'fastify'
import { eq } from 'drizzle-orm'
import {
  withTenantTx,
  listMembers as dbListMembers,
  getMemberRole,
  countOwners,
  lockMemberships,
  setMemberRole as dbSetMemberRole,
  removeMember as dbRemoveMember,
  revokePendingInvitationsBy,
  createInvitation as dbCreateInvitation,
  listInvitations as dbListInvitations,
  getInvitationById,
  revokeInvitation as dbRevokeInvitation,
  resendInvitation as dbResendInvitation,
  newInvitationToken,
  invitationExpiry,
  markInvitationEmailed,
  schema,
  type Db,
  type Invitation,
  type Member,
} from '@splootlabs/db'
import {
  checkEmailDeliverable,
  DELIVERABILITY_MESSAGES,
  invitationMail,
  sendAndLog,
  type DnsResolver,
  type Mailer,
  type MailLogger,
} from '@splootlabs/mail'
import { revokeWorkspaceCredentials } from '@splootlabs/auth'
import { hasPermission, type Role } from '@splootlabs/shared'
import { DEFAULT_LANG, type Lang } from '@splootlabs/shared/i18n'
import { invitationEmailProof } from '../invitation-proof.js'
import { isUuid } from '../validation.js'
import type { Principal } from '../principal.js'
import { fail, ok, type OpDeps, type OpResult } from './types.js'

/** Celui qui gère l'espace : son rôle vient de la garde `members:manage`, jamais du corps de la requête. */
/** `lang` : langue de la requête de l'acteur, dans laquelle part le courriel d'invitation (français à défaut). */
export type WorkspaceActor = { user: Principal['user']; tenantId: string; role: Role; lang?: Lang }
export type InvitationOpDeps = OpDeps & { mailer?: Mailer; mailLogger: MailLogger; resolver?: DnsResolver }
export type InvitationSendResult = { invitation: Invitation; emailSent: boolean; emailSkipped?: 'inviter_unverified' }

const ASSIGNABLE_ROLES: Role[] = ['owner', 'admin', 'member']

function isRole(value: unknown): value is Role {
  return typeof value === 'string' && (ASSIGNABLE_ROLES as string[]).includes(value)
}

// Rôles invitables : jamais `owner` (l'ownership se transfère via PATCH members par un owner).
const INVITABLE_ROLES: Role[] = ['admin', 'member']

function isInvitableRole(value: unknown): value is Role {
  return typeof value === 'string' && (INVITABLE_ROLES as string[]).includes(value)
}

// Validation e-mail volontairement permissive (présence d'un `@` encadré) : la vérité, c'est
// l'acceptation authentifiée ; on borne surtout la longueur. La longueur est vérifiée avant la
// regex, et les libellés du domaine excluent le point : aucun retour arrière polynomial (ReDoS).
function isEmail(value: unknown): value is string {
  return typeof value === 'string' && value.length <= 254 && /^[^@\s]+@[^@\s.]+(?:\.[^@\s.]+)+$/.test(value)
}

const MEMBER_NOT_FOUND = 'Membre introuvable.'
const INVITATION_NOT_FOUND = 'Invitation en attente introuvable.'

export async function listMembers(deps: OpDeps, actor: WorkspaceActor): Promise<OpResult<{ members: Member[] }>> {
  const members = await withTenantTx(deps.appDb, { tenantId: actor.tenantId }, (scope) => dbListMembers(scope))
  return ok({ members })
}

/**
 * Promouvoir ou rétrograder VERS ou DEPUIS `owner` exige `workspace:manage` (owner seul), et on ne
 * rétrograde jamais le dernier owner.
 */
export async function setMemberRole(
  deps: OpDeps,
  actor: WorkspaceActor,
  targetUserId: string,
  input: { role?: unknown },
): Promise<OpResult<{ userId: string; role: Role }>> {
  if (!isRole(input.role)) return fail(400, 'Rôle invalide (owner, admin ou member attendu).')
  const nextRole = input.role

  return withTenantTx(deps.appDb, { tenantId: actor.tenantId }, async (scope) => {
    // Le rôle lu ensuite tient jusqu'au COMMIT, même si la cible est promue au même moment.
    await lockMemberships(scope.db, [scope.tenantId])
    const currentRole = await getMemberRole(scope, targetUserId)
    if (!currentRole) return fail(404, MEMBER_NOT_FOUND)

    // Toucher un owner (source ou cible) exige workspace:manage : owner seul.
    const touchesOwner = currentRole === 'owner' || nextRole === 'owner'
    if (touchesOwner && !hasPermission(actor.role, 'workspace:manage')) {
      return fail(403, 'Seul un owner peut gérer les rôles owner.')
    }
    // Garde « au moins un owner » : on ne rétrograde pas le dernier owner.
    if (currentRole === 'owner' && nextRole !== 'owner' && (await countOwners(scope)) <= 1) {
      return fail(409, 'Impossible de rétrograder le dernier owner du workspace.')
    }
    if (currentRole === nextRole) return ok({ userId: targetUserId, role: nextRole })
    const updated = await dbSetMemberRole(scope, targetUserId, nextRole)
    if (!updated) return fail(404, MEMBER_NOT_FOUND)
    // Perte de members:manage : les invitations en attente de l'auteur ne doivent plus servir.
    if (!hasPermission(nextRole, 'members:manage')) await revokePendingInvitationsBy(scope, targetUserId)
    return ok(updated)
  })
}

export async function removeMember(
  deps: OpDeps,
  actor: WorkspaceActor,
  targetUserId: string,
): Promise<OpResult<{ ok: true }>> {
  const result = await withTenantTx(deps.appDb, { tenantId: actor.tenantId }, async (scope) => {
    // Le rôle lu ensuite tient jusqu'au COMMIT, même si la cible est promue au même moment.
    await lockMemberships(scope.db, [scope.tenantId])
    const currentRole = await getMemberRole(scope, targetUserId)
    if (!currentRole) return fail(404, MEMBER_NOT_FOUND)
    if (currentRole === 'owner' && !hasPermission(actor.role, 'workspace:manage')) {
      return fail(403, 'Seul un owner peut retirer un owner.')
    }
    if (currentRole === 'owner' && (await countOwners(scope)) <= 1) {
      return fail(409, 'Impossible de retirer le dernier owner du workspace.')
    }
    const removed = await dbRemoveMember(scope, targetUserId)
    if (!removed) return fail(404, MEMBER_NOT_FOUND)
    await revokePendingInvitationsBy(scope, targetUserId)
    return ok({ ok: true as const })
  })
  if (!result.ok) return result
  // Après le COMMIT, sur la connexion privilégiée (ces tables n'ont aucun droit pour app_role) : ses
  // clés et ses autorisations dans l'espace sont refusées dès le retrait, faute d'appartenance, mais
  // reprendraient vie s'il y était invité de nouveau.
  await revokeWorkspaceCredentials(deps.systemDb, targetUserId, actor.tenantId)
  return result
}

export async function listInvitations(
  deps: OpDeps,
  actor: WorkspaceActor,
): Promise<OpResult<{ invitations: Omit<Invitation, 'token'>[] }>> {
  const invitations = await withTenantTx(deps.appDb, { tenantId: actor.tenantId }, (scope) =>
    dbListInvitations(scope, { status: 'pending' }),
  )
  // Jamais de jeton dans la liste : il n'est remis qu'à la création et au renvoi, à celui qui en
  // devient l'auteur. Sinon tout gestionnaire lirait les jetons des invitations des autres.
  return ok({ invitations: invitations.map(({ token: _token, ...rest }) => rest) })
}

async function workspaceName(systemDb: Db, tenantId: string): Promise<string> {
  const [row] = await systemDb
    .select({ name: schema.tenant.name })
    .from(schema.tenant)
    .where(eq(schema.tenant.id, tenantId))
    .limit(1)
  return row?.name ?? ''
}

/** Envoie l'invitation et note l'envoi réussi. Ne lève jamais : un échec laisse l'invitation telle quelle. */
async function sendInvitation(
  deps: InvitationOpDeps,
  actor: WorkspaceActor,
  invitation: Invitation,
): Promise<InvitationSendResult> {
  const { mailer, mailLogger, config } = deps
  if (!mailer?.enabled) return { invitation, emailSent: false }
  // Inscription ouverte (mode multi) : un compte à l'adresse non confirmée ne fait pas envoyer
  // d'e-mail par Pengou à une adresse de son choix (réputation de l'expéditeur). L'invitation
  // existe, le lien reste copiable.
  if (config.tenancyMode === 'multi' && !actor.user.emailVerified) {
    return { invitation, emailSent: false, emailSkipped: 'inviter_unverified' }
  }
  // Même secret que Better Auth (cf. index.ts) : la preuve du lien e-mailé en dépend.
  const proofSecret = config.authSecret ?? config.sessionSecret
  let sent = false
  try {
    const rendered = invitationMail({
      baseUrl: config.authUrl,
      // Seul le lien e-mailé porte la preuve `v` ; l'API ne renvoie que le token nu.
      url: `${config.authUrl}/invitations/${invitation.token}?v=${invitationEmailProof(proofSecret, invitation.token)}`,
      inviterName: actor.user.name?.trim() || actor.user.email,
      workspaceName: await workspaceName(deps.systemDb, actor.tenantId),
      role: invitation.role === 'admin' ? 'admin' : 'member',
      expiresAt: invitation.expiresAt,
      lang: actor.lang ?? DEFAULT_LANG,
    })
    const mail = { ...rendered, to: invitation.email, kind: 'invitation' as const }
    // Libellé du transport configuré (un mailer de test injecté garde ce libellé) ; un mailer
    // désactivé n'arrive jamais ici.
    sent = await sendAndLog(mailer, mail, mailLogger, config.mail.transport)
    if (!sent) return { invitation, emailSent: false }
    const emailedAt = new Date()
    await withTenantTx(deps.appDb, { tenantId: actor.tenantId }, (scope) =>
      markInvitationEmailed(scope, invitation.id, emailedAt),
    )
    return { invitation: { ...invitation, emailedAt }, emailSent: true }
  } catch (error) {
    // Gabarit ou base en échec (l'envoi lui-même ne lève pas). Si l'e-mail est parti, seul le
    // marquage manque : l'acceptation ne confirmera pas l'adresse. On ne journalise que le nom
    // de l'erreur, un message SQL pourrait citer le token ou l'adresse.
    mailLogger.error(
      { kind: 'invitation', err: error instanceof Error ? error.name : 'Error' },
      sent ? "E-mail d'invitation parti, envoi non enregistré" : "E-mail d'invitation non préparé",
    )
    return { invitation, emailSent: sent }
  }
}

/** Crée l'invitation puis l'envoie par e-mail ; la valeur porte le jeton, que REST renvoie tel quel. */
export async function createInvitation(
  deps: InvitationOpDeps,
  actor: WorkspaceActor,
  input: { email?: unknown; role?: unknown },
): Promise<OpResult<InvitationSendResult>> {
  if (!isEmail(input.email)) return fail(400, 'E-mail invalide.')
  const email = input.email
  // Absent ou null : member. Présent mais hors de admin et member (owner compris, la propriété ne se
  // donne pas par invitation) : refusé plutôt que ramené en silence à member.
  let role: Role = 'member'
  if (input.role !== undefined && input.role !== null) {
    if (!isInvitableRole(input.role)) return fail(400, 'Rôle invalide (admin ou member attendu).')
    role = input.role
  }
  const deliverability = await checkEmailDeliverable(email, {
    dns: deps.config.emailDomainCheck,
    resolver: deps.resolver,
    logger: deps.mailLogger,
  })
  if (deliverability !== 'ok') return fail(400, DELIVERABILITY_MESSAGES[deliverability])

  const token = newInvitationToken()
  const expiresAt = invitationExpiry()
  const invitation = await withTenantTx(deps.appDb, { tenantId: actor.tenantId }, (scope) =>
    dbCreateInvitation(scope, { email, role, invitedBy: actor.user.id, token, expiresAt }),
  )
  return ok(await sendInvitation(deps, actor, invitation))
}

export async function resendInvitation(
  deps: InvitationOpDeps,
  actor: WorkspaceActor,
  invitationId: string,
): Promise<OpResult<InvitationSendResult>> {
  if (!isUuid(invitationId)) return fail(404, INVITATION_NOT_FOUND)
  const token = newInvitationToken()
  const expiresAt = invitationExpiry()
  const invitation = await withTenantTx(deps.appDb, { tenantId: actor.tenantId }, (scope) =>
    dbResendInvitation(scope, invitationId, { token, expiresAt, invitedBy: actor.user.id }),
  )
  if (!invitation) return fail(404, INVITATION_NOT_FOUND)
  return ok(await sendInvitation(deps, actor, invitation))
}

export async function revokeInvitation(
  deps: OpDeps,
  actor: WorkspaceActor,
  invitationId: string,
): Promise<OpResult<{ ok: true }>> {
  if (!isUuid(invitationId)) return fail(404, INVITATION_NOT_FOUND)
  const invitation = await withTenantTx(deps.appDb, { tenantId: actor.tenantId }, async (scope) => {
    const existing = await getInvitationById(scope, invitationId)
    if (!existing) return null
    return dbRevokeInvitation(scope, invitationId)
  })
  if (!invitation) return fail(404, INVITATION_NOT_FOUND)
  return ok({ ok: true as const })
}

/** Résultat d'envoi sans le jeton, pour les outils MCP. */
export function withoutInvitationToken(
  result: InvitationSendResult,
): Omit<InvitationSendResult, 'invitation'> & { invitation: Omit<Invitation, 'token'> } {
  const { token: _token, ...invitation } = result.invitation
  return { ...result, invitation }
}

/** 20 créations ou renvois d'invitation par heure et par utilisateur (cf. spec, limitation de débit). */
const INVITATION_RATE_LIMIT = { max: 20, timeWindow: '1 hour' } as const

/**
 * Limite de 20 créations ou renvois par heure et par utilisateur, partagée par REST et MCP. `null` :
 * autorisé. On passe par `createRateLimit` (contrôle brut) : le gestionnaire `app.rateLimit()` ne
 * s'exécute qu'une fois par requête, et la limite globale l'a déjà consommé au onRequest.
 */
export function createInvitationLimiter(
  app: FastifyInstance,
  enabled: boolean,
): (request: FastifyRequest) => Promise<null | { retryAfterSeconds: number }> {
  if (!enabled) return async () => null
  const check = app.createRateLimit({
    ...INVITATION_RATE_LIMIT,
    keyGenerator: (req: FastifyRequest) => `invitation:${req.user?.id ?? req.ip}`,
  })
  return async (request) => {
    const result = await check(request)
    if (result.isAllowed || !result.isExceeded) return null
    return { retryAfterSeconds: result.ttlInSeconds }
  }
}
