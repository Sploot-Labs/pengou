import type { FastifyInstance } from 'fastify'
import type { SessionStatus, Db } from '@splootlabs/db'
import type { AppConfig } from '@splootlabs/shared'
import { requireUser } from '../require-user.js'
import { listSessions, getSessionReport } from '../operations/reports.js'
import { actorOr403, sendOp, type OpDeps } from '../operations/types.js'
import { buildReportCsv } from '../report-csv.js'
import { langOf } from '../i18n/localize.js'

type Deps = { systemDb: Db; appDb: Db; config: AppConfig }

/** Parse `?limit=` (la borne haute est appliquée par l'opération) depuis la query string : ignore les valeurs absentes/invalides/hors bornes
 * (retombe sur le défaut du repo plutôt que de 400 sur une query mal formée — cette route est
 * une simple lecture). */
function parseLimit(raw: unknown): number | undefined {
  if (typeof raw !== 'string') return undefined
  const n = Number(raw)
  if (!Number.isInteger(n) || n < 1) return undefined
  return n
}

const VALID_STATUSES = ['lobby', 'active', 'ended', 'abandoned'] as const satisfies readonly SessionStatus[]

/** Parse `?status=a,b` en un jeu de statuts valides ; ignore les valeurs inconnues. Renvoie
 * `undefined` si rien de valide (⇒ pas de filtre, comme une query absente). */
function parseStatuses(raw: unknown): SessionStatus[] | undefined {
  if (typeof raw !== 'string') return undefined
  const parsed = raw
    .split(',')
    .map((s) => s.trim())
    .filter((s): s is SessionStatus => (VALID_STATUSES as readonly string[]).includes(s))
  return parsed.length > 0 ? parsed : undefined
}

export function registerReportRoutes(app: FastifyInstance, deps: Deps): void {
  const opDeps: OpDeps = { ...deps, mailEnabled: false }

  app.get(
    '/api/sessions',
    { preHandler: requireUser, config: { scopes: ['reports:read'] } },
    async (request, reply) => {
      const actor = await actorOr403(request, reply, opDeps)
      if (!actor) return
      const query = request.query as { limit?: unknown; status?: unknown } | undefined
      return sendOp(
        reply,
        await listSessions(opDeps, actor, { limit: parseLimit(query?.limit), status: parseStatuses(query?.status) }),
      )
    },
  )

  app.get<{ Params: { sessionId: string } }>(
    '/api/sessions/:sessionId',
    { preHandler: requireUser, config: { scopes: ['reports:read'] } },
    async (request, reply) => {
      const actor = await actorOr403(request, reply, opDeps)
      if (!actor) return
      return sendOp(reply, await getSessionReport(opDeps, actor, request.params.sessionId))
    },
  )

  app.get<{ Params: { sessionId: string } }>(
    '/api/sessions/:sessionId/export.csv',
    { preHandler: requireUser, config: { scopes: ['reports:read'] } },
    async (request, reply) => {
      const actor = await actorOr403(request, reply, opDeps)
      if (!actor) return
      const result = await getSessionReport(opDeps, actor, request.params.sessionId)
      if (!result.ok) return sendOp(reply, result)
      const report = result.value

      // Nom de fichier dérivé du PIN (chiffres uniquement) : jamais le titre du quiz, texte
      // non-fiable saisi par l'hôte, qui ne doit jamais atterrir tel quel dans un en-tête HTTP.
      const pinDigits = report.session.pin.replace(/[^0-9]/g, '')
      const filename = `pengou-partie-${pinDigits}.csv`

      reply
        .header('content-type', 'text/csv; charset=utf-8')
        .header('content-disposition', `attachment; filename="${filename}"`)
      return buildReportCsv(report, langOf(request))
    },
  )
}
