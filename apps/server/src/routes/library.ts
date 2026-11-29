import type { FastifyInstance } from 'fastify'
import type { Db } from '@splootlabs/db'
import type { AppConfig } from '@splootlabs/shared'
import { requireUser } from '../require-user.js'
import {
  libraryMeta,
  listLibraryQuizzes,
  getLibraryQuiz,
  searchLibraryQuestions,
  drawLibraryQuestions,
  duplicateLibraryQuiz,
  composeFromLibrary,
  parseFilters,
} from '../operations/library.js'
import { actorOr403, sendOp, type OpDeps } from '../operations/types.js'

type Deps = { systemDb: Db; appDb: Db; config: AppConfig; mailEnabled?: boolean }

/** Entier décimal positif ou nul dans une query string ; `undefined` si absent, `null` si invalide. */
function parseIntParam(value: unknown): number | undefined | null {
  if (value === undefined || value === '') return undefined
  if (typeof value !== 'string' || !/^\d+$/.test(value)) return null
  return Number(value)
}

export function registerLibraryRoutes(app: FastifyInstance, deps: Deps): void {
  const opDeps: OpDeps = { ...deps, mailEnabled: deps.mailEnabled === true }

  // Lectures : tables du catalogue sans tenant ni RLS, donc `appDb` directement (dans les opérations).
  app.get(
    '/api/library/meta',
    { preHandler: requireUser, config: { scopes: ['library:read'] } },
    async (_request, reply) => sendOp(reply, await libraryMeta(opDeps)),
  )

  app.get(
    '/api/library/quizzes',
    { preHandler: requireUser, config: { scopes: ['library:read'] } },
    async (request, reply) =>
      sendOp(reply, await listLibraryQuizzes(opDeps, { filters: request.query as Record<string, unknown> })),
  )

  app.get<{ Params: { id: string } }>(
    '/api/library/quizzes/:id',
    { preHandler: requireUser, config: { scopes: ['library:read'] } },
    async (request, reply) => sendOp(reply, await getLibraryQuiz(opDeps, request.params.id)),
  )

  app.get(
    '/api/library/questions',
    { preHandler: requireUser, config: { scopes: ['library:read'] } },
    async (request, reply) => {
      const query = request.query as Record<string, unknown>
      // Ordre d'origine : critères invalides d'abord, puis décalage, puis limite. Les critères sont
      // validés par l'opération ; on les teste ici une première fois pour garder cet ordre.
      const checked = parseFilters(query, true)
      if ('error' in checked) return reply.code(400).send({ error: checked.error })
      const offset = parseIntParam(query.offset)
      const limit = parseIntParam(query.limit)
      if (offset === null) return reply.code(400).send({ error: 'Décalage invalide.' })
      if (limit === null) return reply.code(400).send({ error: 'Limite invalide.' })
      return sendOp(reply, await searchLibraryQuestions(opDeps, { filters: query, offset, limit }))
    },
  )

  app.post(
    '/api/library/draw',
    { preHandler: requireUser, config: { scopes: ['library:read'] } },
    async (request, reply) => {
      const body = request.body as { filters?: unknown; count?: unknown; excludeIds?: unknown } | undefined
      return sendOp(reply, await drawLibraryQuestions(opDeps, body ?? {}))
    },
  )

  app.post<{ Params: { id: string } }>(
    '/api/library/quizzes/:id/duplicate',
    { preHandler: requireUser, config: { scopes: ['library:read', 'quizzes:write'] } },
    async (request, reply) => {
      const actor = await actorOr403(request, reply, opDeps)
      if (!actor) return
      return sendOp(reply, await duplicateLibraryQuiz(opDeps, actor, request.params.id), 201)
    },
  )

  app.post(
    '/api/library/compose',
    { preHandler: requireUser, config: { scopes: ['library:read', 'quizzes:write'] } },
    async (request, reply) => {
      const actor = await actorOr403(request, reply, opDeps)
      if (!actor) return
      const body = request.body as { title?: unknown; questionIds?: unknown } | undefined
      return sendOp(reply, await composeFromLibrary(opDeps, actor, body ?? {}), 201)
    },
  )
}
