import { describe, it, expect, afterAll, beforeAll } from 'vitest'
import { eq } from 'drizzle-orm'
import { startTestDb, runMigrations, schema } from '@splootlabs/db'
import { createAuth, type Auth } from './auth.js'
import { createApiKeyService, revokeAllApiKeys, revokeApiKeysInTenant, type ApiKeyService } from './api-keys.js'

let ctx: Awaited<ReturnType<typeof startTestDb>>
let auth: Auth
let service: ApiKeyService
let userId: string
let otherUserId: string
// L'échéance est posée par le plugin sur l'heure réelle : l'horloge injectée part donc de `new Date()`.
let clock = new Date()
const tenantId = '11111111-1111-4111-8111-111111111111'
const otherTenantId = '22222222-2222-4222-8222-222222222222'

async function signUp(email: string): Promise<string> {
  const res = await auth.api.signUpEmail({ body: { email, password: 'motdepasse-solide-123', name: 'Test' } })
  return res.user.id
}

async function rowOf(id: string) {
  const [row] = await ctx.db.select().from(schema.apikey).where(eq(schema.apikey.id, id))
  return row
}

const base = { name: 'Import hebdo', scopes: ['reports:read' as const], durationDays: 90 as const }

beforeAll(async () => {
  ctx = await startTestDb()
  await runMigrations(ctx.db)
  auth = createAuth(ctx.db, {
    secret: 'test-secret-at-least-32-chars-long!!',
    baseURL: 'http://localhost:3000',
    tenancyMode: 'single',
  })
  service = createApiKeyService(ctx.db, auth, () => clock)
  userId = await signUp('cles-a@pengou.app')
  otherUserId = await signUp('cles-b@pengou.app')
}, 120_000)

afterAll(async () => {
  await ctx?.stop()
})

