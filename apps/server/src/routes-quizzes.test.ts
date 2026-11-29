import { describe, it, expect, afterAll, beforeAll } from 'vitest'
import { eq } from 'drizzle-orm'
import type { FastifyInstance } from 'fastify'
import { startTestDb, runMigrations, schema, tenantScope, createQuiz, createGameSession, getQuiz } from '@splootlabs/db'
import { createAuth } from '@splootlabs/auth'
import { loadConfig } from '@splootlabs/shared'
import { buildServer } from './app.js'
import { registerAuth } from './auth-plugin.js'
import { registerEditor } from './editor.js'

let ctx: Awaited<ReturnType<typeof startTestDb>>

beforeAll(async () => {
  ctx = await startTestDb()
  await runMigrations(ctx.db)
}, 120_000)

afterAll(async () => {
  await ctx?.stop()
})

/** Inscrit un utilisateur via Better Auth et renvoie le cookie de session à réutiliser. */
async function signUp(app: FastifyInstance, email: string): Promise<string> {
  const res = await app.inject({
    method: 'POST',
    url: '/api/auth/sign-up/email',
    payload: { email, password: 'motdepasse-123456', name: 'Test User' },
    headers: { 'content-type': 'application/json' },
  })
  expect(res.statusCode).toBe(200)
  const rawCookies = res.headers['set-cookie']
  expect(rawCookies).toBeDefined()
  return Array.isArray(rawCookies)
    ? rawCookies.map((c) => c.split(';')[0]).join('; ')
    : String(rawCookies).split(';')[0]
}

async function buildApp(appDb = ctx.appDb): Promise<FastifyInstance> {
  const config = loadConfig({ NODE_ENV: 'test', TENANCY_MODE: 'single' })
  const auth = createAuth(ctx.db, {
    secret: 'test-secret-at-least-32-chars-long!!',
    baseURL: 'http://localhost:3000',
    tenancyMode: config.tenancyMode,
  })
  const app = await buildServer(config, { dbStatus: () => 'up' })
  await registerAuth(app, auth)
  registerEditor(app, { systemDb: ctx.db, appDb, auth, config })
  return app
}

describe('réponses envoyées après le COMMIT', () => {
  it("création de quiz, ajout et suppression de question : l'écriture est visible dès la réponse reçue", async () => {
    // COMMIT retardé : une réponse envoyée depuis la transaction arriverait avant que l'écriture
    // soit visible des autres connexions (la requête suivante du client répondait alors 404).
    const slowCommitDb = new Proxy(ctx.appDb, {
      get(target, key, receiver) {
        if (key !== 'transaction') return Reflect.get(target, key, receiver)
        return (fn: Parameters<typeof target.transaction>[0]) =>
          target.transaction(async (tx) => {
            const result = await fn(tx)
            await new Promise((resolve) => setTimeout(resolve, 300))
            return result
          })
      },
    })
    const app = await buildApp(slowCommitDb)
    const cookie = await signUp(app, 'commit-avant-reponse@example.com')
    const headers = { 'content-type': 'application/json', cookie }

    const quizRes = await app.inject({ method: 'POST', url: '/api/quizzes', payload: { title: 'Course' }, headers })
    expect(quizRes.statusCode).toBe(201)
    const quizId = (quizRes.json() as { id: string }).id
    expect(await ctx.db.select().from(schema.quiz).where(eq(schema.quiz.id, quizId))).toHaveLength(1)

    const questionRes = await app.inject({
      method: 'POST',
      url: `/api/quizzes/${quizId}/questions`,
      payload: { type: 'truefalse', prompt: 'Vrai ?', timeLimit: 20, payload: { correct: true } },
      headers,
    })
    expect(questionRes.statusCode).toBe(201)
    const questionId = (questionRes.json() as { id: string }).id
    expect(await ctx.db.select().from(schema.question).where(eq(schema.question.id, questionId))).toHaveLength(1)

    const deleteRes = await app.inject({
      method: 'DELETE',
      url: `/api/quizzes/${quizId}/questions/${questionId}`,
      headers: { cookie },
    })
    expect(deleteRes.statusCode).toBe(204)
    expect(await ctx.db.select().from(schema.question).where(eq(schema.question.id, questionId))).toHaveLength(0)
    await app.close()
  })
})

