import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { eq } from 'drizzle-orm'
import { runMigrations, schema, startTestDb } from '../index.js'
import {
  claimWorkspaceChoice,
  deleteConsentsWithoutWorkspace,
  findGrant,
  getOAuthClient,
  getWorkspaceChoice,
  listGrants,
  deleteGrantTokens,
  markOAuthClientActive,
  purgeUnusedMetadataClients,
  revokeAllGrants,
  releaseWorkspaceChoice,
  revokeGrant,
  revokeGrantsInTenant,
} from './oauth.js'

let ctx: Awaited<ReturnType<typeof startTestDb>>
let tenantA: string
let tenantB: string

const CLIENT = 'https://client.example/oauth/client.json'
const OTHER_CLIENT = 'https://autre.example/client.json'
const NOW = new Date('2026-11-13T10:00:00Z')

async function insertUser(id: string): Promise<void> {
  await ctx.db.insert(schema.user).values({ id, name: id, email: `${id}@example.org` })
  await ctx.db.insert(schema.session).values({
    id: `session-${id}`,
    token: `token-${id}`,
    userId: id,
    expiresAt: new Date('2027-01-01T00:00:00Z'),
    updatedAt: NOW,
  })
}

let seq = 0
/** Une autorisation et ses jetons : un jeton de rafraîchissement et un jeton d'accès opaque qui en dépend. */
async function insertGrant(userId: string, clientId: string, tenantId: string): Promise<string> {
  seq += 1
  const consentId = `consent-${seq}`
  await ctx.db.insert(schema.oauthConsent).values({
    id: consentId,
    clientId,
    userId,
    referenceId: tenantId,
    scopes: ['quizzes:read', 'offline_access'],
    createdAt: NOW,
    updatedAt: NOW,
  })
  await ctx.db.insert(schema.oauthRefreshToken).values({
    id: `refresh-${seq}`,
    token: `hash-refresh-${seq}`,
    clientId,
    userId,
    referenceId: tenantId,
    scopes: ['quizzes:read', 'offline_access'],
    expiresAt: new Date('2026-12-13T10:00:00Z'),
    createdAt: NOW,
  })
  await ctx.db.insert(schema.oauthAccessToken).values({
    id: `access-${seq}`,
    token: `hash-access-${seq}`,
    clientId,
    userId,
    referenceId: tenantId,
    refreshId: `refresh-${seq}`,
    scopes: ['quizzes:read'],
    expiresAt: new Date('2026-11-13T10:10:00Z'),
    createdAt: NOW,
  })
  return consentId
}

async function countRows(userId: string) {
  const consents = await ctx.db.select().from(schema.oauthConsent).where(eq(schema.oauthConsent.userId, userId))
  const refresh = await ctx.db
    .select()
    .from(schema.oauthRefreshToken)
    .where(eq(schema.oauthRefreshToken.userId, userId))
  const access = await ctx.db.select().from(schema.oauthAccessToken).where(eq(schema.oauthAccessToken.userId, userId))
  return { consents: consents.length, refresh: refresh.length, access: access.length }
}

beforeAll(async () => {
  ctx = await startTestDb()
  await runMigrations(ctx.db)
  const tenants = await ctx.db
    .insert(schema.tenant)
    .values([{ name: 'Espace A' }, { name: 'Espace B' }])
    .returning({ id: schema.tenant.id })
  tenantA = tenants[0]!.id
  tenantB = tenants[1]!.id
  await ctx.db.insert(schema.oauthClient).values([
    { id: 'c1', clientId: CLIENT, name: 'Client de test', uri: 'https://client.example', redirectUris: ['x'] },
    { id: 'c2', clientId: OTHER_CLIENT, redirectUris: ['x'] },
  ])
}, 120_000)

afterAll(async () => {
  await ctx?.stop()
})

beforeEach(async () => {
  await ctx.db.delete(schema.user)
})

