/**
 * Lecture de la description OpenAPI servie par l'instance (`GET /api/openapi.json`) pour la page de
 * documentation. Types volontairement lâches : la page affiche ce que le serveur décrit, elle ne
 * valide pas le document. Les fonctions se testent sans rendu ; les libellés qu'elles écrivent (types,
 * contraintes, rubrique de repli) sont dans la langue courante, lue à l'appel. Les textes du document,
 * eux, arrivent déjà traduits par le serveur.
 */

import type { Lang } from '@splootlabs/shared/i18n'
import type { WebKey } from '../i18n/catalog'
import { t, tp } from '../i18n/t'

export interface OpenApiSchema {
  $ref?: string
  type?: string | string[]
  title?: string
  description?: string
  properties?: Record<string, OpenApiSchema>
  required?: string[]
  items?: OpenApiSchema
  oneOf?: OpenApiSchema[]
  anyOf?: OpenApiSchema[]
  allOf?: OpenApiSchema[]
  enum?: unknown[]
  const?: unknown
  format?: string
  default?: unknown
  minimum?: number
  maximum?: number
  exclusiveMinimum?: number
  exclusiveMaximum?: number
  minLength?: number
  maxLength?: number
  minItems?: number
  maxItems?: number
}

export interface OpenApiExample {
  summary?: string
  value?: unknown
}

export interface OpenApiMedia {
  schema?: OpenApiSchema
  example?: unknown
  examples?: Record<string, OpenApiExample>
}

export interface OpenApiResponse {
  $ref?: string
  description?: string
  headers?: Record<string, { description?: string }>
  content?: Record<string, OpenApiMedia>
}

export interface OpenApiParameter {
  $ref?: string
  name?: string
  in?: string
  required?: boolean
  description?: string
  schema?: OpenApiSchema
}

export interface OpenApiOperation {
  operationId?: string
  summary?: string
  description?: string
  tags?: string[]
  parameters?: OpenApiParameter[]
  requestBody?: { required?: boolean; description?: string; content?: Record<string, OpenApiMedia> }
  responses?: Record<string, OpenApiResponse>
  'x-pengou-scopes'?: string[]
}

export interface OpenApiDocument {
  openapi?: string
  info?: { title?: string; version?: string; description?: string }
  servers?: { url?: string }[]
  tags?: { name: string; description?: string }[]
  paths?: Record<string, Record<string, unknown>>
  components?: {
    schemas?: Record<string, OpenApiSchema>
    responses?: Record<string, OpenApiResponse>
    parameters?: Record<string, OpenApiParameter>
    securitySchemes?: Record<string, { description?: string }>
  }
  'x-pengou-scope-labels'?: Record<string, string>
}

/** Opération prête à afficher : méthode, chemin, rubrique, et paramètres du chemin fusionnés. */
export interface DocOperation {
  id: string
  method: string
  path: string
  tag: string
  summary: string
  operation: OpenApiOperation
  parameters: OpenApiParameter[]
}

const METHODS = ['get', 'post', 'put', 'patch', 'delete'] as const
const MAX_REF_DEPTH = 10

/**
 * Suit un `$ref` interne (`#/components/...`) jusqu'à l'objet visé. Un renvoi externe, cassé ou en
 * boucle rend l'objet tel quel : la page affiche alors moins, elle ne tombe pas.
 */
export function resolveRef<T extends { $ref?: string }>(doc: OpenApiDocument, node: T): T {
  let current = node
  for (let depth = 0; depth < MAX_REF_DEPTH && current && typeof current.$ref === 'string'; depth++) {
    if (!current.$ref.startsWith('#/')) return current
    let target: unknown = doc
    for (const raw of current.$ref.slice(2).split('/')) {
      const key = raw.replace(/~1/g, '/').replace(/~0/g, '~')
      target = target && typeof target === 'object' ? (target as Record<string, unknown>)[key] : undefined
    }
    if (!target || typeof target !== 'object') return current
    current = target as T
  }
  return current
}

