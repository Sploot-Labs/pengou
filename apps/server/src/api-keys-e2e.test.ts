import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { eq } from 'drizzle-orm'
import { createWorkspace, runMigrations, schema, startTestDb } from '@splootlabs/db'
import { MemoryMailer } from '@splootlabs/mail'
import { API_KEY_MAX_ACTIVE, type Scope } from '@splootlabs/shared'
import { buildTestApp, type TestApp } from './testing/test-app.js'

// Gestion des clés API par l'hôte connecté : lister, créer (le secret ne sort qu'une fois), révoquer.

/** Utilisateurs dont le rôle devient illisible (appartenance retirée pendant la requête). */
const roleless = new Set<string>()
vi.mock('@splootlabs/db', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@splootlabs/db')>()
  return {
    ...actual,
    getMembershipRole: (db: Parameters<typeof actual.getMembershipRole>[0], userId: string, tenantId: string) =>
      roleless.has(userId) ? Promise.resolve(null) : actual.getMembershipRole(db, userId, tenantId),
  }
})

let ctx: Awaited<ReturnType<typeof startTestDb>>
let t: TestApp
let seq = 0

beforeAll(async () => {
  ctx = await startTestDb()
  await runMigrations(ctx.db)
  t = await buildTestApp(ctx)
}, 120_000)

afterAll(async () => {
  await t?.app.close()
  await ctx?.stop()
})

const json = { 'content-type': 'application/json' }
const bearer = (secret: string) => ({ authorization: `Bearer ${secret}` })

async function newHost(app: TestApp = t) {
  seq += 1
  return app.signUp(`cles-${seq}@example.com`)
}

type Host = Awaited<ReturnType<typeof newHost>>

function create(host: Host, payload: unknown, app: TestApp = t, tenantId?: string) {
  return app.app.inject({
    method: 'POST',
    url: '/api/api-keys',
    headers: { cookie: host.cookie, ...json, 'x-tenant-id': tenantId ?? host.tenantId },
    payload: payload as object,
  })
}

function list(host: Host, app: TestApp = t, tenantId?: string) {
  return app.app.inject({
    method: 'GET',
    url: '/api/api-keys',
    headers: { cookie: host.cookie, 'x-tenant-id': tenantId ?? host.tenantId },
  })
}

type KeyBody = { id: string; name: string; scopes: Scope[]; tenantId: string; secret?: string }