describe("choix d'espace du consentement", () => {
  const later = (ms: number) => new Date(NOW.getTime() + ms)

  it('se revendique, se lit, expire et se relâche avec son jeton de propriétaire', async () => {
    await insertUser('alice')
    const sessionId = 'session-alice'
    expect(await getWorkspaceChoice(ctx.db, sessionId, NOW)).toBeNull()

    const owner = await claimWorkspaceChoice(ctx.db, sessionId, tenantA, later(30_000), NOW)
    expect(owner).toEqual(expect.any(String))
    expect(await getWorkspaceChoice(ctx.db, sessionId, NOW)).toBe(tenantA)
    expect(await getWorkspaceChoice(ctx.db, sessionId, later(30_001))).toBeNull()

    expect(await releaseWorkspaceChoice(ctx.db, sessionId, 'autre-proprietaire')).toBe(false)
    expect(await getWorkspaceChoice(ctx.db, sessionId, NOW)).toBe(tenantA)
    expect(await releaseWorkspaceChoice(ctx.db, sessionId, owner!)).toBe(true)
    expect(await getWorkspaceChoice(ctx.db, sessionId, NOW)).toBeNull()
  })

  it('refuse une seconde revendication tant que la première vit, et la laisse intacte', async () => {
    await insertUser('alice')
    const first = await claimWorkspaceChoice(ctx.db, 'session-alice', tenantA, later(30_000), NOW)
    expect(first).not.toBeNull()
    expect(await claimWorkspaceChoice(ctx.db, 'session-alice', tenantB, later(40_000), later(1_000))).toBeNull()
    expect(await getWorkspaceChoice(ctx.db, 'session-alice', later(1_000))).toBe(tenantA)
    // Le premier propriétaire relâche toujours sa revendication.
    expect(await releaseWorkspaceChoice(ctx.db, 'session-alice', first!)).toBe(true)
  })

  it("reprend une revendication expirée, dont l'ancien propriétaire ne peut plus rien effacer", async () => {
    await insertUser('alice')
    const stale = await claimWorkspaceChoice(ctx.db, 'session-alice', tenantA, later(30_000), NOW)
    const fresh = await claimWorkspaceChoice(ctx.db, 'session-alice', tenantB, later(90_000), later(60_000))
    expect(fresh).not.toBeNull()
    expect(fresh).not.toBe(stale)
    expect(await getWorkspaceChoice(ctx.db, 'session-alice', later(60_000))).toBe(tenantB)
    expect(await releaseWorkspaceChoice(ctx.db, 'session-alice', stale!)).toBe(false)
    expect(await getWorkspaceChoice(ctx.db, 'session-alice', later(60_000))).toBe(tenantB)
  })

  it('une seule revendication réussit parmi des revendications simultanées', async () => {
    await insertUser('alice')
    const claims = await Promise.all(
      Array.from({ length: 8 }, () => claimWorkspaceChoice(ctx.db, 'session-alice', tenantA, later(30_000), NOW)),
    )
    expect(claims.filter((claim) => claim !== null)).toHaveLength(1)
  })

  it('disparaît avec la session', async () => {
    await insertUser('alice')
    await claimWorkspaceChoice(ctx.db, 'session-alice', tenantA, later(30_000), NOW)
    await ctx.db.delete(schema.session).where(eq(schema.session.id, 'session-alice'))
    expect(await getWorkspaceChoice(ctx.db, 'session-alice', NOW)).toBeNull()
  })
})

