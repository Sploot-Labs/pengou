import type { FastifyInstance } from 'fastify'
import type { Db } from '@splootlabs/db'
import type { AppConfig } from '@splootlabs/shared'
import { requireUser } from '../require-user.js'
import { actorOr403, sendOp, type OpDeps } from '../operations/types.js'
import {
  addQuestion,
  listQuestions,
  updateQuestion,
  deleteQuestion,
  reorderQuestions,
} from '../operations/questions.js'

type Deps = { systemDb: Db; appDb: Db; config: AppConfig }

export function registerQuestionRoutes(app: FastifyInstance, deps: Deps): void {
  // Ces routes n'utilisent pas la limite de quiz : `mailEnabled` n'y change rien.
  const ops: OpDeps = { ...deps, mailEnabled: false }

  app.post<{ Params: { quizId: string } }>(
    '/api/quizzes/:quizId/questions',
    { preHandler: requireUser, config: { scopes: ['quizzes:write'] } },
    async (request, reply) => {
      const actor = await actorOr403(request, reply, ops)
      if (!actor) return
      return sendOp(reply, await addQuestion(ops, actor, request.params.quizId, request.body), 201)
    },
  )

  app.get<{ Params: { quizId: string } }>(
    '/api/quizzes/:quizId/questions',
    { preHandler: requireUser, config: { scopes: ['quizzes:read'] } },
    async (request, reply) => {
      const actor = await actorOr403(request, reply, ops)
      if (!actor) return
      return sendOp(reply, await listQuestions(ops, actor, request.params.quizId))
    },
  )

  // Le type d'une question est immuable par cette route : la revalidation du payload se fait
  // contre le type stocké (voir `updateQuestion`).
  app.patch<{ Params: { quizId: string; questionId: string } }>(
    '/api/quizzes/:quizId/questions/:questionId',
    { preHandler: requireUser, config: { scopes: ['quizzes:write'] } },
    async (request, reply) => {
      const actor = await actorOr403(request, reply, ops)
      if (!actor) return
      const { quizId, questionId } = request.params
      return sendOp(reply, await updateQuestion(ops, actor, quizId, questionId, request.body))
    },
  )

  app.delete<{ Params: { quizId: string; questionId: string } }>(
    '/api/quizzes/:quizId/questions/:questionId',
    { preHandler: requireUser, config: { scopes: ['quizzes:write'] } },
    async (request, reply) => {
      const actor = await actorOr403(request, reply, ops)
      if (!actor) return
      const { quizId, questionId } = request.params
      return sendOp(reply, await deleteQuestion(ops, actor, quizId, questionId), 204)
    },
  )

  app.put<{ Params: { quizId: string } }>(
    '/api/quizzes/:quizId/questions/order',
    { preHandler: requireUser, config: { scopes: ['quizzes:write'] } },
    async (request, reply) => {
      const actor = await actorOr403(request, reply, ops)
      if (!actor) return
      const body = request.body as { orderedIds?: unknown } | undefined
      return sendOp(reply, await reorderQuestions(ops, actor, request.params.quizId, body ?? {}))
    },
  )
}
