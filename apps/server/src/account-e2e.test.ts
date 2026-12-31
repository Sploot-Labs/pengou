import { existsSync, mkdtempSync, rmSync } from 'node:fs'
import { mkdir, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { and, eq } from 'drizzle-orm'
import { ensureMembership, runMigrations, schema, startTestDb } from '@splootlabs/db'
import { MemoryMailer } from '@splootlabs/mail'
import { removeTenantMedia } from './tenant-media.js'
import { buildTestApp, TEST_PASSWORD, type TestApp } from './testing/test-app.js'

// Suppression du compte par HTTP : mot de passe, limite d'essais, blocages, images, dernier e-mail.
// Les règles de chaque espace sont testées dans packages/db/src/repos/account.test.ts.

/** Erreurs provoquées, avec un message truffé de données qui ne doivent atteindre ni journal ni réponse. */
const failure = vi.hoisted(() => ({ media: false, deletion: false }))
vi.mock('./tenant-media.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./tenant-media.js')>()
  return {
    ...actual,
    removeTenantMedia: async (...args: Parameters<typeof actual.removeTenantMedia>) => {
      if (failure.media) throw Object.assign(new Error('EBUSY fuite@example.org'), { code: 'EBUSY' })
      return actual.removeTenantMedia(...args)
    },
  }
})
vi.mock('@splootlabs/db', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@splootlabs/db')>()
  return {
    ...actual,
    deleteAccount: async (...args: Parameters<typeof actual.deleteAccount>) => {
      if (failure.deletion) {
        // Forme d'une clé étrangère oubliée : Drizzle enveloppe l'erreur du pilote, seule à porter le code.
        const cause = Object.assign(new Error('violates foreign key: fuite@example.org'), {
          code: '23503',
          constraint_name: 'quiz_owner_id_user_id_fk',
          detail: 'Key (email)=(fuite@example.org) is still referenced',
        })
        throw new Error('Failed query: delete params: fuite@example.org', { cause })
      }
      return actual.deleteAccount(...args)
    },
  }
})

type Host = Awaited<ReturnType<TestApp['signUp']>>

const json = { 'content-type': 'application/json' }
const LEGAL_ENV = {
  LEGAL_TERMS_URL: 'https://pengou.fr/cgu/',
  LEGAL_PRIVACY_URL: 'https://pengou.fr/politique-de-confidentialite/',
  LEGAL_TERMS_VERSION: '2026-10-31',
}

let ctx: Awaited<ReturnType<typeof startTestDb>>
let t: TestApp
let mailer: MemoryMailer
let mediaDir: string
let logs: string[] = []
let seq = 0

beforeAll(async () => {
  ctx = await startTestDb()
  await runMigrations(ctx.db)
  mediaDir = mkdtempSync(join(tmpdir(), 'account-media-'))
  mailer = new MemoryMailer()
  t = await buildTestApp(ctx, {
    env: { MEDIA_DIR: mediaDir },
    mailer,
    logStream: { write: (line) => void logs.push(line) },
  })
}, 120_000)

afterAll(async () => {
  await t?.app.close()
  await ctx?.stop()
  if (mediaDir) rmSync(mediaDir, { recursive: true, force: true })
})

const host = () => t.signUp(`compte-${++seq}@example.org`)

const remove = (
  cookie: string,
  confirmedWipes: string[],
  payload: object = { password: TEST_PASSWORD, confirmedWipes },
  app: TestApp = t,
) => app.app.inject({ method: 'POST', url: '/api/account/delete', headers: { cookie, ...json }, payload })

const readPlan = (cookie: string, app: TestApp = t) =>
  app.app.inject({ method: 'GET', url: '/api/account/deletion', headers: { cookie } })

async function exists(userId: string): Promise<boolean> {
  return (await ctx.db.select().from(schema.user).where(eq(schema.user.id, userId))).length === 1
}

async function putImage(tenantId: string): Promise<string> {
  const dir = join(mediaDir, tenantId)
  await mkdir(dir)
  await writeFile(join(dir, 'x.png'), 'x')
  return dir
}

async function quizIn(tenantId: string, ownerId: string): Promise<string> {
  const [row] = await ctx.db.insert(schema.quiz).values({ tenantId, ownerId, title: 'Quiz en cours' }).returning()
  return row.id
}

