import { describe, it, expect, afterAll, beforeAll } from 'vitest'
import { eq } from 'drizzle-orm'
import {
  startTestDb,
  runMigrations,
  addSessionPlayer,
  createWorkspace,
  createGameSession,
  recordAnswer,
  schema,
  tenantScope,
} from '@splootlabs/db'
import { loadConfig } from '@splootlabs/shared'
import { buildTestApp, type TestApp } from './testing/test-app.js'
import { createQuiz, deleteQuiz, getQuiz, updateQuiz } from './operations/quizzes.js'
import {
  addQuestion,
  addQuestions,
  createQuizWithQuestions,
  deleteQuestion,
  listQuestions,
  parseQuestionInput,
} from './operations/questions.js'
import type { Actor, OpDeps } from './operations/types.js'

let ctx: Awaited<ReturnType<typeof startTestDb>>
let host: TestApp
let deps: OpDeps
let tenantId: string
let owner: Actor
let memberA: Actor
let memberB: Actor

async function newUser(email: string): Promise<{ userId: string; tenantId: string }> {
  const { userId, tenantId: personal } = await host.signUp(email)
  return { userId, tenantId: personal }
}

function actorOf(userId: string, member: boolean, tenant = tenantId): Actor {
  return {
    user: { id: userId, email: `${userId}@example.com`, name: 'Test', emailVerified: true, isAnonymous: false },
    context: member ? { tenantId: tenant, ownerId: userId } : { tenantId: tenant },
  }
}

beforeAll(async () => {
  ctx = await startTestDb()
  await runMigrations(ctx.db)
  host = await buildTestApp(ctx)
  const config = loadConfig({ NODE_ENV: 'test', TENANCY_MODE: 'multi' })
  deps = { systemDb: ctx.db, appDb: ctx.appDb, config, mailEnabled: false }

  const ownerUser = await newUser('ops-owner@example.com')
  const workspace = await createWorkspace(ctx.db, { name: 'Espace opérations', ownerId: ownerUser.userId })
  tenantId = workspace.id
  owner = actorOf(ownerUser.userId, false)
  const a = await newUser('ops-membre-a@example.com')
  const b = await newUser('ops-membre-b@example.com')
  await ctx.db.insert(schema.membership).values({ userId: a.userId, tenantId, role: 'member' })
  await ctx.db.insert(schema.membership).values({ userId: b.userId, tenantId, role: 'member' })
  memberA = actorOf(a.userId, true)
  memberB = actorOf(b.userId, true)
}, 120_000)

afterAll(async () => {
  await host?.app.close()
  await ctx?.stop()
})