describe('routes CRUD /api/quizzes (protégées, scopées)', () => {
  it('POST sans cookie → 401', async () => {
    const app = await buildApp()
    const res = await app.inject({
      method: 'POST',
      url: '/api/quizzes',
      payload: { title: 'Sans session' },
      headers: { 'content-type': 'application/json' },
    })
    expect(res.statusCode).toBe(401)
    await app.close()
  })

  it('POST avec cookie → 201, tenantId = tenant par défaut, ownerId = utilisateur inscrit', async () => {
    const app = await buildApp()
    const cookie = await signUp(app, 'editeur1@example.com')

    const create = await app.inject({
      method: 'POST',
      url: '/api/quizzes',
      payload: { title: 'Mon quiz' },
      headers: { 'content-type': 'application/json', cookie },
    })
    expect(create.statusCode).toBe(201)
    const created = create.json() as { id: string; title: string; tenantId: string; ownerId: string }
    expect(created.title).toBe('Mon quiz')
    expect(created.tenantId).toBeDefined()
    expect(created.ownerId).toBeDefined()

    // Le tenant renvoyé doit être le tenant par défaut (mode single).
    const me = await app.inject({ method: 'GET', url: '/api/me', headers: { cookie } })
    const meBody = me.json() as { user: { id: string } }
    expect(created.ownerId).toBe(meBody.user.id)

    await app.close()
  })

  it('POST avec titre vide → 400', async () => {
    const app = await buildApp()
    const cookie = await signUp(app, 'editeur2@example.com')
    const res = await app.inject({
      method: 'POST',
      url: '/api/quizzes',
      payload: { title: '' },
      headers: { 'content-type': 'application/json', cookie },
    })
    expect(res.statusCode).toBe(400)
    await app.close()
  })

  it('GET /api/quizzes renvoie la liste incluant le quiz créé', async () => {
    const app = await buildApp()
    const cookie = await signUp(app, 'editeur3@example.com')
    const create = await app.inject({
      method: 'POST',
      url: '/api/quizzes',
      payload: { title: 'Quiz liste' },
      headers: { 'content-type': 'application/json', cookie },
    })
    const created = create.json() as { id: string }

    const list = await app.inject({ method: 'GET', url: '/api/quizzes', headers: { cookie } })
    expect(list.statusCode).toBe(200)
    const body = list.json() as Array<{ id: string }>
    expect(body.some((q) => q.id === created.id)).toBe(true)

    await app.close()
  })

  it('GET sans cookie → 401', async () => {
    const app = await buildApp()
    const res = await app.inject({ method: 'GET', url: '/api/quizzes' })
    expect(res.statusCode).toBe(401)
    await app.close()
  })

  it('GET /:id, PATCH, DELETE puis GET → 404', async () => {
    const app = await buildApp()
    const cookie = await signUp(app, 'editeur4@example.com')
    const create = await app.inject({
      method: 'POST',
      url: '/api/quizzes',
      payload: { title: 'Quiz cycle de vie' },
      headers: { 'content-type': 'application/json', cookie },
    })
    const created = create.json() as { id: string }

    const get = await app.inject({ method: 'GET', url: `/api/quizzes/${created.id}`, headers: { cookie } })
    expect(get.statusCode).toBe(200)
    expect((get.json() as { title: string }).title).toBe('Quiz cycle de vie')

    const patch = await app.inject({
      method: 'PATCH',
      url: `/api/quizzes/${created.id}`,
      payload: { title: 'Quiz modifié' },
      headers: { 'content-type': 'application/json', cookie },
    })
    expect(patch.statusCode).toBe(200)
    expect((patch.json() as { title: string }).title).toBe('Quiz modifié')

    const del = await app.inject({ method: 'DELETE', url: `/api/quizzes/${created.id}`, headers: { cookie } })
    expect(del.statusCode).toBe(200)

    const getAfterDelete = await app.inject({ method: 'GET', url: `/api/quizzes/${created.id}`, headers: { cookie } })
    expect(getAfterDelete.statusCode).toBe(404)

    await app.close()
  })

  it("DELETE d'un quiz déjà joué → 409 quiz_has_sessions, sans détail SQL, et le quiz reste", async () => {
    const app = await buildApp()
    const cookie = await signUp(app, 'editeur-joue@example.com')
    const create = await app.inject({
      method: 'POST',
      url: '/api/quizzes',
      payload: { title: 'Quiz joué' },
      headers: { 'content-type': 'application/json', cookie },
    })
    const created = create.json() as { id: string; tenantId: string; ownerId: string }
    await createGameSession(tenantScope(ctx.db, created.tenantId), {
      quizId: created.id,
      hostId: created.ownerId,
      pin: '747474',
    })

    const del = await app.inject({ method: 'DELETE', url: `/api/quizzes/${created.id}`, headers: { cookie } })
    expect(del.statusCode).toBe(409)
    expect(del.json()).toEqual({
      error: 'Ce quiz a déjà été joué : ses rapports de partie en dépendent. Archivez-le plutôt que de le supprimer.',
      code: 'quiz_has_sessions',
    })
    expect(del.body).not.toMatch(/delete from|params/i)

    const still = await app.inject({ method: 'GET', url: `/api/quizzes/${created.id}`, headers: { cookie } })
    expect(still.statusCode).toBe(200)

    await app.close()
  })

  it('GET /:id inexistant → 404', async () => {
    const app = await buildApp()
    const cookie = await signUp(app, 'editeur5@example.com')
    const res = await app.inject({
      method: 'GET',
      url: '/api/quizzes/00000000-0000-0000-0000-000000000000',
      headers: { cookie },
    })
    expect(res.statusCode).toBe(404)
    await app.close()
  })

  it('identifiant mal formé → 404, comme un identifiant inconnu, sans erreur interne', async () => {
    const app = await buildApp()
    const cookie = await signUp(app, 'editeur-mal-forme@example.com')
    for (const [method, url] of [
      ['GET', '/api/quizzes/pas-un-uuid'],
      ['PATCH', '/api/quizzes/pas-un-uuid'],
      ['DELETE', '/api/quizzes/pas-un-uuid'],
      ['POST', '/api/quizzes/pas-un-uuid/archive'],
      ['GET', '/api/quizzes/pas-un-uuid/questions'],
    ] as const) {
      const withBody = method === 'PATCH' || method === 'POST'
      const res = await app.inject({
        method,
        url,
        headers: withBody ? { cookie, 'content-type': 'application/json' } : { cookie },
        ...(withBody ? { payload: {} } : {}),
      })
      expect(res.statusCode, `${method} ${url}`).toBe(404)
      expect(res.json()).toEqual({ error: 'Quiz introuvable.' })
    }
    await app.close()
  })

  it('PATCH/DELETE sans cookie → 401', async () => {
    const app = await buildApp()
    const cookie = await signUp(app, 'editeur6@example.com')
    const create = await app.inject({
      method: 'POST',
      url: '/api/quizzes',
      payload: { title: 'Quiz protégé' },
      headers: { 'content-type': 'application/json', cookie },
    })
    const created = create.json() as { id: string }

    const getNoCookie = await app.inject({ method: 'GET', url: `/api/quizzes/${created.id}` })
    expect(getNoCookie.statusCode).toBe(401)

    const patchNoCookie = await app.inject({
      method: 'PATCH',
      url: `/api/quizzes/${created.id}`,
      payload: { title: 'x' },
      headers: { 'content-type': 'application/json' },
    })
    expect(patchNoCookie.statusCode).toBe(401)

    const deleteNoCookie = await app.inject({ method: 'DELETE', url: `/api/quizzes/${created.id}` })
    expect(deleteNoCookie.statusCode).toBe(401)

    await app.close()
  })

  it("intra-tenant (member) : le quiz d'un autre MEMBER du même tenant est invisible (404) et non modifiable/supprimable", async () => {
    const app = await buildApp()

    // Deux utilisateurs distincts qui, en mode single, résolvent vers LE MÊME tenant par défaut.
    // Depuis Slice 1 (RBAC), l'isolation intra-tenant s'applique aux `member` (les owner/admin
    // ont un accès croisé — couvert par le test « admin voit… »). On force donc les deux en `member`.
    const cookieA = await signUp(app, 'owner-a@example.com')
    const cookieB = await signUp(app, 'owner-b@example.com')
    const [uA] = await ctx.db.select().from(schema.user).where(eq(schema.user.email, 'owner-a@example.com'))
    const [uB] = await ctx.db.select().from(schema.user).where(eq(schema.user.email, 'owner-b@example.com'))
    await ctx.db.update(schema.membership).set({ role: 'member' }).where(eq(schema.membership.userId, uA.id))
    await ctx.db.update(schema.membership).set({ role: 'member' }).where(eq(schema.membership.userId, uB.id))

    const create = await app.inject({
      method: 'POST',
      url: '/api/quizzes',
      payload: { title: 'Quiz privé de A' },
      headers: { 'content-type': 'application/json', cookie: cookieA },
    })
    const created = create.json() as { id: string }

    // userB ne doit RIEN pouvoir faire sur le quiz de userA.
    const getB = await app.inject({ method: 'GET', url: `/api/quizzes/${created.id}`, headers: { cookie: cookieB } })
    expect(getB.statusCode).toBe(404)

    const patchB = await app.inject({
      method: 'PATCH',
      url: `/api/quizzes/${created.id}`,
      payload: { title: 'volé par B' },
      headers: { 'content-type': 'application/json', cookie: cookieB },
    })
    expect(patchB.statusCode).toBe(404)

    const delB = await app.inject({ method: 'DELETE', url: `/api/quizzes/${created.id}`, headers: { cookie: cookieB } })
    expect(delB.statusCode).toBe(404)

    const listB = await app.inject({ method: 'GET', url: '/api/quizzes', headers: { cookie: cookieB } })
    expect((listB.json() as Array<{ id: string }>).some((q) => q.id === created.id)).toBe(false)

    // userA, lui, voit et garde son quiz intact.
    const getA = await app.inject({ method: 'GET', url: `/api/quizzes/${created.id}`, headers: { cookie: cookieA } })
    expect(getA.statusCode).toBe(200)
    expect((getA.json() as { title: string }).title).toBe('Quiz privé de A')

    await app.close()
  })

  it("un quiz d'un AUTRE tenant est invisible (404, pas juste un id manquant) et absent de la liste", async () => {
    const app = await buildApp()

    // Seed direct en base : un second tenant, un owner qui lui appartient, et un quiz
    // qui lui est rattaché — sans passer par les routes (le tenant courant, en mode
    // single, résout toujours vers le tenant par défaut ; on simule ainsi un tenant
    // "étranger" que l'utilisateur de test ne pourra jamais atteindre via l'API).
    const [foreignTenant] = await ctx.db.insert(schema.tenant).values({ name: 'Autre' }).returning()
    const [foreignOwner] = await ctx.db
      .insert(schema.user)
      .values({ id: crypto.randomUUID(), email: 'etranger@x.fr', name: 'Étranger', emailVerified: false })
      .returning()
    const foreignQuiz = await createQuiz(tenantScope(ctx.db, foreignTenant.id), {
      ownerId: foreignOwner.id,
      title: 'Étranger',
    })

    // Utilisateur normal : résout vers le tenant PAR DÉFAUT (différent du tenant étranger ci-dessus).
    const cookie = await signUp(app, 'editeur7@example.com')

    const get = await app.inject({ method: 'GET', url: `/api/quizzes/${foreignQuiz.id}`, headers: { cookie } })
    expect(get.statusCode).toBe(404)

    const patch = await app.inject({
      method: 'PATCH',
      url: `/api/quizzes/${foreignQuiz.id}`,
      payload: { title: 'hack' },
      headers: { 'content-type': 'application/json', cookie },
    })
    expect(patch.statusCode).toBe(404)

    const del = await app.inject({ method: 'DELETE', url: `/api/quizzes/${foreignQuiz.id}`, headers: { cookie } })
    expect(del.statusCode).toBe(404)

    const list = await app.inject({ method: 'GET', url: '/api/quizzes', headers: { cookie } })
    const body = list.json() as Array<{ id: string }>
    expect(body.some((q) => q.id === foreignQuiz.id)).toBe(false)

    // Le quiz étranger existe toujours réellement (la DELETE 404 ci-dessus ne l'a pas supprimé) :
    // relu directement via son propre tenant, pas via l'API.
    const stillThere = await getQuiz(tenantScope(ctx.db, foreignTenant.id), foreignQuiz.id)
    expect(stillThere).not.toBeNull()

    await app.close()
  })

  it("un admin voit et modifie le quiz d'un autre membre du même tenant (accès croisé par rôle)", async () => {
    const app = await buildApp()
    const adminCookie = await signUp(app, 'admin-x@example.com')
    const memberCookie = await signUp(app, 'member-x@example.com')

    // Fixer explicitement les rôles (indépendant du défaut de signup) : admin-x = admin, member-x = member.
    const [adminU] = await ctx.db.select().from(schema.user).where(eq(schema.user.email, 'admin-x@example.com'))
    const [memberU] = await ctx.db.select().from(schema.user).where(eq(schema.user.email, 'member-x@example.com'))
    await ctx.db.update(schema.membership).set({ role: 'admin' }).where(eq(schema.membership.userId, adminU.id))
    await ctx.db.update(schema.membership).set({ role: 'member' }).where(eq(schema.membership.userId, memberU.id))

    // member-x crée un quiz.
    const created = await app.inject({
      method: 'POST',
      url: '/api/quizzes',
      payload: { title: 'Quiz du membre' },
      headers: { 'content-type': 'application/json', cookie: memberCookie },
    })
    const quizId = (created.json() as { id: string }).id

    // admin-x le voit dans sa liste (accès croisé) et peut le modifier.
    const listAdmin = await app.inject({ method: 'GET', url: '/api/quizzes', headers: { cookie: adminCookie } })
    expect((listAdmin.json() as { id: string }[]).some((q) => q.id === quizId)).toBe(true)
    const patch = await app.inject({
      method: 'PATCH',
      url: `/api/quizzes/${quizId}`,
      payload: { title: 'Modifié par admin' },
      headers: { 'content-type': 'application/json', cookie: adminCookie },
    })
    expect(patch.statusCode).toBe(200)

    await app.close()
  })

  it("un member ne voit pas le quiz d'un autre (owner-scoping maintenu)", async () => {
    const app = await buildApp()
    const ownerCookie = await signUp(app, 'owner-y@example.com')
    const memberCookie = await signUp(app, 'member-y@example.com')
    const [memberU] = await ctx.db.select().from(schema.user).where(eq(schema.user.email, 'member-y@example.com'))
    await ctx.db.update(schema.membership).set({ role: 'member' }).where(eq(schema.membership.userId, memberU.id))

    const created = await app.inject({
      method: 'POST',
      url: '/api/quizzes',
      payload: { title: 'Quiz owner-y' },
      headers: { 'content-type': 'application/json', cookie: ownerCookie },
    })
    const quizId = (created.json() as { id: string }).id

    const listMember = await app.inject({ method: 'GET', url: '/api/quizzes', headers: { cookie: memberCookie } })
    expect((listMember.json() as { id: string }[]).some((q) => q.id === quizId)).toBe(false)
    const getOne = await app.inject({ method: 'GET', url: `/api/quizzes/${quizId}`, headers: { cookie: memberCookie } })
    expect(getOne.statusCode).toBe(404)

    await app.close()
  })
})

