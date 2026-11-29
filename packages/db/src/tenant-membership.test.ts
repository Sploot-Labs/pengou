import { describe, it, expect, afterAll, beforeAll } from 'vitest'
import { eq } from 'drizzle-orm'
import { startTestDb, runMigrations, schema } from './index.js'
import { ensureMembership, resolveTenantId, ensureDefaultTenant, TenantAccessDeniedError } from './tenant.js'

let ctx: Awaited<ReturnType<typeof startTestDb>>
let tenantId: string
let userId: string

beforeAll(async () => {
  ctx = await startTestDb()
  await runMigrations(ctx.db)
  tenantId = await ensureDefaultTenant(ctx.db)
  const [u] = await ctx.db
    .insert(schema.user)
    .values({ id: crypto.randomUUID(), email: 'm@pengou.app', name: 'M', emailVerified: false })
    .returning()
  userId = u.id
}, 120_000)
afterAll(async () => {
  await ctx?.stop()
})

describe('résolution multi via membership', () => {
  it('multi sans membership → accès refusé', async () => {
    await expect(
      resolveTenantId(ctx.db, { tenancyMode: 'multi' }, { userId, explicitTenantId: tenantId }),
    ).rejects.toThrow()
  })
  it('multi avec membership → renvoie le tenant', async () => {
    await ensureMembership(ctx.db, userId, tenantId)
    const r = await resolveTenantId(ctx.db, { tenancyMode: 'multi' }, { userId, explicitTenantId: tenantId })
    expect(r).toBe(tenantId)
  })
  it("multi → renvoie l'identifiant de la base, pas la graphie reçue dans l'en-tête", async () => {
    await ensureMembership(ctx.db, userId, tenantId)
    const r = await resolveTenantId(
      ctx.db,
      { tenancyMode: 'multi' },
      { userId, explicitTenantId: tenantId.toUpperCase() },
    )
    expect(r).toBe(tenantId)
  })
  it('single → tenant par défaut (sans exiger de membership)', async () => {
    const r = await resolveTenantId(ctx.db, { tenancyMode: 'single' }, {})
    expect(r).toBe(tenantId)
  })
  it('mode single : un utilisateur sans membership est refusé', async () => {
    await expect(
      resolveTenantId(ctx.db, { tenancyMode: 'single' }, { userId: 'sans-membership' }),
    ).rejects.toBeInstanceOf(TenantAccessDeniedError)
  })
  it('mode single : un utilisateur membre est accepté', async () => {
    await ensureMembership(ctx.db, userId, tenantId)
    expect(await resolveTenantId(ctx.db, { tenancyMode: 'single' }, { userId })).toBe(tenantId)
  })
})

describe("ensureMembership : identifiants restés d'un retrait", () => {
  async function newUser(email: string): Promise<string> {
    const [u] = await ctx.db
      .insert(schema.user)
      .values({ id: crypto.randomUUID(), email, name: 'Retour', emailVerified: true })
      .returning()
    return u.id
  }

  async function newTenant(name: string): Promise<string> {
    const [t] = await ctx.db
      .insert(schema.tenant)
      .values({ name, slug: `${name}-${crypto.randomUUID()}` })
      .returning()
    return t.id
  }

  /** Clé insérée à la main en base, liée à un espace par son `metadata`, comme le fait le plugin. */
  async function insertKey(userId: string, keyTenantId: string): Promise<string> {
    const id = crypto.randomUUID()
    const now = new Date()
    await ctx.db.insert(schema.apikey).values({
      id,
      referenceId: userId,
      key: `empreinte-${id}`,
      metadata: JSON.stringify({ tenantId: keyTenantId }),
      createdAt: now,
      updatedAt: now,
    })
    return id
  }

  async function keyIds(userId: string): Promise<string[]> {
    const rows = await ctx.db
      .select({ id: schema.apikey.id })
      .from(schema.apikey)
      .where(eq(schema.apikey.referenceId, userId))
    return rows.map((row) => row.id).sort()
  }

  it("à la création de l'appartenance, supprime les clés restées pour cet espace et garde les autres", async () => {
    const user = await newUser('retour-cle@pengou.app')
    const arrival = await newTenant('arrivee')
    const elsewhere = await newTenant('ailleurs')
    await insertKey(user, arrival)
    const kept = await insertKey(user, elsewhere)

    await ensureMembership(ctx.db, user, arrival, 'member')
    expect(await keyIds(user)).toEqual([kept])

    // Appartenance déjà présente : une clé créée depuis pour cet espace n'est pas touchée.
    const fresh = await insertKey(user, arrival)
    await ensureMembership(ctx.db, user, arrival, 'member')
    expect(await keyIds(user)).toEqual([kept, fresh].sort())
  })
})
