import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import type { LightMyRequestResponse } from 'fastify'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { eq } from 'drizzle-orm'
import {
  addSessionPlayer,
  createGameSession,
  createWorkspace,
  ensureMembership,
  recordAnswer,
  runMigrations,
  schema,
  setPlayerScore,
  setSessionStatus,
  startTestDb,
  syncLibrary,
  tenantScope,
} from '@splootlabs/db'
import { readCatalog } from '@splootlabs/library'
import { MemoryMailer } from '@splootlabs/mail'
import { SCOPES, type Scope } from '@splootlabs/shared'
import { buildTestApp, TEST_PASSWORD, type TestApp } from '../testing/test-app.js'
import { createSchemaValidator, type SchemaValidator } from '../testing/openapi-validator.js'
import { LIBRARY_LIMITS, REPORT_LIMITS } from './components.js'
import { API_VERSION } from './document.js'
import type { MediaType, OpenApiDocument, Operation, Reference, Response } from './types.js'

// Conformité du document au serveur réel : chaque opération documentée est exercée dans son cas de
// succès avec une clé qui a toutes les permissions, en envoyant les exemples du document, et la
// réponse réelle est validée contre le schéma documenté. Les erreurs communes et une partie des
// erreurs propres aux opérations sont comparées à leurs exemples. Base réelle, catalogue livré.

let ctx: Awaited<ReturnType<typeof startTestDb>>
let t: TestApp
let mediaDir: string
let doc: OpenApiDocument
let validator: SchemaValidator

type Owner = { userId: string; tenantId: string; cookie: string; secret: string }
let owner: Owner

/** Opérations exercées dans leur cas de succès. */
const exercised = new Set<string>()

/** Opérations qu'on ne peut pas exercer ici, avec la raison. Vide : toutes le sont. */
const NOT_EXERCISED: Record<string, string> = {}

const METHODS = ['get', 'put', 'post', 'patch', 'delete'] as const
let seq = 0

beforeAll(async () => {
  ctx = await startTestDb()
  await runMigrations(ctx.db)
  await syncLibrary(ctx.db, await readCatalog({ log: () => {} }))
  mediaDir = mkdtempSync(join(tmpdir(), 'openapi-media-'))
  t = await buildTestApp(ctx, { env: { API_RATE_LIMIT_PER_MINUTE: '10000', MEDIA_DIR: mediaDir } })
  const served = await t.app.inject({ method: 'GET', url: '/api/openapi.json' })
  expect(served.statusCode).toBe(200)
  doc = served.json() as OpenApiDocument
  validator = createSchemaValidator(doc)
  const host = await t.signUp('proprietaire-openapi@example.com')
  owner = { ...host, secret: await newKey(t, host.userId, host.tenantId, [...SCOPES]) }
}, 180_000)

afterAll(async () => {
  await t?.app.close()
  await ctx?.stop()
  if (mediaDir) rmSync(mediaDir, { recursive: true, force: true })
})

async function newKey(app: TestApp, userId: string, tenantId: string, scopes: Scope[]): Promise<string> {
  const { secret } = await app.apiKeys.create({ userId, tenantId, name: 'OpenAPI', scopes, durationDays: 90 })
  return secret
}

function findOperation(document: OpenApiDocument, operationId: string): Operation & { method: string; path: string } {
  for (const [path, item] of Object.entries(document.paths)) {
    for (const method of METHODS) {
      const operation = item[method]
      if (operation?.operationId === operationId) return { ...operation, method: method.toUpperCase(), path }
    }
  }
  throw new Error(`Opération ${operationId} absente du document`)
}

function resolve<T>(document: OpenApiDocument, node: T | Reference): T {
  if (node && typeof node === 'object' && '$ref' in node) {
    let target: unknown = document
    for (const key of node.$ref.slice(2).split('/')) target = (target as Record<string, unknown>)[key]
    return target as T
  }
  return node as T
}

function exampleValue(media: MediaType, name?: string): unknown {
  if (name !== undefined) {
    const example = media.examples?.[name]
    if (!example) throw new Error(`Exemple ${name} absent`)
    return example.value
  }
  if (media.example === undefined) throw new Error('Exemple unique absent')
  return media.example
}

/** Corps d'exemple de la requête d'une opération (exemple nommé si `name`). */
function requestExample(operationId: string, name?: string): unknown {
  const media = findOperation(doc, operationId).requestBody?.content['application/json']
  if (!media) throw new Error(`${operationId} sans corps JSON`)
  return exampleValue(media, name)
}

/** Exemple JSON de la réponse `status` d'une opération (son élément `index` pour une liste). */
function responseExample(operationId: string, status: number, index?: number): unknown {
  const response = resolve<Response>(doc, findOperation(doc, operationId).responses[String(status)]!)
  const value = exampleValue(response.content!['application/json']!)
  return index === undefined ? value : (value as unknown[])[index]
}

/** Remplace identifiants et dates, propres à chaque exécution, par des marques fixes. */
function anonymize(value: unknown): unknown {
  return JSON.parse(
    JSON.stringify(value)
      .replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g, '<id>')
      .replace(/\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z/g, '<date>'),
  )
}

type Call = {
  params?: Record<string, string>
  query?: string
  /** Corps JSON, validé contre le schéma documenté avant l'envoi. */
  body?: unknown
  headers?: Record<string, string>
  /** Corps brut (multipart, ou volontairement hors schéma pour un cas d'erreur). */
  raw?: { payload: Buffer | string; contentType: string }
  secret?: string
  /** Vrai : aucun en-tête `Authorization`. */
  anonymous?: boolean
  app?: TestApp
  document?: OpenApiDocument
}

async function call(operationId: string, options: Call = {}): Promise<LightMyRequestResponse> {
  const document = options.document ?? doc
  const operation = findOperation(document, operationId)
  const url =
    operation.path.replace(/\{(\w+)\}/g, (_m, name: string) => {
      const value = options.params?.[name]
      if (value === undefined) throw new Error(`${operationId} : paramètre ${name} manquant`)
      return encodeURIComponent(value)
    }) + (options.query ? `?${options.query}` : '')
  const headers: Record<string, string> = {
    ...(options.anonymous ? {} : { authorization: `Bearer ${options.secret ?? owner.secret}` }),
    ...options.headers,
  }
  let payload: Buffer | string | undefined
  if (options.body !== undefined) {
    const schema = operation.requestBody?.content['application/json']?.schema
    expect(schema, `${operationId} : corps non documenté`).toBeDefined()
    expect(validator.errors(schema, options.body), `${operationId} : corps envoyé hors schéma`).toBeNull()
    payload = JSON.stringify(options.body)
    headers['content-type'] = 'application/json'
  } else if (options.raw) {
    payload = options.raw.payload
    headers['content-type'] = options.raw.contentType
  }
  return (options.app ?? t).app.inject({ method: operation.method as 'GET', url, headers, payload })
}