/** Nom d'un schéma partagé d'après son renvoi (`#/components/schemas/Quiz` donne `Quiz`), sinon `null`. */
export function refName(schema: OpenApiSchema | undefined): string | null {
  const match = schema?.$ref ? /^#\/components\/schemas\/([^/]+)$/.exec(schema.$ref) : null
  return match ? match[1] : null
}

/** Identifiant d'ancre d'une rubrique, stable et lisible dans l'adresse. */
export function tagAnchor(tag: string): string {
  const slug = tag
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
  return `rubrique-${slug}`
}

/** Toutes les opérations du document, dans l'ordre des rubriques déclarées puis des chemins. */
export function listOperations(doc: OpenApiDocument): DocOperation[] {
  const order = (doc.tags ?? []).map((t) => t.name)
  const operations: DocOperation[] = []
  for (const [path, item] of Object.entries(doc.paths ?? {})) {
    if (!item || typeof item !== 'object') continue
    const shared = Array.isArray(item.parameters) ? (item.parameters as OpenApiParameter[]) : []
    for (const method of METHODS) {
      const operation = item[method] as OpenApiOperation | undefined
      if (!operation || typeof operation !== 'object') continue
      const own = operation.parameters ?? []
      const parameters = [...shared, ...own].map((p) => resolveRef(doc, p))
      operations.push({
        id: operation.operationId ?? `${method}-${path}`.replace(/[^a-zA-Z0-9]+/g, '-'),
        method: method.toUpperCase(),
        path,
        tag: operation.tags?.[0] ?? t('Autres'),
        summary: operation.summary ?? `${method.toUpperCase()} ${path}`,
        operation,
        parameters,
      })
    }
  }
  const rank = (tag: string) => {
    const index = order.indexOf(tag)
    return index < 0 ? order.length : index
  }
  // Tri stable : dans une rubrique, l'ordre du document est conservé.
  return operations
    .map((op, index) => ({ op, index }))
    .sort((a, b) => rank(a.op.tag) - rank(b.op.tag) || a.index - b.index)
    .map(({ op }) => op)
}

/** Rubriques à afficher, dans l'ordre : celles du document, puis celles que seules des opérations citent. */
export function listTags(doc: OpenApiDocument, operations: DocOperation[]): { name: string; description?: string }[] {
  const declared = doc.tags ?? []
  const names = new Set(declared.map((t) => t.name))
  const extra = [...new Set(operations.map((op) => op.tag))].filter((name) => !names.has(name))
  return [...declared, ...extra.map((name) => ({ name }))].filter((t) => operations.some((op) => op.tag === t.name))
}

/** Clés de traduction : le libellé est traduit à l'appel. `null` n'y figure pas, c'est un mot du format. */
const TYPE_LABELS: Record<string, WebKey> = {
  string: 'texte',
  integer: 'entier',
  number: 'nombre',
  boolean: 'booléen',
  object: 'objet',
  array: 'liste',
}

const FORMAT_LABELS: Record<string, WebKey> = {
  'date-time': 'date et heure (ISO 8601)',
  date: 'date (ISO 8601)',
  uuid: 'identifiant (UUID)',
  email: 'adresse e-mail',
  uri: 'adresse (URL)',
  binary: 'fichier',
}

/** Liste d'un type simple, par le libellé de ce type : « texte » donne « liste de textes ». */
const LIST_OF: [item: WebKey, list: WebKey][] = [
  ['texte', 'liste de textes'],
  ['entier', "liste d'entiers"],
  ['nombre', 'liste de nombres'],
  ['booléen', 'liste de booléens'],
  ['objet', "liste d'objets"],
]

function variantsOf(schema: OpenApiSchema): OpenApiSchema[] | null {
  return schema.oneOf ?? schema.anyOf ?? null
}

function isNullSchema(doc: OpenApiDocument, schema: OpenApiSchema): boolean {
  return resolveRef(doc, schema).type === 'null'
}

/** Variantes réelles d'un schéma (hors `null`), ou `null` s'il n'en a pas plusieurs. */
export function schemaVariants(doc: OpenApiDocument, schema: OpenApiSchema): OpenApiSchema[] | null {
  const variants = variantsOf(resolveRef(doc, schema))
  if (!variants) return null
  const real = variants.filter((v) => !isNullSchema(doc, v))
  return real.length > 1 ? real : null
}

