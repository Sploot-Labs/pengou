import { and, eq, inArray } from 'drizzle-orm'
import type { Db } from '../client.js'
import { apikey } from '../auth-schema.js'
import { deleteGrantsInTenant } from './oauth.js'

// Identifiants d'accès délégués (clés API du plugin `@better-auth/api-key`, autorisations OAuth) vus
// depuis la base, sans Better Auth : le paquet `auth` s'appuie sur ces fonctions, et les arrivées dans
// un espace (`acceptInvitation`, `ensureMembership`) les appellent dans leur propre transaction.

type Tx = Parameters<Parameters<Db['transaction']>[0]>[0]

function parseJson(text: string | null): unknown {
  if (!text) return null
  try {
    return JSON.parse(text)
  } catch {
    return null
  }
}

/** Espace d'une clé API, lu dans son `metadata` (texte JSON), ou `null` s'il est illisible. */
export function apiKeyTenantId(metadata: string | null): string | null {
  let value = parseJson(metadata)
  // Le plugin peut sérialiser deux fois un objet : on déroule une seconde chaîne JSON.
  if (typeof value === 'string') value = parseJson(value)
  if (typeof value !== 'object' || value === null) return null
  const tenantId = (value as { tenantId?: unknown }).tenantId
  return typeof tenantId === 'string' && tenantId.length > 0 ? tenantId : null
}

/**
 * Supprime les clés de l'utilisateur liées à cet espace (l'espace est lu dans `metadata`, comme à la
 * vérification) ; rend leur nombre. Une clé dont l'espace est illisible n'est jamais acceptée et reste.
 */
export async function deleteApiKeysInTenant(db: Db | Tx, userId: string, tenantId: string): Promise<number> {
  const rows = await db
    .select({ id: apikey.id, metadata: apikey.metadata })
    .from(apikey)
    .where(eq(apikey.referenceId, userId))
  const ids = rows.filter((row) => apiKeyTenantId(row.metadata) === tenantId).map((row) => row.id)
  if (ids.length === 0) return 0
  const deleted = await db
    .delete(apikey)
    .where(and(eq(apikey.referenceId, userId), inArray(apikey.id, ids)))
    .returning({ id: apikey.id })
  return deleted.length
}

/**
 * Supprime, dans la transaction donnée, tout ce qui reste à l'utilisateur pour cet espace : clés API,
 * autorisations OAuth et leurs jetons. Appelée à l'arrivée dans un espace, avant que l'appartenance ne
 * redonne vie à un accès accordé avant un retrait dont la révocation aurait échoué. Une erreur annule la
 * transaction, donc l'arrivée : l'utilisateur réessaie.
 */
export async function revokeLeftoverCredentials(tx: Tx, userId: string, tenantId: string): Promise<void> {
  await deleteApiKeysInTenant(tx, userId, tenantId)
  await deleteGrantsInTenant(tx, userId, tenantId)
}