describe('service des clés API', () => {
  it('crée une clé pengou_ de 64 lettres, hachée, qui expire dans 90 jours', async () => {
    const { secret, key } = await service.create({ userId, tenantId, ...base })
    expect(secret).toMatch(/^pengou_[A-Za-z]{64}$/)
    expect(key.start).toBe(secret.slice(0, 11))
    expect(key.name).toBe('Import hebdo')
    expect(key.scopes).toEqual(['reports:read'])
    expect(key.tenantId).toBe(tenantId)
    expect(key.lastUsedAt).toBeNull()
    expect(Math.abs(key.expiresAt.getTime() - (Date.now() + 90 * 86_400_000))).toBeLessThan(5_000)
    expect(await ctx.db.select().from(schema.apikey).where(eq(schema.apikey.key, secret))).toHaveLength(0)
    await revokeAllApiKeys(ctx.db, userId)
  })

  it('vérifie le secret et rend utilisateur, espace et permissions, sans écrire', async () => {
    const { secret, key } = await service.create({ userId, tenantId, ...base })
    const before = await rowOf(key.id)
    expect(await service.verify(secret)).toMatchObject({ userId, tenantId, scopes: ['reports:read'], id: key.id })
    const after = await rowOf(key.id)
    expect(after.updatedAt).toEqual(before.updatedAt)
    expect(after.requestCount).toBe(before.requestCount)
    expect(after.lastRequest).toEqual(before.lastRequest)
    await revokeAllApiKeys(ctx.db, userId)
  })

  it.each(['', 'pengou_', `pengou_${'a'.repeat(63)}`, 'eyJhbGciOi.x.y'])(
    'refuse le secret mal formé %s',
    async (bad) => {
      expect(await service.verify(bad)).toBeNull()
    },
  )

  it('refuse un secret altéré, une clé expirée et une clé révoquée', async () => {
    const { secret, key } = await service.create({ userId, tenantId, ...base })
    const last = secret.at(-1) === 'a' ? 'b' : 'a'
    expect(await service.verify(secret.slice(0, -1) + last)).toBeNull()
    expect(await service.verify(secret)).not.toBeNull()

    const realClock = clock
    clock = new Date(realClock.getTime() + 91 * 86_400_000)
    expect(await service.verify(secret)).toBeNull()
    clock = realClock

    expect(await service.revoke(userId, key.id)).toBe(true)
    expect(await service.verify(secret)).toBeNull()
  })

  it('refuse une clé désactivée', async () => {
    const { secret, key } = await service.create({ userId, tenantId, ...base })
    await ctx.db.update(schema.apikey).set({ enabled: false }).where(eq(schema.apikey.id, key.id))
    expect(await service.verify(secret)).toBeNull()
    await revokeAllApiKeys(ctx.db, userId)
  })

  it("refuse une clé dont l'espace ou les permissions sont illisibles", async () => {
    for (const broken of [{ metadata: 'pas du json' }, { metadata: null }, { permissions: '{"autre":[]}' }]) {
      const { secret, key } = await service.create({ userId, tenantId, ...base })
      await ctx.db.update(schema.apikey).set(broken).where(eq(schema.apikey.id, key.id))
      expect(await service.verify(secret), JSON.stringify(broken)).toBeNull()
    }
    await revokeAllApiKeys(ctx.db, userId)
  })

  it("refuse une clé d'une autre configuration du plugin", async () => {
    const { secret, key } = await service.create({ userId, tenantId, ...base })
    await ctx.db.update(schema.apikey).set({ configId: 'autre' }).where(eq(schema.apikey.id, key.id))
    expect(await service.verify(secret)).toBeNull()
    await revokeAllApiKeys(ctx.db, userId)
  })

  it("revokeApiKeysInTenant ne supprime que les clés de l'utilisateur dans cet espace", async () => {
    await service.create({ userId, tenantId, ...base, name: 'Ici 1' })
    await service.create({ userId, tenantId, ...base, name: 'Ici 2' })
    await service.create({ userId, tenantId: otherTenantId, ...base, name: 'Ailleurs' })
    const other = await service.create({ userId: otherUserId, tenantId, ...base, name: 'Autre utilisateur' })
    expect(await revokeApiKeysInTenant(ctx.db, userId, tenantId)).toBe(2)
    expect(await service.list(userId, tenantId)).toEqual([])
    expect((await service.list(userId, otherTenantId)).map((k) => k.name)).toEqual(['Ailleurs'])
    expect((await service.list(otherUserId, tenantId)).map((k) => k.id)).toEqual([other.key.id])
    expect(await revokeApiKeysInTenant(ctx.db, userId, tenantId)).toBe(0)
    await revokeAllApiKeys(ctx.db, userId)
    await revokeAllApiKeys(ctx.db, otherUserId)
  })

  it('ne révoque que les clés de leur titulaire', async () => {
    const { key } = await service.create({ userId, tenantId, ...base })
    expect(await service.revoke(otherUserId, key.id)).toBe(false)
    expect(await rowOf(key.id)).toBeDefined()
    expect(await service.revoke(userId, key.id)).toBe(true)
    expect(await service.revoke(userId, key.id)).toBe(false)
  })

  it("liste les clés de l'espace demandé seulement, sans les expirées", async () => {
    const a = await service.create({ userId, tenantId, ...base, name: 'A' })
    // createdAt est posé par le plugin sur l'heure réelle : on attend pour ordonner les deux clés.
    await new Promise((resolve) => setTimeout(resolve, 20))
    const b = await service.create({ userId, tenantId, ...base, name: 'B' })
    await service.create({ userId, tenantId: otherTenantId, ...base, name: 'Autre espace' })
    const expired = await service.create({ userId, tenantId, ...base, name: 'Expirée' })
    await ctx.db
      .update(schema.apikey)
      .set({ expiresAt: new Date(clock.getTime() - 1000) })
      .where(eq(schema.apikey.id, expired.key.id))
    await service.create({ userId: otherUserId, tenantId, ...base, name: 'Autre utilisateur' })

    const list = await service.list(userId, tenantId)
    expect(list.map((k) => k.id)).toEqual([b.key.id, a.key.id])
    expect((await service.list(userId, otherTenantId)).map((k) => k.name)).toEqual(['Autre espace'])
    await revokeAllApiKeys(ctx.db, userId)
    await revokeAllApiKeys(ctx.db, otherUserId)
  })

  it('note le dernier usage au plus une fois par heure', async () => {
    clock = new Date()
    const { key } = await service.create({ userId, tenantId, ...base })
    await service.touch(key) // lastUsedAt nul : écrit
    const first = (await service.list(userId, tenantId))[0]
    expect(first.lastUsedAt).toEqual(clock)
    clock = new Date(clock.getTime() + 30 * 60_000)
    await service.touch(first) // 30 minutes après : n'écrit pas
    expect((await service.list(userId, tenantId))[0].lastUsedAt).toEqual(first.lastUsedAt)
    clock = new Date(clock.getTime() + 31 * 60_000)
    await service.touch(first) // 61 minutes après : écrit
    expect((await service.list(userId, tenantId))[0].lastUsedAt).toEqual(clock)
    await revokeAllApiKeys(ctx.db, userId)
  })

  it('supprime les clés avec leur utilisateur, et revokeAllApiKeys les supprime dans tous les espaces', async () => {
    const doomed = await signUp('cles-c@pengou.app')
    await service.create({ userId: doomed, tenantId, ...base })
    await ctx.db.delete(schema.user).where(eq(schema.user.id, doomed))
    expect(await ctx.db.select().from(schema.apikey).where(eq(schema.apikey.referenceId, doomed))).toHaveLength(0)

    await service.create({ userId, tenantId, ...base })
    await service.create({ userId, tenantId: otherTenantId, ...base })
    const survivor = await service.create({ userId: otherUserId, tenantId, ...base })
    expect(await revokeAllApiKeys(ctx.db, userId)).toBe(2)
    expect(await service.list(userId, tenantId)).toHaveLength(0)
    expect(await service.list(userId, otherTenantId)).toHaveLength(0)
    expect(await service.list(otherUserId, tenantId)).toHaveLength(1)
    await service.revoke(otherUserId, survivor.key.id)
  })

  it('ferme les routes HTTP du plugin', async () => {
    for (const path of ['create', 'update', 'delete', 'get', 'list']) {
      const res = await auth.handler(new Request(`http://localhost:3000/api/auth/api-key/${path}`, { method: 'POST' }))
      expect(res.status).toBe(404)
    }
  })
})
