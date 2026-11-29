import { createLocalJWKSet, errors, type JSONWebKeySet, type JWTVerifyGetKey } from 'jose'
import { findGrant, type Db } from '@splootlabs/db'
import type { Auth } from '@splootlabs/auth'
import { API_KEY_PREFIX, effectiveScopes, type AppConfig } from '@splootlabs/shared'
import { TERMS_REQUIRED_BODY } from '../legal.js'
import { authorizationServerUrl, mcpResourceUrl, protectedResourceMetadataUrl } from '../oauth-discovery.js'
import { INVALID_API_KEY, loadCredentialSubject, type CredentialRefusal, type Principal } from '../principal.js'
import { bearerToken } from '../require-user.js'
import { verifyAccessToken, type TokenRefusal } from './token.js'

/** Raison d'un refus, pour le journal : jamais renvoyée au client, jamais le jeton. */
export type McpRefusal = 'missing' | 'api-key' | TokenRefusal | CredentialRefusal | 'grant-missing' | 'grant-narrowed'

export type McpAuthResult =
  | { ok: true; principal: Principal; clientId: string }
  | {
      ok: false
      status: 401 | 403
      body: { error: string; code?: string }
      wwwAuthenticate?: string
      reason: McpRefusal
    }

const TOKEN_REQUIRED = "Jeton d'accès OAuth requis."
const TOKEN_INVALID = "Jeton d'accès invalide, expiré ou révoqué."
const API_KEY_REFUSED = "Une clé API n'ouvre pas le serveur MCP : connectez votre assistant par OAuth."

/** Délai minimal entre deux relectures des clés provoquées par un `kid` inconnu. */
const KEY_RELOAD_INTERVAL_MS = 30_000

/**
 * Clés publiques de signature, lues par `load` (appel serveur du point /jwks) et gardées en mémoire.
 * Un `kid` inconnu (rotation) provoque une relecture puis un second essai. Les relectures sont
 * espacées d'au moins 30 secondes : des jetons forgés avec des `kid` au hasard ne font pas lire la
 * base à chaque requête.
 */
export function createSigningKeys(load: () => Promise<JSONWebKeySet>): JWTVerifyGetKey {
  let keys: JWTVerifyGetKey | null = null
  let loadedAt = 0
  let pending: Promise<JWTVerifyGetKey> | null = null
  const reload = (): Promise<JWTVerifyGetKey> => {
    pending ??= load()
      .then((jwks) => {
        keys = createLocalJWKSet(jwks)
        loadedAt = Date.now()
        return keys
      })
      .finally(() => {
        pending = null
      })
    return pending
  }
  return async (header, token) => {
    const current = keys ?? (await reload())
    try {
      return await current(header, token)
    } catch (error) {
      if (!(error instanceof errors.JWKSNoMatchingKey) || Date.now() - loadedAt < KEY_RELOAD_INTERVAL_MS) throw error
      return (await reload())(header, token)
    }
  }
}

/**
 * Authentification de /mcp, relue à chaque requête : jeton d'accès OAuth seulement, jamais de
 * cookie ni de clé API. Dans l'ordre : en-tête `Bearer`, refus d'une clé API, vérification du JWT,
 * titulaire (utilisateur, appartenance à l'espace, CGU) puis autorisation toujours enregistrée pour
 * ce client, cet utilisateur et cet espace, qui doit couvrir les permissions du jeton. Supprimer
 * l'autorisation coupe donc l'accès aussitôt, sans attendre l'expiration du jeton.
 *
 * Permissions effectives : celles du jeton, restreintes à l'autorisation, croisées avec le rôle
 * relu. Ni le jeton ni l'autorisation ne suffisent seuls : une autorisation peut porter plus que ce
 * que le rôle courant permet (rôle abaissé depuis le consentement).
 */
export function createMcpAuthenticator(deps: {
  auth: Auth
  systemDb: Db
  config: AppConfig
  termsVersion: string | null
  now?: () => Date
}): (authorization: string | undefined) => Promise<McpAuthResult> {
  const issuer = authorizationServerUrl(deps.config.authUrl)
  const audience = mcpResourceUrl(deps.config.authUrl)
  const challenge = `Bearer resource_metadata="${protectedResourceMetadataUrl(deps.config.authUrl)}"`
  const now = deps.now ?? (() => new Date())
  const keys = createSigningKeys(async () => (await deps.auth.api.getJwks()) as JSONWebKeySet)

  const unauthorized = (reason: McpRefusal, tokenPresent: boolean, error = TOKEN_INVALID): McpAuthResult => ({
    ok: false,
    status: 401,
    body: { error, code: INVALID_API_KEY },
    // RFC 6750 : `error` seulement quand un jeton a été présenté.
    wwwAuthenticate: tokenPresent ? `${challenge}, error="invalid_token"` : challenge,
    reason,
  })

  return async (authorization) => {
    const token = bearerToken(authorization)
    if (!token) return unauthorized('missing', false, TOKEN_REQUIRED)
    if (token.startsWith(API_KEY_PREFIX)) return unauthorized('api-key', true, API_KEY_REFUSED)

    const claims = await verifyAccessToken(token, { keys, issuer, audience, now: now() })
    if ('refusal' in claims) return unauthorized(claims.refusal, true)

    const subject = await loadCredentialSubject(deps.systemDb, claims.userId, claims.tenantId, deps.termsVersion)
    if ('refusal' in subject) {
      if (subject.refusal === 'terms') return { ok: false, status: 403, body: TERMS_REQUIRED_BODY, reason: 'terms' }
      return unauthorized(subject.refusal, true)
    }

    const grant = await findGrant(deps.systemDb, {
      userId: claims.userId,
      clientId: claims.clientId,
      tenantId: claims.tenantId,
    })
    if (!grant) return unauthorized('grant-missing', true)
    const granted = new Set(grant.scopes)
    // Autorisation réduite depuis l'émission du jeton : le jeton ne vaut plus.
    if (!claims.scopes.every((scope) => granted.has(scope))) return unauthorized('grant-narrowed', true)

    return {
      ok: true,
      clientId: claims.clientId,
      principal: {
        user: subject.user,
        via: 'oauth',
        tenantId: claims.tenantId,
        role: subject.role,
        scopes: effectiveScopes(
          claims.scopes.filter((scope) => granted.has(scope)),
          subject.role,
        ),
        credentialId: grant.id,
        expiresAt: claims.expiresAt,
      },
    }
  }
}
