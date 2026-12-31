import type { FastifyInstance, FastifyRequest, FastifyReply } from 'fastify'
import { fromNodeHeaders } from 'better-auth/node'
import { resolveTenantId, getMembershipRole, TenantAccessDeniedError, type Db } from '@splootlabs/db'
import { API_KEY_PREFIX, effectiveScopes, hasPermission, type AppConfig } from '@splootlabs/shared'
import type { ApiKeyService, Auth } from '@splootlabs/auth'
import { termsAcceptanceRequired, TERMS_REQUIRED_BODY } from './legal.js'
import {
  INSUFFICIENT_SCOPE,
  INVALID_API_KEY,
  loadCredentialSubject,
  RATE_LIMITED,
  type CredentialRefusal,
  type Principal,
} from './principal.js'

declare module 'fastify' {
  interface FastifyRequest {
    user: { id: string; email: string; name: string; emailVerified: boolean; isAnonymous: boolean }
    /** Posé par `requireUser` sur toute requête acceptée, par cookie de session comme par identifiant. */
    principal: Principal
  }
  interface FastifyInstance {
    auth: Auth
    /** Version courante des CGU (LEGAL_TERMS_VERSION), `null` si la fonction est désactivée. */
    legalTermsVersion: string | null
    /** Accès par identifiant (clé API) ; `null` : tout en-tête `Authorization: Bearer` est refusé. */
    credentialAccess: CredentialAccess | null
  }
}

/** Code du refus opposé à un hôte invité (partie de démonstration) hors des routes qui lui sont ouvertes. */
export const GUEST_NOT_ALLOWED = 'GUEST_NOT_ALLOWED'

/** Contexte tenant résolu pour une requête : le tenant applicable + `ownerId` role-aware
 * (owner/admin → undefined = tout le tenant ; member → son userId). Utilisé pour construire
 * un scope RLS via `withTenantTx(appDb, context, …)`. */
export type TenantContext = { tenantId: string; ownerId?: string }

/** Dépendances de l'accès par clé API. `apiKeys` absent : clés désactivées (`API_KEYS_ENABLED=false`). */
export type AccessDeps = { systemDb: Db; apiKeys?: ApiKeyService; rateLimitPerMinute: number }

type RateCheck = ReturnType<FastifyInstance['createRateLimit']>

type CredentialAccess = { systemDb: Db; apiKeys?: ApiKeyService; checkRate: RateCheck }

// Clé de compteur de la requête en cours de vérification : le principal n'est posé qu'une fois tous
// les contrôles passés, le générateur de clé de la limite ne peut donc pas le lire.
const rateKeys = new WeakMap<FastifyRequest, string>()

export function registerRequireUser(
  app: FastifyInstance,
  auth: Auth,
  termsVersion: string | null = null,
  access?: AccessDeps,
): void {
  if (!app.hasDecorator('auth')) app.decorate('auth', auth)
  if (!app.hasDecorator('legalTermsVersion')) app.decorate('legalTermsVersion', termsVersion)
  if (app.hasDecorator('credentialAccess')) return
  if (!access) {
    app.decorate('credentialAccess', null)
    return
  }
  // Limite par clé, en plus de la limite globale par IP. Contrôle brut (`createRateLimit`), comme
  // pour les invitations : le gestionnaire `app.rateLimit()` ne s'exécute qu'une fois par requête et
  // la limite globale l'a déjà consommé au onRequest.
  const checkRate = app.createRateLimit({
    max: access.rateLimitPerMinute,
    timeWindow: '1 minute',
    keyGenerator: (request: FastifyRequest) => rateKeys.get(request) ?? `credential-ip:${request.ip}`,
  })
  app.decorate('credentialAccess', { systemDb: access.systemDb, apiKeys: access.apiKeys, checkRate })
}

/** Jeton d'un en-tête `Authorization` au schéma `Bearer` (casse ignorée), éventuellement vide ; `null` pour tout autre en-tête. */
export function bearerToken(header: string | undefined): string | null {
  if (header === undefined) return null
  const match = /^bearer(?:\s+(.*))?$/i.exec(header.trim())
  return match ? (match[1] ?? '').trim() : null
}

type RejectReason = 'disabled' | 'invalid' | CredentialRefusal | 'rate-limited' | 'insufficient-scope'

/** Journal d'un refus : la raison et, si la clé est connue, son identifiant. Jamais le secret. */
function logRejection(request: FastifyRequest, reason: RejectReason, credentialId?: string): void {
  request.log.warn({ event: 'credential.rejected', via: 'api-key', reason, credentialId }, 'Identifiant refusé')
}

