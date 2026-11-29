import { describe, expect, it } from 'vitest'
import { questionTypes } from '@splootlabs/quiz'
import { SCOPE_LABELS, SCOPES } from '@splootlabs/shared'
import { INTERNAL_ERROR_MESSAGE } from '../app.js'
import { ROUTE_INVENTORY } from '../testing/route-inventory.fixture.js'
import { createSchemaValidator } from '../testing/openapi-validator.js'
import { API_VERSION, buildOpenApiDocument } from './document.js'
import { TAG_NAMES, type MediaType, type Operation, type Parameter, type Response } from './types.js'

const document = buildOpenApiDocument({
  baseUrl: 'https://quiz.example.org/',
  rateLimitPerMinute: 77,
  quizMaxPerWorkspace: 500,
  mediaQuotaBytes: 42 * 1024 * 1024,
})

const METHODS = ['get', 'put', 'post', 'patch', 'delete'] as const

/** Opérations du document : "MÉTHODE chemin" (chemin au format OpenAPI) vers l'opération. */
function documentedOperations(): Map<string, Operation & { path: string }> {
  const operations = new Map<string, Operation & { path: string }>()
  for (const [path, item] of Object.entries(document.paths)) {
    for (const method of METHODS) {
      const operation = item[method]
      if (operation) operations.set(`${method.toUpperCase()} ${path}`, { ...operation, path })
    }
  }
  return operations
}

/** Routes de l'inventaire ouvertes aux clés, chemin Fastify `:param` converti en `{param}`. */
function inventoryRoutesOpenToKeys(): Map<string, readonly string[]> {
  const routes = new Map<string, readonly string[]>()
  for (const [key, scopes] of Object.entries(ROUTE_INVENTORY)) {
    if (scopes === null) continue
    const [method, path] = key.split(' ') as [string, string]
    routes.set(`${method} ${path.replace(/:(\w+)/g, '{$1}')}`, scopes)
  }
  return routes
}

/** Résout un pointeur JSON local (`#/a/b`) dans le document. */
function resolvePointer(ref: string): unknown {
  if (!ref.startsWith('#/')) return undefined
  let node: unknown = document
  for (const raw of ref.slice(2).split('/')) {
    const key = raw.replace(/~1/g, '/').replace(/~0/g, '~')
    if (node === null || typeof node !== 'object' || !Object.hasOwn(node, key)) return undefined
    node = (node as Record<string, unknown>)[key]
  }
  return node
}

/** Parcourt le document et rend chaque valeur avec son chemin. */
function* walk(node: unknown, path: string[] = []): Generator<{ path: string[]; key: string; value: unknown }> {
  if (node === null || typeof node !== 'object') return
  for (const [key, value] of Object.entries(node)) {
    yield { path, key, value }
    yield* walk(value, [...path, key])
  }
}

function resolveResponse(response: Response | { $ref: string }): Response {
  return '$ref' in response ? (resolvePointer(response.$ref) as Response) : response
}

const validator = createSchemaValidator(document)

describe("document OpenAPI : synchronisation avec l'inventaire des routes", () => {
  it('documente chaque route ouverte aux clés, avec exactement ses permissions', () => {
    const operations = documentedOperations()
    for (const [key, scopes] of inventoryRoutesOpenToKeys()) {
      const operation = operations.get(key)
      expect(operation, `${key} doit figurer dans le document`).toBeDefined()
      expect(operation?.['x-pengou-scopes'], `${key} : x-pengou-scopes`).toEqual([...scopes])
    }
  })

  it("ne documente aucune opération absente de l'inventaire ou fermée aux clés", () => {
    const inventory = inventoryRoutesOpenToKeys()
    for (const key of documentedOperations().keys()) {
      expect(inventory.has(key), `${key} n'est pas une route ouverte aux clés`).toBe(true)
    }
  })
})

