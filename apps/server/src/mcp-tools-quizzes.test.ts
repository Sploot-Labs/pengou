import type { AddressInfo } from 'node:net'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { eq } from 'drizzle-orm'
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client'
import {
  addSessionPlayer,
  createGameSession,
  createWorkspace,
  ensureMembership,
  recordAnswer,
  runMigrations,
  schema,
  startTestDb,
  tenantScope,
} from '@splootlabs/db'
import { MemoryMailer } from '@splootlabs/mail'
import { questionPayloadExamples, questionTypes, type QuestionType } from '@splootlabs/quiz'
import type { Scope } from '@splootlabs/shared'
import { list, obj, str } from './testing/mcp-test-json.js'
import { authorize, buildTestApp, type TestApp } from './testing/test-app.js'

// Outils des quiz et des questions, de bout en bout : jeton OAuth réel, client du SDK, base réelle.

let ctx: Awaited<ReturnType<typeof startTestDb>>
let t: TestApp
let baseUrl: string
let seq = 0
const opened: Client[] = []

async function listen(app: TestApp): Promise<string> {
  await app.app.listen({ port: 0, host: '127.0.0.1' })
  return `http://127.0.0.1:${(app.app.server.address() as AddressInfo).port}`
}

beforeAll(async () => {
  ctx = await startTestDb()
  await runMigrations(ctx.db)
  t = await buildTestApp(ctx)
  baseUrl = await listen(t)
}, 120_000)

afterAll(async () => {
  for (const client of opened) await client.close().catch(() => undefined)
  await t?.app.close()
  await ctx?.stop()
})

type Host = { cookie: string; userId: string; tenantId: string }

async function newHost(app: TestApp = t): Promise<Host> {
  seq += 1
  return app.signUp(`outils-quiz-${seq}@example.com`)
}

/** Client connecté avec un jeton qui porte les permissions données, pour l'espace de l'hôte. */
async function clientFor(
  host: Host,
  grant: Scope[],
  options: { app?: TestApp; url?: string; tenantId?: string } = {},
): Promise<Client> {
  const app = options.app ?? t
  const tokens = await authorize(app, host.cookie, {
    scope: [...grant, 'offline_access'].join(' '),
    tenantId: options.tenantId ?? host.tenantId,
    grant,
  })
  const transport = new StreamableHTTPClientTransport(new URL(`${options.url ?? baseUrl}/mcp`), {
    requestInit: { headers: { Authorization: `Bearer ${tokens.access_token}` } },
  })
  const client = new Client({ name: 'essai', version: '0.0.0' })
  await client.connect(transport)
  opened.push(client)
  return client
}

async function call(client: Client, name: string, args: Record<string, unknown>) {
  const result = await client.callTool({ name, arguments: args })
  const text = (result.content as Array<{ type: string; text: string }>)[0]?.text ?? ''
  const isError = result.isError === true
  // Un succès porte toujours un résultat structuré : son absence est une régression, pas un objet vide.
  if (!isError && (typeof result.structuredContent !== 'object' || result.structuredContent === null)) {
    throw new Error(`${name} : résultat sans structuredContent (${text})`)
  }
  // Les formes varient d'un outil à l'autre : les tests lisent le résultat avec `obj`, `list` et `str`.
  const data = (isError ? {} : result.structuredContent) as Record<string, unknown>
  return { isError, text, data }
}

const TYPES = Object.keys(questionTypes) as QuestionType[]

function sixQuestions() {
  return TYPES.map((type) => ({
    type,
    prompt: `Question ${type}`,
    timeLimit: 20,
    payload: questionPayloadExamples[type],
  }))
}

async function countQuizzes(tenantId: string): Promise<number> {
  const rows = await ctx.db.select({ id: schema.quiz.id }).from(schema.quiz).where(eq(schema.quiz.tenantId, tenantId))
  return rows.length
}

