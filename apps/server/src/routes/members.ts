import type { FastifyInstance } from 'fastify'
import type { Db } from '@splootlabs/db'
import type { AppConfig } from '@splootlabs/shared'
import { requireUser } from '../require-user.js'
import { requirePermission } from '../require-permission.js'
import { listMembers, removeMember, setMemberRole } from '../operations/workspace.js'
import { sendOp } from '../operations/types.js'

type Deps = { systemDb: Db; appDb: Db; config: AppConfig }

/**
 * Gestion des membres d'un workspace (Slice 3b). Gardées par `requirePermission('members:manage')`
 * (owner+admin) ; la logique (gardes fines sur le rôle de l'acteur, garde « au moins un owner »)
 * vit dans `operations/workspace.ts`, partagée avec les outils MCP.
 */
export function registerMemberRoutes(app: FastifyInstance, deps: Deps): void {
  const { systemDb } = deps
  const opDeps = { ...deps, mailEnabled: false }
  const guard = {
    preHandler: [requireUser, requirePermission(systemDb, 'members:manage')],
    config: { scopes: ['workspace:manage' as const] },
  }
  const actorOf = (request: Parameters<typeof requireUser>[0]) => ({ user: request.user, ...request.workspace! })

  app.get<{ Params: { tenantId: string } }>('/api/workspaces/:tenantId/members', guard, async (request, reply) =>
    sendOp(reply, await listMembers(opDeps, actorOf(request))),
  )

  app.patch<{ Params: { tenantId: string; userId: string } }>(
    '/api/workspaces/:tenantId/members/:userId',
    guard,
    async (request, reply) =>
      sendOp(
        reply,
        await setMemberRole(
          opDeps,
          actorOf(request),
          request.params.userId,
          (request.body as { role?: unknown } | undefined) ?? {},
        ),
      ),
  )

  app.delete<{ Params: { tenantId: string; userId: string } }>(
    '/api/workspaces/:tenantId/members/:userId',
    guard,
    async (request, reply) => sendOp(reply, await removeMember(opDeps, actorOf(request), request.params.userId)),
  )
}
