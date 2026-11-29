import type { Scope } from '@splootlabs/shared'
import { responseRef } from './helpers.js'
import type { Operation, Parameter, Reference, RequestBody, Response, TagName } from './types.js'

/**
 * Réponse 403 de l'opération, dans `components.responses` : les causes communes et les siennes. Une
 * opération qui modifie (`POST`, `PUT`, `PATCH`, `DELETE`) prend une variante qui ajoute le refus de
 * la garde d'origine (suffixe `Ecriture`, ou une réponse propre à une écriture).
 */
export type ForbiddenResponse =
  | 'ConditionsAAccepter'
  | 'PermissionsInsuffisantes'
  | 'PermissionsInsuffisantesEcriture'
  | 'AccesRefuse'
  | 'AccesRefuseEcriture'
  | 'AccesRefuseCreation'
  | 'AccesRefuseRestauration'
  | 'AccesRefuseImage'
  | 'AccesRefuseEspace'
  | 'AccesRefuseEspaceEcriture'
  | 'AccesRefuseMembre'
  | 'AccesRefuseRetrait'

export type OperationDefinition = {
  operationId: string
  tag: TagName
  /** Permissions exigées d'une clé, identiques à celles de la route (voir l'inventaire des routes). */
  scopes: readonly Scope[]
  summary: string
  description: string
  parameters?: Parameter[]
  requestBody?: RequestBody
  /** Réponses propres à l'opération ; 401, 403 et 429 sont ajoutées par `operation`. */
  responses: Record<string, Response | Reference>
  forbidden: ForbiddenResponse
  rateLimited?: 'LimiteDeDebit' | 'LimiteDeDebitInvitations'
}

/** Opération complète : sécurité, permissions, et les erreurs communes en références. */
export function operation(definition: OperationDefinition): Operation {
  const responses: Record<string, Response | Reference> = {
    ...definition.responses,
    '401': responseRef('CleInvalide'),
    '403': responseRef(definition.forbidden),
    '429': responseRef(definition.rateLimited ?? 'LimiteDeDebit'),
  }
  const sorted = Object.fromEntries(Object.entries(responses).sort(([a], [b]) => Number(a) - Number(b)))
  return {
    operationId: definition.operationId,
    tags: [definition.tag],
    summary: definition.summary,
    description: definition.description,
    'x-pengou-scopes': [...definition.scopes],
    security: [{ apiKey: [] }],
    ...(definition.parameters ? { parameters: definition.parameters } : {}),
    ...(definition.requestBody ? { requestBody: definition.requestBody } : {}),
    responses: sorted,
  }
}