describe('suppression du compte', () => {
  it("supprime le compte, son espace et son dossier d'images, puis ferme la session", async () => {
    const u = await host()
    const dir = await putImage(u.tenantId)
    logs = []
    const res = await remove(u.cookie, [u.tenantId])
    expect(res.statusCode).toBe(204)
    expect(res.body).toBe('')
    expect(existsSync(dir)).toBe(false)
    expect(await exists(u.userId)).toBe(false)
    expect((await t.app.inject({ url: '/api/me', headers: { cookie: u.cookie } })).statusCode).toBe(401)

    const line = logs.map((l) => JSON.parse(l)).find((l) => l.event === 'account.deleted')
    expect(line).toMatchObject({ wipedSpaces: 1 })
    expect(JSON.stringify(line)).not.toContain(u.userId)
    expect(logs.join('')).not.toContain(`compte-${seq}@`)
    expect(logs.join('')).not.toContain(TEST_PASSWORD)
  })

  it('récapitulatif : ce que la suppression ferait, et si le compte a un mot de passe', async () => {
    const u = await host()
    const res = await readPlan(u.cookie)
    expect(res.statusCode).toBe(200)
    expect(res.json()).toEqual({
      spaces: [
        {
          tenantId: u.tenantId,
          name: expect.any(String),
          outcome: 'delete',
          quizCount: 0,
          sessionCount: 0,
          candidates: [],
        },
      ],
      liveSessions: [],
      signupClosed: false,
      leftContent: { kept: { quizzes: 0, sessions: 0 }, deleted: { quizzes: 0, sessions: 0 } },
      hasPassword: true,
      singleSpace: false,
    })
  })

  it('récapitulatif : compte le contenu laissé dans un espace quitté, sans le nommer', async () => {
    const u = await host()
    const team = await host()
    await quizIn(team.tenantId, u.userId)
    const res = await readPlan(u.cookie)
    expect(res.json().leftContent).toEqual({ kept: { quizzes: 1, sessions: 0 }, deleted: { quizzes: 0, sessions: 0 } })
    expect(res.body).not.toContain(team.tenantId)
  })

  it("mot de passe faux : 403, rien n'est supprimé ; sixième essai : 429", async () => {
    const u = await host()
    const other = await host()
    for (let i = 0; i < 5; i++) {
      const res = await remove(u.cookie, [], { password: 'pas-le-bon-du-tout', confirmedWipes: [u.tenantId] })
      expect(res.statusCode).toBe(403)
      expect(res.json()).toEqual({ error: 'Mot de passe incorrect.', code: 'WRONG_PASSWORD' })
    }
    const sixth = await remove(u.cookie, [u.tenantId])
    expect(sixth.statusCode).toBe(429)
    expect(sixth.json().code).toBe('RATE_LIMITED')
    expect(Number(sixth.headers['retry-after'])).toBeGreaterThan(0)
    expect(Number(sixth.headers['retry-after'])).toBeLessThanOrEqual(600)
    expect(await exists(u.userId)).toBe(true)
    // Le compteur est celui du compte, pas de l'adresse IP.
    expect((await remove(other.cookie, [other.tenantId])).statusCode).toBe(204)
  })

  it('compte sans mot de passe : 400 PASSWORD_NOT_SET, et hasPassword false au récapitulatif', async () => {
    const u = await host()
    await ctx.db.delete(schema.account).where(eq(schema.account.userId, u.userId))
    expect((await readPlan(u.cookie)).json().hasPassword).toBe(false)
    const res = await remove(u.cookie, [u.tenantId])
    expect(res.statusCode).toBe(400)
    expect(res.json().code).toBe('PASSWORD_NOT_SET')
    expect(await exists(u.userId)).toBe(true)
  })

  it('partie en salon : 409 avec blockers [live-session]', async () => {
    const u = await host()
    const quizId = await quizIn(u.tenantId, u.userId)
    const [game] = await ctx.db
      .insert(schema.gameSession)
      .values({ tenantId: u.tenantId, quizId, hostId: u.userId, pin: '482913', status: 'lobby' })
      .returning()
    expect((await readPlan(u.cookie)).json().liveSessions).toEqual([
      { id: game.id, quizTitle: 'Quiz en cours', reachable: true },
    ])
    const res = await remove(u.cookie, [u.tenantId])
    expect(res.statusCode).toBe(409)
    expect(res.json()).toEqual({
      error: expect.any(String),
      code: 'ACCOUNT_DELETION_BLOCKED',
      blockers: ['live-session'],
    })
    expect(await exists(u.userId)).toBe(true)
  })

  it("espace partagé : le dossier d'images reste, et l'espace passe au membre désigné", async () => {
    const u = await host()
    const colleague = await host()
    await ensureMembership(ctx.db, colleague.userId, u.tenantId, 'member')
    const dir = await putImage(u.tenantId)

    const undecided = await remove(u.cookie, [])
    expect(undecided.statusCode).toBe(409)
    expect(undecided.json().blockers).toEqual(['successor-required'])

    const res = await remove(u.cookie, [], {
      password: TEST_PASSWORD,
      confirmedWipes: [],
      successors: { [u.tenantId]: colleague.userId },
    })
    expect(res.statusCode).toBe(204)
    expect(existsSync(join(dir, 'x.png'))).toBe(true)
    const [membership] = await ctx.db
      .select({ role: schema.membership.role })
      .from(schema.membership)
      .where(and(eq(schema.membership.tenantId, u.tenantId), eq(schema.membership.userId, colleague.userId)))
    expect(membership.role).toBe('owner')
  })

  it('deux suppressions simultanées : une seule aboutit', async () => {
    const u = await host()
    const codes = (await Promise.all([remove(u.cookie, [u.tenantId]), remove(u.cookie, [u.tenantId])]))
      .map((r) => r.statusCode)
      .sort()
    expect(codes[0]).toBe(204)
    expect([401, 409]).toContain(codes[1])
  })

  it('compte disparu entre la session et le mot de passe : 409 sans blocage, jamais PASSWORD_NOT_SET', async () => {
    const u = await host()
    // La session est lue, puis le compte est supprimé par l'autre onglet avant la suite.
    const getSession = t.auth.api.getSession
    const spy = vi.spyOn(t.auth.api, 'getSession').mockImplementationOnce((async (input: never) => {
      const session = await getSession(input)
      await ctx.db.delete(schema.user).where(eq(schema.user.id, u.userId))
      return session
    }) as never)
    const res = await remove(u.cookie, [u.tenantId])
    spy.mockRestore()
    expect(res.statusCode).toBe(409)
    expect(res.json()).toEqual({ error: expect.any(String), code: 'ACCOUNT_DELETION_BLOCKED', blockers: [] })
  })

  it("espace effacé mais non annoncé : 409 avec blockers [plan-changed], rien n'est supprimé", async () => {
    const u = await host()
    const colleague = await host()
    await ensureMembership(ctx.db, colleague.userId, u.tenantId, 'member')
    const dir = await putImage(u.tenantId)
    expect((await readPlan(u.cookie)).json().spaces[0].outcome).toBe('choose')
    // Le collègue part entre l'affichage et la confirmation.
    await ctx.db
      .delete(schema.membership)
      .where(and(eq(schema.membership.tenantId, u.tenantId), eq(schema.membership.userId, colleague.userId)))
    const res = await remove(u.cookie, [], {
      password: TEST_PASSWORD,
      confirmedWipes: [],
      successors: { [u.tenantId]: colleague.userId },
    })
    expect(res.statusCode).toBe(409)
    expect(res.json().blockers).toEqual(['plan-changed'])
    expect(await exists(u.userId)).toBe(true)
    expect(existsSync(join(dir, 'x.png'))).toBe(true)
  })

  it('mot de passe ou confirmedWipes absent, successors mal formé : 400', async () => {
    const u = await host()
    const ok = { password: TEST_PASSWORD, confirmedWipes: [u.tenantId] }
    const bodies: unknown[] = [
      null,
      [],
      {},
      { confirmedWipes: [u.tenantId] },
      { ...ok, password: '' },
      { ...ok, password: 12 },
      { ...ok, password: 'x'.repeat(5000) },
      { password: TEST_PASSWORD },
      { ...ok, confirmedWipes: u.tenantId },
      { ...ok, confirmedWipes: { 0: u.tenantId } },
      { ...ok, confirmedWipes: [u.tenantId, 3] },
      { ...ok, confirmedWipes: Array.from({ length: 1001 }, () => u.tenantId) },
      { ...ok, confirmedWipes: ['x'.repeat(500)] },
      { ...ok, successors: null },
      { ...ok, successors: [] },
      { ...ok, successors: 'x' },
      { ...ok, successors: { [u.tenantId]: 3 } },
      { ...ok, successors: { [u.tenantId]: 'x'.repeat(500) } },
      { ...ok, successors: Object.fromEntries(Array.from({ length: 1001 }, (_, i) => [`e${i}`, 'x'])) },
    ]
    for (const body of bodies) {
      const res = await t.app.inject({
        method: 'POST',
        url: '/api/account/delete',
        headers: { cookie: u.cookie, ...json },
        payload: JSON.stringify(body),
      })
      expect(res.statusCode, JSON.stringify(body)?.slice(0, 80)).toBe(400)
    }
    const poisoned = await t.app.inject({
      method: 'POST',
      url: '/api/account/delete',
      headers: { cookie: u.cookie, ...json },
      payload: `{"password":"${TEST_PASSWORD}","confirmedWipes":["${u.tenantId}"],"successors":{"__proto__":{"a":"b"}}}`,
    })
    expect(poisoned.statusCode).toBe(400)
    expect(await exists(u.userId)).toBe(true)
    // Un corps refusé ne consomme aucun essai.
    expect((await remove(u.cookie, [u.tenantId])).statusCode).toBe(204)
  })
})

