import type { FastifyInstance } from 'fastify'
import { importQuiz, withTenantTx, type Db } from '@splootlabs/db'
import type { AppConfig } from '@splootlabs/shared'
import { requireUser } from '../require-user.js'
import { exampleQuiz } from '../example-quiz.js'
import { langOf } from '../i18n/localize.js'
import { actorOr403, sendOp, type OpDeps } from '../operations/types.js'
import {
  createQuiz,
  listQuizzes,
  getQuiz,
  updateQuiz,
  archiveQuiz,
  restoreQuiz,
  deleteQuiz,
  quotaRefusal,
} from '../operations/quizzes.js'

type Deps = { systemDb: Db; appDb: Db; config: AppConfig; mailEnabled?: boolean }

export function registerQuizRoutes(app: FastifyInstance, deps: Deps): void {
  const { systemDb, appDb, config } = deps
  const ops: OpDeps = { systemDb, appDb, config, mailEnabled: deps.mailEnabled === true }

  app.post(
    '/api/quizzes',
    { preHandler: requireUser, config: { scopes: ['quizzes:write'] } },
    async (request, reply) => {
      const actor = await actorOr403(request, reply, ops)
      if (!actor) return
      const body = request.body as { title?: unknown; description?: unknown } | undefined
      return sendOp(reply, await createQuiz(ops, actor, body ?? {}), 201)
    },
  )

  // Quiz d'exemple déjà rempli, proposé juste après l'inscription : l'hôte arrive dans l'éditeur
  // avec un quiz à modifier plutôt que sur une liste vide. Mêmes droits et mêmes limites qu'une
  // création ordinaire (la route peut être rappelée à volonté) ; le contenu est fixe, le client
  // n'envoie rien. Juste après l'inscription, l'espace est neuf : le plafond ne le bloque pas.
  app.post('/api/quizzes/example', { preHandler: requireUser }, async (request, reply) => {
    const actor = await actorOr403(request, reply, ops)
    if (!actor) return
    const refused = await quotaRefusal(ops, actor)
    if (refused) return sendOp(reply, refused)
    const { context } = actor
    const quiz = await withTenantTx(appDb, context, (scope) =>
      importQuiz(scope, { ownerId: request.user.id, source: null, ...exampleQuiz(langOf(request)) }),
    )
    return reply.code(201).send(quiz)
  })

  // `?archived=1` liste les quiz archivés ; par défaut, seulement les actifs (« Mes quiz »).
  // Ouverte à l'hôte invité : l'écran hôte y lit le quiz de sa démonstration pour la relancer.
  app.get<{ Querystring: { archived?: string } }>(
    '/api/quizzes',
    { preHandler: requireUser, config: { guestAllowed: true, scopes: ['quizzes:read'] } },
    async (request, reply) => {
      const actor = await actorOr403(request, reply, ops)
      if (!actor) return
      const archived = request.query.archived === '1' || request.query.archived === 'true'
      return sendOp(reply, await listQuizzes(ops, actor, { archived }))
    },
  )

  app.get<{ Params: { id: string } }>(
    '/api/quizzes/:id',
    { preHandler: requireUser, config: { scopes: ['quizzes:read'] } },
    async (request, reply) => {
      const actor = await actorOr403(request, reply, ops)
      if (!actor) return
      return sendOp(reply, await getQuiz(ops, actor, request.params.id))
    },
  )

  app.patch<{ Params: { id: string } }>(
    '/api/quizzes/:id',
    { preHandler: requireUser, config: { scopes: ['quizzes:write'] } },
    async (request, reply) => {
      const actor = await actorOr403(request, reply, ops)
      if (!actor) return
      const body = request.body as { title?: unknown; description?: unknown; cover?: unknown } | undefined
      return sendOp(reply, await updateQuiz(ops, actor, request.params.id, body ?? {}))
    },
  )

  // Archivage / restauration : mêmes droits que la modification (auteur, ou propriétaire/admin
  // du workspace via `content:access-all`). Un quiz hors de portée répond 404 comme ailleurs.
  for (const [action, apply] of [
    ['archive', archiveQuiz],
    ['restore', restoreQuiz],
  ] as const) {
    app.post<{ Params: { id: string } }>(
      `/api/quizzes/:id/${action}`,
      { preHandler: requireUser, config: { scopes: ['quizzes:write'] } },
      async (request, reply) => {
        const actor = await actorOr403(request, reply, ops)
        if (!actor) return
        return sendOp(reply, await apply(ops, actor, request.params.id))
      },
    )
  }

  app.delete<{ Params: { id: string } }>(
    '/api/quizzes/:id',
    { preHandler: requireUser, config: { scopes: ['quizzes:write'] } },
    async (request, reply) => {
      const actor = await actorOr403(request, reply, ops)
      if (!actor) return
      return sendOp(reply, await deleteQuiz(ops, actor, request.params.id))
    },
  )
}
