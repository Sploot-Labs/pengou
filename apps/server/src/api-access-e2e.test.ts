import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import {
  addSessionPlayer,
  createGameSession,
  createQuiz,
  createWorkspace,
  ensureMembership,
  removeMember,
  runMigrations,
  setMemberRole,
  setPlayerScore,
  setSessionStatus,
  startTestDb,
  tenantScope,
  withTenantTx,
} from '@splootlabs/db'
import { MemoryMailer } from '@splootlabs/mail'
import { SCOPES, type Scope } from '@splootlabs/shared'
import { authorize, buildTestApp, TEST_CLIENT_ID, tokenRequest, type TestApp } from './testing/test-app.js'
import { ROUTE_INVENTORY } from './testing/route-inventory.fixture.js'

// Accès par clé API de bout en bout : vrais utilisateurs, vraies clés créées par le service, base réelle.

let ctx: Awaited<ReturnType<typeof startTestDb>>
let t: TestApp
let mediaDir: string
let seq = 0

beforeAll(async () => {
  ctx = await startTestDb()
  await runMigrations(ctx.db)
  mediaDir = mkdtempSync(join(tmpdir(), 'api-access-media-'))
  // Limite par clé relevée : la matrice envoie plus de 120 requêtes avec des clés d'un même utilisateur.
  t = await buildTestApp(ctx, { env: { API_RATE_LIMIT_PER_MINUTE: '10000', MEDIA_DIR: mediaDir } })
}, 120_000)

afterAll(async () => {
  await t?.app.close()
  await ctx?.stop()
  if (mediaDir) rmSync(mediaDir, { recursive: true, force: true })
})

const bearer = (secret: string) => ({ authorization: `Bearer ${secret}` })
const json = { 'content-type': 'application/json' }

async function newHost(app: TestApp = t) {
  seq += 1
  return app.signUp(`acces-api-${seq}@example.com`)
}

async function newKey(userId: string, tenantId: string, scopes: Scope[], app: TestApp = t): Promise<string> {
  const { secret } = await app.apiKeys.create({ userId, tenantId, name: 'Essai', scopes, durationDays: 90 })
  return secret
}

/** Un membre `role` de l'espace `workspaceId`, avec une clé aux permissions données. */
async function memberWithKey(workspaceId: string, role: 'admin' | 'member', scopes: Scope[]) {
  const host = await newHost()
  await ensureMembership(ctx.db, host.userId, workspaceId, role)
  return { ...host, secret: await newKey(host.userId, workspaceId, scopes) }
}

async function newWorkspace(ownerId: string) {
  return createWorkspace(ctx.db, { name: `Espace ${++seq}`, ownerId })
}

/** Chemin concret : l'espace de la clé pour `:tenantId`, des identifiants aléatoires ailleurs. */
function concretePath(path: string, tenantId: string): string {
  return path.replace(/:(\w+)/g, (_m, name: string) => (name === 'tenantId' ? tenantId : randomUUID()))
}

function isScopeRefusal(res: { statusCode: number; json(): unknown }): boolean {
  return res.statusCode === 403 && (res.json() as { code?: string }).code === 'INSUFFICIENT_SCOPE'
}

const PUBLIC_ROUTES = new Set([
  'GET /api/auth-features',
  'GET /api/openapi.json',
  'GET /api/legal',
  'GET /api/invitations/:token',
  'POST /api/demo',
  'GET /api/feedback/email/:token',
  'POST /api/feedback/email/:token',
  'POST /api/emails/unsubscribe',
])
const SESSION_ROUTES = new Set(['GET /api/me', 'POST /api/legal/accept'])

