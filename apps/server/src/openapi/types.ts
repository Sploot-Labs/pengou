import type { Scope } from '@splootlabs/shared'

/** Schéma JSON (dialecte 2020-12, celui d'OpenAPI 3.1), écrit comme un objet simple. */
export type JsonSchema = { [keyword: string]: unknown }

export type Example = { summary?: string; description?: string; value: unknown }

export type MediaType = {
  schema: JsonSchema
  example?: unknown
  examples?: Record<string, Example>
  encoding?: Record<string, { contentType?: string }>
}

export type Header = { description: string; schema: JsonSchema }

export type Reference = { $ref: string }

export type Response = {
  description: string
  headers?: Record<string, Header>
  content?: Record<string, MediaType>
}

export type Parameter = {
  name: string
  in: 'path' | 'query'
  description: string
  required?: boolean
  schema: JsonSchema
  style?: 'form' | 'simple'
  explode?: boolean
}

export type RequestBody = { description?: string; required: boolean; content: Record<string, MediaType> }

/** Noms des étiquettes, dans l'ordre d'affichage. */
export const TAG_NAMES = [
  'Compte',
  'Quiz',
  'Questions',
  'Bibliothèque',
  'Images',
  'Rapports de partie',
  'Espace de travail',
] as const

export type TagName = (typeof TAG_NAMES)[number]

export type Operation = {
  operationId: string
  tags: [TagName]
  summary: string
  description: string
  'x-pengou-scopes': Scope[]
  security: [{ apiKey: [] }]
  parameters?: Parameter[]
  requestBody?: RequestBody
  responses: Record<string, Response | Reference>
}

export type HttpMethod = 'get' | 'put' | 'post' | 'patch' | 'delete'

export type PathItem = Partial<Record<HttpMethod, Operation>>

export type Paths = Record<string, PathItem>

/** Réglages de l'instance qui entrent dans les textes du document. */
export type DocumentContext = {
  rateLimitPerMinute: number
  quizMaxPerWorkspace: number | null
  /** Espace d'images d'un espace de travail, en octets. */
  mediaQuotaBytes: number
}

export type OpenApiDocument = {
  openapi: '3.1.0'
  info: { title: string; version: string; description: string }
  servers: { url: string }[]
  tags: { name: TagName; description: string }[]
  paths: Paths
  components: {
    securitySchemes: { apiKey: { type: 'http'; scheme: 'bearer'; description: string } }
    schemas: Record<string, JsonSchema>
    responses: Record<string, Response>
  }
  'x-pengou-scope-labels': Record<Scope, string>
}
