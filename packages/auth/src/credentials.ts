import { revokeAllGrants, revokeGrantsInTenant, type Db } from '@splootlabs/db'
import { revokeAllApiKeys, revokeApiKeysInTenant } from './api-keys.js'

/**
 * Révoque tous les identifiants d'accès délégués d'un utilisateur (clés API et autorisations OAuth,
 * avec leurs jetons). Appelée quand un mot de passe est réinitialisé : un accès créé avec l'ancien mot
 * de passe ne doit pas survivre à son remplacement. Les deux révocations sont tentées même si l'une
 * échoue (une panne sur l'une ne doit pas laisser l'autre active) ; la première erreur est relancée.
 */
export async function revokeAllCredentials(db: Db, userId: string): Promise<{ apiKeys: number; oauthGrants: number }> {
  const [keys, grants] = await Promise.allSettled([revokeAllApiKeys(db, userId), revokeAllGrants(db, userId)])
  if (keys.status === 'rejected') throw keys.reason
  if (grants.status === 'rejected') throw grants.reason
  return { apiKeys: keys.value, oauthGrants: grants.value }
}

/** Journal de la révocation : le `MailLogger` de l'auth ou le journal Fastify. */
export type RevocationLogger = { error(obj: object, msg: string): void }

/**
 * `revokeAllCredentials` retentée une fois en cas d'échec (une panne passagère de la base ne doit pas
 * laisser des clés ouvrir un compte dont le mot de passe vient de changer). Ne lève jamais : un échec
 * des deux tentatives est journalisé sans secret (nom de l'erreur seulement, ni message ni adresse) et
 * rend faux, pour que l'avis envoyé au titulaire ne promette pas une révocation qui n'a pas eu lieu.
 */
export async function revokeAllCredentialsWithRetry(
  db: Db,
  userId: string,
  logger: RevocationLogger,
  reason: 'password-reset' | 'password-change',
): Promise<boolean> {
  let lastError: unknown
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      await revokeAllCredentials(db, userId)
      return true
    } catch (error) {
      lastError = error
    }
  }
  logger.error(
    {
      event: 'credentials.revoke-failed',
      reason,
      userId,
      attempts: 2,
      err: lastError instanceof Error ? lastError.name : 'Error',
    },
    'Révocation des clés API et des applications connectées en échec après un changement de mot de passe',
  )
  return false
}

/**
 * Révoque les identifiants d'accès délégués d'un utilisateur liés à un espace (clés API et autorisations
 * OAuth, avec leurs jetons). Appelée quand il est retiré de l'espace : refusés aussitôt faute
 * d'appartenance, ils redeviendraient valables s'il y était invité de nouveau. Mêmes règles d'échec que
 * `revokeAllCredentials`.
 */
export async function revokeWorkspaceCredentials(
  db: Db,
  userId: string,
  tenantId: string,
): Promise<{ apiKeys: number; oauthGrants: number }> {
  const [keys, grants] = await Promise.allSettled([
    revokeApiKeysInTenant(db, userId, tenantId),
    revokeGrantsInTenant(db, userId, tenantId),
  ])
  if (keys.status === 'rejected') throw keys.reason
  if (grants.status === 'rejected') throw grants.reason
  return { apiKeys: keys.value, oauthGrants: grants.value }
}