describe('accès par clé API : permissions et routes', () => {
  it.each(SCOPES)('une clé limitée à %s ouvre ses routes et aucune autre', async (scope) => {
    const { userId, tenantId } = await newHost()
    const secret = await newKey(userId, tenantId, [scope])
    for (const [key, required] of Object.entries(ROUTE_INVENTORY)) {
      const [method, path] = key.split(' ') as [string, string]
      const res = await t.app.inject({
        method: method as 'GET',
        url: concretePath(path, tenantId),
        headers: { ...bearer(secret), ...(method === 'GET' || method === 'DELETE' ? {} : json) },
        ...(method === 'GET' || method === 'DELETE' ? {} : { payload: {} }),
      })
      // Routes publiques : elles ne lisent pas l'en-tête Authorization, la clé ne leur ouvre ni ne leur
      // ferme rien. Routes de session : seule la session les sert, une clé n'en tient pas lieu (401).
      if (PUBLIC_ROUTES.has(key)) continue
      if (SESSION_ROUTES.has(key)) {
        expect(res.statusCode, `${key} ne doit pas répondre à une clé`).toBe(401)
        continue
      }
      const open = required?.every((needed) => needed === scope) === true
      if (open) {
        expect(res.statusCode, `${key} doit rester ouverte à ${scope}`).not.toBe(401)
        expect(isScopeRefusal(res), `${key} doit rester ouverte à ${scope}`).toBe(false)
      } else {
        expect(res.statusCode, `${key} doit être fermée à ${scope}`).toBe(403)
        expect((res.json() as { code?: string }).code, `${key} doit être fermée à ${scope}`).toBe('INSUFFICIENT_SCOPE')
      }
    }
  })

  it('crée un quiz et une question avec quizzes:write, et les relit avec quizzes:read', async () => {
    const { userId, tenantId } = await newHost()
    const writer = await newKey(userId, tenantId, ['quizzes:write'])
    const reader = await newKey(userId, tenantId, ['quizzes:read'])

    const quiz = await t.app.inject({
      method: 'POST',
      url: '/api/quizzes',
      headers: { ...bearer(writer), ...json },
      payload: { title: 'Quiz de la clé' },
    })
    expect(quiz.statusCode).toBe(201)
    const quizId = (quiz.json() as { id: string }).id
    const question = await t.app.inject({
      method: 'POST',
      url: `/api/quizzes/${quizId}/questions`,
      headers: { ...bearer(writer), ...json },
      payload: {
        type: 'mcq',
        prompt: 'Combien font 2+2 ?',
        timeLimit: 20,
        payload: {
          options: [
            { label: '4', correct: true },
            { label: '5', correct: false },
          ],
        },
      },
    })
    expect(question.statusCode).toBe(201)

    const read = await t.app.inject({ method: 'GET', url: `/api/quizzes/${quizId}`, headers: bearer(reader) })
    expect(read.statusCode).toBe(200)
    expect(read.json()).toMatchObject({ id: quizId, title: 'Quiz de la clé' })
    const questions = await t.app.inject({
      method: 'GET',
      url: `/api/quizzes/${quizId}/questions`,
      headers: bearer(reader),
    })
    expect(questions.statusCode).toBe(200)
    expect((questions.json() as Array<{ prompt: string }>).map((q) => q.prompt)).toEqual(['Combien font 2+2 ?'])

    // Chaque clé reste dans son périmètre : écrire avec la clé de lecture, lire avec celle d'écriture.
    const writeWithReader = await t.app.inject({
      method: 'POST',
      url: '/api/quizzes',
      headers: { ...bearer(reader), ...json },
      payload: { title: 'Interdit' },
    })
    expect(isScopeRefusal(writeWithReader)).toBe(true)
    const readWithWriter = await t.app.inject({ method: 'GET', url: `/api/quizzes/${quizId}`, headers: bearer(writer) })
    expect(isScopeRefusal(readWithWriter)).toBe(true)
  })

  it("envoie une image avec media:write et l'attache à une question", async () => {
    const { userId, tenantId } = await newHost()
    const secret = await newKey(userId, tenantId, ['media:write', 'quizzes:write'])
    const quiz = await t.app.inject({
      method: 'POST',
      url: '/api/quizzes',
      headers: { ...bearer(secret), ...json },
      payload: { title: 'Quiz avec image' },
    })
    const quizId = (quiz.json() as { id: string }).id

    const bytes = new Uint8Array(64)
    bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
    const form = new FormData()
    form.append('file', new Blob([bytes], { type: 'image/png' }), 'image.png')
    const req = new Request('http://local', { method: 'POST', body: form })
    const upload = await t.app.inject({
      method: 'POST',
      url: '/api/media',
      payload: Buffer.from(await req.arrayBuffer()),
      headers: { ...bearer(secret), 'content-type': req.headers.get('content-type')! },
    })
    expect(upload.statusCode).toBe(201)
    const { url } = upload.json() as { url: string }
    expect(url.startsWith(`/uploads/${tenantId}/`)).toBe(true)

    const question = await t.app.inject({
      method: 'POST',
      url: `/api/quizzes/${quizId}/questions`,
      headers: { ...bearer(secret), ...json },
      payload: {
        type: 'mcq',
        prompt: 'Que voit-on ?',
        timeLimit: 20,
        media: url,
        mediaAlt: 'Une image de test',
        payload: {
          options: [
            { label: 'A', correct: true },
            { label: 'B', correct: false },
          ],
        },
      },
    })
    expect(question.statusCode).toBe(201)
    expect(question.json()).toMatchObject({ media: url, mediaAlt: 'Une image de test' })
  })

  it('ouvre la composition depuis la bibliothèque à la clé qui a library:read et quizzes:write, pas à une seule des deux', async () => {
    const { userId, tenantId } = await newHost()
    const both = await newKey(userId, tenantId, ['library:read', 'quizzes:write'])
    const opened = await t.app.inject({
      method: 'POST',
      url: '/api/library/compose',
      headers: { ...bearer(both), ...json },
      payload: {},
    })
    expect(opened.statusCode).toBe(400)
    expect(opened.json()).toEqual({ error: 'Le titre est requis.' })
    for (const only of ['library:read', 'quizzes:write'] as const) {
      const secret = await newKey(userId, tenantId, [only])
      const refused = await t.app.inject({
        method: 'POST',
        url: '/api/library/compose',
        headers: { ...bearer(secret), ...json },
        payload: {},
      })
      expect(refused.statusCode, only).toBe(403)
      expect((refused.json() as { code?: string }).code, only).toBe('INSUFFICIENT_SCOPE')
    }
  })

  it('exporte le CSV avec reports:read', async () => {
    const { userId, tenantId } = await newHost()
    const scope = tenantScope(ctx.db, tenantId)
    const quiz = await createQuiz(scope, { ownerId: userId, title: 'Quiz rapport' })
    const session = await createGameSession(scope, { quizId: quiz.id, hostId: userId, pin: '515151' })
    const alice = await addSessionPlayer(ctx.db, session!.id, { nickname: 'Alice', joinToken: 'tok-alice-csv' })
    await setPlayerScore(ctx.db, alice.id, 900)
    await setSessionStatus(ctx.db, session!.id, 'ended')

    const secret = await newKey(userId, tenantId, ['reports:read'])
    const list = await t.app.inject({ method: 'GET', url: '/api/sessions', headers: bearer(secret) })
    expect(list.statusCode).toBe(200)
    const res = await t.app.inject({
      method: 'GET',
      url: `/api/sessions/${session!.id}/export.csv`,
      headers: bearer(secret),
    })
    expect(res.statusCode).toBe(200)
    expect(res.headers['content-type']).toContain('text/csv')
    expect(res.body).toContain('Alice')
    expect(res.body).toContain('900')
  })

  it('isole les espaces : la clé de A ne lit pas un quiz de B (404) et refuse x-tenant-id B (403)', async () => {
    const a = await newHost()
    const b = await newHost()
    const quizB = await createQuiz(tenantScope(ctx.db, b.tenantId), { ownerId: b.userId, title: 'Quiz de B' })
    // A est aussi propriétaire de l'espace de B : seule la clé le lui ferme.
    await ensureMembership(ctx.db, a.userId, b.tenantId, 'owner')
    const secret = await newKey(a.userId, a.tenantId, ['quizzes:read'])

    const read = await t.app.inject({ method: 'GET', url: `/api/quizzes/${quizB.id}`, headers: bearer(secret) })
    expect(read.statusCode).toBe(404)
    const list = await t.app.inject({ method: 'GET', url: '/api/quizzes', headers: bearer(secret) })
    expect(list.statusCode).toBe(200)
    expect(list.json()).toEqual([])
    const header = await t.app.inject({
      method: 'GET',
      url: '/api/quizzes',
      headers: { ...bearer(secret), 'x-tenant-id': b.tenantId },
    })
    expect(header.statusCode).toBe(403)
  })

  it('refuse /api/workspaces/<B>/members à la clé de A, même pour un propriétaire des deux espaces', async () => {
    const a = await newHost()
    const b = await newHost()
    await ensureMembership(ctx.db, a.userId, b.tenantId, 'owner')
    const secret = await newKey(a.userId, a.tenantId, ['workspace:manage'])

    const own = await t.app.inject({
      method: 'GET',
      url: `/api/workspaces/${a.tenantId}/members`,
      headers: bearer(secret),
    })
    expect(own.statusCode).toBe(200)
    const other = await t.app.inject({
      method: 'GET',
      url: `/api/workspaces/${b.tenantId}/members`,
      headers: bearer(secret),
    })
    expect(other.statusCode).toBe(403)
  })

  it("applique la rétrogradation sans révoquer : la clé d'un ancien administrateur perd workspace:manage et ne voit plus que ses quiz", async () => {
    const owner = await newHost()
    const workspace = await newWorkspace(owner.userId)
    const admin = await memberWithKey(workspace.id, 'admin', ['quizzes:read', 'workspace:manage'])
    const ownerQuiz = await createQuiz(tenantScope(ctx.db, workspace.id), {
      ownerId: owner.userId,
      title: 'Quiz du propriétaire',
    })
    const adminQuiz = await createQuiz(tenantScope(ctx.db, workspace.id), {
      ownerId: admin.userId,
      title: "Quiz de l'administrateur",
    })
    const titles = async () =>
      (
        (await t.app.inject({ method: 'GET', url: '/api/quizzes', headers: bearer(admin.secret) })).json() as Array<{
          id: string
        }>
      )
        .map((q) => q.id)
        .sort()

    const members = await t.app.inject({
      method: 'GET',
      url: `/api/workspaces/${workspace.id}/members`,
      headers: bearer(admin.secret),
    })
    expect(members.statusCode).toBe(200)
    expect(await titles()).toEqual([ownerQuiz.id, adminQuiz.id].sort())

    await withTenantTx(ctx.appDb, { tenantId: workspace.id }, (scope) => setMemberRole(scope, admin.userId, 'member'))

    const demoted = await t.app.inject({
      method: 'GET',
      url: `/api/workspaces/${workspace.id}/members`,
      headers: bearer(admin.secret),
    })
    expect(demoted.statusCode).toBe(403)
    expect(demoted.json()).toMatchObject({ code: 'INSUFFICIENT_SCOPE', required: ['workspace:manage'] })
    expect(await titles()).toEqual([adminQuiz.id])
  })

  it("coupe la clé d'un membre retiré de l'espace", async () => {
    const owner = await newHost()
    const workspace = await newWorkspace(owner.userId)
    const member = await memberWithKey(workspace.id, 'member', ['quizzes:read'])
    const before = await t.app.inject({ method: 'GET', url: '/api/quizzes', headers: bearer(member.secret) })
    expect(before.statusCode).toBe(200)

    await withTenantTx(ctx.appDb, { tenantId: workspace.id }, (scope) => removeMember(scope, member.userId))

    const after = await t.app.inject({ method: 'GET', url: '/api/quizzes', headers: bearer(member.secret) })
    expect(after.statusCode).toBe(401)
    expect(after.json()).toMatchObject({ code: 'INVALID_API_KEY' })
  })

  it("retirer un membre supprime ses clés et ses autorisations de l'espace : réinvité, il ne les retrouve pas", async () => {
    const owner = await newHost()
    const workspace = await newWorkspace(owner.userId)
    const member = await memberWithKey(workspace.id, 'member', ['quizzes:read'])
    const elsewhere = await newKey(member.userId, member.tenantId, ['quizzes:read'])
    const tokens = await authorize(t, member.cookie, {
      scope: 'quizzes:read offline_access',
      tenantId: workspace.id,
      grant: ['quizzes:read'],
    })
    const own = await authorize(t, member.cookie, {
      scope: 'quizzes:read offline_access',
      tenantId: member.tenantId,
      grant: ['quizzes:read'],
    })

    const removed = await t.app.inject({
      method: 'DELETE',
      url: `/api/workspaces/${workspace.id}/members/${member.userId}`,
      headers: { cookie: owner.cookie, 'x-tenant-id': workspace.id },
    })
    expect(removed.statusCode).toBe(200)
    await ensureMembership(ctx.db, member.userId, workspace.id, 'member')

    const withKey = await t.app.inject({ method: 'GET', url: '/api/quizzes', headers: bearer(member.secret) })
    expect(withKey.statusCode).toBe(401)
    expect(withKey.json()).toMatchObject({ code: 'INVALID_API_KEY' })
    const refresh = (refreshToken: string) =>
      tokenRequest(t.app, { grant_type: 'refresh_token', refresh_token: refreshToken, client_id: TEST_CLIENT_ID })
    const refused = await refresh(tokens.refresh_token!)
    expect(refused.statusCode).toBe(400)
    expect(refused.json()).toMatchObject({ error: 'invalid_grant' })

    // Ce qui vaut pour son propre espace reste intact.
    expect((await t.app.inject({ method: 'GET', url: '/api/quizzes', headers: bearer(elsewhere) })).statusCode).toBe(
      200,
    )
    expect((await refresh(own.refresh_token!)).statusCode).toBe(200)
  })

  it("révoque à l'arrivée ce qu'un retrait aurait laissé : la clé et l'autorisation restent mortes après une nouvelle invitation", async () => {
    const owner = await newHost()
    const workspace = await newWorkspace(owner.userId)
    const member = await memberWithKey(workspace.id, 'member', ['quizzes:read'])
    const tokens = await authorize(t, member.cookie, {
      scope: 'quizzes:read offline_access',
      tenantId: workspace.id,
      grant: ['quizzes:read'],
    })
    // Retrait dont la révocation aurait échoué : l'appartenance disparaît, la clé et l'autorisation restent.
    await withTenantTx(ctx.appDb, { tenantId: workspace.id }, (scope) => removeMember(scope, member.userId))
    expect(
      (await t.app.inject({ method: 'GET', url: '/api/quizzes', headers: bearer(member.secret) })).statusCode,
    ).toBe(401)

    const invited = await t.app.inject({
      method: 'POST',
      url: `/api/workspaces/${workspace.id}/invitations`,
      payload: { email: `retour-${seq}@example.com`, role: 'member' },
      headers: { ...json, cookie: owner.cookie, origin: new URL(t.config.authUrl).origin },
    })
    expect(invited.statusCode).toBe(201)
    const token = (invited.json() as { invitation: { token: string } }).invitation.token
    const accepted = await t.app.inject({
      method: 'POST',
      url: `/api/invitations/${token}/accept`,
      headers: { cookie: member.cookie, origin: new URL(t.config.authUrl).origin },
    })
    expect(accepted.statusCode).toBe(200)

    const withKey = await t.app.inject({ method: 'GET', url: '/api/quizzes', headers: bearer(member.secret) })
    expect(withKey.statusCode).toBe(401)
    expect(withKey.json()).toMatchObject({ code: 'INVALID_API_KEY' })
    const listed = await t.app.inject({
      method: 'GET',
      url: '/api/api-keys',
      headers: { cookie: member.cookie, 'x-tenant-id': workspace.id },
    })
    expect(listed.statusCode).toBe(200)
    expect((listed.json() as { keys: unknown[] }).keys).toEqual([])
    const refused = await tokenRequest(t.app, {
      grant_type: 'refresh_token',
      refresh_token: tokens.refresh_token!,
      client_id: TEST_CLIENT_ID,
    })
    expect(refused.statusCode).toBe(400)
  })

  it("ne révoque rien quand l'appartenance existe déjà", async () => {
    const owner = await newHost()
    const workspace = await newWorkspace(owner.userId)
    const member = await memberWithKey(workspace.id, 'member', ['quizzes:read'])
    await ensureMembership(ctx.db, member.userId, workspace.id, 'member')
    expect(
      (await t.app.inject({ method: 'GET', url: '/api/quizzes', headers: bearer(member.secret) })).statusCode,
    ).toBe(200)
  })

  it("laisse un membre lire ses seuls quiz, pas ceux d'un autre membre", async () => {
    const owner = await newHost()
    const workspace = await newWorkspace(owner.userId)
    const member = await memberWithKey(workspace.id, 'member', ['quizzes:read'])
    const ownerQuiz = await createQuiz(tenantScope(ctx.db, workspace.id), {
      ownerId: owner.userId,
      title: 'Quiz du propriétaire',
    })
    const memberQuiz = await createQuiz(tenantScope(ctx.db, workspace.id), {
      ownerId: member.userId,
      title: 'Quiz du membre',
    })

    const list = await t.app.inject({ method: 'GET', url: '/api/quizzes', headers: bearer(member.secret) })
    expect((list.json() as Array<{ id: string }>).map((q) => q.id)).toEqual([memberQuiz.id])
    const own = await t.app.inject({
      method: 'GET',
      url: `/api/quizzes/${memberQuiz.id}`,
      headers: bearer(member.secret),
    })
    expect(own.statusCode).toBe(200)
    const other = await t.app.inject({
      method: 'GET',
      url: `/api/quizzes/${ownerQuiz.id}`,
      headers: bearer(member.secret),
    })
    expect(other.statusCode).toBe(404)
  })

  it('applique la limite du quiz sans adresse confirmée à une clé', async () => {
    const limited = await buildTestApp(ctx, { env: { MEDIA_DIR: mediaDir }, mailer: new MemoryMailer() })
    const { userId, tenantId } = await newHost(limited)
    const secret = await newKey(userId, tenantId, ['quizzes:write'], limited)
    const create = () =>
      limited.app.inject({
        method: 'POST',
        url: '/api/quizzes',
        headers: { ...bearer(secret), ...json },
        payload: { title: 'Quiz' },
      })

    expect((await create()).statusCode).toBe(201)
    const second = await create()
    expect(second.statusCode).toBe(403)
    expect(second.json()).toMatchObject({ code: 'email_unverified_quiz_limit' })
    await limited.app.close()
  })
})
