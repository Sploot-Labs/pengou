import { createHash, randomBytes } from 'node:crypto'
import type { FastifyInstance, LightMyRequestResponse } from 'fastify'
import { eq } from 'drizzle-orm'
import type { startTestDb } from '@splootlabs/db'
import { schema } from '@splootlabs/db'
import {
  createApiKeyService,
  createAuth,
  enabledSocialProviders,
  type ApiKeyService,
  type Auth,
  type AuthConfig,
} from '@splootlabs/auth'
import type { Mailer } from '@splootlabs/mail'
import { loadConfig, type AppConfig, type Scope } from '@splootlabs/shared'
import { buildServer } from '../app.js'
import { registerAuth } from '../auth-plugin.js'
import { registerEditor } from '../editor.js'
import { registerLegal } from '../legal.js'
import { mcpResourceUrl } from '../oauth-discovery.js'

export const TEST_PASSWORD = 'motdepasse-123456'

/** Lecteur des documents de métadonnées des clients OAuth (CIMD). */
export type ClientMetadataFetch = NonNullable<NonNullable<AuthConfig['mcp']>['fetchClientMetadata']>

/** Client OAuth de test, identifié par son document de métadonnées, servi par `testClientMetadata`. */
export const TEST_CLIENT_ID = 'https://client.example/oauth/client.json'
export const TEST_REDIRECT_URI = 'http://127.0.0.1:33333/callback'

/** Documents de métadonnées servis par le lecteur de test, par URL. */
export const TEST_CLIENT_DOCUMENTS: Record<string, Record<string, unknown>> = {
  [TEST_CLIENT_ID]: {
    client_id: TEST_CLIENT_ID,
    client_name: 'Client de test',
    client_uri: 'https://client.example',
    logo_uri: 'https://client.example/logo.png',
    redirect_uris: [TEST_REDIRECT_URI],
    token_endpoint_auth_method: 'none',
  },
}

/** Lecteur injecté à la place du lecteur réseau : sert `TEST_CLIENT_DOCUMENTS`, 404 pour toute autre URL. */
export const testClientMetadata: ClientMetadataFetch = async (input) => {
  const url = input instanceof Request ? input.url : String(input)
  const document = TEST_CLIENT_DOCUMENTS[url]
  if (!document) return new Response('Introuvable', { status: 404 })
  return new Response(JSON.stringify(document), { status: 200, headers: { 'content-type': 'application/json' } })
}

export type TestApp = {
  app: FastifyInstance
  auth: Auth
  config: AppConfig
  apiKeys: ApiKeyService
  /** Routes vues à l'enregistrement : "MÉTHODE chemin" vers `config.scopes` ou `null`. */
  routes: Map<string, readonly Scope[] | null>
  /** Inscrit un hôte et rend son cookie, son identifiant et son espace personnel. */
  signUp(email: string): Promise<{ cookie: string; userId: string; tenantId: string }>
}

/**
 * Application des tests d'accès par clé API, câblée comme `index.ts` (auth, mentions légales, éditeur)
 * sur une base réelle, en mode multi par défaut. Fermer l'application ne ferme pas la base.
 */