describe('accès aux routes de compte', () => {
  it('sans session : 401', async () => {
    expect((await readPlan('')).statusCode).toBe(401)
    expect((await remove('', [])).statusCode).toBe(401)
  })

  it('CGU en attente : routes de compte ouvertes, /api/quizzes toujours 403', async () => {
    const legal = await buildTestApp(ctx, { env: { MEDIA_DIR: mediaDir, ...LEGAL_ENV } })
    try {
      // Inscrit avant l'activation des CGU : aucune version acceptée.
      const u = await host()
      const quizzes = await legal.app.inject({
        url: '/api/quizzes',
        headers: { cookie: u.cookie, 'x-tenant-id': u.tenantId },
      })
      expect(quizzes.statusCode).toBe(403)
      expect(quizzes.json().code).toBe('TERMS_ACCEPTANCE_REQUIRED')
      expect((await readPlan(u.cookie, legal)).statusCode).toBe(200)

      const guest = await guestCookie()
      expect((await readPlan(guest, legal)).json().code).toBe('GUEST_NOT_ALLOWED')
      const { secret } = await newKey(u)
      const byKey = await legal.app.inject({
        url: '/api/account/deletion',
        headers: { authorization: `Bearer ${secret}` },
      })
      expect(byKey.statusCode).toBe(403)

      expect((await remove(u.cookie, [u.tenantId], undefined, legal)).statusCode).toBe(204)
    } finally {
      await legal.app.close()
    }
  })

  it('clé API : 403 INSUFFICIENT_SCOPE ; invité : 403 GUEST_NOT_ALLOWED', async () => {
    const u = await host()
    const { secret } = await newKey(u)
    const guest = await guestCookie()
    for (const [method, url] of [
      ['GET', '/api/account/deletion'],
      ['POST', '/api/account/delete'],
    ] as const) {
      const payload = method === 'POST' ? { password: TEST_PASSWORD, confirmedWipes: [u.tenantId] } : undefined
      // Le cookie valide joint à la clé ne sert pas de repli.
      const byKey = await t.app.inject({
        method,
        url,
        headers: { authorization: `Bearer ${secret}`, cookie: u.cookie },
        payload,
      })
      expect(byKey.statusCode).toBe(403)
      expect(byKey.json().code).toBe('INSUFFICIENT_SCOPE')
      const byGuest = await t.app.inject({ method, url, headers: { cookie: guest }, payload })
      expect(byGuest.statusCode).toBe(403)
      expect(byGuest.json().code).toBe('GUEST_NOT_ALLOWED')
    }
    expect(await exists(u.userId)).toBe(true)
  })

  async function guestCookie(): Promise<string> {
    const guest = await t.auth.api.signInAnonymous({ headers: new Headers(), returnHeaders: true })
    return guest.headers
      .getSetCookie()
      .map((c) => c.split(';')[0])
      .join('; ')
  }

  const newKey = (u: Host) =>
    t.apiKeys.create({
      userId: u.userId,
      tenantId: u.tenantId,
      name: 'Essai',
      scopes: ['workspace:manage'],
      durationDays: 90,
    })
})