function invalidKey(reply: FastifyReply): FastifyReply {
  return reply
    .code(401)
    .header('www-authenticate', 'Bearer')
    .send({ error: 'Clé API invalide, expirée ou révoquée.', code: INVALID_API_KEY })
}

/**
 * Chemin identifiant de `requireUser` : clé API dans `Authorization: Bearer`, sans repli sur le
 * cookie. Refus par défaut : une route ne répond à une clé que si elle déclare `config.scopes`, et
 * seulement si les permissions effectives de la clé les couvrent toutes.
 */
async function authenticateCredential(
  request: FastifyRequest,
  reply: FastifyReply,
  token: string,
): Promise<FastifyReply | undefined> {
  const access = request.server.hasDecorator('credentialAccess') ? request.server.credentialAccess : null
  if (!access?.apiKeys) {
    logRejection(request, 'disabled')
    return invalidKey(reply)
  }
  const key = token.startsWith(API_KEY_PREFIX) ? await access.apiKeys.verify(token) : null
  if (!key) {
    logRejection(request, 'invalid')
    return invalidKey(reply)
  }

  const termsVersion = request.server.hasDecorator('legalTermsVersion') ? request.server.legalTermsVersion : null
  const subject = await loadCredentialSubject(access.systemDb, key.userId, key.tenantId, termsVersion)
  if ('refusal' in subject) {
    logRejection(request, subject.refusal, key.id)
    if (subject.refusal === 'terms') return reply.code(403).send(TERMS_REQUIRED_BODY)
    return invalidKey(reply)
  }

  rateKeys.set(request, `credential:${key.id}`)
  const rate = await access.checkRate(request)
  rateKeys.delete(request)
  if (!rate.isAllowed && rate.isExceeded) {
    logRejection(request, 'rate-limited', key.id)
    return reply
      .code(429)
      .header('retry-after', rate.ttlInSeconds)
      .send({ error: 'Trop de requêtes avec cette clé API. Réessayez dans un instant.', code: RATE_LIMITED })
  }

  const scopes = effectiveScopes(key.scopes, subject.role)
  const required = request.routeOptions.config.scopes
  if (!required) {
    logRejection(request, 'insufficient-scope', key.id)
    return reply
      .code(403)
      .send({ error: "Cette fonction n'est pas accessible avec une clé API.", code: INSUFFICIENT_SCOPE })
  }
  if (!required.every((scope) => scopes.has(scope))) {
    logRejection(request, 'insufficient-scope', key.id)
    return reply.code(403).send({
      error: "Cette clé API n'a pas les permissions nécessaires.",
      code: INSUFFICIENT_SCOPE,
      required: [...required],
    })
  }

  request.user = subject.user
  request.principal = {
    user: subject.user,
    via: 'api-key',
    tenantId: key.tenantId,
    role: subject.role,
    scopes,
    credentialId: key.id,
    expiresAt: key.expiresAt,
  }
  // Dernier usage : sans attendre, la réponse ne dépend pas de cette écriture.
  void access.apiKeys.touch(key).catch((error: unknown) => {
    request.log.error(
      { event: 'credential.touch-failed', credentialId: key.id, err: error instanceof Error ? error.name : 'Error' },
      'Dernier usage de la clé API non enregistré',
    )
  })
  request.log.info({ via: 'api-key', credentialId: key.id, userId: subject.user.id }, 'Accès par clé API')
}

/**
 * preHandler de toutes les routes protégées : session requise (401), puis CGU courantes acceptées
 * (403 `TERMS_ACCEPTANCE_REQUIRED`). Restent hors de ce garde la lecture de session (`/api/me`,
 * `/api/auth/*`), la déconnexion et `POST /api/legal/accept`. Les sockets de jeu n'y passent pas
 * non plus : un hôte en pleine partie n'est jamais coupé, et les joueurs n'ont pas de compte.
 *
 * Un hôte invité (partie de démonstration, `user.isAnonymous`) n'anime que sa démonstration : il est
 * refusé (403 `GUEST_NOT_ALLOWED`) partout, sauf sur les routes déclarées `config: { guestAllowed: true }`.
 *
 * Une route déclarée `config: { pendingTermsAllowed: true }` (routes de compte) reste ouverte à une
 * session dont les CGU sont en attente. Seul ce contrôle est levé : session, refus des invités et refus
 * des clés API ne changent pas.
 *
 * Un en-tête `Authorization: Bearer` fait passer par le chemin identifiant (clé API, voir
 * `authenticateCredential`) et jamais par le cookie, même valide. Tout autre requête suit le chemin
 * session, qui pose en plus `request.principal = { user, via: 'session' }`.
 *
 * Un refus renvoie `reply` : c'est ce qui dit à Fastify que la requête est terminée. Sans cela, dès
 * qu'un hook `onSend` asynchrone existe, la réponse ne part pas dans le même tour et Fastify
 * exécuterait le gestionnaire de la route, sans utilisateur.
 */