describe('opérations sur les quiz', () => {
  it('createQuiz rend un échec typé pour un titre vide', async () => {
    expect(await createQuiz(deps, owner, { title: ' ' })).toEqual({
      ok: false,
      failure: { status: 400, error: 'Le titre est requis.' },
    })
  })

  it('createQuiz applique la limite du quiz sans adresse confirmée', async () => {
    const limited = { ...deps, mailEnabled: true }
    const unverified = actorOf(memberA.user.id, true)
    unverified.user.emailVerified = false
    const first = await createQuiz(limited, unverified, { title: 'Premier' })
    expect(first.ok).toBe(true)
    const second = await createQuiz(limited, unverified, { title: 'Second' })
    expect(second).toMatchObject({
      ok: false,
      failure: { status: 403, code: 'email_unverified_quiz_limit' },
    })
  })

  it("un membre ne lit ni ne modifie le quiz d'un autre membre", async () => {
    const created = await createQuiz(deps, memberB, { title: 'Quiz de B' })
    if (!created.ok) throw new Error('création attendue')
    const notFound = { ok: false, failure: { status: 404, error: 'Quiz introuvable.' } }
    expect(await getQuiz(deps, memberA, created.value.id)).toEqual(notFound)
    expect(await updateQuiz(deps, memberA, created.value.id, { title: 'Pris' })).toEqual(notFound)
    // L'administrateur de l'espace voit tout.
    expect((await getQuiz(deps, owner, created.value.id)).ok).toBe(true)
  })

  it('deleteQuiz refuse un quiz déjà joué par un 409 stable, et le garde', async () => {
    const created = await createQuiz(deps, owner, { title: 'Quiz joué' })
    if (!created.ok) throw new Error('création attendue')
    await createGameSession(tenantScope(ctx.db, tenantId), {
      quizId: created.value.id,
      hostId: owner.user.id,
      pin: '737373',
    })
    expect(await deleteQuiz(deps, owner, created.value.id)).toEqual({
      ok: false,
      failure: {
        status: 409,
        error: 'Ce quiz a déjà été joué : ses rapports de partie en dépendent. Archivez-le plutôt que de le supprimer.',
        code: 'quiz_has_sessions',
      },
    })
    expect((await getQuiz(deps, owner, created.value.id)).ok).toBe(true)
  })

  it("deleteQuiz laisse remonter une erreur de base qui n'est pas une clé étrangère", async () => {
    const created = await createQuiz(deps, owner, { title: 'Quiz en panne' })
    if (!created.ok) throw new Error('création attendue')
    const broken = Object.assign(new Error('Failed query: delete from "quiz"'), {
      cause: Object.assign(new Error('connexion perdue'), { code: '08006' }),
    })
    const failingDb = new Proxy(ctx.appDb, {
      get(target, key, receiver) {
        if (key !== 'transaction') return Reflect.get(target, key, receiver)
        return async () => {
          throw broken
        }
      },
    })
    await expect(deleteQuiz({ ...deps, appDb: failingDb }, owner, created.value.id)).rejects.toBe(broken)
  })

  it('deleteQuestion refuse une question qui a reçu des réponses par un 409 stable, et la garde', async () => {
    const created = await createQuiz(deps, owner, { title: 'Quiz répondu' })
    if (!created.ok) throw new Error('création attendue')
    const added = await addQuestion(deps, owner, created.value.id, {
      type: 'truefalse',
      prompt: 'Vrai ?',
      timeLimit: 20,
      payload: { correct: true },
    })
    if (!added.ok) throw new Error('ajout attendu')
    const session = await createGameSession(tenantScope(ctx.db, tenantId), {
      quizId: created.value.id,
      hostId: owner.user.id,
      pin: '767676',
    })
    const player = await addSessionPlayer(ctx.db, session!.id, { nickname: 'Ada', joinToken: 'ops-reponse' })
    await recordAnswer(ctx.db, {
      sessionId: session!.id,
      questionId: added.value.id,
      playerId: player.id,
      answer: { value: true },
      timeMs: 1200,
      isCorrect: true,
      points: 0,
    })
    expect(await deleteQuestion(deps, owner, created.value.id, added.value.id)).toEqual({
      ok: false,
      failure: {
        status: 409,
        error:
          'Cette question a déjà reçu des réponses en partie : les rapports en dépendent, elle ne peut plus être supprimée.',
        code: 'question_has_answers',
      },
    })
    const listed = await listQuestions(deps, owner, created.value.id)
    expect(listed.ok && listed.value.map((q) => q.id)).toEqual([added.value.id])
  })

  it("deleteQuestion laisse remonter une erreur de base qui n'est pas une clé étrangère", async () => {
    const created = await createQuiz(deps, owner, { title: 'Quiz en panne (question)' })
    if (!created.ok) throw new Error('création attendue')
    const added = await addQuestion(deps, owner, created.value.id, {
      type: 'truefalse',
      prompt: 'Vrai ?',
      timeLimit: 20,
      payload: { correct: true },
    })
    if (!added.ok) throw new Error('ajout attendu')
    const broken = Object.assign(new Error('Failed query: delete from "question"'), {
      cause: Object.assign(new Error('connexion perdue'), { code: '08006' }),
    })
    const failingDb = new Proxy(ctx.appDb, {
      get(target, key, receiver) {
        if (key !== 'transaction') return Reflect.get(target, key, receiver)
        return async () => {
          throw broken
        }
      },
    })
    await expect(deleteQuestion({ ...deps, appDb: failingDb }, owner, created.value.id, added.value.id)).rejects.toBe(
      broken,
    )
  })

  it('addQuestion puis listQuestions rendent la question dans le quiz', async () => {
    const created = await createQuiz(deps, owner, { title: 'Quiz avec question' })
    if (!created.ok) throw new Error('création attendue')
    const added = await addQuestion(deps, owner, created.value.id, {
      type: 'truefalse',
      prompt: 'Vrai ?',
      timeLimit: 20,
      payload: { correct: true },
    })
    if (!added.ok) throw new Error(`ajout attendu : ${added.failure.error}`)
    const listed = await listQuestions(deps, owner, created.value.id)
    expect(listed).toMatchObject({ ok: true })
    if (!listed.ok) return
    expect(listed.value.map((q) => q.id)).toEqual([added.value.id])
    expect(listed.value[0]?.prompt).toBe('Vrai ?')
  })
})