describe('document OpenAPI : forme et cohérence interne', () => {
  it("porte l'en-tête attendu : version d'OpenAPI, du contrat d'API, adresse de l'instance et libellés des permissions", () => {
    expect(document.openapi).toBe('3.1.0')
    // Version du contrat décrit par docs/api.md, pas celle de l'application.
    expect(API_VERSION).toMatch(/^\d+\.\d+\.\d+$/)
    expect(document.info.version).toBe(API_VERSION)
    expect(document.info.version).toBe('1.1.0')
    expect(document.info.title.length).toBeGreaterThan(0)
    expect(document.info.description).toContain('77 requêtes par minute')
    expect(document.info.description).toContain(`{"error": "${INTERNAL_ERROR_MESSAGE}"}`)
    expect(document.servers).toEqual([{ url: 'https://quiz.example.org' }])
    expect(document['x-pengou-scope-labels']).toEqual(SCOPE_LABELS)
    expect(Object.keys(document['x-pengou-scope-labels'])).toEqual([...SCOPES])
    expect(document.components.securitySchemes.apiKey).toMatchObject({ type: 'http', scheme: 'bearer' })
  })

  it("déclare les étiquettes dans l'ordre d'affichage, chacune décrite et utilisée", () => {
    expect(document.tags.map((tag) => tag.name)).toEqual([...TAG_NAMES])
    const used = new Set([...documentedOperations().values()].map((operation) => operation.tags[0]))
    for (const tag of document.tags) {
      expect(tag.description.length, tag.name).toBeGreaterThan(0)
      expect(used.has(tag.name), `${tag.name} n'est portée par aucune opération`).toBe(true)
    }
  })

  it('résout toute référence $ref', () => {
    for (const { path, key, value } of walk(document)) {
      if (key !== '$ref') continue
      expect(resolvePointer(String(value)), `${path.join('/')} : ${String(value)}`).toBeDefined()
    }
  })

  it('donne à chaque opération un identifiant unique, une étiquette, un résumé, une description et un succès', () => {
    const ids = new Set<string>()
    for (const [key, operation] of documentedOperations()) {
      expect(operation.operationId, key).toMatch(/^[a-z][a-zA-Z0-9]*$/)
      expect(ids.has(operation.operationId), `${operation.operationId} en double`).toBe(false)
      ids.add(operation.operationId)
      expect(operation.tags, key).toHaveLength(1)
      expect(TAG_NAMES, key).toContain(operation.tags[0])
      expect(operation.summary, key).toMatch(/^\S[^\n]*[^.\s]$/)
      expect(operation.description.trim().length, key).toBeGreaterThan(0)
      expect(operation.security, key).toEqual([{ apiKey: [] }])
      for (const scope of operation['x-pengou-scopes']) expect(SCOPES, key).toContain(scope)
      const statuses = Object.keys(operation.responses)
      expect(
        statuses.some((status) => /^2\d\d$/.test(status)),
        `${key} sans succès`,
      ).toBe(true)
      for (const status of statuses) expect(status, key).toMatch(/^[1-5]\d\d$/)
    }
    expect(ids.size).toBe(inventoryRoutesOpenToKeys().size)
  })

  it('référence les erreurs communes dans components.responses', () => {
    for (const [key, operation] of documentedOperations()) {
      expect(operation.responses['401'], key).toEqual({ $ref: '#/components/responses/CleInvalide' })
      expect(operation.responses['403'], key).toHaveProperty('$ref')
      expect(operation.responses['429'], key).toHaveProperty('$ref')
      const forbidden = resolveResponse(operation.responses['403']!)
      const forbiddenExamples = Object.keys(forbidden.content?.['application/json']?.examples ?? {})
      expect(forbiddenExamples, `${key} : 403`).toContain('terms')
      // Une route sans permission (whoami) ne peut pas refuser une clé pour permission manquante.
      if (operation['x-pengou-scopes'].length > 0)
        expect(forbiddenExamples, `${key} : 403`).toContain('insufficientScope')
      // La garde d'origine ne refuse que les requêtes qui modifient : POST, PUT, PATCH, DELETE.
      if (key.startsWith('GET ')) expect(forbiddenExamples, `${key} : 403`).not.toContain('origin')
      else expect(forbiddenExamples, `${key} : 403`).toContain('origin')
      const tooMany = resolveResponse(operation.responses['429']!)
      expect(tooMany.headers, `${key} : 429`).toHaveProperty('Retry-After')
    }
  })

  it('décrit chaque paramètre, et chaque {paramètre} du chemin', () => {
    for (const [key, operation] of documentedOperations()) {
      const parameters: Parameter[] = operation.parameters ?? []
      const inPath = [...operation.path.matchAll(/\{(\w+)\}/g)].map((match) => match[1])
      const described = parameters.filter((parameter) => parameter.in === 'path').map((parameter) => parameter.name)
      expect(described.sort(), key).toEqual([...inPath].sort())
      for (const parameter of parameters) {
        expect(parameter.description.length, `${key} ${parameter.name}`).toBeGreaterThan(0)
        expect(parameter.schema, `${key} ${parameter.name}`).toBeDefined()
        if (parameter.in === 'path') expect(parameter.required, `${key} ${parameter.name}`).toBe(true)
      }
    }
  })

  it('ferme les contenus de question des requêtes, ouvre ceux des réponses et y exige les champs toujours rendus', () => {
    const request = { $ref: '#/components/schemas/ContenuDeQuestion' }
    const question = { $ref: '#/components/schemas/Question' }
    const base = {
      id: '0b8f2a4e-6a43-4f7e-9d0c-2f8f5a1b7c11',
      quizId: '0b8f2a4e-6a43-4f7e-9d0c-2f8f5a1b7c12',
      tenantId: '0b8f2a4e-6a43-4f7e-9d0c-2f8f5a1b7c13',
      prompt: 'Énoncé',
      media: null,
      mediaAlt: null,
      timeLimit: 20,
      readingTime: 6,
      orderIndex: 0,
      source: null,
      createdAt: '2026-11-14T09:12:03.512Z',
    }
    // Un champ ajouté plus tard au contenu ne casse pas un client qui valide les réponses.
    expect(validator.errors(request, { correct: true, indice: 'x' })).not.toBeNull()
    expect(
      validator.errors(question, { ...base, type: 'truefalse', payload: { correct: true, indice: 'x' } }),
    ).toBeNull()
    // `caseSensitive` et `multiple` sont toujours rendus : obligatoires en réponse, facultatifs en requête.
    expect(validator.errors(request, { answers: ['a'] })).toBeNull()
    expect(validator.errors(question, { ...base, type: 'text', payload: { answers: ['a'] } })).not.toBeNull()
    expect(
      validator.errors(question, { ...base, type: 'text', payload: { answers: ['a'], caseSensitive: false } }),
    ).toBeNull()
    expect(
      validator.errors(question, { ...base, type: 'poll', payload: { options: [{ label: 'A' }, { label: 'B' }] } }),
    ).not.toBeNull()
  })

  it("donne dans l'exemple du 403 d'images le quota de l'instance", () => {
    const image = resolveResponse(document.paths['/api/media']!.post!.responses['403']!)
    expect(image.content?.['application/json']?.examples?.full?.value).toEqual({
      error: 'Espace images du workspace plein (42 Mo max).',
    })
  })

  it("donne à l'exemple ownerOnly du retrait le message du retrait, et à celui du rôle le message du rôle", () => {
    const ownerOnly = (path: string, method: 'patch' | 'delete') =>
      resolveResponse(document.paths[path]![method]!.responses['403']!).content?.['application/json']?.examples
        ?.ownerOnly?.value
    const member = '/api/workspaces/{tenantId}/members/{userId}'
    expect(ownerOnly(member, 'delete')).toEqual({ error: 'Seul un owner peut retirer un owner.' })
    expect(ownerOnly(member, 'patch')).toEqual({ error: 'Seul un owner peut gérer les rôles owner.' })
  })

  it('valide réellement : un quiz incomplet, un contenu de deux types ou un mot-clé inconnu sont refusés', () => {
    const quiz = { $ref: '#/components/schemas/Quiz' }
    expect(validator.errors(quiz, { id: 'pas-un-uuid', title: 'x' })).toMatch(/format|required/)
    const content = { $ref: '#/components/schemas/ContenuDeQuestion' }
    expect(validator.errors(content, { correct: true })).toBeNull()
    expect(validator.errors(content, { correct: true, options: [] })).not.toBeNull()
    // Un objet vide est un contenu valide de nuage de mots comme de questions de la salle.
    expect(validator.errors(content, {})).toBeNull()
    expect(() => validator.errors({ type: 'string', exemple: 'x' }, 'x')).toThrow()
  })

  it('compile chaque schéma des composants en JSON Schema 2020-12 strict', () => {
    for (const name of Object.keys(document.components.schemas)) {
      expect(() => validator.errors({ $ref: `#/components/schemas/${name}` }, null), name).not.toThrow()
    }
  })

  it('donne un exemple valide à chaque corps JSON de requête et de réponse', () => {
    const check = (where: string, mediaType: MediaType) => {
      const examples = mediaType.examples
        ? Object.entries(mediaType.examples).map(([name, example]) => [name, example.value] as const)
        : [['example', mediaType.example] as const]
      expect(examples.length, where).toBeGreaterThan(0)
      for (const [name, value] of examples) {
        expect(value, `${where} : ${name}`).toBeDefined()
        expect(validator.errors(mediaType.schema, value), `${where} : ${name}`).toBeNull()
      }
    }
    for (const [key, operation] of documentedOperations()) {
      const json = operation.requestBody?.content['application/json']
      if (json) check(`${key} corps`, json)
      for (const [status, response] of Object.entries(operation.responses)) {
        if ('$ref' in response) continue
        for (const [type, mediaType] of Object.entries(response.content ?? {}))
          check(`${key} ${status} ${type}`, mediaType)
      }
    }
    for (const [name, response] of Object.entries(document.components.responses)) {
      for (const [type, mediaType] of Object.entries(response.content ?? {})) check(`${name} ${type}`, mediaType)
    }
  })

  it("exprime le contenu d'une question par une variante titrée par type, avec un exemple par type", () => {
    const types = Object.keys(questionTypes)
    const create = document.paths['/api/quizzes/{quizId}/questions']?.post?.requestBody?.content['application/json']
    const update =
      document.paths['/api/quizzes/{quizId}/questions/{questionId}']?.patch?.requestBody?.content['application/json']
    expect(Object.keys(create?.examples ?? {})).toEqual(types)
    expect(Object.keys(update?.examples ?? {})).toEqual(types)
    const variants = document.components.schemas.NouvelleQuestion?.oneOf as { title?: string }[]
    expect(variants).toHaveLength(types.length)
    for (const variant of variants) expect(variant.title?.length).toBeGreaterThan(0)
    const contents = document.components.schemas.ContenuDeQuestion?.anyOf as { $ref: string }[]
    expect(contents).toHaveLength(types.length)
    for (const content of contents) {
      expect((resolvePointer(content.$ref) as { title?: string }).title?.length, content.$ref).toBeGreaterThan(0)
    }
  })

  it('écrit ses textes sans tiret long, gras, point médian ni mise en forme autre que le code', () => {
    for (const { path, key, value } of walk(document)) {
      if (!['description', 'summary', 'title'].includes(key) || typeof value !== 'string') continue
      const where = [...path, key].join('/')
      expect(value, where).not.toMatch(/[—–·]|\*\*|\]\(|^\s*[-*#]\s/m)
      expect(value, where).not.toMatch(/[‘’“”]/)
    }
  })
})