/**
 * Vérifie qu'une réponse réelle est documentée : le statut attendu figure parmi les réponses de
 * l'opération, le type de contenu correspond, et le corps est valide contre le schéma documenté.
 */
function conforms(operationId: string, res: LightMyRequestResponse, status: number, document = doc): unknown {
  const operation = findOperation(document, operationId)
  expect(res.statusCode, `${operationId} : ${res.body.slice(0, 500)}`).toBe(status)
  const documented = operation.responses[String(status)]
  expect(documented, `${operationId} : statut ${status} non documenté`).toBeDefined()
  const response = resolve<Response>(document, documented!)
  const entries = Object.entries(response.content ?? {})
  if (entries.length === 0) {
    expect(res.body, `${operationId} : ${status} sans corps`).toBe('')
    return undefined
  }
  const [type, media] = entries[0]!
  expect(String(res.headers['content-type']), operationId).toContain(type)
  if (type !== 'application/json') return res.body
  const body = res.json()
  expect(validator.errors(media.schema, body), `${operationId} ${status} : réponse hors schéma`).toBeNull()
  return body
}

/** Succès : conforme au document, et l'opération compte comme exercée. */
function succeeds<T = Record<string, unknown>>(operationId: string, res: LightMyRequestResponse, status: number): T {
  const body = conforms(operationId, res, status)
  exercised.add(operationId)
  return body as T
}

/** Erreur : conforme au document, et identique à l'exemple documenté (nommé si `name`). */
function failsAsDocumented(
  operationId: string,
  res: LightMyRequestResponse,
  status: number,
  name?: string,
  document = doc,
): void {
  const body = conforms(operationId, res, status, document)
  const response = resolve<Response>(document, findOperation(document, operationId).responses[String(status)]!)
  expect(body, `${operationId} ${status}`).toEqual(exampleValue(response.content!['application/json']!, name))
}

/** Petite image PNG reconnue par le serveur (signature PNG en tête). */
function pngForm(bytes: Uint8Array = pngBytes(), field = 'file'): Promise<{ payload: Buffer; contentType: string }> {
  const form = new FormData()
  form.append(field, new Blob([bytes], { type: 'image/png' }), 'manchot.png')
  const request = new Request('http://local', { method: 'POST', body: form })
  return request
    .arrayBuffer()
    .then((buffer) => ({ payload: Buffer.from(buffer), contentType: request.headers.get('content-type')! }))
}

function pngBytes(size = 64): Uint8Array {
  const bytes = new Uint8Array(size)
  bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
  return bytes
}

/** État partagé par les étapes du scénario. */
const state: {
  quizId?: string
  questionIds: Record<string, string>
  mediaUrl?: string
  libraryQuizId?: string
  copiedQuizId?: string
  sessionId?: string
  memberId?: string
  invitationId?: string
} = { questionIds: {} }

describe('GET /api/openapi.json', () => {
  it('répond 200 en JSON, sans authentification, avec un cache public de 5 minutes', async () => {
    const res = await t.app.inject({ method: 'GET', url: '/api/openapi.json' })
    expect(res.statusCode).toBe(200)
    expect(res.headers['content-type']).toContain('application/json')
    expect(res.headers['cache-control']).toBe('public, max-age=300')
    expect(doc.openapi).toBe('3.1.0')
    expect(doc.info.version).toBe(API_VERSION)
    expect(doc.servers).toEqual([{ url: t.config.authUrl.replace(/\/+$/, '') }])
    expect(doc.info.description).toContain(`${t.config.access.rateLimitPerMinute} requêtes par minute`)
  })

  it("répond pareil avec une clé, qu'elle ne lit pas", async () => {
    const res = await t.app.inject({
      method: 'GET',
      url: '/api/openapi.json',
      headers: { authorization: 'Bearer pengou_inconnue' },
    })
    expect(res.statusCode).toBe(200)
    expect(res.json()).toEqual(doc)
  })

  it('rend ses textes dans la langue demandée, par ?lang= puis par Accept-Language, sans changer la structure', async () => {
    const french = await t.app.inject({ method: 'GET', url: '/api/openapi.json' })
    expect(french.headers['content-language']).toBe('fr')
    // Un cache partagé ne sert pas la langue d'un lecteur à un autre.
    expect(String(french.headers.vary)).toMatch(/accept-language/i)

    const english = await t.app.inject({ method: 'GET', url: '/api/openapi.json?lang=en' })
    expect(english.statusCode).toBe(200)
    expect(english.headers['content-language']).toBe('en')
    expect(english.headers['cache-control']).toBe('public, max-age=300')
    const en = english.json<OpenApiDocument>()
    expect(en.info.title).toBe('Pengou API')
    expect(en.info.version).toBe(API_VERSION)
    expect(en.info.description).toContain(`${t.config.access.rateLimitPerMinute} requests per minute`)
    expect(Object.keys(en.paths)).toEqual(Object.keys(doc.paths))
    expect(en.components.schemas.Quiz?.properties).toBeDefined()
    expect(Object.keys(en.components.schemas)).toEqual(Object.keys(doc.components.schemas))

    const spanish = await t.app.inject({
      method: 'GET',
      url: '/api/openapi.json',
      headers: { 'accept-language': 'es-ES,es;q=0.9,en;q=0.5' },
    })
    expect(spanish.headers['content-language']).toBe('es')
    expect(spanish.json<OpenApiDocument>().tags.map((tag) => tag.name)).toContain('Informes de partida')

    // `?lang=` l'emporte sur l'en-tête ; une langue inconnue retombe sur l'en-tête, puis sur le français.
    const forced = await t.app.inject({
      method: 'GET',
      url: '/api/openapi.json?lang=fr',
      headers: { 'accept-language': 'en' },
    })
    expect(forced.json()).toEqual(doc)
    const unknown = await t.app.inject({ method: 'GET', url: '/api/openapi.json?lang=de' })
    expect(unknown.json()).toEqual(doc)
  })

  it("n'existe pas (404) quand les clés API sont désactivées", async () => {
    const off = await buildTestApp(ctx, { env: { API_KEYS_ENABLED: 'false' } })
    const res = await off.app.inject({ method: 'GET', url: '/api/openapi.json' })
    expect(res.statusCode).toBe(404)
    await off.app.close()
  })
})