describe('gestion des clés API', () => {
  it("crée, liste et révoque une clé ; le secret ne sort qu'à la création", async () => {
    const host = await newHost()
    const created = await create(host, { name: 'Mon script', scopes: ['quizzes:read'] })
    expect(created.statusCode).toBe(201)
    const body = created.json() as { key: KeyBody; secret: string }
    expect(body.secret).toMatch(/^pengou_[A-Za-z0-9]{64}$/)
    expect(body.key).toMatchObject({ name: 'Mon script', scopes: ['quizzes:read'], tenantId: host.tenantId })
    expect(body.key).not.toHaveProperty('secret')
    const days =
      (new Date((body.key as unknown as { expiresAt: string }).expiresAt).getTime() - Date.now()) / 86_400_000
    expect(Math.round(days)).toBe(90)

    const listed = await list(host)
    expect(listed.statusCode).toBe(200)
    const keys = (listed.json() as { keys: KeyBody[] }).keys
    expect(keys.map((k) => k.id)).toEqual([body.key.id])
    expect(listed.body).not.toContain(body.secret)
    expect(keys[0]).not.toHaveProperty('secret')
    expect((await list(host)).body).not.toContain(body.secret)

    const revoked = await t.app.inject({
      method: 'DELETE',
      url: `/api/api-keys/${body.key.id}`,
      headers: { cookie: host.cookie, 'x-tenant-id': host.tenantId },
    })
    expect(revoked.statusCode).toBe(204)
    expect(((await list(host)).json() as { keys: KeyBody[] }).keys).toEqual([])
    const again = await t.app.inject({
      method: 'DELETE',
      url: `/api/api-keys/${body.key.id}`,
      headers: { cookie: host.cookie, 'x-tenant-id': host.tenantId },
    })
    expect(again.statusCode).toBe(404)
    expect(again.json()).toEqual({ error: 'Clé introuvable.' })
  })

  it('la clé révoquée répond 401 dès la requête suivante', async () => {
    const host = await newHost()
    const body = (await create(host, { name: 'Éphémère', scopes: ['quizzes:read'], durationDays: 30 })).json() as {
      key: KeyBody
      secret: string
    }
    const before = await t.app.inject({ method: 'GET', url: '/api/quizzes', headers: bearer(body.secret) })
    expect(before.statusCode).toBe(200)
    await t.app.inject({
      method: 'DELETE',
      url: `/api/api-keys/${body.key.id}`,
      headers: { cookie: host.cookie, 'x-tenant-id': host.tenantId },
    })
    const after = await t.app.inject({ method: 'GET', url: '/api/quizzes', headers: bearer(body.secret) })
    expect(after.statusCode).toBe(401)
    expect(after.json()).toMatchObject({ code: 'INVALID_API_KEY' })
  })

  it("refuse de révoquer la clé d'un autre utilisateur", async () => {
    const owner = await newHost()
    const intruder = await newHost()
    const { key } = (await create(owner, { name: 'Privée', scopes: ['quizzes:read'] })).json() as { key: KeyBody }
    const res = await t.app.inject({
      method: 'DELETE',
      url: `/api/api-keys/${key.id}`,
      headers: { cookie: intruder.cookie, 'x-tenant-id': intruder.tenantId },
    })
    expect(res.statusCode).toBe(404)
    expect(res.json()).toEqual({ error: 'Clé introuvable.' })
    expect(((await list(owner)).json() as { keys: KeyBody[] }).keys).toHaveLength(1)
  })

  const refusals: Array<[string, unknown, number, string, string?]> = [
    ['un nom vide', { name: '   ', scopes: ['quizzes:read'] }, 400, 'Le nom est requis.'],
    ['un nom absent', { scopes: ['quizzes:read'] }, 400, 'Le nom est requis.'],
    [
      'un nom de plus de 80 caractères',
      { name: 'x'.repeat(81), scopes: ['quizzes:read'] },
      400,
      'Le nom est trop long (80 caractères max).',
    ],
    ['des permissions absentes', { name: 'A' }, 400, 'Choisissez au moins une permission.'],
    ['des permissions vides', { name: 'A', scopes: [] }, 400, 'Choisissez au moins une permission.'],
    ['une permission inconnue', { name: 'A', scopes: ['quizzes:read', 'tout:faire'] }, 400, 'Permission inconnue.'],
    [
      'une durée hors catalogue',
      { name: 'A', scopes: ['quizzes:read'], durationDays: 60 },
      400,
      'Durée invalide (30, 90 ou 365 jours).',
    ],
  ]
  it.each(refusals)('refuse %s', async (_label, payload, status, message, code) => {
    const host = await newHost()
    const res = await create(host, payload)
    expect(res.statusCode).toBe(status)
    const body = res.json() as { error: string; code?: string }
    expect(body.error).toBe(message)
    expect(body.code).toBe(code)
    expect(((await list(host)).json() as { keys: KeyBody[] }).keys).toEqual([])
  })

  it('refuse une permission que le rôle ne permet pas', async () => {
    const owner = await newHost()
    const member = await newHost()
    const workspace = await createWorkspace(ctx.db, { name: 'Espace rôle', ownerId: owner.userId })
    await ctx.db.insert(schema.membership).values({ userId: member.userId, tenantId: workspace.id, role: 'member' })
    const refused = await create(member, { name: 'A', scopes: ['workspace:manage'] }, t, workspace.id)
    expect(refused.statusCode).toBe(403)
    expect(refused.json()).toEqual({ error: "Votre rôle ne permet pas d'accorder cette permission." })
    const allowed = await create(owner, { name: 'A', scopes: ['workspace:manage'] }, t, workspace.id)
    expect(allowed.statusCode).toBe(201)
  })

  it("refuse la création quand le rôle n'est plus lisible, au lieu de le supposer membre", async () => {
    const host = await newHost()
    roleless.add(host.userId)
    try {
      const res = await create(host, { name: 'Sans rôle', scopes: ['quizzes:read'] })
      expect(res.statusCode).toBe(403)
      expect(res.json()).toEqual({ error: 'Accès refusé à ce tenant.' })
    } finally {
      roleless.delete(host.userId)
    }
    expect(((await list(host)).json() as { keys: unknown[] }).keys).toEqual([])
  })

  it('refuse la dixième clé plus une, avec le code API_KEY_LIMIT', async () => {
    const host = await newHost()
    for (let i = 0; i < API_KEY_MAX_ACTIVE; i += 1) {
      expect((await create(host, { name: `Clé ${i}`, scopes: ['quizzes:read'] })).statusCode).toBe(201)
    }
    const res = await create(host, { name: 'De trop', scopes: ['quizzes:read'] })
    expect(res.statusCode).toBe(409)
    expect(res.json()).toEqual({
      error: 'Vous avez atteint la limite de 10 clés actives dans cet espace.',
      code: 'API_KEY_LIMIT',
    })
    // La limite est par espace : un autre espace du même utilisateur reste libre.
    const other = await createWorkspace(ctx.db, { name: 'Autre espace', ownerId: host.userId })
    expect((await create(host, { name: 'Ailleurs', scopes: ['quizzes:read'] }, t, other.id)).statusCode).toBe(201)
  })

  it("exige une adresse confirmée quand l'envoi d'e-mails est actif", async () => {
    const mailed = await buildTestApp(ctx, { mailer: new MemoryMailer() })
    const host = await mailed.signUp('cles-non-confirmee@example.com')
    const res = await create(host, { name: 'A', scopes: ['quizzes:read'] }, mailed)
    expect(res.statusCode).toBe(403)
    expect(res.json()).toEqual({
      error: 'Confirmez votre adresse e-mail pour créer une clé API.',
      code: 'EMAIL_VERIFICATION_REQUIRED',
    })
    await ctx.db.update(schema.user).set({ emailVerified: true }).where(eq(schema.user.id, host.userId))
    expect((await create(host, { name: 'A', scopes: ['quizzes:read'] }, mailed)).statusCode).toBe(201)
    await mailed.app.close()
  })

  it('refuse la gestion des clés à une clé API et à un compte invité', async () => {
    const host = await newHost()
    const { secret } = await t.apiKeys.create({
      userId: host.userId,
      tenantId: host.tenantId,
      name: 'Script',
      scopes: ['quizzes:read'],
      durationDays: 90,
    })
    for (const [method, url] of [
      ['GET', '/api/api-keys'],
      ['POST', '/api/api-keys'],
      ['DELETE', '/api/api-keys/00000000-0000-4000-8000-000000000000'],
    ] as const) {
      const res = await t.app.inject({
        method,
        url,
        headers: method === 'POST' ? { ...bearer(secret), ...json } : bearer(secret),
        ...(method === 'POST' ? { payload: { name: 'A', scopes: ['quizzes:read'] } } : {}),
      })
      expect(res.statusCode, `${method} ${url}`).toBe(403)
      expect(res.json()).toMatchObject({ code: 'INSUFFICIENT_SCOPE' })
    }

    const guest = await t.auth.api.signInAnonymous({ headers: new Headers(), returnHeaders: true })
    const cookie = guest.headers
      .getSetCookie()
      .map((c) => c.split(';')[0])
      .join('; ')
    const res = await t.app.inject({ method: 'GET', url: '/api/api-keys', headers: { cookie } })
    expect(res.statusCode).toBe(403)
    expect(res.json()).toMatchObject({ code: 'GUEST_NOT_ALLOWED' })
  })

  it("ne liste pas les clés d'un autre utilisateur ni d'un autre espace", async () => {
    const a = await newHost()
    const b = await newHost()
    const second = await createWorkspace(ctx.db, { name: 'Second espace', ownerId: a.userId })
    await create(a, { name: 'Espace perso', scopes: ['quizzes:read'] })
    await create(a, { name: 'Second espace', scopes: ['quizzes:read'] }, t, second.id)
    await create(b, { name: 'Autre utilisateur', scopes: ['quizzes:read'] })

    const own = (await list(a)).json() as { keys: KeyBody[] }
    expect(own.keys.map((k) => k.name)).toEqual(['Espace perso'])
    const inSecond = (await list(a, t, second.id)).json() as { keys: KeyBody[] }
    expect(inSecond.keys.map((k) => k.name)).toEqual(['Second espace'])
  })

  it('journalise la création et la révocation sans le secret', async () => {
    const lines: string[] = []
    const logged = await buildTestApp(ctx, { logStream: { write: (line) => lines.push(line) } })
    const host = await logged.signUp('cles-journal@example.com')
    const res = await create(host, { name: 'Journal', scopes: ['quizzes:read'] }, logged)
    const { key, secret } = res.json() as { key: KeyBody; secret: string }
    await logged.app.inject({
      method: 'DELETE',
      url: `/api/api-keys/${key.id}`,
      headers: { cookie: host.cookie, 'x-tenant-id': host.tenantId },
    })
    const events = lines.map((l) => JSON.parse(l) as { event?: string; keyId?: string; tenantId?: string })
    expect(events.find((e) => e.event === 'api-key.created')).toMatchObject({ keyId: key.id, tenantId: host.tenantId })
    expect(events.find((e) => e.event === 'api-key.revoked')).toMatchObject({ keyId: key.id, tenantId: host.tenantId })
    expect(lines.join('')).not.toContain(secret)
    await logged.app.close()
  })

  it('répond 404 sur les trois routes quand API_KEYS_ENABLED=false, et auth-features annonce apiKeysEnabled: false', async () => {
    const off = await buildTestApp(ctx, { env: { API_KEYS_ENABLED: 'false' } })
    const host = await off.signUp('cles-coupees@example.com')
    for (const [method, url] of [
      ['GET', '/api/api-keys'],
      ['POST', '/api/api-keys'],
      ['DELETE', '/api/api-keys/00000000-0000-4000-8000-000000000000'],
    ] as const) {
      const res = await off.app.inject({
        method,
        url,
        headers: { cookie: host.cookie, 'x-tenant-id': host.tenantId, ...(method === 'POST' ? json : {}) },
        ...(method === 'POST' ? { payload: { name: 'A', scopes: ['quizzes:read'] } } : {}),
      })
      expect(res.statusCode, `${method} ${url}`).toBe(404)
    }
    const features = await off.app.inject({ method: 'GET', url: '/api/auth-features' })
    expect(features.json()).toMatchObject({ apiKeysEnabled: false })
    await off.app.close()

    const on = await t.app.inject({ method: 'GET', url: '/api/auth-features' })
    expect(on.json()).toMatchObject({ apiKeysEnabled: true })
  })
})