export async function buildTestApp(
  ctx: Awaited<ReturnType<typeof startTestDb>>,
  opts: {
    /** Ajouté à `{ NODE_ENV: 'test', TENANCY_MODE: 'multi' }`. */
    env?: Record<string, string>
    mailer?: Mailer
    logStream?: { write(line: string): void }
    /** Lecteur des documents de métadonnées des clients OAuth ; `testClientMetadata` par défaut. */
    fetchClientMetadata?: ClientMetadataFetch
    /** Horloge de l'éditeur (expiration des jetons sur /mcp, partie de démonstration). */
    now?: () => number
    /** Limite des invitations : coupée en test par défaut, activée ici pour les tests qui la visent. */
    invitationRateLimit?: boolean
  } = {},
): Promise<TestApp> {
  const config = loadConfig({ NODE_ENV: 'test', TENANCY_MODE: 'multi', ...opts.env })
  const app = await buildServer(config, { dbStatus: () => 'up', logStream: opts.logStream })

  const routes = new Map<string, readonly Scope[] | null>()
  app.addHook('onRoute', (route) => {
    if (!route.url.startsWith('/api')) return
    if (route.url === '/api/auth' || route.url.startsWith('/api/auth/')) return
    const scopes = (route.config as { scopes?: readonly Scope[] } | undefined)?.scopes ?? null
    for (const method of [route.method].flat()) {
      if (method === 'HEAD') continue
      routes.set(`${method} ${route.url}`, scopes)
    }
  })

  const mailer = opts.mailer
  const auth = createAuth(ctx.db, {
    secret: config.authSecret ?? config.sessionSecret,
    baseURL: config.authUrl,
    tenancyMode: config.tenancyMode,
    nodeEnv: config.nodeEnv,
    disableSignup: config.disableSignup,
    socialProviders: enabledSocialProviders(config),
    mailer,
    mailTransport: config.mail.transport,
    emailDomainCheck: config.emailDomainCheck,
    logger: app.log,
    termsVersion: config.legal?.termsVersion,
    mcp: config.access.mcp
      ? {
          resource: mcpResourceUrl(config.authUrl),
          dynamicClientRegistration: config.access.dynamicClientRegistration,
          fetchClientMetadata: opts.fetchClientMetadata ?? testClientMetadata,
        }
      : undefined,
  })
  await registerAuth(app, auth, {
    legal: config.legal,
    mailEnabled: mailer?.enabled === true,
    demo: config.demo,
    access: config.access,
    authUrl: config.authUrl,
  })
  registerLegal(app, { db: ctx.db, auth, legal: config.legal })
  registerEditor(app, {
    systemDb: ctx.db,
    appDb: ctx.appDb,
    auth,
    config,
    mailer,
    now: opts.now,
    invitationRateLimit: opts.invitationRateLimit,
  })

  async function signUp(email: string) {
    const res = await app.inject({
      method: 'POST',
      url: '/api/auth/sign-up/email',
      payload: { email, password: TEST_PASSWORD, name: email.split('@')[0] },
      headers: { 'content-type': 'application/json' },
    })
    if (res.statusCode !== 200) throw new Error(`Inscription de ${email} refusée (${res.statusCode}) : ${res.body}`)
    const cookie = ([] as string[])
      .concat(res.headers['set-cookie'] ?? [])
      .map((c) => c.split(';')[0])
      .join('; ')
    const userId = (res.json() as { user: { id: string } }).user.id
    const [membership] = await ctx.db
      .select({ tenantId: schema.membership.tenantId })
      .from(schema.membership)
      .where(eq(schema.membership.userId, userId))
    if (!membership) throw new Error(`Aucun espace personnel pour ${email}`)
    return { cookie, userId, tenantId: membership.tenantId }
  }

  return { app, auth, config, apiKeys: createApiKeyService(ctx.db, auth), routes, signUp }
}

/** Vérificateur PKCE aléatoire et son défi S256. */
export function pkcePair(): { verifier: string; challenge: string } {
  const verifier = randomBytes(32).toString('base64url')
  return { verifier, challenge: createHash('sha256').update(verifier).digest('base64url') }
}

export type AuthorizeParams = {
  /** Permissions demandées par le client, séparées par des espaces. */
  scope: string
  /** Espace choisi au consentement (facultatif en mode single : l'espace par défaut). */
  tenantId?: string
  /** Permissions cochées au consentement. */
  grant: Scope[]
  clientId?: string
  redirectUri?: string
  /** Ressource demandée ; `/mcp` par défaut, `null` pour n'en demander aucune (jeton opaque). */
  resource?: string | null
}

export type OAuthTokens = {
  access_token: string
  refresh_token?: string
  expires_in: number
  scope: string
  token_type: string
}

