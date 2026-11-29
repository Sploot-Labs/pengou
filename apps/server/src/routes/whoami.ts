import type { FastifyInstance } from 'fastify'
import { SCOPES } from '@splootlabs/shared'
import { requireUser } from '../require-user.js'

/**
 * Route d'identité : rend à l'appelant ce qu'il est (utilisateur, moyen d'accès, espace et rôle,
 * permissions effectives, échéance). Ouverte à tout identifiant valide (`scopes: []`) comme à la
 * session, pour laquelle espace, permissions et échéance valent `null`. Jamais le secret.
 */
export function registerWhoamiRoute(app: FastifyInstance): void {
  app.get('/api/whoami', { preHandler: requireUser, config: { scopes: [] } }, async (request) => {
    const { user, via, tenantId, role, scopes, expiresAt } = request.principal
    return {
      user: { id: user.id, email: user.email, name: user.name },
      via,
      workspace: tenantId && role ? { tenantId, role } : null,
      // Dans l'ordre du catalogue, pour une réponse stable.
      scopes: scopes ? SCOPES.filter((scope) => scopes.has(scope)) : null,
      expiresAt: expiresAt ? expiresAt.toISOString() : null,
    }
  })
}
