import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify'
import { createMcpHandler, type AuthInfo } from '@modelcontextprotocol/server'
import { hasPermission } from '@splootlabs/shared'
import { langOf } from '../i18n/localize.js'
import { mcpResourceUrl } from '../oauth-discovery.js'
import { RATE_LIMITED, type Principal } from '../principal.js'
import { createMcpAuthenticator } from './auth.js'
import { buildMcpServer } from './server.js'
import type { McpDeps, ToolContext } from './tooling.js'

type Authenticated = { principal: Principal; clientId: string }

// Résultat de la garde pour le gestionnaire, et clé de compteur de la limite par utilisateur (le
// générateur de clé de `createRateLimit` ne reçoit que la requête).
const authenticated = new WeakMap<FastifyRequest, Authenticated>()
const rateKeys = new WeakMap<FastifyRequest, string>()

/**
 * En-têtes non transmis au SDK : le jeton et le cookie (l'identité passe par `authInfo`, déjà
 * vérifiée), et ceux du transport, sans objet pour une requête dont le corps est déjà lu.
 */
const DROPPED_HEADERS = new Set([
  'authorization',
  'cookie',
  'host',
  'content-length',
  'transfer-encoding',
  'connection',
  'keep-alive',
  'expect',
  'upgrade',
])

/**
 * Requête web pour le SDK : méthode, URL et en-têtes (`content-type`, `accept`, en-têtes MCP). L'URL est
 * la ressource configurée, jamais l'en-tête Host reçu : un Host mal formé ferait échouer sa construction
 * après un jeton valide. Seule la requête (`?…`) de l'URL reçue est reprise.
 */
function toWebRequest(request: FastifyRequest, resource: URL, signal: AbortSignal): Request {
  const headers = new Headers()
  for (const [name, value] of Object.entries(request.headers)) {
    if (value === undefined || DROPPED_HEADERS.has(name)) continue
    headers.set(name, Array.isArray(value) ? value.join(', ') : value)
  }
  const url = new URL(resource)
  const query = request.url.indexOf('?')
  if (query !== -1) url.search = request.url.slice(query)
  return new Request(url, { method: request.method, headers, signal })
}

function methodNotAllowed(_request: FastifyRequest, reply: FastifyReply): FastifyReply {
  return reply.code(405).header('allow', 'POST').send({ error: 'Méthode non autorisée : utilisez POST.' })
}

/**
 * Ressource MCP sans état, `POST /mcp` : chaque requête est authentifiée (jeton OAuth vérifié, rôle
 * et autorisation relus), limitée par utilisateur, puis servie par un serveur MCP construit pour
 * elle, avec les seuls outils de son principal. Aucune session MCP : `GET` et `DELETE` répondent 405.
 */
export function registerMcp(app: FastifyInstance, deps: McpDeps & { now?: () => Date }): void {
  const authenticate = createMcpAuthenticator({
    auth: deps.auth,
    systemDb: deps.systemDb,
    config: deps.config,
    termsVersion: deps.termsVersion,
    now: deps.now,
  })
  // Contrôle brut, comme pour les clés API : la limite globale par IP a déjà consommé le
  // gestionnaire `app.rateLimit()` au onRequest.
  const checkRate = app.createRateLimit({
    max: deps.config.access.rateLimitPerMinute,
    timeWindow: '1 minute',
    keyGenerator: (request: FastifyRequest) => rateKeys.get(request) ?? `mcp-ip:${request.ip}`,
  })
  // Le contexte authentifié arrive par `authInfo.extra`, posé par le gestionnaire de la route.
  const handler = createMcpHandler(
    (c) => {
      const ctx = c.authInfo?.extra?.ctx as ToolContext | undefined
      if (!ctx) throw new Error('Requête MCP sans contexte authentifié')
      return buildMcpServer(ctx)
    },
    { onerror: (error) => app.log.warn({ event: 'mcp.error', err: error.name }, 'Requête MCP en échec') },
  )
  app.addHook('onClose', async () => {
    await handler.close()
  })
  const resource = new URL(mcpResourceUrl(deps.config.authUrl))

  // Garde en preHandler, comme `requireUser` : la limite globale par IP (onRequest) passe avant.
  // Un refus renvoie `reply`, ce qui termine la requête.
  async function guard(request: FastifyRequest, reply: FastifyReply): Promise<FastifyReply | undefined> {
    const result = await authenticate(request.headers.authorization)
    if (!result.ok) {
      request.log.warn({ event: 'credential.rejected', via: 'oauth', reason: result.reason }, 'Identifiant refusé')
      if (result.wwwAuthenticate) reply.header('www-authenticate', result.wwwAuthenticate)
      return reply.code(result.status).send(result.body)
    }
    const { principal } = result
    rateKeys.set(request, `mcp:${principal.user.id}`)
    const rate = await checkRate(request)
    rateKeys.delete(request)
    if (!rate.isAllowed && rate.isExceeded) {
      request.log.warn(
        { event: 'credential.rejected', via: 'oauth', reason: 'rate-limited', credentialId: principal.credentialId },
        'Identifiant refusé',
      )
      return reply
        .code(429)
        .header('retry-after', rate.ttlInSeconds)
        .send({ error: 'Trop de requêtes MCP. Réessayez dans un instant.', code: RATE_LIMITED })
    }
    // Comme `requireUser` : les opérations et la limite des invitations lisent `request.user`.
    request.user = principal.user
    request.principal = principal
    authenticated.set(request, result)
    request.log.info({ via: 'oauth', credentialId: principal.credentialId, userId: principal.user.id }, 'Accès MCP')
  }

  app.post('/mcp', { preHandler: guard }, async (request, reply) => {
    const auth = authenticated.get(request)
    if (!auth) throw new Error('/mcp sans authentification')
    const { principal, clientId } = auth
    const tenantId = principal.tenantId as string
    const role = principal.role ?? 'member'
    const ctx: ToolContext = {
      principal,
      // Même règle que `resolveTenantContext` : un membre ne voit que son propre contenu.
      actor: {
        user: principal.user,
        context: { tenantId, ownerId: hasPermission(role, 'content:access-all') ? undefined : principal.user.id },
      },
      // La langue annoncée par le client, s'il en annonce une : le courriel d'invitation la suit.
      workspaceActor: { user: principal.user, tenantId, role, lang: langOf(request) },
      deps,
      request,
    }
    const authInfo: AuthInfo = {
      // Le jeton ne sert plus après la garde : il n'est pas confié au SDK.
      token: '',
      clientId,
      scopes: [...(principal.scopes ?? [])],
      expiresAt: principal.expiresAt ? Math.floor(principal.expiresAt.getTime() / 1000) : undefined,
      resource,
      extra: { ctx },
    }
    // Client parti : l'échange en cours (flux SSE compris) est abandonné côté SDK.
    const abort = new AbortController()
    reply.raw.on('close', () => {
      if (!reply.raw.writableFinished) abort.abort()
    })
    const response = await handler.fetch(toWebRequest(request, resource, abort.signal), {
      authInfo,
      parsedBody: request.body,
    })
    // Fastify recopie lui-même une `Response` web : statut, en-têtes, et corps lu en flux (JSON ou SSE).
    return reply.send(response)
  })
  app.get('/mcp', methodNotAllowed)
  app.delete('/mcp', methodNotAllowed)
}