/** Type d'un schéma en clair : « texte », « liste d'objets », « entier ou null »… */
export function typeLabel(doc: OpenApiDocument, schema: OpenApiSchema | undefined, depth = 0): string {
  if (!schema || depth > 4) return t('valeur')
  const s = resolveRef(doc, schema)
  if (s.const !== undefined) return t('valeur fixe {value}', { value: JSON.stringify(s.const) })
  const variants = variantsOf(s)
  if (variants) {
    const real = variants.filter((v) => !isNullSchema(doc, v))
    const label = real.length === 1 ? typeLabel(doc, real[0], depth + 1) : t('une forme parmi {n}', { n: real.length })
    return real.length < variants.length ? t('{type} ou null', { type: label }) : label
  }
  if (Array.isArray(s.type)) {
    return s.type.map((type) => (type === 'null' ? 'null' : typeLabel(doc, { ...s, type }, depth + 1))).join(t(' ou '))
  }
  if (s.type === 'array') {
    if (!s.items) return t('liste')
    const item = typeLabel(doc, s.items, depth + 1)
    const list = LIST_OF.find(([single]) => t(single) === item)
    return list ? t(list[1]) : t('liste ({type})', { type: item })
  }
  const format = s.format ? FORMAT_LABELS[s.format] : undefined
  if (format) return t(format)
  if (typeof s.type === 'string') {
    const label = TYPE_LABELS[s.type]
    return label ? t(label) : s.type
  }
  if (s.properties) return t('objet')
  if (s.enum) return t('texte')
  return t('valeur')
}

/** Contraintes d'un schéma, en phrases courtes : longueur, bornes, valeurs admises, valeur par défaut. */
export function constraints(doc: OpenApiDocument, schema: OpenApiSchema | undefined): string[] {
  if (!schema) return []
  const s = resolveRef(doc, schema)
  const out: string[] = []
  if (s.enum) out.push(t('valeurs admises : {values}', { values: s.enum.map((v) => JSON.stringify(v)).join(', ') }))
  // Les bornes s'écrivent telles que le document les donne (marqueur `{count}`, et non le `{n}` mis en
  // forme de `tp`) : ce sont des valeurs à reporter dans un script, pas des quantités à lire.
  if (s.minLength !== undefined && s.maxLength !== undefined) {
    out.push(t('de {min} à {max} caractères', { min: s.minLength, max: s.maxLength }))
  } else if (s.maxLength !== undefined) {
    out.push(tp(s.maxLength, '{count} caractère au plus', '{count} caractères au plus', { count: s.maxLength }))
  } else if (s.minLength !== undefined && s.minLength > 0) {
    out.push(tp(s.minLength, '{count} caractère au moins', '{count} caractères au moins', { count: s.minLength }))
  }
  if (s.minimum !== undefined && s.maximum !== undefined) {
    out.push(t('de {min} à {max}', { min: s.minimum, max: s.maximum }))
  } else if (s.maximum !== undefined) {
    out.push(t('{max} au plus', { max: s.maximum }))
  } else if (s.minimum !== undefined) {
    out.push(t('{min} au moins', { min: s.minimum }))
  }
  if (s.exclusiveMinimum !== undefined) out.push(t('supérieur à {value}', { value: s.exclusiveMinimum }))
  if (s.exclusiveMaximum !== undefined) out.push(t('inférieur à {value}', { value: s.exclusiveMaximum }))
  if (s.minItems !== undefined && s.maxItems !== undefined) {
    out.push(t('de {min} à {max} éléments', { min: s.minItems, max: s.maxItems }))
  } else if (s.maxItems !== undefined) {
    out.push(tp(s.maxItems, '{count} élément au plus', '{count} éléments au plus', { count: s.maxItems }))
  } else if (s.minItems !== undefined && s.minItems > 0) {
    out.push(tp(s.minItems, '{count} élément au moins', '{count} éléments au moins', { count: s.minItems }))
  }
  if (s.default !== undefined) out.push(t('par défaut : {value}', { value: JSON.stringify(s.default) }))
  return out
}