/** Réponse de `POST /api/auth/oauth2/token` (corps encodé comme un formulaire). */
export function tokenRequest(app: FastifyInstance, params: Record<string, string>): Promise<LightMyRequestResponse> {
  return app.inject({
    method: 'POST',
    url: '/api/auth/oauth2/token',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    payload: new URLSearchParams(params).toString(),
  })
}

/**
 * Demande d'autorisation (PKCE S256, ressource /mcp) par le navigateur de l'hôte connecté : rend la
 * requête signée de l'écran de consentement et le vérificateur PKCE. Échoue si le fournisseur ne
 * renvoie pas vers `/oauth/consent`.
 */
export async function requestAuthorization(
  { app, config }: TestApp,
  cookie: string,
  params: Pick<AuthorizeParams, 'scope' | 'clientId' | 'redirectUri' | 'resource'>,
): Promise<{ oauthQuery: string; verifier: string }> {
  const { verifier, challenge } = pkcePair()
  const query = new URLSearchParams({
    response_type: 'code',
    client_id: params.clientId ?? TEST_CLIENT_ID,
    redirect_uri: params.redirectUri ?? TEST_REDIRECT_URI,
    scope: params.scope,
    state: 'etat-de-test',
    code_challenge: challenge,
    code_challenge_method: 'S256',
  })
  const resource = params.resource === undefined ? mcpResourceUrl(config.authUrl) : params.resource
  if (resource !== null) query.set('resource', resource)
  const res = await app.inject({ method: 'GET', url: `/api/auth/oauth2/authorize?${query}`, headers: { cookie } })
  const location = String(res.headers.location ?? '')
  if (res.statusCode !== 302 || !location.startsWith('/oauth/consent?')) {
    throw new Error(`Demande d'autorisation sans écran de consentement (${res.statusCode}) : ${location || res.body}`)
  }
  return { oauthQuery: location.slice('/oauth/consent?'.length), verifier }
}

/**
 * Parcours complet d'une autorisation avec `app.inject` : demande avec PKCE S256 et `resource`,
 * lecture de la demande de consentement, consentement pour l'espace et les permissions donnés, puis
 * échange du code. Rend la réponse du point de jeton.
 */
export async function authorize(t: TestApp, cookie: string, params: AuthorizeParams): Promise<OAuthTokens> {
  const { app, config } = t
  const { oauthQuery, verifier } = await requestAuthorization(t, cookie, params)
  const consentRequest = await app.inject({
    method: 'GET',
    url: `/api/oauth/consent-request?${oauthQuery}`,
    headers: { cookie },
  })
  if (consentRequest.statusCode !== 200) {
    throw new Error(`Demande de consentement refusée (${consentRequest.statusCode}) : ${consentRequest.body}`)
  }
  const consent = await app.inject({
    method: 'POST',
    url: '/api/oauth/consent',
    // Comme un navigateur sur l'application : même origine que BETTER_AUTH_URL.
    headers: { cookie, 'content-type': 'application/json', origin: new URL(config.authUrl).origin },
    payload: { oauth_query: oauthQuery, accept: true, tenantId: params.tenantId, scopes: params.grant },
  })
  if (consent.statusCode !== 200) throw new Error(`Consentement refusé (${consent.statusCode}) : ${consent.body}`)
  const redirect = new URL((consent.json() as { url: string }).url)
  const code = redirect.searchParams.get('code')
  if (!code) throw new Error(`Aucun code dans la redirection : ${redirect}`)
  const exchange: Record<string, string> = {
    grant_type: 'authorization_code',
    code,
    redirect_uri: params.redirectUri ?? TEST_REDIRECT_URI,
    client_id: params.clientId ?? TEST_CLIENT_ID,
    code_verifier: verifier,
  }
  const resource = params.resource === undefined ? mcpResourceUrl(config.authUrl) : params.resource
  if (resource !== null) exchange.resource = resource
  const token = await tokenRequest(app, exchange)
  if (token.statusCode !== 200) throw new Error(`Échange du code refusé (${token.statusCode}) : ${token.body}`)
  return token.json() as OAuthTokens
}