describe('après la suppression', () => {
  it("envoie un dernier e-mail, et répond 204 même si l'envoi échoue", async () => {
    const u = await host()
    const email = `compte-${seq}@example.org`
    await ctx.db.update(schema.user).set({ lang: 'es' }).where(eq(schema.user.id, u.userId))
    mailer.sent = []
    expect((await remove(u.cookie, [u.tenantId])).statusCode).toBe(204)
    await vi.waitFor(() => expect(mailer.sent).toHaveLength(1))
    expect(mailer.sent[0]).toMatchObject({
      to: email,
      kind: 'account-deleted',
      subject: 'Tu cuenta de Pengou se ha eliminado',
    })

    const v = await host()
    const failing = `compte-${seq}@example.org`
    logs = []
    mailer.sent = []
    mailer.failNext(new Error(`refus de ${failing}`))
    expect((await remove(v.cookie, [v.tenantId])).statusCode).toBe(204)
    await vi.waitFor(() => expect(logs.join('')).toContain('"kind":"account-deleted"'))
    expect(mailer.sent).toEqual([])
    expect(await exists(v.userId)).toBe(false)
    expect(logs.join('')).not.toContain(failing)
  })

  it("un refus n'envoie aucun e-mail", async () => {
    const u = await host()
    mailer.sent = []
    expect((await remove(u.cookie, [])).statusCode).toBe(409)
    expect(mailer.sent).toEqual([])
  })

  it("dossier d'images impossible à effacer : 204, journal avec tenantId et sans adresse", async () => {
    const u = await host()
    logs = []
    failure.media = true
    try {
      expect((await remove(u.cookie, [u.tenantId])).statusCode).toBe(204)
    } finally {
      failure.media = false
    }
    const line = logs.map((l) => JSON.parse(l)).find((l) => l.event === 'account.media-cleanup-failed')
    expect(line).toMatchObject({ level: 50, tenantId: u.tenantId, err: 'EBUSY' })
    expect(logs.join('')).not.toContain('@example.org')
    expect(await exists(u.userId)).toBe(false)
  })

  it('panne pendant la suppression : 500 générique, code et contrainte au journal sans adresse, aucun e-mail', async () => {
    const u = await host()
    const dir = await putImage(u.tenantId)
    logs = []
    mailer.sent = []
    failure.deletion = true
    try {
      const res = await remove(u.cookie, [u.tenantId])
      expect(res.statusCode).toBe(500)
      expect(res.json()).toEqual({ error: 'Une erreur interne est survenue.' })
    } finally {
      failure.deletion = false
    }
    const line = logs.map((l) => JSON.parse(l)).find((l) => l.event === 'account.deletion-failed')
    expect(line).toMatchObject({ level: 50, code: '23503', constraint: 'quiz_owner_id_user_id_fk' })
    expect(logs.join('')).not.toContain('Failed query')
    expect(logs.join('')).not.toContain('@example.org')
    expect(mailer.sent).toEqual([])
    expect(existsSync(dir)).toBe(true)
  })
})