describe('conformité au réel : chaque opération dans son cas de succès', () => {
  it('Compte : whoami', async () => {
    const body = succeeds<{ workspace: { tenantId: string } }>('getWhoami', await call('getWhoami'), 200)
    expect(body.workspace.tenantId).toBe(owner.tenantId)
  })

  it('Quiz : création, lecture, liste, modification, archivage et restauration', async () => {
    const created = succeeds<{ id: string }>(
      'createQuiz',
      await call('createQuiz', { body: requestExample('createQuiz') }),
      201,
    )
    state.quizId = created.id
    const params = { id: created.id }
    succeeds('getQuiz', await call('getQuiz', { params }), 200)
    const list = succeeds<unknown[]>('listQuizzes', await call('listQuizzes'), 200)
    expect(list.length).toBeGreaterThan(0)
    succeeds('updateQuiz', await call('updateQuiz', { params, body: requestExample('updateQuiz') }), 200)
    const archived = succeeds<{ archivedAt: string | null }>('archiveQuiz', await call('archiveQuiz', { params }), 200)
    expect(archived.archivedAt).not.toBeNull()
    const archivedList = succeeds<{ id: string }[]>(
      'listQuizzes',
      await call('listQuizzes', { query: 'archived=true' }),
      200,
    )
    expect(archivedList.map((quiz) => quiz.id)).toContain(created.id)
    const restored = succeeds<{ archivedAt: string | null }>('restoreQuiz', await call('restoreQuiz', { params }), 200)
    expect(restored.archivedAt).toBeNull()
  })

  it('Questions : un ajout par type avec les exemples, liste, modifications, ordre et suppression', async () => {
    const quizId = state.quizId!
    const examples = findOperation(doc, 'createQuestion').requestBody!.content['application/json']!.examples!
    for (const name of Object.keys(examples)) {
      const created = succeeds<{ id: string; type: string }>(
        'createQuestion',
        await call('createQuestion', { params: { quizId }, body: requestExample('createQuestion', name) }),
        201,
      )
      expect(created.type).toBe(name)
      state.questionIds[name] = created.id
    }
    const listed = succeeds<{ id: string }[]>('listQuestions', await call('listQuestions', { params: { quizId } }), 200)
    expect(listed).toHaveLength(Object.keys(examples).length)

    // Chaque exemple de modification vise une question de son type.
    const updates = findOperation(doc, 'updateQuestion').requestBody!.content['application/json']!.examples!
    for (const name of Object.keys(updates)) {
      succeeds(
        'updateQuestion',
        await call('updateQuestion', {
          params: { quizId, questionId: state.questionIds[name]! },
          body: requestExample('updateQuestion', name),
        }),
        200,
      )
    }

    // L'exemple de réordonnancement porte des identifiants fictifs : on envoie ceux du quiz, inversés.
    const reversed = listed.map((question) => question.id).reverse()
    succeeds(
      'reorderQuestions',
      await call('reorderQuestions', { params: { quizId }, body: { orderedIds: reversed } }),
      200,
    )
    const reordered = succeeds<{ id: string }[]>(
      'listQuestions',
      await call('listQuestions', { params: { quizId } }),
      200,
    )
    expect(reordered.map((question) => question.id)).toEqual(reversed)

    succeeds(
      'deleteQuestion',
      await call('deleteQuestion', { params: { quizId, questionId: state.questionIds.wordcloud! } }),
      204,
    )
  })

  it("Images : envoi, puis l'image jointe à une question", async () => {
    const uploaded = succeeds<{ url: string }>('uploadMedia', await call('uploadMedia', { raw: await pngForm() }), 201)
    expect(uploaded.url.startsWith(`/uploads/${owner.tenantId}/`)).toBe(true)
    state.mediaUrl = uploaded.url
    const withImage = succeeds<{ media: string; mediaAlt: string }>(
      'createQuestion',
      await call('createQuestion', {
        params: { quizId: state.quizId! },
        body: {
          ...(requestExample('createQuestion', 'truefalse') as object),
          media: uploaded.url,
          mediaAlt: 'Un manchot sur la banquise',
        },
      }),
      201,
    )
    expect(withImage).toMatchObject({ media: uploaded.url, mediaAlt: 'Un manchot sur la banquise' })
    // La couverture d'un quiz accepte le même chemin.
    succeeds(
      'updateQuiz',
      await call('updateQuiz', { params: { id: state.quizId! }, body: { cover: uploaded.url } }),
      200,
    )
  })

  it('Bibliothèque : critères, quiz tout prêts, recherche, tirage, copie et composition', async () => {
    const meta = succeeds<{ languages: string[]; themes: { id: string }[] }>(
      'getLibraryMeta',
      await call('getLibraryMeta'),
      200,
    )
    expect(meta.languages).toContain('fr')
    const quizzes = succeeds<{ id: string }[]>(
      'listLibraryQuizzes',
      await call('listLibraryQuizzes', { query: 'language=fr&audience=adultes' }),
      200,
    )
    expect(quizzes.length).toBeGreaterThan(0)
    state.libraryQuizId = quizzes[0]!.id
    const one = succeeds<{ questions: unknown[] }>(
      'getLibraryQuiz',
      await call('getLibraryQuiz', { params: { id: state.libraryQuizId } }),
      200,
    )
    expect(one.questions.length).toBeGreaterThan(0)
    const page = succeeds<{ items: unknown[]; total: number }>(
      'searchLibraryQuestions',
      await call('searchLibraryQuestions', { query: 'language=fr&limit=20&search=ballon' }),
      200,
    )
    expect(page.items.length).toBeGreaterThan(0)
    const drawn = succeeds<{ items: unknown[] }>(
      'drawLibraryQuestions',
      await call('drawLibraryQuestions', { body: requestExample('drawLibraryQuestions') }),
      200,
    )
    expect(drawn.items).toHaveLength((requestExample('drawLibraryQuestions') as { count: number }).count)
    const copy = succeeds<{ id: string; source: unknown }>(
      'duplicateLibraryQuiz',
      await call('duplicateLibraryQuiz', { params: { id: state.libraryQuizId } }),
      201,
    )
    expect(copy.source).not.toBeNull()
    state.copiedQuizId = copy.id
    succeeds(
      'composeLibraryQuiz',
      await call('composeLibraryQuiz', { body: requestExample('composeLibraryQuiz') }),
      201,
    )
  })

  it('Quiz : suppression (de la copie, jamais jouée)', async () => {
    succeeds('deleteQuiz', await call('deleteQuiz', { params: { id: state.copiedQuizId! } }), 200)
  })

  it("Rapports de partie : liste, rapport et export CSV, identique à l'exemple documenté", async () => {
    // Partie A : la partie des exemples du document (choix multiples et sondage, Alice et Bruno).
    const quizA = succeeds<{ id: string }>(
      'createQuiz',
      await call('createQuiz', { body: requestExample('createQuiz') }),
      201,
    )
    const questionsA: Record<string, string> = {}
    for (const type of ['mcq', 'poll']) {
      const created = succeeds<{ id: string }>(
        'createQuestion',
        await call('createQuestion', { params: { quizId: quizA.id }, body: requestExample('createQuestion', type) }),
        201,
      )
      questionsA[type] = created.id
    }
    const scope = tenantScope(ctx.db, owner.tenantId)
    const sessionA = (await createGameSession(scope, { quizId: quizA.id, hostId: owner.userId, pin: '482913' }))!.id
    await setSessionStatus(ctx.db, sessionA, 'active')
    const alice = await addSessionPlayer(ctx.db, sessionA, { nickname: 'Alice', joinToken: 'openapi-alice' })
    const bruno = await addSessionPlayer(ctx.db, sessionA, { nickname: 'Bruno', joinToken: 'openapi-bruno' })
    const answer = (sessionId: string, playerId: string, questionId: string, value: unknown, isCorrect: boolean) =>
      recordAnswer(ctx.db, { sessionId, questionId, playerId, answer: value, timeMs: 4350, isCorrect, points: 0 })
    await answer(sessionA, alice.id, questionsA.mcq!, { optionIndex: 1 }, true)
    await answer(sessionA, bruno.id, questionsA.mcq!, { optionIndex: 0 }, false)
    await answer(sessionA, alice.id, questionsA.poll!, { optionIndexes: [0] }, false)
    await answer(sessionA, bruno.id, questionsA.poll!, { optionIndexes: [1] }, false)
    await setPlayerScore(ctx.db, alice.id, 900)
    await setSessionStatus(ctx.db, sessionA, 'ended')

    // Partie B : un nuage de mots, pour les champs propres à ce type.
    const quizB = succeeds<{ id: string }>('createQuiz', await call('createQuiz', { body: { title: 'Nuage' } }), 201)
    const cloud = succeeds<{ id: string }>(
      'createQuestion',
      await call('createQuestion', {
        params: { quizId: quizB.id },
        body: requestExample('createQuestion', 'wordcloud'),
      }),
      201,
    )
    const sessionB = (await createGameSession(scope, { quizId: quizB.id, hostId: owner.userId, pin: '573104' }))!.id
    const carla = await addSessionPlayer(ctx.db, sessionB, { nickname: 'Carla', joinToken: 'openapi-carla' })
    await answer(sessionB, carla.id, cloud.id, { words: ['fatigue', 'café'] }, false)
    await setSessionStatus(ctx.db, sessionB, 'abandoned')
    state.sessionId = sessionA

    const sessions = succeeds<{ id: string }[]>(
      'listSessions',
      await call('listSessions', { query: 'status=ended,abandoned&limit=10' }),
      200,
    )
    expect(sessions.map((s) => s.id)).toEqual([sessionB, sessionA])
    // La partie A est celle des exemples : seuls les identifiants et les dates diffèrent.
    expect(anonymize(sessions[1])).toEqual(anonymize(responseExample('listSessions', 200, 0)))
    const report = succeeds<{ questions: { poll: unknown }[] }>(
      'getSessionReport',
      await call('getSessionReport', { params: { sessionId: sessionA } }),
      200,
    )
    expect(anonymize(report)).toEqual(anonymize(responseExample('getSessionReport', 200)))
    const cloudReport = succeeds<{ questions: { wordcloud: { totalWords: number } | null }[] }>(
      'getSessionReport',
      await call('getSessionReport', { params: { sessionId: sessionB } }),
      200,
    )
    expect(cloudReport.questions[0]?.wordcloud?.totalWords).toBe(2)

    const csv = await call('exportSessionReport', { params: { sessionId: sessionA } })
    const text = succeeds<string>('exportSessionReport', csv, 200) as unknown as string
    expect(String(csv.headers['content-disposition'])).toBe('attachment; filename="pengou-partie-482913.csv"')
    const media = resolve<Response>(doc, findOperation(doc, 'exportSessionReport').responses['200']!).content![
      'text/csv'
    ]!
    // Le fichier réel est l'exemple documenté, précédé de la marque d'ordre des octets.
    expect(text).toBe(`\uFEFF${String(media.example)}`)
  })

  it("Espace de travail : membres, rôle, invitations et retrait d'un membre", async () => {
    const colleague = await t.signUp('collegue-openapi@example.com')
    await ensureMembership(ctx.db, colleague.userId, owner.tenantId, 'member')
    state.memberId = colleague.userId
    const tenantId = owner.tenantId

    const members = succeeds<{ members: { userId: string }[] }>(
      'listMembers',
      await call('listMembers', { params: { tenantId } }),
      200,
    )
    expect(members.members.map((m) => m.userId)).toContain(colleague.userId)
    const role = succeeds<{ role: string }>(
      'updateMemberRole',
      await call('updateMemberRole', {
        params: { tenantId, userId: colleague.userId },
        body: requestExample('updateMemberRole'),
      }),
      200,
    )
    expect(role.role).toBe('admin')

    const created = succeeds<{ invitation: { id: string; token: string } }>(
      'createInvitation',
      await call('createInvitation', { params: { tenantId }, body: requestExample('createInvitation') }),
      201,
    )
    state.invitationId = created.invitation.id
    const listed = succeeds<{ invitations: { id: string }[] }>(
      'listInvitations',
      await call('listInvitations', { params: { tenantId } }),
      200,
    )
    expect(listed.invitations.map((i) => i.id)).toContain(created.invitation.id)
    expect(listed.invitations[0]).not.toHaveProperty('token')
    const resent = succeeds<{ invitation: { token: string } }>(
      'resendInvitation',
      await call('resendInvitation', { params: { tenantId, id: created.invitation.id } }),
      200,
    )
    expect(resent.invitation.token).not.toBe(created.invitation.token)
    succeeds(
      'revokeInvitation',
      await call('revokeInvitation', { params: { tenantId, id: created.invitation.id } }),
      200,
    )

    succeeds('removeMember', await call('removeMember', { params: { tenantId, userId: colleague.userId } }), 200)
  })

  it('a exercé chaque opération documentée, hors exceptions motivées', () => {
    const all: string[] = []
    for (const item of Object.values(doc.paths)) {
      for (const method of METHODS) if (item[method]) all.push(item[method]!.operationId)
    }
    expect(all.length).toBeGreaterThan(0)
    const missing = all.filter((id) => !exercised.has(id) && !(id in NOT_EXERCISED))
    expect(missing).toEqual([])
  })
})

