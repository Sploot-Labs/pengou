import { describe, it, expect, afterAll, beforeAll } from 'vitest'
import {
  startTestDb,
  runMigrations,
  createWorkspace,
  createQuiz,
  createGameSession,
  tenantScope,
  schema,
} from '@splootlabs/db'
import { loadConfig } from '@splootlabs/shared'
import { buildTestApp, type TestApp } from './testing/test-app.js'
import { composeFromLibrary, drawLibraryQuestions, listLibraryQuizzes } from './operations/library.js'
import { getSessionReport, listSessions } from './operations/reports.js'
import type { Actor, OpDeps } from './operations/types.js'

let ctx: Awaited<ReturnType<typeof startTestDb>>
let host: TestApp
let deps: OpDeps
let tenantId: string
let memberA: Actor
let memberB: Actor

function actorOf(userId: string, tenant: string): Actor {
  return {
    user: { id: userId, email: `${userId}@example.com`, name: 'Test', emailVerified: true, isAnonymous: false },
    context: { tenantId: tenant, ownerId: userId },
  }
}

beforeAll(async () => {
  ctx = await startTestDb()
  await runMigrations(ctx.db)
  host = await buildTestApp(ctx)
  deps = {
    systemDb: ctx.db,
    appDb: ctx.appDb,
    config: loadConfig({ NODE_ENV: 'test', TENANCY_MODE: 'multi' }),
    mailEnabled: false,
  }
  const owner = await host.signUp('lib-ops-owner@example.com')
  tenantId = (await createWorkspace(ctx.db, { name: 'Espace bibliothèque', ownerId: owner.userId })).id
  const a = await host.signUp('lib-ops-a@example.com')
  const b = await host.signUp('lib-ops-b@example.com')
  await ctx.db.insert(schema.membership).values({ userId: a.userId, tenantId, role: 'member' })
  await ctx.db.insert(schema.membership).values({ userId: b.userId, tenantId, role: 'member' })
  memberA = actorOf(a.userId, tenantId)
  memberB = actorOf(b.userId, tenantId)
}, 120_000)

afterAll(async () => {
  await host?.app.close()
  await ctx?.stop()
})

describe('opérations sur la bibliothèque', () => {
  it('drawLibraryQuestions refuse un nombre hors bornes avec le message de la route', async () => {
    expect(await drawLibraryQuestions(deps, { count: 51 })).toMatchObject({
      ok: false,
      failure: { status: 400, error: 'Le nombre de questions doit être un entier de 1 à 50.' },
    })
  })

  it('listLibraryQuizzes refuse une audience inconnue', async () => {
    expect(await listLibraryQuizzes(deps, { filters: { audience: 'martiens' } })).toMatchObject({
      ok: false,
      failure: { status: 400, error: 'Public inconnu.' },
    })
  })

  it('composeFromLibrary refuse une question en double', async () => {
    expect(await composeFromLibrary(deps, memberA, { title: 'Mon quiz', questionIds: ['q1', 'q1'] })).toMatchObject({
      ok: false,
      failure: { status: 400, error: 'Une même question ne peut pas être choisie deux fois.' },
    })
  })

  it("getSessionReport rend 404 pour la partie d'un autre membre", async () => {
    const scope = tenantScope(ctx.db, tenantId)
    const quiz = await createQuiz(scope, { ownerId: memberA.user.id, title: 'Quiz de A' })
    const session = await createGameSession(scope, { quizId: quiz.id, hostId: memberA.user.id, pin: '424242' })
    expect(await getSessionReport(deps, memberA, session!.id)).toMatchObject({ ok: true })
    expect(await getSessionReport(deps, memberB, session!.id)).toEqual({
      ok: false,
      failure: { status: 404, error: 'Partie introuvable.' },
    })
    const listed = await listSessions(deps, memberB, { limit: 1000 })
    expect(listed).toEqual({ ok: true, value: [] })
  })
})