describe('mode single', () => {
  it("vide l'espace et son dossier d'images ; inscriptions fermées : 409 [signup-closed]", async () => {
    const env = { TENANCY_MODE: 'single', MEDIA_DIR: mediaDir }
    const open = await buildTestApp(ctx, { env })
    const closed = await buildTestApp(ctx, { env: { ...env, DISABLE_SIGNUP: 'true' } })
    try {
      const u = await open.signUp('unique@example.org')
      const dir = await putImage(u.tenantId)
      expect((await readPlan(u.cookie, closed)).json().signupClosed).toBe(true)
      const refused = await remove(u.cookie, [u.tenantId], undefined, closed)
      expect(refused.statusCode).toBe(409)
      expect(refused.json().blockers).toEqual(['signup-closed'])

      expect((await readPlan(u.cookie, open)).json()).toMatchObject({
        signupClosed: false,
        singleSpace: true,
        spaces: [{ outcome: 'empty' }],
      })
      expect((await remove(u.cookie, [u.tenantId], undefined, open)).statusCode).toBe(204)
      expect(existsSync(dir)).toBe(false)
      expect(await ctx.db.select().from(schema.tenant).where(eq(schema.tenant.id, u.tenantId))).toHaveLength(1)
    } finally {
      await open.app.close()
      await closed.app.close()
    }
  })
})

describe('removeTenantMedia', () => {
  it('refuse un identifiant qui ne serait pas un UUID, accepte un dossier absent', async () => {
    for (const id of ['', '.', '..', `../${randomUUID()}`, `${randomUUID()}/..`]) {
      await expect(removeTenantMedia(mediaDir, id)).rejects.toThrow()
    }
    expect(existsSync(mediaDir)).toBe(true)
    await expect(removeTenantMedia(mediaDir, randomUUID())).resolves.toBeUndefined()
  })
})
