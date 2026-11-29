import type { JsonSchema, Parameter, Reference, Response } from './types.js'

/** Paragraphes d'une description, séparés par une ligne vide. */
export function text(...paragraphs: string[]): string {
  return paragraphs.join('\n\n')
}

export function schemaRef(name: string): Reference {
  return { $ref: `#/components/schemas/${name}` }
}

export function responseRef(name: string): Reference {
  return { $ref: `#/components/responses/${name}` }
}

/** Le schéma, ou `null`. */
export function orNull(schema: JsonSchema | Reference): JsonSchema {
  return { anyOf: [schema, { type: 'null' }] }
}

export const dateTime = (description: string): JsonSchema => ({ type: 'string', format: 'date-time', description })

export const nullableDateTime = (description: string): JsonSchema => ({
  type: ['string', 'null'],
  format: 'date-time',
  description,
})

export const uuid = (description: string): JsonSchema => ({ type: 'string', format: 'uuid', description })

/** Corps JSON d'une réponse ou d'une requête : le schéma et un exemple. */
export function json(
  schema: JsonSchema | Reference,
  example: unknown,
): Record<string, { schema: JsonSchema; example: unknown }> {
  return { 'application/json': { schema, example } }
}

/** Réponse JSON avec un exemple. */
export function jsonResponse(description: string, schema: JsonSchema | Reference, example: unknown): Response {
  return { description, content: json(schema, example) }
}

/** Réponse d'erreur `{ error, code? }` avec son exemple. */
export function errorResponse(description: string, example: { error: string; code?: string }): Response {
  return jsonResponse(description, schemaRef('Erreur'), example)
}

export function pathParameter(name: string, description: string, schema: JsonSchema): Parameter {
  return { name, in: 'path', required: true, description, schema }
}

export function queryParameter(name: string, description: string, schema: JsonSchema): Parameter {
  return { name, in: 'query', required: false, description, schema }
}
