import { Ajv2020, type ErrorObject, type ValidateFunction } from 'ajv/dist/2020.js'
import formatsModule from 'ajv-formats'
import type { OpenApiDocument } from '../openapi/types.js'

const ROOT_ID = 'urn:pengou:openapi'
const COMPONENT_PREFIX = '#/components/schemas/'

/** Remplace les références aux composants par des références à la racine Ajv qui les porte. */
function rewriteRefs(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(rewriteRefs)
  if (value === null || typeof value !== 'object') return value
  const out: Record<string, unknown> = {}
  for (const [key, inner] of Object.entries(value)) {
    out[key] =
      key === '$ref' && typeof inner === 'string' && inner.startsWith(COMPONENT_PREFIX)
        ? `${ROOT_ID}#/$defs/${inner.slice(COMPONENT_PREFIX.length)}`
        : rewriteRefs(inner)
  }
  return out
}

export type SchemaValidator = {
  /** Erreurs de validation de `data` contre `schema` (un schéma du document, références comprises), ou `null`. */
  errors(schema: unknown, data: unknown): string | null
}

/**
 * Validateur Ajv en mode 2020-12 (le dialecte d'OpenAPI 3.1), strict : un mot-clé inconnu ou mal
 * placé dans un schéma du document lève à la compilation. Les formats (`uuid`, `date-time`,
 * `email`) sont vérifiés.
 */
export function createSchemaValidator(document: OpenApiDocument): SchemaValidator {
  const ajv = new Ajv2020({ strict: true, allowUnionTypes: true, allErrors: true })
  formatsModule.default(ajv)
  ajv.addSchema({ $id: ROOT_ID, $defs: rewriteRefs(document.components.schemas) as Record<string, object> })
  const cache = new Map<unknown, ValidateFunction>()
  return {
    errors(schema, data) {
      let validate = cache.get(schema)
      if (!validate) {
        validate = ajv.compile(rewriteRefs(schema) as object)
        cache.set(schema, validate)
      }
      if (validate(data)) return null
      return (validate.errors ?? [])
        .map((e: ErrorObject) => `${e.instancePath || '/'} ${e.message ?? ''} ${JSON.stringify(e.params)}`)
        .join('\n')
    },
  }
}