describe('conformité au réel : erreurs communes, identiques à leurs exemples', () => {
  it('401 INVALID_API_KEY, avec WWW-Authenticate, pour une clé inconnue ou un Bearer vide', async () => {
    const res = await call('listQuizzes', { secret: `pengou_${'a'.repeat(64)}` })
    failsAsDocumented('listQuizzes', res, 401, 'invalidKey')
    expect(res.headers['www-authenticate']).toBe('Bearer')
    const empty = await call('listQuizzes', { headers: { authorization: 'Bearer' } })
    failsAsDocumented('listQuizzes', empty, 401, 'invalidKey')
    expect(empty.headers['www-authenticate']).toBe('Bearer')
  })

  it('401 sans code ni WWW-Authenticate quand aucune clé ne porte le schéma Bearer', async () => {
    const missing = await call('listQuizzes', { anonymous: true })
    failsAsDocumented('listQuizzes', missing, 401, 'missingKey')
    expect(missing.headers['www-authenticate']).toBeUndefined()
    const basic = await call('listQuizzes', { headers: { authorization: 'Basic dXNlcjpwYXNz' } })
    failsAsDocumented('listQuizzes', basic, 401, 'missingKey')
    expect(basic.headers['www-authenticate']).toBeUndefined()
  })

  it('403 INSUFFICIENT_SCOPE, avec les permissions exigées', async () => {
    const secret = await newKey(t, owner.userId, owner.tenantId, ['library:read'])
    failsAsDocumented(
      'createQuiz',
      await call('createQuiz', { secret, body: { title: 'Interdit' } }),
      403,
      'insufficientScope',
    )
  })

  it('403 sans code pour un autre espace : en-tête x-tenant-id ou paramètre tenantId', async () => {
    const other = await createWorkspace(ctx.db, { name: `Autre espace ${++seq}`, ownerId: owner.userId })
    failsAsDocumented(
      'listQuizzes',
      await call('listQuizzes', { headers: { 'x-tenant-id': other.id } }),
      403,
      'otherTenant',
    )
    failsAsDocumented(
      'listMembers',
      await call('listMembers', { params: { tenantId: other.id } }),
      403,
      'otherWorkspace',
    )
  })

  it("403 réservé aux propriétaires : la clé d'un administrateur ne touche pas à un propriétaire", async () => {
    const admin = await t.signUp(`admin-openapi-${++seq}@example.com`)
    await ensureMembership(ctx.db, admin.userId, owner.tenantId, 'admin')
    const secret = await newKey(t, admin.userId, owner.tenantId, ['workspace:manage'])
    failsAsDocumented(
      'updateMemberRole',
      await call('updateMemberRole', {
        secret,
        params: { tenantId: owner.tenantId, userId: owner.userId },
        body: { role: 'member' },
      }),
      403,
      'ownerOnly',
    )
  })

  it('403 TERMS_ACCEPTANCE_REQUIRED tant que les nouvelles conditions ne sont pas acceptées', async () => {
    const version = '2026-10-31'
    const legal = await buildTestApp(ctx, {
      env: {
        LEGAL_TERMS_URL: 'https://quiz.example.org/cgu/',
        LEGAL_PRIVACY_URL: 'https://quiz.example.org/confidentialite/',
        LEGAL_TERMS_VERSION: version,
      },
    })
    const email = `cgu-openapi-${++seq}@example.com`
    const signUp = await legal.app.inject({
      method: 'POST',
      url: '/api/auth/sign-up/email',
      headers: { 'content-type': 'application/json' },
      payload: { email, password: TEST_PASSWORD, name: 'CGU', acceptedTermsVersion: version, ageConfirmed: true },
    })
    expect(signUp.statusCode, signUp.body).toBe(200)
    const userId = (signUp.json() as { user: { id: string } }).user.id
    const [membership] = await ctx.db
      .select({ tenantId: schema.membership.tenantId })
      .from(schema.membership)
      .where(eq(schema.membership.userId, userId))
    const secret = await newKey(legal, userId, membership!.tenantId, ['quizzes:read'])
    // Nouvelle version publiée depuis l'acceptation : simulée en ramenant la version acceptée.
    await ctx.db.update(schema.user).set({ termsVersion: '2025-01-01' }).where(eq(schema.user.id, userId))
    failsAsDocumented('getWhoami', await call('getWhoami', { app: legal, secret }), 403, 'terms')
    failsAsDocumented('listQuizzes', await call('listQuizzes', { app: legal, secret }), 403, 'terms')
    await legal.app.close()
  })

  it('429 RATE_LIMITED au-delà de la limite de la clé, avec Retry-After', async () => {
    const limited = await buildTestApp(ctx, { env: { API_RATE_LIMIT_PER_MINUTE: '1' } })
    const secret = await newKey(limited, owner.userId, owner.tenantId, ['quizzes:read'])
    expect((await call('listQuizzes', { app: limited, secret })).statusCode).toBe(200)
    const res = await call('listQuizzes', { app: limited, secret })
    failsAsDocumented('listQuizzes', res, 429, 'key')
    expect(Number(res.headers['retry-after'])).toBeGreaterThan(0)
    await limited.app.close()
  })

  it('429 de la limite par adresse IP, sans code', async () => {
    const limited = await buildTestApp(ctx, { env: { RATE_LIMIT_MAX: '1' } })
    await call('listQuizzes', { app: limited })
    const res = await call('listQuizzes', { app: limited })
    failsAsDocumented('listQuizzes', res, 429, 'ip')
    expect(Number(res.headers['retry-after'])).toBeGreaterThan(0)
    await limited.app.close()
  })

  it("403 des limites de création : adresse non confirmée, puis plafond de l'espace", async () => {
    const unverified = await buildTestApp(ctx, { env: { MEDIA_DIR: mediaDir }, mailer: new MemoryMailer() })
    const host = await unverified.signUp(`non-confirme-openapi-${++seq}@example.com`)
    const secret = await newKey(unverified, host.userId, host.tenantId, ['quizzes:write'])
    const create = () => call('createQuiz', { app: unverified, secret, body: { title: 'Quiz' } })
    expect((await create()).statusCode).toBe(201)
    failsAsDocumented('createQuiz', await create(), 403, 'quota')
    await unverified.app.close()

    const capped = await buildTestApp(ctx, { env: { QUIZ_MAX_PER_WORKSPACE: '1' } })
    const cappedDoc = (await capped.app.inject({ method: 'GET', url: '/api/openapi.json' })).json() as OpenApiDocument
    const other = await capped.signUp(`plafond-openapi-${++seq}@example.com`)
    const cappedSecret = await newKey(capped, other.userId, other.tenantId, ['quizzes:write'])
    const createCapped = () =>
      call('createQuiz', { app: capped, document: cappedDoc, secret: cappedSecret, body: { title: 'Quiz' } })
    expect((await createCapped()).statusCode).toBe(201)
    failsAsDocumented('createQuiz', await createCapped(), 403, 'workspaceCap', cappedDoc)
    await capped.app.close()
  })
})

