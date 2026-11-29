import type { FastifyInstance } from 'fastify'
import { findGrantById, listGrants, revokeGrant, type Db } from '@splootlabs/db'
import { isScope, type AppConfig, type Scope } from '@splootlabs/shared'
import { clientDisplayName, clientIdHost } from '../oauth-client-display.js'
import { requireUser, resolveContextOr403 } from '../require-user.js'

type Deps = { systemDb: Db; config: AppConfig }

/**
 * Applications connectées (autorisations OAuth) de l'hôte connecté. Session seule : aucune de ces routes
 * ne déclare `scopes`, donc `requireUser` les refuse à une clé API, à un jeton OAuth et à un compte
 * invité (une application ne gère pas ses propres autorisations). La révocation prend effet à la requête
 * suivante : `/mcp` relit l'autorisation à chaque appel et les jetons de rafraîchissement sont supprimés.
 *
 * `clientHost` est l'hôte vérifié de l'identifiant du client (`clientIdHost`), comme sur l'écran de
 * consentement : celui où Pengou a lu le document de métadonnées. Jamais le `client_uri` que le client
 * déclare lui-même, qu'un client enregistré dynamiquement peut faire pointer n'importe où. `null` pour un
 * client enregistré dynamiquement, dont l'identifiant n'est pas une adresse.
 */
export function registerConnectedAppRoutes(app: FastifyInstance, deps: Deps): void {
  const { systemDb, config } = deps

  app.get('/api/connected-apps', { preHandler: requireUser }, async (request, reply) => {
    const context = await resolveContextOr403(request, reply, systemDb, config)
    if (!context) return
    const grants = await listGrants(systemDb, request.user.id, context.tenantId)
    return {
      apps: grants.map((grant) => ({
        id: grant.id,
        clientName: clientDisplayName(grant.clientName, grant.clientId),
        clientHost: clientIdHost(grant.clientId),
        // `offline_access` n'est pas une permission de Pengou : elle ne s'affiche pas.
        scopes: grant.scopes.filter((scope): scope is Scope => isScope(scope)),
        createdAt: grant.createdAt.toISOString(),
      })),
    }
  })

  // Révoque une autorisation de l'hôte, quel que soit l'espace actif (comme les clés API) : inconnue et
  // appartenant à un autre utilisateur se confondent (404). Le journal ne porte jamais de jeton.
  app.delete<{ Params: { id: string } }>(
    '/api/connected-apps/:id',
    { preHandler: requireUser },
    async (request, reply) => {
      const context = await resolveContextOr403(request, reply, systemDb, config)
      if (!context) return
      const grant = await findGrantById(systemDb, request.user.id, request.params.id)
      if (!grant || !(await revokeGrant(systemDb, request.user.id, request.params.id))) {
        return reply.code(404).send({ error: 'Application introuvable.' })
      }
      request.log.info(
        { event: 'oauth.consent.revoked', clientId: grant.clientId, tenantId: grant.tenantId ?? context.tenantId },
        'Autorisation OAuth révoquée',
      )
      return reply.code(204).send()
    },
  )
}
