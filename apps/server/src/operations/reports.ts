import {
  listSessions as listSessionRows,
  getSessionReport as getSessionReportRow,
  withTenantTx,
  type SessionReport,
  type SessionStatus,
  type SessionSummary,
} from '@splootlabs/db'
import { isUuid } from '../validation.js'
import { fail, ok, type Actor, type OpDeps, type OpResult } from './types.js'

const MAX_LIMIT = 200
const SESSION_NOT_FOUND = 'Partie introuvable.'

export async function listSessions(
  deps: OpDeps,
  actor: Actor,
  input: { limit?: number; status?: SessionStatus[] },
): Promise<OpResult<SessionSummary[]>> {
  // Borne haute appliquée ici pour que toute entrée (REST, MCP) ait la même.
  const limit = input.limit === undefined ? undefined : Math.min(input.limit, MAX_LIMIT)
  const sessions = await withTenantTx(deps.appDb, actor.context, (scope) =>
    listSessionRows(scope, { limit, status: input.status }),
  )
  return ok(sessions)
}

export async function getSessionReport(
  deps: OpDeps,
  actor: Actor,
  sessionId: string,
): Promise<OpResult<SessionReport>> {
  if (!isUuid(sessionId)) return fail(404, SESSION_NOT_FOUND)
  const report = await withTenantTx(deps.appDb, actor.context, (scope) => getSessionReportRow(scope, sessionId))
  return report ? ok(report) : fail(404, SESSION_NOT_FOUND)
}