describe('outils des quiz', () => {
  it('ne propose que la lecture à un jeton quizzes:read', async () => {
    const client = await clientFor(await newHost(), ['quizzes:read'])
    const { tools } = await client.listTools()
    expect(tools.map((tool) => tool.name).sort()).toEqual(['get_context', 'get_quiz', 'list_quizzes'])
  })

  it("propose tous les outils à un jeton de lecture et d'écriture, sans accès hors de l'espace", async () => {
    const client = await clientFor(await newHost(), ['quizzes:read', 'quizzes:write'])
    const { tools } = await client.listTools()
    expect(tools.map((tool) => tool.name).sort()).toEqual(
      [
        'add_questions',
        'archive_quiz',
        'create_quiz',
        'delete_question',
        'delete_quiz',
        'get_context',
        'get_quiz',
        'list_quizzes',
        'reorder_questions',
        'restore_quiz',
        'update_question',
        'update_quiz',
      ].sort(),
    )
    for (const tool of tools) expect(tool.annotations?.openWorldHint).toBe(false)
  })

  it('annote delete_quiz et delete_question comme destructifs', async () => {
    const client = await clientFor(await newHost(), ['quizzes:write'])
    const { tools } = await client.listTools()
    const byName = new Map(tools.map((tool) => [tool.name, tool]))
    for (const name of ['delete_quiz', 'delete_question']) {
      expect(byName.get(name)?.annotations).toMatchObject({ destructiveHint: true, readOnlyHint: false })
    }
    for (const name of ['update_quiz', 'archive_quiz', 'restore_quiz', 'update_question', 'reorder_questions']) {
      expect(byName.get(name)?.annotations).toMatchObject({ idempotentHint: true, destructiveHint: false })
    }
    expect(byName.get('list_quizzes')).toBeUndefined()
  })

  it("crée un quiz d'une question par type, en un appel, puis le relit dans l'ordre", async () => {
    const client = await clientFor(await newHost(), ['quizzes:read', 'quizzes:write'])
    const created = await call(client, 'create_quiz', {
      title: 'Quiz complet',
      description: 'Un de chaque',
      questions: sixQuestions(),
    })
    expect(created.isError).toBe(false)
    expect(created.data.quiz).toMatchObject({ title: 'Quiz complet', description: 'Un de chaque' })
    expect(list(created.data.questions).map((q) => q.type)).toEqual(TYPES)

    const read = await call(client, 'get_quiz', { quizId: obj(created.data.quiz).id })
    expect(read.isError).toBe(false)
    expect(obj(read.data.quiz).id).toBe(obj(created.data.quiz).id)
    expect(list(read.data.questions).map((q) => q.prompt)).toEqual(TYPES.map((type) => `Question ${type}`))

    const listed = await call(client, 'list_quizzes', {})
    expect(listed.data.quizzes).toMatchObject([{ id: obj(created.data.quiz).id, questionCount: TYPES.length }])
  })

  it('cycle complet : ajout, modification, ordre, archivage, suppression', async () => {
    const client = await clientFor(await newHost(), ['quizzes:read', 'quizzes:write'])
    const quiz = (await call(client, 'create_quiz', { title: 'Cycle' })).data
    expect(quiz.questions).toEqual([])
    const quizId = str(obj(quiz.quiz).id)

    const added = await call(client, 'add_questions', { quizId, questions: sixQuestions().slice(0, 3) })
    expect(added.isError).toBe(false)
    const ids = list(added.data.questions).map((q) => str(q.id))

    const updated = await call(client, 'update_question', { quizId, questionId: ids[1], prompt: 'Changée' })
    expect(updated.data).toMatchObject({ id: ids[1], prompt: 'Changée' })
    const renamed = await call(client, 'update_quiz', { quizId, title: 'Cycle 2' })
    expect(renamed.data).toMatchObject({ title: 'Cycle 2' })

    const reversed = [...ids].reverse()
    expect((await call(client, 'reorder_questions', { quizId, orderedIds: reversed })).isError).toBe(false)
    const read = await call(client, 'get_quiz', { quizId })
    expect(list(read.data.questions).map((q) => q.id)).toEqual(reversed)

    expect((await call(client, 'delete_question', { quizId, questionId: ids[0] })).isError).toBe(false)
    expect((await call(client, 'archive_quiz', { quizId })).isError).toBe(false)
    expect((await call(client, 'list_quizzes', {})).data.quizzes).toEqual([])
    expect((await call(client, 'list_quizzes', { archived: true })).data.quizzes).toHaveLength(1)
    expect((await call(client, 'restore_quiz', { quizId })).isError).toBe(false)
    expect((await call(client, 'delete_quiz', { quizId })).isError).toBe(false)
    expect(await call(client, 'get_quiz', { quizId })).toMatchObject({ isError: true, text: 'Quiz introuvable.' })
  })

  it("refuse de supprimer un quiz déjà joué, avec le message de l'API, et le garde", async () => {
    const host = await newHost()
    const client = await clientFor(host, ['quizzes:read', 'quizzes:write'])
    const created = await call(client, 'create_quiz', { title: 'Quiz joué' })
    const quizId = str(obj(created.data.quiz).id)
    await createGameSession(tenantScope(ctx.db, host.tenantId), { quizId, hostId: host.userId, pin: '757575' })
    expect(await call(client, 'delete_quiz', { quizId })).toMatchObject({
      isError: true,
      text: 'Ce quiz a déjà été joué : ses rapports de partie en dépendent. Archivez-le plutôt que de le supprimer.',
    })
    expect(await countQuizzes(host.tenantId)).toBe(1)
  })

  it("refuse de supprimer une question qui a reçu des réponses, avec le message de l'API", async () => {
    const host = await newHost()
    const client = await clientFor(host, ['quizzes:read', 'quizzes:write'])
    const created = await call(client, 'create_quiz', { title: 'Quiz répondu', questions: sixQuestions().slice(0, 1) })
    const quizId = str(obj(created.data.quiz).id)
    const questionId = str(list(created.data.questions)[0]?.id)
    const session = await createGameSession(tenantScope(ctx.db, host.tenantId), {
      quizId,
      hostId: host.userId,
      pin: '797979',
    })
    const player = await addSessionPlayer(ctx.db, session!.id, { nickname: 'Ada', joinToken: 'mcp-reponse' })
    await recordAnswer(ctx.db, {
      sessionId: session!.id,
      questionId,
      playerId: player.id,
      answer: { optionIndex: 0 },
      timeMs: 800,
      isCorrect: true,
      points: 0,
    })
    expect(await call(client, 'delete_question', { quizId, questionId })).toMatchObject({
      isError: true,
      text: 'Cette question a déjà reçu des réponses en partie : les rapports en dépendent, elle ne peut plus être supprimée.',
    })
    expect(list((await call(client, 'get_quiz', { quizId })).data.questions)).toHaveLength(1)
  })

  it("rend le message de l'API pour un titre trop long", async () => {
    const host = await newHost()
    const client = await clientFor(host, ['quizzes:write'])
    const result = await call(client, 'create_quiz', { title: 'x'.repeat(201) })
    expect(result).toMatchObject({ isError: true, text: 'Le titre est trop long (200 caractères max).' })
    expect(await countQuizzes(host.tenantId)).toBe(0)
  })

  it('refuse une image externe dans media, sans rien créer', async () => {
    const host = await newHost()
    const client = await clientFor(host, ['quizzes:write'])
    const question = { ...sixQuestions()[1], media: 'https://exemple.org/a.png' }
    const result = await call(client, 'create_quiz', { title: 'Image externe', questions: [question] })
    expect(result).toMatchObject({ isError: true, text: 'Question 1 : media invalide (image envoyée attendue).' })
    expect(await countQuizzes(host.tenantId)).toBe(0)
  })

  it("désigne la question fautive d'un appel groupé et ne crée rien", async () => {
    const host = await newHost()
    const client = await clientFor(host, ['quizzes:write'])
    const questions = sixQuestions()
    questions[3] = { ...questions[3], timeLimit: 0 }
    const result = await call(client, 'create_quiz', { title: 'Groupé refusé', questions })
    expect(result).toMatchObject({ isError: true, text: 'Question 4 : timeLimit doit être un entier positif.' })
    expect(await countQuizzes(host.tenantId)).toBe(0)
  })

  it('applique la limite du quiz sans adresse confirmée', async () => {
    const limited = await buildTestApp(ctx, { mailer: new MemoryMailer() })
    const url = await listen(limited)
    try {
      // Le consentement se donne sur l'application sans e-mails (il exige une adresse confirmée en
      // multi-espaces avec envoi actif) ; le jeton sert sur l'application où l'envoi est actif.
      const host = await newHost()
      const client = await clientFor(host, ['quizzes:write'], { url })
      expect((await call(client, 'create_quiz', { title: 'Premier' })).isError).toBe(false)
      const second = await call(client, 'create_quiz', { title: 'Second', questions: sixQuestions() })
      expect(second.isError).toBe(true)
      expect(second.text).toMatch(/adresse/i)
      expect(await countQuizzes(host.tenantId)).toBe(1)
    } finally {
      await limited.app.close()
    }
  })

  it("ne laisse pas un membre modifier le quiz d'un autre membre", async () => {
    const owner = await newHost()
    const a = await newHost()
    const b = await newHost()
    const workspace = await createWorkspace(ctx.db, { name: 'Espace outils', ownerId: owner.userId })
    await ensureMembership(ctx.db, a.userId, workspace.id, 'member')
    await ensureMembership(ctx.db, b.userId, workspace.id, 'member')
    const clientA = await clientFor(a, ['quizzes:read', 'quizzes:write'], { tenantId: workspace.id })
    const clientB = await clientFor(b, ['quizzes:read', 'quizzes:write'], { tenantId: workspace.id })
    const created = await call(clientB, 'create_quiz', { title: 'Quiz de B', questions: sixQuestions().slice(0, 1) })
    const quizId = str(obj(created.data.quiz).id)
    const questionId = str(list(created.data.questions)[0]?.id)

    for (const [name, args, message] of [
      ['get_quiz', { quizId }, 'Quiz introuvable.'],
      ['update_quiz', { quizId, title: 'Pris' }, 'Quiz introuvable.'],
      ['add_questions', { quizId, questions: sixQuestions().slice(0, 1) }, 'Quiz introuvable.'],
      ['archive_quiz', { quizId }, 'Quiz introuvable.'],
      ['delete_quiz', { quizId }, 'Quiz introuvable.'],
      ['update_question', { quizId, questionId, prompt: 'Prise' }, 'Question ou quiz introuvable.'],
      ['delete_question', { quizId, questionId }, 'Question ou quiz introuvable.'],
      ['reorder_questions', { quizId, orderedIds: [questionId] }, 'Quiz introuvable ou orderedIds invalide.'],
    ] as const) {
      expect(await call(clientA, name, args), name).toMatchObject({ isError: true, text: message })
    }
    const intact = await call(clientB, 'get_quiz', { quizId })
    expect(intact.data.quiz).toMatchObject({ title: 'Quiz de B' })
    // La question de B n'a pas bougé : même énoncé, toujours seule.
    const original = obj(list(created.data.questions)[0])
    expect(list(intact.data.questions)).toMatchObject([{ id: questionId, prompt: str(original.prompt) }])
  })

  it('répond introuvable à un identifiant mal formé, comme à un identifiant inconnu', async () => {
    const client = await clientFor(await newHost(), ['quizzes:read', 'quizzes:write'])
    const created = await call(client, 'create_quiz', { title: 'Identifiants', questions: sixQuestions().slice(0, 1) })
    const quizId = str(obj(created.data.quiz).id)
    const bad = 'pas-un-uuid'
    for (const [name, args, message] of [
      ['get_quiz', { quizId: bad }, 'Quiz introuvable.'],
      ['update_quiz', { quizId: bad, title: 'Non' }, 'Quiz introuvable.'],
      ['archive_quiz', { quizId: bad }, 'Quiz introuvable.'],
      ['restore_quiz', { quizId: bad }, 'Quiz introuvable.'],
      ['delete_quiz', { quizId: bad }, 'Quiz introuvable.'],
      ['add_questions', { quizId: bad, questions: sixQuestions().slice(0, 1) }, 'Quiz introuvable.'],
      ['update_question', { quizId: bad, questionId: bad, prompt: 'Non' }, 'Question ou quiz introuvable.'],
      ['update_question', { quizId, questionId: bad, prompt: 'Non' }, 'Question ou quiz introuvable.'],
      ['delete_question', { quizId, questionId: bad }, 'Question ou quiz introuvable.'],
      ['reorder_questions', { quizId: bad, orderedIds: [] }, 'Quiz introuvable ou orderedIds invalide.'],
    ] as const) {
      expect(await call(client, name, args), name).toMatchObject({ isError: true, text: message })
    }
  })

  it('refuse 101 questions par le schéma, sans rien créer', async () => {
    const host = await newHost()
    const client = await clientFor(host, ['quizzes:write'])
    const question = sixQuestions()[1]
    const result = await call(client, 'create_quiz', {
      title: 'Cent un',
      questions: Array.from({ length: 101 }, () => question),
    })
    expect(result.isError).toBe(true)
    expect(result.text).toContain('questions: Too big: expected array to have <=100 items')
    expect(await countQuizzes(host.tenantId)).toBe(0)
  })

  it('refuse un payload mal formé par le schéma, en nommant le chemin', async () => {
    const host = await newHost()
    const client = await clientFor(host, ['quizzes:write'])
    const bad = { type: 'mcq', prompt: 'Q', timeLimit: 20, payload: { options: 'non' } }
    const result = await call(client, 'create_quiz', { title: 'Payload', questions: [sixQuestions()[1], bad] })
    expect(result.isError).toBe(true)
    expect(result.text).toMatch(/questions.*1.*payload/)
    expect(await countQuizzes(host.tenantId)).toBe(0)
  })
})