describe('parseQuestionInput', () => {
  it('nomme le champ fautif', () => {
    const tooLong = { type: 'truefalse', prompt: 'x'.repeat(501), timeLimit: 20, payload: { correct: true } }
    expect(parseQuestionInput(tooLong, tenantId)).toEqual({
      ok: false,
      field: 'prompt',
      error: "L'énoncé est trop long (500 caractères max).",
    })
    expect(
      parseQuestionInput({ ...tooLong, prompt: 'Vrai ?', media: 'https://exemple.org/a.png' }, tenantId),
    ).toMatchObject({ ok: false, field: 'media' })
  })
})

function validQuestion(i: number) {
  return { type: 'truefalse', prompt: `Question ${i + 1} ?`, timeLimit: 20, payload: { correct: i % 2 === 0 } }
}

async function countQuestions(quizId: string): Promise<number> {
  const rows = await ctx.db
    .select({ id: schema.question.id })
    .from(schema.question)
    .where(eq(schema.question.quizId, quizId))
  return rows.length
}

async function quizzesTitled(title: string): Promise<number> {
  const rows = await ctx.db.select({ id: schema.quiz.id }).from(schema.quiz).where(eq(schema.quiz.title, title))
  return rows.length
}

describe('appels groupés', () => {
  async function emptyQuiz(title: string): Promise<string> {
    const created = await createQuiz(deps, owner, { title })
    if (!created.ok) throw new Error('création attendue')
    return created.value.id
  }

  it("addQuestions n'écrit rien si la 57e question sur 100 est invalide, et la désigne", async () => {
    const quizId = await emptyQuiz('Groupé 57')
    const inputs = Array.from({ length: 100 }, (_, i) => validQuestion(i))
    inputs[56] = { ...inputs[56], prompt: 'x'.repeat(501) }
    const result = await addQuestions(deps, owner, quizId, inputs)
    expect(result).toMatchObject({
      ok: false,
      failure: {
        status: 400,
        error: "Question 57 : L'énoncé est trop long (500 caractères max).",
        details: { index: 56, field: 'prompt' },
      },
    })
    expect(await countQuestions(quizId)).toBe(0)
  })

  it('addQuestions ajoute 100 questions en un appel', async () => {
    const quizId = await emptyQuiz('Groupé 100')
    const result = await addQuestions(
      deps,
      owner,
      quizId,
      Array.from({ length: 100 }, (_, i) => validQuestion(i)),
    )
    expect(result.ok && result.value.length).toBe(100)
    expect(await countQuestions(quizId)).toBe(100)
  })

  it('addQuestions refuse 101 questions avant toute écriture', async () => {
    const quizId = await emptyQuiz('Groupé 101')
    const result = await addQuestions(
      deps,
      owner,
      quizId,
      Array.from({ length: 101 }, (_, i) => validQuestion(i)),
    )
    expect(result).toEqual({
      ok: false,
      failure: { status: 400, error: 'Trop de questions (100 max par appel).' },
    })
    expect(await countQuestions(quizId)).toBe(0)
  })

  it('addQuestions refuse une liste vide ou qui n est pas une liste', async () => {
    const quizId = await emptyQuiz('Groupé vide')
    expect(await addQuestions(deps, owner, quizId, [])).toMatchObject({
      ok: false,
      failure: { status: 400, error: 'Ajoutez au moins une question.' },
    })
    expect(await addQuestions(deps, owner, quizId, 'non')).toMatchObject({ ok: false, failure: { status: 400 } })
  })

  it("addQuestions répond 404 pour un quiz inconnu ou d'un autre membre, sans rien écrire", async () => {
    const mine = await createQuiz(deps, memberB, { title: 'Groupé de B' })
    if (!mine.ok) throw new Error('création attendue')
    const notFound = { ok: false, failure: { status: 404, error: 'Quiz introuvable.' } }
    expect(await addQuestions(deps, memberA, mine.value.id, [validQuestion(0)])).toEqual(notFound)
    expect(await addQuestions(deps, owner, '00000000-0000-4000-8000-000000000000', [validQuestion(0)])).toEqual(
      notFound,
    )
    expect(await countQuestions(mine.value.id)).toBe(0)
  })

  it('createQuizWithQuestions ne crée pas le quiz si une question est invalide', async () => {
    const title = 'Quiz groupé refusé'
    const result = await createQuizWithQuestions(deps, owner, {
      title,
      questions: [validQuestion(0), { ...validQuestion(1), timeLimit: 0 }],
    })
    expect(result).toMatchObject({
      ok: false,
      failure: {
        status: 400,
        error: 'Question 2 : timeLimit doit être un entier positif.',
        details: { index: 1, field: 'timeLimit' },
      },
    })
    expect(await quizzesTitled(title)).toBe(0)
  })

  it("createQuizWithQuestions garde l'ordre des questions", async () => {
    const result = await createQuizWithQuestions(deps, owner, {
      title: 'Quiz groupé ordonné',
      description: 'Desc',
      questions: Array.from({ length: 5 }, (_, i) => validQuestion(i)),
    })
    if (!result.ok) throw new Error(result.failure.error)
    expect(result.value.questions.map((q) => q.prompt)).toEqual([1, 2, 3, 4, 5].map((n) => `Question ${n} ?`))
    const listed = await listQuestions(deps, owner, result.value.quiz.id)
    expect(listed.ok && listed.value.map((q) => q.prompt)).toEqual(result.value.questions.map((q) => q.prompt))
  })

  it('createQuizWithQuestions sans questions se comporte comme createQuiz', async () => {
    expect(await createQuizWithQuestions(deps, owner, { title: ' ' })).toEqual({
      ok: false,
      failure: { status: 400, error: 'Le titre est requis.' },
    })
    const result = await createQuizWithQuestions(deps, owner, { title: 'Quiz groupé nu' })
    expect(result).toMatchObject({ ok: true, value: { quiz: { title: 'Quiz groupé nu' }, questions: [] } })
  })

  it("applique le plafond de quiz de l'espace, archivés compris, à tous ses membres", async () => {
    const capped = { ...deps, config: { ...deps.config, quizMaxPerWorkspace: 2 } }
    const user = await newUser('plafond-ops@example.com')
    const actor = actorOf(user.userId, false, user.tenantId)
    expect((await createQuiz(capped, actor, { title: 'Un' })).ok).toBe(true)
    expect((await createQuiz(capped, actor, { title: 'Deux' })).ok).toBe(true)
    await ctx.db.update(schema.quiz).set({ archivedAt: new Date() }).where(eq(schema.quiz.tenantId, user.tenantId))
    const refusal = {
      ok: false,
      failure: {
        status: 403,
        code: 'workspace_quiz_limit',
        error: "Cet espace a atteint le nombre maximal de quiz (2). Supprimez des quiz pour en créer d'autres.",
      },
    }
    expect(await createQuizWithQuestions(capped, actor, { title: 'Trois', questions: 'x' })).toEqual(refusal)
    expect(await createQuiz(capped, actor, { title: 'Trois' })).toEqual(refusal)
    // Un autre espace du même utilisateur garde sa propre place.
    const other = await createWorkspace(ctx.db, { name: 'Autre espace', ownerId: user.userId })
    expect((await createQuiz(capped, actorOf(user.userId, false, other.id), { title: 'Ailleurs' })).ok).toBe(true)
    // Plafond désactivé.
    const uncapped = { ...deps, config: { ...deps.config, quizMaxPerWorkspace: null } }
    expect((await createQuiz(uncapped, actor, { title: 'Sans plafond' })).ok).toBe(true)
  })

  it('createQuizWithQuestions applique le quota avant de lire les questions', async () => {
    const limited = { ...deps, mailEnabled: true }
    const user = await newUser('groupe-quota@example.com')
    const actor = actorOf(user.userId, false, user.tenantId)
    actor.user.emailVerified = false
    expect((await createQuizWithQuestions(limited, actor, { title: 'Un' })).ok).toBe(true)
    expect(await createQuizWithQuestions(limited, actor, { title: 'Deux', questions: 'x' })).toMatchObject({
      ok: false,
      failure: { status: 403, code: 'email_unverified_quiz_limit' },
    })
  })
})