describe('autorisations OAuth', () => {
  it("lit un client et retrouve l'autorisation d'un espace", async () => {
    await insertUser('alice')
    const id = await insertGrant('alice', CLIENT, tenantA)
    expect(await getOAuthClient(ctx.db, CLIENT)).toEqual({
      clientId: CLIENT,
      name: 'Client de test',
      uri: 'https://client.example',
      icon: null,
    })
    expect(await getOAuthClient(ctx.db, 'https://inconnu.example/c.json')).toBeNull()
    expect(await findGrant(ctx.db, { userId: 'alice', clientId: CLIENT, tenantId: tenantA })).toEqual({
      id,
      scopes: ['quizzes:read', 'offline_access'],
    })
    expect(await findGrant(ctx.db, { userId: 'alice', clientId: CLIENT, tenantId: tenantB })).toBeNull()
    expect(await listGrants(ctx.db, 'alice', tenantA)).toEqual([
      {
        id,
        clientId: CLIENT,
        clientName: 'Client de test',
        clientUri: 'https://client.example',
        tenantId: tenantA,
        scopes: ['quizzes:read', 'offline_access'],
        createdAt: NOW,
      },
    ])
    expect(await listGrants(ctx.db, 'alice', tenantB)).toEqual([])
  })

  it("revokeGrant supprime l'autorisation et ses jetons, pas ceux d'un autre espace ni d'un autre utilisateur", async () => {
    await insertUser('alice')
    await insertUser('bob')
    const target = await insertGrant('alice', CLIENT, tenantA)
    const otherTenant = await insertGrant('alice', CLIENT, tenantB)
    await insertGrant('alice', OTHER_CLIENT, tenantA)
    await insertGrant('bob', CLIENT, tenantA)

    expect(await revokeGrant(ctx.db, 'bob', target)).toBe(false)
    expect(await countRows('alice')).toEqual({ consents: 3, refresh: 3, access: 3 })

    expect(await revokeGrant(ctx.db, 'alice', target)).toBe(true)
    expect(await countRows('alice')).toEqual({ consents: 2, refresh: 2, access: 2 })
    expect(await countRows('bob')).toEqual({ consents: 1, refresh: 1, access: 1 })
    expect(await findGrant(ctx.db, { userId: 'alice', clientId: CLIENT, tenantId: tenantB })).toMatchObject({
      id: otherTenant,
    })
    const remaining = await ctx.db
      .select({ referenceId: schema.oauthRefreshToken.referenceId, clientId: schema.oauthRefreshToken.clientId })
      .from(schema.oauthRefreshToken)
      .where(eq(schema.oauthRefreshToken.userId, 'alice'))
    expect(remaining).toEqual(
      expect.arrayContaining([
        { referenceId: tenantB, clientId: CLIENT },
        { referenceId: tenantA, clientId: OTHER_CLIENT },
      ]),
    )
    expect(await revokeGrant(ctx.db, 'alice', target)).toBe(false)
  })

  it('deleteConsentsWithoutWorkspace ne supprime que les autorisations sans espace du client', async () => {
    await insertUser('alice')
    await insertGrant('alice', CLIENT, tenantA)
    await ctx.db.insert(schema.oauthConsent).values([
      { id: 'sans-espace', clientId: CLIENT, userId: 'alice', scopes: ['quizzes:read'] },
      { id: 'sans-espace-autre-client', clientId: OTHER_CLIENT, userId: 'alice', scopes: ['quizzes:read'] },
    ])
    expect(await deleteConsentsWithoutWorkspace(ctx.db, 'alice', CLIENT)).toBe(1)
    const remaining = await ctx.db
      .select({ id: schema.oauthConsent.id })
      .from(schema.oauthConsent)
      .where(eq(schema.oauthConsent.userId, 'alice'))
    expect(remaining.map((row) => row.id).sort()).toEqual([`consent-${seq}`, 'sans-espace-autre-client'].sort())
  })

  it('revokeAllGrants vide tout pour un utilisateur', async () => {
    await insertUser('alice')
    await insertUser('bob')
    await insertGrant('alice', CLIENT, tenantA)
    await insertGrant('alice', CLIENT, tenantB)
    await insertGrant('alice', OTHER_CLIENT, tenantA)
    await insertGrant('bob', CLIENT, tenantA)

    expect(await revokeAllGrants(ctx.db, 'alice')).toBe(3)
    expect(await countRows('alice')).toEqual({ consents: 0, refresh: 0, access: 0 })
    expect(await countRows('bob')).toEqual({ consents: 1, refresh: 1, access: 1 })
    expect(await revokeAllGrants(ctx.db, 'alice')).toBe(0)
  })

  it("revokeGrantsInTenant vide les autorisations et jetons de l'utilisateur dans un seul espace", async () => {
    await insertUser('alice')
    await insertUser('bob')
    await insertGrant('alice', CLIENT, tenantA)
    await insertGrant('alice', OTHER_CLIENT, tenantA)
    const kept = await insertGrant('alice', CLIENT, tenantB)
    await insertGrant('bob', CLIENT, tenantA)

    expect(await revokeGrantsInTenant(ctx.db, 'alice', tenantA)).toBe(2)
    expect(await countRows('alice')).toEqual({ consents: 1, refresh: 1, access: 1 })
    expect(await findGrant(ctx.db, { userId: 'alice', clientId: CLIENT, tenantId: tenantB })).toMatchObject({
      id: kept,
    })
    expect(await countRows('bob')).toEqual({ consents: 1, refresh: 1, access: 1 })
    expect(await revokeGrantsInTenant(ctx.db, 'alice', tenantA)).toBe(0)
  })

  it("deleteGrantTokens supprime les jetons d'un trio, même sans autorisation, et rien d'autre", async () => {
    await insertUser('alice')
    const consentId = await insertGrant('alice', CLIENT, tenantA)
    // Jetons survivants d'une révocation concurrente : plus d'autorisation, jetons toujours là.
    await ctx.db.delete(schema.oauthConsent).where(eq(schema.oauthConsent.id, consentId))
    await insertGrant('alice', CLIENT, tenantB)
    await insertGrant('alice', OTHER_CLIENT, tenantA)

    await deleteGrantTokens(ctx.db, { userId: 'alice', clientId: CLIENT, tenantId: tenantA })
    expect(await countRows('alice')).toEqual({ consents: 2, refresh: 2, access: 2 })
    const remaining = await ctx.db
      .select({ referenceId: schema.oauthRefreshToken.referenceId, clientId: schema.oauthRefreshToken.clientId })
      .from(schema.oauthRefreshToken)
      .where(eq(schema.oauthRefreshToken.userId, 'alice'))
    expect(remaining).toEqual(
      expect.arrayContaining([
        { referenceId: tenantB, clientId: CLIENT },
        { referenceId: tenantA, clientId: OTHER_CLIENT },
      ]),
    )
  })

  it('refuse une seconde autorisation pour le même trio (utilisateur, client, espace)', async () => {
    await insertUser('alice')
    await insertGrant('alice', CLIENT, tenantA)
    await expect(
      ctx.db.insert(schema.oauthConsent).values({
        id: 'jumelle',
        clientId: CLIENT,
        userId: 'alice',
        referenceId: tenantA,
        scopes: ['quizzes:read'],
      }),
    ).rejects.toThrow()
    // Sans espace, le fournisseur peut en créer plusieurs (Pengou les supprime aussitôt) : pas de contrainte.
    await ctx.db.insert(schema.oauthConsent).values([
      { id: 'sans-espace-1', clientId: CLIENT, userId: 'alice', scopes: ['quizzes:read'] },
      { id: 'sans-espace-2', clientId: CLIENT, userId: 'alice', scopes: ['quizzes:read'] },
    ])
  })

  it('supprimer un utilisateur emporte ses autorisations et ses jetons', async () => {
    await insertUser('alice')
    await insertUser('bob')
    await insertGrant('alice', CLIENT, tenantA)
    await insertGrant('bob', CLIENT, tenantA)

    await ctx.db.delete(schema.user).where(eq(schema.user.id, 'alice'))
    expect(await countRows('alice')).toEqual({ consents: 0, refresh: 0, access: 0 })
    expect(await countRows('bob')).toEqual({ consents: 1, refresh: 1, access: 1 })
  })
})