/** Propriétés d'un schéma objet, `allOf` fusionnés, avec le caractère obligatoire de chacune. */
export function objectProperties(
  doc: OpenApiDocument,
  schema: OpenApiSchema | undefined,
  depth = 0,
): { name: string; schema: OpenApiSchema; required: boolean }[] {
  if (!schema || depth > MAX_REF_DEPTH) return []
  const s = resolveRef(doc, schema)
  const merged = new Map<string, { name: string; schema: OpenApiSchema; required: boolean }>()
  for (const part of s.allOf ?? []) {
    for (const prop of objectProperties(doc, part, depth + 1)) merged.set(prop.name, prop)
  }
  const required = new Set(s.required ?? [])
  for (const [name, prop] of Object.entries(s.properties ?? {})) {
    merged.set(name, { name, schema: prop, required: required.has(name) })
  }
  return [...merged.values()]
}

/** Nom de variable d'environnement d'un paramètre de chemin : `quizId` donne `QUIZ_ID`. */
export function envName(parameter: string): string {
  return parameter
    .replace(/([a-z0-9])([A-Z])/g, '$1_$2')
    .replace(/[^a-zA-Z0-9]+/g, '_')
    .toUpperCase()
}

/** Exemples du corps de requête d'une opération : un par nom, ou l'exemple unique sous le nom `null`. */
export function requestExamples(
  doc: OpenApiDocument,
  operation: OpenApiOperation,
): {
  contentType: string
  media: OpenApiMedia
  examples: { name: string | null; label: string; value: unknown }[]
} | null {
  const content = operation.requestBody?.content
  if (!content) return null
  const contentType = content['application/json'] ? 'application/json' : Object.keys(content)[0]
  if (!contentType) return null
  const media = content[contentType]
  const examples = mediaExamples(doc, media).map((example) => ({ ...example, label: example.label ?? t('Exemple') }))
  return { contentType, media, examples }
}

/** Exemples d'un contenu : les exemples nommés avec leur résumé, ou l'exemple unique, sans libellé. */
export function mediaExamples(
  doc: OpenApiDocument,
  media: OpenApiMedia | undefined,
): { name: string | null; label: string | null; value: unknown }[] {
  if (!media) return []
  const named = Object.entries(media.examples ?? {}).map(([name, example]) => {
    const resolved = resolveRef(doc, example as OpenApiExample & { $ref?: string })
    return { name, label: resolved.summary ?? name, value: resolved.value }
  })
  if (named.length > 0) return named
  return media.example !== undefined ? [{ name: null, label: null, value: media.example }] : []
}

/** Contenu principal d'une réponse : le JSON s'il existe, sinon le premier type déclaré. */
export function responseMedia(response: OpenApiResponse): { contentType: string; media: OpenApiMedia } | null {
  const content = response.content
  if (!content) return null
  const contentType = content['application/json'] ? 'application/json' : Object.keys(content)[0]
  return contentType ? { contentType, media: content[contentType] } : null
}

/** Paragraphes d'un texte du document, séparés par une ligne vide. */
export function paragraphs(text: string | undefined): string[] {
  return (text ?? '')
    .split(/\n\s*\n/)
    .map((paragraph) => paragraph.trim())
    .filter((paragraph) => paragraph.length > 0)
}

/** Erreur partagée par plusieurs routes, toutes variantes d'un même statut réunies. */
export interface SharedError {
  status: string
  paragraphs: string[]
  headers: { name: string; description?: string }[]
  examples: { name: string | null; label: string | null; value: unknown }[]
}

const SHARED_RESPONSES = '#/components/responses/'

/**
 * Erreurs que les routes partagent, réunies par statut. Le document les découpe en variantes, une par
 * combinaison de causes (un 403 n'a pas les mêmes causes pour créer un quiz et pour retirer un membre) ;
 * le lecteur, lui, cherche ce que peut vouloir dire un statut. Les causes et les exemples de toutes les
 * variantes d'un statut sont donc rassemblés, sans doublon, dans l'ordre où les routes les citent.
 */