describe('conformité au réel : erreurs propres aux opérations, identiques à leurs exemples', () => {
  const unknown = () => randomUUID()

  it('corps JSON vide ou mal formé : 400 de Fastify, de la forme annoncée par la description générale', async () => {
    const json = 'application/json'
    const malformed = await call('createQuiz', { raw: { payload: '{"title":', contentType: json } })
    conforms('createQuiz', malformed, 400)
    expect(malformed.json()).toMatchObject({
      statusCode: 400,
      code: 'FST_ERR_CTP_INVALID_JSON_BODY',
      error: 'Bad Request',
    })
    const empty = await call('archiveQuiz', { params: { id: state.quizId! }, headers: { 'content-type': json } })
    expect(empty.statusCode).toBe(400)
    expect(empty.json()).toMatchObject({ statusCode: 400, code: 'FST_ERR_CTP_EMPTY_JSON_BODY', error: 'Bad Request' })
    expect(doc.info.description).toContain('FST_ERR_')
  })

  it('Quiz et questions', async () => {
    const quizId = state.quizId!
    failsAsDocumented('getQuiz', await call('getQuiz', { params: { id: unknown() } }), 404)
    failsAsDocumented(
      'createQuiz',
      await call('createQuiz', { raw: { payload: '{}', contentType: 'application/json' } }),
      400,
    )
    failsAsDocumented(
      'updateQuiz',
      await call('updateQuiz', {
        params: { id: quizId },
        raw: { payload: '{"title":"  "}', contentType: 'application/json' },
      }),
      400,
    )
    failsAsDocumented(
      'createQuestion',
      await call('createQuestion', {
        params: { quizId },
        raw: {
          payload: JSON.stringify({ type: 'mcq', prompt: 'Vide ?', timeLimit: 20, payload: { options: [] } }),
          contentType: 'application/json',
        },
      }),
      400,
    )
    failsAsDocumented(
      'updateQuestion',
      await call('updateQuestion', { params: { quizId, questionId: unknown() }, body: { timeLimit: 10 } }),
      404,
    )
    failsAsDocumented(
      'reorderQuestions',
      await call('reorderQuestions', {
        params: { quizId },
        raw: { payload: '{"orderedIds":"x"}', contentType: 'application/json' },
      }),
      400,
    )
    failsAsDocumented(
      'reorderQuestions',
      await call('reorderQuestions', { params: { quizId }, body: { orderedIds: [] } }),
      404,
    )
    failsAsDocumented('listQuestions', await call('listQuestions', { params: { quizId: unknown() } }), 404)

    // Quiz déjà joué : la partie le référence, la suppression est refusée et le quiz reste.
    const played = succeeds<{ id: string }>('createQuiz', await call('createQuiz', { body: { title: 'Joué' } }), 201)
    const answered = succeeds<{ id: string }>(
      'createQuestion',
      await call('createQuestion', { params: { quizId: played.id }, body: requestExample('createQuestion', 'mcq') }),
      201,
    )
    const session = await createGameSession(tenantScope(ctx.db, owner.tenantId), {
      quizId: played.id,
      hostId: owner.userId,
      pin: '618033',
    })
    const player = await addSessionPlayer(ctx.db, session!.id, { nickname: 'Ada', joinToken: 'openapi-repondu' })
    await recordAnswer(ctx.db, {
      sessionId: session!.id,
      questionId: answered.id,
      playerId: player.id,
      answer: { optionIndex: 1 },
      timeMs: 1000,
      isCorrect: true,
      points: 0,
    })
    failsAsDocumented('deleteQuiz', await call('deleteQuiz', { params: { id: played.id } }), 409)
    // Question qui a reçu des réponses : même refus, la question reste.
    failsAsDocumented(
      'deleteQuestion',
      await call('deleteQuestion', { params: { quizId: played.id, questionId: answered.id } }),
      409,
    )
    expect((await call('listQuestions', { params: { quizId: played.id } })).json()).toHaveLength(1)
    expect((await call('getQuiz', { params: { id: played.id } })).statusCode).toBe(200)
  })

  it('Bibliothèque', async () => {
    failsAsDocumented('listLibraryQuizzes', await call('listLibraryQuizzes', { query: 'difficulty=impossible' }), 400)
    failsAsDocumented('searchLibraryQuestions', await call('searchLibraryQuestions', { query: 'limit=beaucoup' }), 400)
    failsAsDocumented('getLibraryQuiz', await call('getLibraryQuiz', { params: { id: 'quiz-inconnu' } }), 404)
    failsAsDocumented(
      'drawLibraryQuestions',
      await call('drawLibraryQuestions', {
        raw: { payload: JSON.stringify({ count: LIBRARY_LIMITS.drawMax + 1 }), contentType: 'application/json' },
      }),
      400,
    )
    failsAsDocumented(
      'composeLibraryQuiz',
      await call('composeLibraryQuiz', {
        raw: {
          payload: JSON.stringify({ title: 'Doublon', questionIds: ['oqdb-0467-2', 'oqdb-0467-2'] }),
          contentType: 'application/json',
        },
      }),
      400,
    )
    failsAsDocumented(
      'composeLibraryQuiz',
      await call('composeLibraryQuiz', { body: { title: 'Inconnue', questionIds: ['question-inconnue'] } }),
      404,
    )
  })

  it('Images', async () => {
    failsAsDocumented(
      'uploadMedia',
      await call('uploadMedia', { raw: { payload: '{}', contentType: 'application/json' } }),
      400,
    )
    const notAnImage = new TextEncoder().encode("ceci n'est pas une image")
    failsAsDocumented('uploadMedia', await call('uploadMedia', { raw: await pngForm(notAnImage) }), 415, 'format')
    failsAsDocumented(
      'uploadMedia',
      await call('uploadMedia', { raw: await pngForm(pngBytes(2 * 1024 * 1024 + 1)) }),
      413,
    )
  })

  it('Rapports de partie', async () => {
    failsAsDocumented('getSessionReport', await call('getSessionReport', { params: { sessionId: unknown() } }), 404)
    failsAsDocumented(
      'exportSessionReport',
      await call('exportSessionReport', { params: { sessionId: unknown() } }),
      404,
    )
  })

  it('Espace de travail', async () => {
    const tenantId = owner.tenantId
    failsAsDocumented('listMembers', await call('listMembers', { params: { tenantId: 'pas-un-uuid' } }), 400)
    failsAsDocumented(
      'updateMemberRole',
      await call('updateMemberRole', {
        params: { tenantId, userId: owner.userId },
        raw: { payload: '{"role":"chef"}', contentType: 'application/json' },
      }),
      400,
    )
    failsAsDocumented(
      'updateMemberRole',
      await call('updateMemberRole', { params: { tenantId, userId: 'inconnu' }, body: { role: 'admin' } }),
      404,
    )
    failsAsDocumented(
      'updateMemberRole',
      await call('updateMemberRole', { params: { tenantId, userId: owner.userId }, body: { role: 'member' } }),
      409,
    )
    failsAsDocumented('removeMember', await call('removeMember', { params: { tenantId, userId: owner.userId } }), 409)
    failsAsDocumented('removeMember', await call('removeMember', { params: { tenantId, userId: 'inconnu' } }), 404)
    failsAsDocumented(
      'createInvitation',
      await call('createInvitation', {
        params: { tenantId },
        raw: { payload: '{"email":"pas-une-adresse"}', contentType: 'application/json' },
      }),
      400,
      'email',
    )
    failsAsDocumented(
      'createInvitation',
      await call('createInvitation', {
        params: { tenantId },
        raw: { payload: '{"email":"futur-proprietaire@example.com","role":"owner"}', contentType: 'application/json' },
      }),
      400,
      'role',
    )
    failsAsDocumented('resendInvitation', await call('resendInvitation', { params: { tenantId, id: unknown() } }), 404)
    failsAsDocumented('revokeInvitation', await call('revokeInvitation', { params: { tenantId, id: unknown() } }), 404)
  })
})