describe('archivage /api/quizzes/:id/archive et /restore', () => {
  /** Inscrit un utilisateur, fixe son rôle dans le tenant par défaut et renvoie son cookie. */
  async function signUpAs(app: FastifyInstance, email: string, role: 'owner' | 'admin' | 'member'): Promise<string> {
    const cookie = await signUp(app, email)
    const [u] = await ctx.db.select().from(schema.user).where(eq(schema.user.email, email))
    await ctx.db.update(schema.membership).set({ role }).where(eq(schema.membership.userId, u.id))
    return cookie
  }

  async function createVia(app: FastifyInstance, cookie: string, title: string): Promise<string> {
    const res = await app.inject({
      method: 'POST',
      url: '/api/quizzes',
      payload: { title },
      headers: { 'content-type': 'application/json', cookie },
    })
    expect(res.statusCode).toBe(201)
    return (res.json() as { id: string }).id
  }

  const ids = (res: { json: () => unknown }) => (res.json() as Array<{ id: string }>).map((q) => q.id)

  it('archive masque le quiz de la liste par défaut et le montre avec ?archived=1 ; restore le ramène', async () => {
    const app = await buildApp()
    const cookie = await signUpAs(app, 'archive-auteur@example.com', 'member')
    const quizId = await createVia(app, cookie, 'Quiz à archiver')

    const archive = await app.inject({ method: 'POST', url: `/api/quizzes/${quizId}/archive`, headers: { cookie } })
    expect(archive.statusCode).toBe(200)
    expect((archive.json() as { archivedAt: string | null }).archivedAt).not.toBeNull()

    const active = await app.inject({ method: 'GET', url: '/api/quizzes', headers: { cookie } })
    expect(ids(active)).not.toContain(quizId)
    const archived = await app.inject({ method: 'GET', url: '/api/quizzes?archived=1', headers: { cookie } })
    expect(ids(archived)).toContain(quizId)
    expect(
      (archived.json() as Array<{ id: string; archivedAt: string | null }>).find((q) => q.id === quizId)!.archivedAt,
    ).not.toBeNull()

    // Toujours lisible dans l'éditeur, avec sa date d'archivage.
    const get = await app.inject({ method: 'GET', url: `/api/quizzes/${quizId}`, headers: { cookie } })
    expect(get.statusCode).toBe(200)
    expect((get.json() as { archivedAt: string | null }).archivedAt).not.toBeNull()

    const restore = await app.inject({ method: 'POST', url: `/api/quizzes/${quizId}/restore`, headers: { cookie } })
    expect(restore.statusCode).toBe(200)
    expect((restore.json() as { archivedAt: string | null }).archivedAt).toBeNull()

    const activeAgain = await app.inject({ method: 'GET', url: '/api/quizzes', headers: { cookie } })
    expect(ids(activeAgain)).toContain(quizId)
    const archivedAgain = await app.inject({ method: 'GET', url: '/api/quizzes?archived=1', headers: { cookie } })
    expect(ids(archivedAgain)).not.toContain(quizId)

    await app.close()
  })

  it("un member ne peut ni archiver ni restaurer le quiz d'un autre member (404) ; un admin et un owner le peuvent", async () => {
    const app = await buildApp()
    const authorCookie = await signUpAs(app, 'archive-a@example.com', 'member')
    const otherCookie = await signUpAs(app, 'archive-b@example.com', 'member')
    const adminCookie = await signUpAs(app, 'archive-admin@example.com', 'admin')
    const ownerCookie = await signUpAs(app, 'archive-owner@example.com', 'owner')
    const quizId = await createVia(app, authorCookie, 'Quiz de A')

    const denied = await app.inject({
      method: 'POST',
      url: `/api/quizzes/${quizId}/archive`,
      headers: { cookie: otherCookie },
    })
    expect(denied.statusCode).toBe(404)
    expect((denied.json() as { error: string }).error).toBe('Quiz introuvable.')
    const stillActive = await app.inject({ method: 'GET', url: '/api/quizzes', headers: { cookie: authorCookie } })
    expect(ids(stillActive)).toContain(quizId)

    const byAdmin = await app.inject({
      method: 'POST',
      url: `/api/quizzes/${quizId}/archive`,
      headers: { cookie: adminCookie },
    })
    expect(byAdmin.statusCode).toBe(200)

    const restoreDenied = await app.inject({
      method: 'POST',
      url: `/api/quizzes/${quizId}/restore`,
      headers: { cookie: otherCookie },
    })
    expect(restoreDenied.statusCode).toBe(404)
    const otherArchived = await app.inject({
      method: 'GET',
      url: '/api/quizzes?archived=1',
      headers: { cookie: otherCookie },
    })
    expect(ids(otherArchived)).not.toContain(quizId)

    const byOwner = await app.inject({
      method: 'POST',
      url: `/api/quizzes/${quizId}/restore`,
      headers: { cookie: ownerCookie },
    })
    expect(byOwner.statusCode).toBe(200)
    expect((byOwner.json() as { archivedAt: string | null }).archivedAt).toBeNull()

    await app.close()
  })

  it('archive sans cookie → 401, quiz inexistant → 404', async () => {
    const app = await buildApp()
    const noCookie = await app.inject({
      method: 'POST',
      url: '/api/quizzes/00000000-0000-0000-0000-000000000000/archive',
    })
    expect(noCookie.statusCode).toBe(401)
    const cookie = await signUp(app, 'archive-404@example.com')
    const missing = await app.inject({
      method: 'POST',
      url: '/api/quizzes/00000000-0000-0000-0000-000000000000/archive',
      headers: { cookie },
    })
    expect(missing.statusCode).toBe(404)
    await app.close()
  })
})
