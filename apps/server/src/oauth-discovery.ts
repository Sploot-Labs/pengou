import type { FastifyInstance, FastifyReply } from 'fastify'
import { oauthProviderAuthServerMetadata, type Auth } from '@splootlabs/auth'
import { SCOPES, type AppConfig } from '@splootlabs/shared'

/** Ressource protégée du MCP, `<BETTER_AUTH_URL>/mcp` : l'audience des jetons d'accès OAuth. */
export function mcpResourceUrl(authUrl: string): string {
  return `${trimSlashes(authUrl)}/mcp`
}

/** Serveur d'autorisation : l'émetteur des jetons, `<BETTER_AUTH_URL>/api/auth`. */
export function authorizationServerUrl(authUrl: string): string {
  return `${trimSlashes(authUrl)}/api/auth`
}

/** Métadonnées de la ressource /mcp (RFC 9728), à la racine de l'origine publique : cité par tout 401 de /mcp. */
export function protectedResourceMetadataUrl(authUrl: string): string {
  return `${new URL(authUrl).origin}/.well-known/oauth-protected-resource/mcp`
}

function trimSlashes(url: string): string {
  return url.replace(/\/+$/, '')
}

async function sendWebResponse(reply: FastifyReply, response: Response): Promise<FastifyReply> {
  reply.code(response.status)
  response.headers.forEach((value, name) => {
    reply.header(name, value)
  })
  return reply.send(await response.text())
}

/**
 * Documents de découverte OAuth, à la racine du domaine (le routeur de Better Auth ne voit que
 * `/api/auth/*`) : métadonnées du serveur d'autorisation (RFC 8414, chemin de l'émetteur suffixé) et de
 * la ressource protégée /mcp (RFC 9728). Publics, sans en-tête CORS : un client MCP les lit côté serveur.
 * Enregistrés seulement quand le fournisseur OAuth est chargé.
 */
export function registerOAuthDiscovery(app: FastifyInstance, deps: { auth: Auth; config: AppConfig }): void {
  const serverMetadata = oauthProviderAuthServerMetadata(deps.auth)
  app.get('/.well-known/oauth-authorization-server/api/auth', async (request, reply) => {
    const url = new URL(request.url, deps.config.authUrl)
    return sendWebResponse(reply, await serverMetadata(new Request(url, { method: 'GET' })))
  })

  const resourceMetadata = {
    resource: mcpResourceUrl(deps.config.authUrl),
    authorization_servers: [authorizationServerUrl(deps.config.authUrl)],
    scopes_supported: [...SCOPES, 'offline_access'],
    bearer_methods_supported: ['header'],
    resource_name: 'Pengou',
  }
  for (const path of ['/.well-known/oauth-protected-resource/mcp', '/.well-known/oauth-protected-resource']) {
    app.get(path, async () => resourceMetadata)
  }
}