describe('conformité au réel : bornes écrites dans le document', () => {
  it('tirage : de 1 au maximum documenté, et pas plus de questions écartées que documenté', async () => {
    const atMax = await call('drawLibraryQuestions', { body: { count: LIBRARY_LIMITS.drawMax } })
    expect(atMax.statusCode).toBe(200)
    expect((atMax.json() as { items: unknown[] }).items).toHaveLength(LIBRARY_LIMITS.drawMax)
    const exclude = Array.from({ length: LIBRARY_LIMITS.excludeMax }, (_, i) => `x${i}`)
    expect((await call('drawLibraryQuestions', { body: { count: 1, excludeIds: exclude } })).statusCode).toBe(200)
    const tooMany = await call('drawLibraryQuestions', {
      raw: { payload: JSON.stringify({ count: 1, excludeIds: [...exclude, 'x'] }), contentType: 'application/json' },
    })
    expect(tooMany.statusCode).toBe(400)
  })

  it('recherche : taille de page par défaut, ramenée au maximum, et critère texte borné', async () => {
    const page = async (query: string) =>
      ((await call('searchLibraryQuestions', { query })).json() as { items: unknown[] }).items.length
    expect(await page('')).toBe(LIBRARY_LIMITS.searchDefault)
    expect(await page('limit=0')).toBe(LIBRARY_LIMITS.searchDefault)
    expect(await page(`limit=${LIBRARY_LIMITS.searchMax + 50}`)).toBe(LIBRARY_LIMITS.searchMax)
    const long = 'a'.repeat(LIBRARY_LIMITS.filterText + 1)
    expect((await call('searchLibraryQuestions', { query: `search=${long}` })).statusCode).toBe(400)
    expect((await call('searchLibraryQuestions', { query: `search=${long.slice(1)}` })).statusCode).toBe(200)
  })

  it('composition : pas plus de questions que documenté', async () => {
    const ids = Array.from({ length: LIBRARY_LIMITS.composeMax + 1 }, (_, i) => `q${i}`)
    const res = await call('composeLibraryQuiz', {
      raw: { payload: JSON.stringify({ title: 'Trop', questionIds: ids }), contentType: 'application/json' },
    })
    expect(res.statusCode).toBe(400)
    expect((res.json() as { error: string }).error).toContain(String(LIBRARY_LIMITS.composeMax))
  })

  it('parties : taille de liste par défaut et ramenée au maximum documentés', async () => {
    const quiz = await call('createQuiz', { body: { title: 'Quiz des bornes' } })
    const quizId = (quiz.json() as { id: string }).id
    const scope = tenantScope(ctx.db, owner.tenantId)
    for (let i = 0; i <= REPORT_LIMITS.listMax; i++) {
      await createGameSession(scope, { quizId, hostId: owner.userId, pin: String(100_000 + i) })
    }
    const count = async (query: string) => ((await call('listSessions', { query })).json() as unknown[]).length
    expect(await count('')).toBe(REPORT_LIMITS.listDefault)
    expect(await count(`limit=${REPORT_LIMITS.listMax + 50}`)).toBe(REPORT_LIMITS.listMax)
  })
})