describe('purge des clients à document de métadonnées', () => {
  const DAY = 24 * 60 * 60_000
  const old = new Date(NOW.getTime() - 2 * DAY)
  const recent = new Date(NOW.getTime() - 60 * 60_000)
  const cutoff = new Date(NOW.getTime() - DAY)

  async function insertClient(
    clientId: string,
    createdAt: Date,
    discovery: string | null = 'cimd',
    updatedAt: Date | null = null,
  ) {
    await ctx.db.insert(schema.oauthClient).values({
      id: `row-${clientId}`,
      clientId,
      clientDiscoveryId: discovery,
      createdAt,
      updatedAt,
      redirectUris: ['x'],
    })
  }

  async function remainingClients(): Promise<string[]> {
    const rows = await ctx.db.select({ clientId: schema.oauthClient.clientId }).from(schema.oauthClient)
    return rows.map((row) => row.clientId).filter((id) => id.startsWith('https://purge.example/'))
  }

  it('supprime les clients anciens sans autorisation ni jeton, garde tous les autres', async () => {
    await insertUser('alice')
    const unused = 'https://purge.example/inutilise.json'
    const withConsent = 'https://purge.example/consenti.json'
    const withRefresh = 'https://purge.example/rafraichissement.json'
    const withAccess = 'https://purge.example/acces.json'
    const fresh = 'https://purge.example/recent.json'
    const managed = 'https://purge.example/gere.json'
    await insertClient(unused, old)
    await insertClient(withConsent, old)
    await insertClient(withRefresh, old)
    await insertClient(withAccess, old)
    await insertClient(fresh, recent)
    await insertClient(managed, old, null)
    await ctx.db.insert(schema.oauthConsent).values({
      id: 'purge-consent',
      clientId: withConsent,
      userId: 'alice',
      referenceId: tenantA,
      scopes: ['quizzes:read'],
    })
    await ctx.db.insert(schema.oauthRefreshToken).values({
      id: 'purge-refresh',
      token: 'hash-purge-refresh',
      clientId: withRefresh,
      userId: 'alice',
      referenceId: tenantA,
      scopes: ['quizzes:read'],
    })
    await ctx.db.insert(schema.oauthAccessToken).values({
      id: 'purge-access',
      token: 'hash-purge-access',
      clientId: withAccess,
      userId: 'alice',
      referenceId: tenantA,
      scopes: ['quizzes:read'],
    })

    expect(await purgeUnusedMetadataClients(ctx.db, cutoff)).toBe(1)
    expect((await remainingClients()).sort()).toEqual([withConsent, withRefresh, withAccess, fresh, managed].sort())
    expect(await purgeUnusedMetadataClients(ctx.db, cutoff)).toBe(0)
    // Les clients de départ, enregistrés sans document de métadonnées, restent.
    expect(await getOAuthClient(ctx.db, CLIENT)).not.toBeNull()
  })

  it("se fonde sur la dernière activité, pas sur la création : un vieux client en cours d'autorisation reste", async () => {
    const active = 'https://purge.example/ancien-actif.json'
    const idle = 'https://purge.example/ancien-relu-avant-hier.json'
    const marked = 'https://purge.example/ancien-consentement-en-cours.json'
    await insertClient(active, old, 'cimd', recent)
    await insertClient(idle, old, 'cimd', old)
    await insertClient(marked, old, 'cimd', old)
    // L'écran de consentement lit le client : son activité est notée.
    await markOAuthClientActive(ctx.db, marked, recent)

    await purgeUnusedMetadataClients(ctx.db, cutoff)
    const remaining = await remainingClients()
    expect(remaining).toContain(active)
    expect(remaining).toContain(marked)
    expect(remaining).not.toContain(idle)
  })
})