export async function requireUser(request: FastifyRequest, reply: FastifyReply): Promise<FastifyReply | undefined> {
  const token = bearerToken(request.headers.authorization)
  if (token !== null) return authenticateCredential(request, reply, token)

  const session = await request.server.auth.api.getSession({ headers: fromNodeHeaders(request.headers) })
  if (!session?.user) {
    return reply.code(401).send({ error: 'Non authentifié.' })
  }
  const currentVersion = request.server.hasDecorator('legalTermsVersion') ? request.server.legalTermsVersion : null
  const pendingTermsAllowed = request.routeOptions.config.pendingTermsAllowed === true
  if (!pendingTermsAllowed && termsAcceptanceRequired(session.user, currentVersion)) {
    return reply.code(403).send(TERMS_REQUIRED_BODY)
  }
  const isAnonymous = session.user.isAnonymous === true
  if (isAnonymous && request.routeOptions.config.guestAllowed !== true) {
    return reply
      .code(403)
      .send({ error: 'Créez un compte gratuit pour utiliser cette fonction.', code: GUEST_NOT_ALLOWED })
  }
  request.user = {
    id: session.user.id,
    email: session.user.email,
    name: session.user.name,
    emailVerified: session.user.emailVerified === true,
    isAnonymous,
  }
  request.principal = { user: request.user, via: 'session' }
}

/**
 * Résout le contexte tenant de la requête via la connexion PRIVILÉGIÉE (`systemDb`) : le
 * tenant applicable (mode single/multi) puis le rôle → `ownerId` role-aware. La résolution du
 * membership est PRÉ-contexte (elle détermine le tenant) → elle ne passe pas par le RLS.
 * Le travail scopé se fait ensuite dans `withTenantTx(appDb, context, …)`.
 *
 * Un principal lié à un espace (clé API) impose cet espace : un `x-tenant-id` qui en désigne un
 * autre est refusé, et le contexte vient du rôle relu par `requireUser`, sans autre requête.
 *
 * Invariant : suppose que `requireUser` a déjà renseigné `request.user` (garde défensive).
 */
export async function resolveTenantContext(
  request: FastifyRequest,
  systemDb: Db,
  config: AppConfig,
): Promise<TenantContext> {
  if (!request.user?.id) throw new Error('resolveTenantContext requires requireUser preHandler')
  const header = request.headers['x-tenant-id']
  const bound = request.principal?.tenantId
  if (bound) {
    if (header !== undefined && (typeof header !== 'string' || header.toLowerCase() !== bound.toLowerCase())) {
      throw new TenantAccessDeniedError()
    }
    const role = request.principal.role ?? 'member'
    return { tenantId: bound, ownerId: hasPermission(role, 'content:access-all') ? undefined : request.user.id }
  }
  const explicitTenantId = typeof header === 'string' ? header : undefined
  const tenantId = await resolveTenantId(systemDb, config, { userId: request.user.id, explicitTenantId })
  const role = (await getMembershipRole(systemDb, request.user.id, tenantId)) ?? 'member'
  const ownerId = hasPermission(role, 'content:access-all') ? undefined : request.user.id
  return { tenantId, ownerId }
}

/**
 * Résout le contexte, ou répond 403 et renvoie `null` — UNIQUEMENT pour « pas de membership »
 * (`TenantAccessDeniedError`, mode multi). Toute autre erreur est relancée (→ 500 Fastify),
 * jamais masquée en 403. Match sur le TYPE de l'erreur, pas sur son message.
 */
export async function resolveContextOr403(
  request: FastifyRequest,
  reply: FastifyReply,
  systemDb: Db,
  config: AppConfig,
): Promise<TenantContext | null> {
  try {
    return await resolveTenantContext(request, systemDb, config)
  } catch (e) {
    if (e instanceof TenantAccessDeniedError) {
      reply.code(403).send({ error: 'Accès refusé à ce tenant.' })
      return null
    }
    throw e
  }
}