describe('conformité au réel : précisions de la description générale et des opérations', () => {
  const FOREIGN = { origin: 'https://site-tiers.example' }

  it('403 « Origine non autorisée. » sur une requête qui modifie, même avec une clé valide ; rien sur une lecture', async () => {
    const quiz = succeeds<{ id: string }>('createQuiz', await call('createQuiz', { body: { title: 'Origine' } }), 201)
    failsAsDocumented(
      'createQuiz',
      await call('createQuiz', { body: { title: 'Refusé' }, headers: FOREIGN }),
      403,
      'origin',
    )
    failsAsDocumented(
      'updateQuiz',
      await call('updateQuiz', { params: { id: quiz.id }, body: { title: 'Refusé' }, headers: FOREIGN }),
      403,
      'origin',
    )
    failsAsDocumented(
      'deleteQuiz',
      await call('deleteQuiz', { params: { id: quiz.id }, headers: FOREIGN }),
      403,
      'origin',
    )
    failsAsDocumented(
      'drawLibraryQuestions',
      await call('drawLibraryQuestions', { body: { count: 1 }, headers: FOREIGN }),
      403,
      'origin',
    )
    expect((await call('listQuizzes', { headers: FOREIGN })).statusCode).toBe(200)
    expect(doc.info.description).toContain('Origine non autorisée.')
  })

  it('400 de corps JSON vide sur une suppression, et 413 au-delà de 1 Mio, comme la description générale le dit', async () => {
    const quiz = succeeds<{ id: string }>('createQuiz', await call('createQuiz', { body: { title: 'Corps' } }), 201)
    const empty = await call('deleteQuiz', { params: { id: quiz.id }, headers: { 'content-type': 'application/json' } })
    expect(empty.statusCode).toBe(400)
    expect(empty.json()).toMatchObject({ code: 'FST_ERR_CTP_EMPTY_JSON_BODY' })
    const big = await call('createQuiz', {
      raw: {
        payload: JSON.stringify({ title: 'Gros', description: 'x'.repeat(1024 * 1024) }),
        contentType: 'application/json',
      },
    })
    expect(big.statusCode).toBe(413)
    expect(big.json()).toMatchObject({
      statusCode: 413,
      code: 'FST_ERR_CTP_BODY_TOO_LARGE',
      error: 'Payload Too Large',
    })
    for (const code of ['FST_ERR_CTP_EMPTY_JSON_BODY', 'FST_ERR_CTP_BODY_TOO_LARGE', 'suppressions comprises']) {
      expect(doc.info.description).toContain(code)
    }
  })

  it('image en binaire brut : 415 de Fastify ; nom du champ de fichier libre', async () => {
    failsAsDocumented(
      'uploadMedia',
      await call('uploadMedia', { raw: { payload: Buffer.from(pngBytes()), contentType: 'image/png' } }),
      415,
      'notMultipart',
    )
    succeeds('uploadMedia', await call('uploadMedia', { raw: await pngForm(pngBytes(), 'image') }), 201)
  })

  it('longueurs comptées en unités UTF-16 : 101 émojis dépassent un titre de 200', async () => {
    const res = await call('createQuiz', {
      raw: { payload: JSON.stringify({ title: '😀'.repeat(101) }), contentType: 'application/json' },
    })
    expect(res.statusCode).toBe(400)
    expect(res.json()).toEqual({ error: 'Le titre est trop long (200 caractères max).' })
    expect(doc.info.description).toContain('UTF-16')
  })

  it("identifiant fait d'espaces refusé dans excludeIds et questionIds, et par le schéma", async () => {
    const draw = await call('drawLibraryQuestions', {
      raw: { payload: JSON.stringify({ count: 1, excludeIds: [' '] }), contentType: 'application/json' },
    })
    expect(draw.statusCode).toBe(400)
    const compose = await call('composeLibraryQuiz', {
      raw: { payload: JSON.stringify({ title: 'Blanc', questionIds: [' '] }), contentType: 'application/json' },
    })
    expect(compose.statusCode).toBe(400)
    const schemas = doc.components.schemas
    expect(validator.errors(schemas.TirageBibliotheque!.properties!.excludeIds as never, [' '])).not.toBeNull()
    expect(validator.errors(schemas.CompositionBibliotheque!.properties!.questionIds as never, [' '])).not.toBeNull()
  })

  it('PATCH avec un corps vide met quand même à jour updatedAt', async () => {
    const quiz = succeeds<{ id: string; updatedAt: string }>(
      'createQuiz',
      await call('createQuiz', { body: { title: 'Date' } }),
      201,
    )
    await new Promise((resolve) => setTimeout(resolve, 20))
    const patched = succeeds<{ updatedAt: string }>(
      'updateQuiz',
      await call('updateQuiz', { params: { id: quiz.id }, body: {} }),
      200,
    )
    expect(Date.parse(patched.updatedAt)).toBeGreaterThan(Date.parse(quiz.updatedAt))
    const description = findOperation(doc, 'updateQuiz').description
    expect(description).toContain('`updatedAt`')
    expect(description).not.toContain('un corps vide ne change rien')
  })

  it("403 d'espace d'images plein, au quota réel de l'instance", async () => {
    const small = await buildTestApp(ctx, { env: { MEDIA_DIR: mediaDir, MEDIA_QUOTA_MB: '1' } })
    try {
      const smallDoc = (await small.app.inject({ method: 'GET', url: '/api/openapi.json' })).json() as OpenApiDocument
      const host = await small.signUp(`quota-images-openapi-${++seq}@example.com`)
      const secret = await newKey(small, host.userId, host.tenantId, ['media:write'])
      const res = await call('uploadMedia', {
        app: small,
        document: smallDoc,
        secret,
        raw: await pngForm(pngBytes(1536 * 1024)),
      })
      failsAsDocumented('uploadMedia', res, 403, 'full', smallDoc)
      expect(res.json()).toEqual({ error: 'Espace images du workspace plein (1 Mo max).' })
    } finally {
      await small.app.close()
    }
  })

  it("403 réservé aux propriétaires du retrait d'un membre, avec son propre message", async () => {
    const admin = await t.signUp(`admin-retrait-openapi-${++seq}@example.com`)
    await ensureMembership(ctx.db, admin.userId, owner.tenantId, 'admin')
    const secret = await newKey(t, admin.userId, owner.tenantId, ['workspace:manage'])
    const res = await call('removeMember', { secret, params: { tenantId: owner.tenantId, userId: owner.userId } })
    failsAsDocumented('removeMember', res, 403, 'ownerOnly')
    expect(res.json()).toEqual({ error: 'Seul un owner peut retirer un owner.' })
  })
})
