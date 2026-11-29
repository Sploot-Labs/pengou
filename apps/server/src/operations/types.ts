import type { FastifyReply, FastifyRequest } from 'fastify'
import type { Db } from '@splootlabs/db'
import type { AppConfig } from '@splootlabs/shared'
import { resolveContextOr403, type TenantContext } from '../require-user.js'
import type { Principal } from '../principal.js'

/** Échec typé d'une opération : le statut HTTP, le message et, au besoin, un code stable. */
export type OpFailure = { status: number; error: string; code?: string; details?: Record<string, unknown> }
export type OpResult<T> = { ok: true; value: T } | { ok: false; failure: OpFailure }

export function ok<T>(value: T): OpResult<T> {
  return { ok: true, value }
}

export function fail(
  status: number,
  error: string,
  extra: { code?: string; details?: Record<string, unknown> } = {},
): OpResult<never> {
  const failure: OpFailure = { status, error }
  if (extra.code !== undefined) failure.code = extra.code
  if (extra.details !== undefined) failure.details = extra.details
  return { ok: false, failure }
}

/** Qui agit, dans quel espace : `ownerId` est absent pour un propriétaire ou un administrateur. */
export type Actor = { user: Principal['user']; context: TenantContext }

export type OpDeps = { systemDb: Db; appDb: Db; config: AppConfig; mailEnabled: boolean }

/** Acteur de la requête, ou `null` après avoir répondu 403 (pas d'appartenance à l'espace). */
export async function actorOr403(
  request: FastifyRequest,
  reply: FastifyReply,
  deps: Pick<OpDeps, 'systemDb' | 'config'>,
): Promise<Actor | null> {
  const context = await resolveContextOr403(request, reply, deps.systemDb, deps.config)
  if (!context) return null
  return { user: request.user, context }
}

/**
 * Envoie la valeur avec `successStatus` (200 par défaut, corps vide pour 204), ou `{ error, code? }`
 * avec le statut de l'échec. `details` ne sort jamais en REST.
 */
export function sendOp<T>(reply: FastifyReply, result: OpResult<T>, successStatus = 200): FastifyReply {
  if (result.ok) {
    return successStatus === 204 ? reply.code(204).send() : reply.code(successStatus).send(result.value)
  }
  const { status, error, code } = result.failure
  return reply.code(status).send(code === undefined ? { error } : { error, code })
}
