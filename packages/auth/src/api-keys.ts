import { defaultKeyHasher } from '@better-auth/api-key'
import { and, desc, eq, gt, isNull, lt, or } from 'drizzle-orm'
import type { Db } from '@splootlabs/db'
import { apiKeyTenantId, deleteApiKeysInTenant, schema } from '@splootlabs/db'
import { API_KEY_PREFIX, parseScopes, type Scope } from '@splootlabs/shared'
import type { Auth } from './auth.js'

export type ApiKeyInfo = {
  id: string
  name: string
  start: string
  tenantId: string
  scopes: Scope[]
  createdAt: Date
  expiresAt: Date
  lastUsedAt: Date | null
}

export type VerifiedApiKey = ApiKeyInfo & { userId: string }

export type ApiKeyService = {
  create(input: {
    userId: string
    tenantId: string
    name: string
    scopes: Scope[]
    durationDays: 30 | 90 | 365
  }): Promise<{ secret: string; key: ApiKeyInfo }>
  /** Clés non expirées de l'utilisateur dans cet espace, la plus récente d'abord. */
  list(userId: string, tenantId: string): Promise<ApiKeyInfo[]>
  /** Faux si la clé n'existe pas ou appartient à un autre utilisateur. */
  revoke(userId: string, keyId: string): Promise<boolean>
  /** `null` pour un secret inconnu, mal formé, désactivé ou expiré. Lecture seule. */
  verify(secret: string): Promise<VerifiedApiKey | null>
  /** Note le dernier usage, au plus une écriture par heure et par clé. */
  touch(key: Pick<ApiKeyInfo, 'id' | 'lastUsedAt'>): Promise<void>
}

/** Préfixe `pengou_` plus 64 lettres : une autre longueur ne peut pas être une de nos clés. */
const SECRET_LENGTH = API_KEY_PREFIX.length + 64
const TOUCH_INTERVAL_MS = 60 * 60_000
const DAY_SECONDS = 86_400

type Row = typeof schema.apikey.$inferSelect

/** Lit l'espace (`metadata`) et les permissions (`permissions`) d'une ligne, ou `null` si l'une des deux est illisible. */
function toInfo(row: Row): ApiKeyInfo | null {
  if (!row.name || !row.start || !row.expiresAt) return null
  const tenantId = apiKeyTenantId(row.metadata)
  const scopes = readScopes(row.permissions)
  if (!tenantId || !scopes) return null
  return {
    id: row.id,
    name: row.name,
    start: row.start,
    tenantId,
    scopes,
    createdAt: row.createdAt,
    expiresAt: row.expiresAt,
    lastUsedAt: row.lastRequest,
  }
}

function parseJson(text: string | null): unknown {
  if (!text) return null
  try {
    return JSON.parse(text)
  } catch {
    return null
  }
}

function readScopes(permissions: string | null): Scope[] | null {
  let value = parseJson(permissions)
  if (typeof value === 'string') value = parseJson(value)
  if (typeof value !== 'object' || value === null) return null
  return parseScopes((value as { pengou?: unknown }).pengou)
}

export function createApiKeyService(db: Db, auth: Auth, now: () => Date = () => new Date()): ApiKeyService {
  const { apikey } = schema

  return {
    async create({ userId, tenantId, name, scopes, durationDays }) {
      const created = await auth.api.createApiKey({
        body: {
          userId,
          name,
          expiresIn: durationDays * DAY_SECONDS,
          permissions: { pengou: scopes },
          metadata: { tenantId },
          rateLimitEnabled: false,
        },
      })
      const [row] = await db.select().from(apikey).where(eq(apikey.id, created.id)).limit(1)
      const key = row ? toInfo(row) : null
      if (!key) throw new Error("La clé API créée n'est pas lisible")
      return { secret: created.key, key }
    },

    async list(userId, tenantId) {
      const rows = await db
        .select()
        .from(apikey)
        .where(and(eq(apikey.referenceId, userId), gt(apikey.expiresAt, now())))
        .orderBy(desc(apikey.createdAt))
      const keys: ApiKeyInfo[] = []
      for (const row of rows) {
        const info = toInfo(row)
        if (info && info.tenantId === tenantId) keys.push(info)
      }
      return keys
    },

    async revoke(userId, keyId) {
      const deleted = await db
        .delete(apikey)
        .where(and(eq(apikey.id, keyId), eq(apikey.referenceId, userId)))
        .returning({ id: apikey.id })
      return deleted.length > 0
    },

    async verify(secret) {
      if (!secret.startsWith(API_KEY_PREFIX) || secret.length !== SECRET_LENGTH) return null
      // Le plugin hache de la même façon à la création. `auth.api.verifyApiKey` n'est pas appelé : il
      // écrit en base à chaque requête (compteurs, dernière requête), ce que `touch` borne à une fois
      // par heure.
      const hashed = await defaultKeyHasher(secret)
      const [row] = await db.select().from(apikey).where(eq(apikey.key, hashed)).limit(1)
      if (!row || row.enabled === false || row.configId !== 'default') return null
      if (!row.expiresAt || row.expiresAt.getTime() <= now().getTime()) return null
      const info = toInfo(row)
      return info ? { ...info, userId: row.referenceId } : null
    },

    async touch(key) {
      const at = now()
      if (key.lastUsedAt && at.getTime() - key.lastUsedAt.getTime() < TOUCH_INTERVAL_MS) return
      const threshold = new Date(at.getTime() - TOUCH_INTERVAL_MS)
      // Condition reprise en base : deux requêtes simultanées ne produisent qu'une écriture.
      await db
        .update(apikey)
        .set({ lastRequest: at })
        .where(and(eq(apikey.id, key.id), or(isNull(apikey.lastRequest), lt(apikey.lastRequest, threshold))))
    },
  }
}

/**
 * Supprime les clés de l'utilisateur liées à cet espace (l'espace est lu dans `metadata`, comme à la
 * vérification). Renvoie leur nombre. Une clé dont l'espace est illisible n'est jamais acceptée et reste.
 */
export async function revokeApiKeysInTenant(db: Db, userId: string, tenantId: string): Promise<number> {
  return deleteApiKeysInTenant(db, userId, tenantId)
}

/** Supprime toutes les clés de l'utilisateur, tous espaces confondus. Renvoie leur nombre. */
export async function revokeAllApiKeys(db: Db, userId: string): Promise<number> {
  const deleted = await db
    .delete(schema.apikey)
    .where(eq(schema.apikey.referenceId, userId))
    .returning({ id: schema.apikey.id })
  return deleted.length
}