export function sharedErrors(doc: OpenApiDocument): SharedError[] {
  const namesByStatus = new Map<string, Set<string>>()
  for (const item of Object.values(doc.paths ?? {})) {
    if (!item || typeof item !== 'object') continue
    for (const method of METHODS) {
      const operation = item[method] as OpenApiOperation | undefined
      for (const [status, response] of Object.entries(operation?.responses ?? {})) {
        if (!response.$ref?.startsWith(SHARED_RESPONSES)) continue
        const names = namesByStatus.get(status) ?? new Set<string>()
        names.add(response.$ref.slice(SHARED_RESPONSES.length))
        namesByStatus.set(status, names)
      }
    }
  }
  return [...namesByStatus.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([status, names]) => {
      const error: SharedError = { status, paragraphs: [], headers: [], examples: [] }
      const seenExamples = new Set<string>()
      for (const name of names) {
        const response = doc.components?.responses?.[name]
        if (!response) continue
        for (const paragraph of paragraphs(response.description)) {
          if (!error.paragraphs.includes(paragraph)) error.paragraphs.push(paragraph)
        }
        for (const [header, value] of Object.entries(response.headers ?? {})) {
          if (error.headers.some((h) => h.name === header)) continue
          error.headers.push({
            name: header,
            description: resolveRef(doc, value as { $ref?: string; description?: string }).description,
          })
        }
        for (const example of mediaExamples(doc, responseMedia(response)?.media)) {
          const key = JSON.stringify(example.value)
          if (seenExamples.has(key)) continue
          seenExamples.add(key)
          error.examples.push(example)
        }
      }
      return error
    })
}

/**
 * Corps JSON entre apostrophes pour la ligne de commande. Une apostrophe du texte fermerait la
 * chaîne : elle est écrite `\u0027`, que JSON lit comme une apostrophe, plutôt que par la séquence
 * d'échappement de l'interpréteur, illisible dans un exemple.
 */
function quotedJson(value: unknown): string {
  return `'${JSON.stringify(value, null, 2).replace(/'/g, '\\u0027')}'`
}

/**
 * Commande `curl` d'une opération : adresse de l'instance, clé dans `$PENGOU_KEY`, paramètres de
 * chemin en variables d'environnement, et corps d'exemple s'il y en a un.
 */
export function curlCommand(
  server: string,
  op: Pick<DocOperation, 'method' | 'path'>,
  body?: { contentType: string; value: unknown },
): string {
  const url = `${server.replace(/\/+$/, '')}${op.path.replace(/\{([^}]+)\}/g, (_, name: string) => `$${envName(name)}`)}`
  const lines = [op.method === 'GET' ? `curl "${url}"` : `curl -X ${op.method} "${url}"`]
  lines.push('-H "Authorization: Bearer $PENGOU_KEY"')
  if (body) {
    if (body.contentType === 'application/json') {
      lines.push('-H "content-type: application/json"')
      lines.push(`-d ${quotedJson(body.value).replace(/\n/g, '\n  ')}`)
    } else if (body.contentType === 'multipart/form-data') {
      const fields =
        body.value && typeof body.value === 'object' ? Object.entries(body.value) : [['file', '@image.png']]
      for (const [name, value] of fields) lines.push(`-F "${name}=${String(value)}"`)
    }
  }
  return lines.join(' \\\n  ')
}

/** Adresse de la description dans une langue : le serveur traduit lui-même les textes du document. */
export function openApiDocumentUrl(lang: Lang): string {
  return `/api/openapi.json?lang=${lang}`
}

/**
 * Charge la description de l'instance dans la langue demandée. `null` : l'instance ne la sert pas
 * (accès par clé désactivé).
 */
export async function fetchOpenApiDocument(lang: Lang): Promise<OpenApiDocument | null> {
  const response = await fetch(openApiDocumentUrl(lang), { headers: { accept: 'application/json' } })
  if (response.status === 404) return null
  if (!response.ok) throw new Error(`Réponse ${response.status}`)
  return (await response.json()) as OpenApiDocument
}
