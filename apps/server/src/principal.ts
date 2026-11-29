import { eq } from 'drizzle-orm'
import { getMembershipRole, schema, type Db } from '@splootlabs/db'
import type { Role, Scope } from '@splootlabs/shared'
import { termsAcceptanceRequired } from './legal.js'

/**
 * Celui pour qui une requête agit, et par quel moyen. Une session par cookie ne porte que
 * l'utilisateur : l'en-tête `x-tenant-id` et le rôle décident, comme avant. Une clé API ou un jeton
 * impose en plus son espace, le rôle relu pour cette requête et ses permissions effectives.
 */
export type Principal = {
  user: { id: string; email: string; name: string; emailVerified: boolean; isAnonymous: boolean }
  via: 'session' | 'api-key' | 'oauth'
  /** Espace imposé par l'identifiant. Absent pour une session. */
  tenantId?: string
  /** Rôle relu pour cette requête. Absent pour une session. */
  role?: Role
  /** Permissions effectives (accordées, croisées avec le rôle). Absent pour une session. */
  scopes?: ReadonlySet<Scope>
  /** Identifiant de la clé ou de l'autorisation, pour les journaux. Jamais le secret. */
  credentialId?: string
  expiresAt?: Date
}

/** Raison pour laquelle le titulaire d'un identifiant valide est refusé. */
export type CredentialRefusal = 'unknown-user' | 'guest' | 'not-member' | 'terms'

/** Identifiant absent, inconnu, expiré ou révoqué, ou titulaire refusé (401). */
export const INVALID_API_KEY = 'INVALID_API_KEY'
/** Route fermée aux identifiants, ou permission effective manquante (403). */
export const INSUFFICIENT_SCOPE = 'INSUFFICIENT_SCOPE'
/** Limite de débit d'un identifiant dépassée (429). */
export const RATE_LIMITED = 'RATE_LIMITED'

/**
 * Charge le titulaire d'une clé ou d'un jeton et relit son rôle dans l'espace. Sert à `/api` et à `/mcp`.
 *
 * Relu à chaque requête : un utilisateur supprimé, retiré de l'espace ou qui doit accepter de
 * nouvelles CGU perd l'accès aussitôt, sans rien révoquer. Un compte invité (partie de
 * démonstration) n'a jamais accès par identifiant.
 */
export async function loadCredentialSubject(
  systemDb: Db,
  userId: string,
  tenantId: string,
  termsVersion: string | null,
): Promise<{ user: Principal['user']; role: Role } | { refusal: CredentialRefusal }> {
  const [row] = await systemDb
    .select({
      id: schema.user.id,
      email: schema.user.email,
      name: schema.user.name,
      emailVerified: schema.user.emailVerified,
      isAnonymous: schema.user.isAnonymous,
      termsVersion: schema.user.termsVersion,
    })
    .from(schema.user)
    .where(eq(schema.user.id, userId))
    .limit(1)
  if (!row) return { refusal: 'unknown-user' }
  if (row.isAnonymous) return { refusal: 'guest' }
  const role = await getMembershipRole(systemDb, userId, tenantId)
  if (!role) return { refusal: 'not-member' }
  if (termsAcceptanceRequired(row, termsVersion)) return { refusal: 'terms' }
  return {
    user: { id: row.id, email: row.email, name: row.name, emailVerified: row.emailVerified, isAnonymous: false },
    role,
  }
}
