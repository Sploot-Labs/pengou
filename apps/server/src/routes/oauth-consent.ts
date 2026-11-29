import type { FastifyInstance, FastifyRequest } from 'fastify'
import { fromNodeHeaders } from 'better-auth/node'
import {
  claimWorkspaceChoice,
  deleteConsentsWithoutWorkspace,
  deleteGrantTokens,
  findGrant,
  getMembershipRole,
  getOAuthClient,
  hasPgErrorCode,
  listUserWorkspaces,
  markOAuthClientActive,
  PG_UNIQUE_VIOLATION,
  releaseWorkspaceChoice,
  resolveTenantId,
  TenantAccessDeniedError,
  type Db,
} from '@splootlabs/db'
import { verifyOAuthQuery, type Auth } from '@splootlabs/auth'
import { isScope, scopesAllowedForRole, type AppConfig, type Scope } from '@splootlabs/shared'
import { cleanDisplayText, clientDisplayName, clientIdHost } from '../oauth-client-display.js'
import { requireUser } from '../require-user.js'

type Deps = { systemDb: Db; config: AppConfig; auth: Auth; mailEnabled?: boolean }

const INVALID_REQUEST = "Cette demande d'autorisation est invalide ou a expiré."
const WORKSPACE_DENIED = 'Accès refusé à cet espace.'
/**
 * Durée de vie de la revendication du choix d'espace : elle n'a qu'à couvrir un appel au fournisseur,
 * et une requête morte sans la relâcher ne doit pas bloquer longtemps les consentements de la session.
 */
const WORKSPACE_CHOICE_TTL_MS = 30_000
const CONSENT_IN_PROGRESS = "Une autre demande d'autorisation est en cours. Réessayez."
const OFFLINE_ACCESS = 'offline_access'
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** Partie requête de l'URL reçue, telle que le fournisseur l'a signée (`?` exclu). */
function rawQuery(url: string): string {
  const index = url.indexOf('?')
  return index === -1 ? '' : url.slice(index + 1)
}

/** Permissions du catalogue Pengou demandées par le client, dans l'ordre de la demande (`offline_access` exclu). */
function requestedPengouScopes(query: URLSearchParams): Scope[] {
  const requested = (query.get('scope') ?? '').split(' ').filter(isScope)
  return [...new Set(requested)]
}

function httpUrl(value: string | null, protocols: readonly string[]): string | null {
  if (!value) return null
  try {
    return protocols.includes(new URL(value).protocol) ? value : null
  } catch {
    return null
  }
}

/**
 * Ce que l'écran montre de l'adresse de retour. Adresse http(s) : son hôte, dans `host`. Toute autre
 * adresse est un schéma privé d'application installée (`com.example.app:/callback`, ou avec une
 * autorité, `monapp://retour`) : son schéma, nettoyé et borné comme le nom du client, dans `appScheme`,
 * pour que l'écran ne le présente jamais comme une destination. `null` si l'adresse ne s'analyse pas.
 */
function returnAddress(url: string): { host: string | null; appScheme: string | null } | null {
  let parsed: URL
  try {
    parsed = new URL(url)
  } catch {
    return null
  }
  if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
    return parsed.host ? { host: parsed.host, appScheme: null } : null
  }
  const appScheme = cleanDisplayText(parsed.protocol.replace(/:$/, ''))
  return appScheme ? { host: null, appScheme } : null
}

/** Vrai si `url` (absolue ou relative) porte un code d'autorisation. */
function hasCode(url: string, base: string): boolean {
  try {
    return new URL(url, base).searchParams.has('code')
  } catch {
    return false
  }
}

function sortedScopes(scopes: readonly string[]): string {
  return [...scopes].sort().join(' ')
}

/** Erreur d'une méthode `auth.api` (APIError de better-call) avec un statut client. */
function isClientApiError(error: unknown): boolean {
  const status = (error as { statusCode?: unknown } | null)?.statusCode
  return typeof status === 'number' && status >= 400 && status < 500
}

/**
 * Écran de consentement OAuth de Pengou (`/oauth/consent` côté web). Le fournisseur y renvoie le
 * navigateur avec une requête signée ; ces deux routes la vérifient, présentent la demande, puis
 * transmettent la décision au fournisseur par son point de consentement, appelé côté serveur (son
 * chemin HTTP est fermé). Session seule (`null` dans l'inventaire) : `requireUser` refuse déjà une clé
 * API, un compte invité, une absence de session et des CGU non acceptées.
 *
 * L'espace n'est jamais transmis au fournisseur dans la requête : la route le retient pour la session
 * (`claimWorkspaceChoice`), et `consentReferenceId` le relit pendant l'appel. C'est ce qui lie
 * l'autorisation, le code et les jetons à cet espace.
 */
export function registerOAuthConsentRoutes(app: FastifyInstance, deps: Deps): void {
  const { systemDb, config, auth } = deps
  const mailEnabled = deps.mailEnabled === true

  /** Paramètres de la requête signée, ou `null` si la signature est fausse ou expirée. */
  async function verified(oauthQuery: string): Promise<URLSearchParams | null> {
    if (oauthQuery.length === 0 || !(await verifyOAuthQuery(auth, oauthQuery))) return null
    return new URLSearchParams(oauthQuery)
  }

  /** Espaces que l'utilisateur peut choisir : tous ses espaces en mode multi, l'espace par défaut sinon. */
  async function selectableWorkspaces(userId: string) {
    const workspaces = await listUserWorkspaces(systemDb, userId)
    if (config.tenancyMode === 'multi') return workspaces
    try {
      const defaultTenantId = await resolveTenantId(systemDb, config, { userId })
      return workspaces.filter((workspace) => workspace.tenantId === defaultTenantId)
    } catch (error) {
      if (error instanceof TenantAccessDeniedError) return []
      throw error
    }
  }

  /** Espace retenu pour le consentement, ou `null` (absent, mal formé, ou sans appartenance). */
  async function chosenWorkspace(userId: string, input: unknown): Promise<string | null> {
    if (input !== undefined && (typeof input !== 'string' || !UUID.test(input))) return null
    const tenantId = input as string | undefined
    // En mode multi, l'espace est toujours explicite.
    if (tenantId === undefined && config.tenancyMode === 'multi') return null
    try {
      const resolved = await resolveTenantId(systemDb, config, { userId, explicitTenantId: tenantId })
      // En mode single, un espace fourni doit être l'espace par défaut.
      if (tenantId !== undefined && resolved.toLowerCase() !== tenantId.toLowerCase()) return null
      return resolved
    } catch (error) {
      if (error instanceof TenantAccessDeniedError) return null
      throw error
    }
  }

  /**
   * Appelle le consentement du fournisseur (`POST /oauth2/consent`) avec la session de la requête. Rend
   * l'URL où envoyer le navigateur ; `invalid` si le fournisseur refuse la demande (signature expirée
   * entre-temps, permission non demandée) ; `conflict` si le consentement simultané d'une autre session
   * a écrit l'autorisation du même trio entre la lecture et l'écriture du fournisseur (index unique).
   */
  async function providerConsent(
    request: FastifyRequest,
    body: { accept: boolean; scope?: string; oauth_query: string },
  ): Promise<{ url: string } | 'invalid' | 'conflict'> {
    const headers = fromNodeHeaders(request.headers)
    // Le fournisseur exige une requête web (il relance sa demande d'autorisation, qui la lit) : elle
    // porte les en-têtes de la requête reçue, donc le cookie de session. Le corps passe par `body`.
    const webRequest = new Request(new URL('/api/auth/oauth2/consent', config.authUrl), { method: 'POST', headers })
    try {
      const result = await auth.api.oauth2Consent({ headers, body, request: webRequest, asResponse: false })
      return { url: result.url }
    } catch (error) {
      if (isClientApiError(error)) return 'invalid'
      // Violation d'unicité, éventuellement enveloppée (Drizzle, adaptateur de Better Auth).
      if (hasPgErrorCode(error, PG_UNIQUE_VIOLATION)) return 'conflict'
      throw error
    }
  }

  app.get('/api/oauth/consent-request', { preHandler: requireUser }, async (request, reply) => {
    const query = await verified(rawQuery(request.url))
    const clientId = query?.get('client_id')
    const redirectUri = query?.get('redirect_uri')
    const client = clientId ? await getOAuthClient(systemDb, clientId) : null
    const returnTo = redirectUri ? returnAddress(redirectUri) : null
    if (!query || !client || !returnTo) return reply.code(400).send({ error: INVALID_REQUEST })
    // Un parcours en cours : la purge des clients inutilisés, fondée sur la dernière activité, l'épargne.
    await markOAuthClientActive(systemDb, client.clientId, new Date())

    const requestedScopes = requestedPengouScopes(query)
    const workspaces = (await selectableWorkspaces(request.user.id)).map((workspace) => {
      const allowed = new Set(scopesAllowedForRole(workspace.role))
      return {
        tenantId: workspace.tenantId,
        name: workspace.name,
        role: workspace.role,
        grantableScopes: requestedScopes.filter((scope) => allowed.has(scope)),
      }
    })
    return {
      // Données déclarées par le client lui-même : affichées pour information, jamais comme preuve. Seul
      // `idHost` est vérifié : Pengou a lu le document de métadonnées à cette adresse.
      client: {
        name: clientDisplayName(client.name, client.clientId),
        idHost: clientIdHost(client.clientId),
        host: returnTo.host,
        appScheme: returnTo.appScheme,
        uri: httpUrl(client.uri, ['https:', 'http:']),
        logoUrl: httpUrl(client.icon, ['https:']),
      },
      requestedScopes,
      workspaces,
      blocked: mailEnabled && !request.user.emailVerified ? 'email-unverified' : null,
    }
  })

  app.post('/api/oauth/consent', { preHandler: requireUser }, async (request, reply) => {
    const body = (request.body ?? {}) as {
      oauth_query?: unknown
      accept?: unknown
      tenantId?: unknown
      scopes?: unknown
    }
    const oauthQuery = typeof body.oauth_query === 'string' ? body.oauth_query : ''
    const query = await verified(oauthQuery)
    if (!query || typeof body.accept !== 'boolean') return reply.code(400).send({ error: INVALID_REQUEST })
    const clientId = query.get('client_id') ?? ''

    if (!body.accept) {
      const refused = await providerConsent(request, { accept: false, oauth_query: oauthQuery })
      if (typeof refused === 'string') return reply.code(400).send({ error: INVALID_REQUEST })
      request.log.info({ event: 'oauth.consent.denied', clientId }, 'Autorisation OAuth refusée')
      return { url: refused.url }
    }

    if (mailEnabled && !request.user.emailVerified) {
      return reply.code(403).send({
        error: 'Confirmez votre adresse e-mail pour autoriser une application.',
        code: 'EMAIL_VERIFICATION_REQUIRED',
      })
    }
    const tenantId = await chosenWorkspace(request.user.id, body.tenantId)
    if (!tenantId) return reply.code(403).send({ error: WORKSPACE_DENIED })
    if (!Array.isArray(body.scopes) || body.scopes.length === 0) {
      return reply.code(400).send({ error: 'Choisissez au moins une permission.' })
    }
    const requested = requestedPengouScopes(query)
    if (!body.scopes.every((scope) => typeof scope === 'string' && (requested as string[]).includes(scope))) {
      return reply.code(400).send({ error: "Permission non demandée par l'application." })
    }
    const granted = [...new Set(body.scopes as Scope[])]
    // Rôle relu en base : l'autorisation ne peut pas accorder plus que ce que l'hôte peut faire.
    // Sans appartenance lisible (retirée entre-temps), l'espace est refusé.
    const role = await getMembershipRole(systemDb, request.user.id, tenantId)
    if (!role) return reply.code(403).send({ error: WORKSPACE_DENIED })
    const allowed = new Set(scopesAllowedForRole(role))
    if (!granted.every((scope) => allowed.has(scope))) {
      return reply.code(403).send({ error: "Votre rôle ne permet pas d'accorder cette permission." })
    }

    // Session résolue depuis les mêmes cookies que le fournisseur : il passe ce même `session.id` à
    // `consentReferenceId`.
    const session = await auth.api.getSession({ headers: fromNodeHeaders(request.headers) })
    if (!session) return reply.code(401).send({ error: 'Non authentifié.' })
    const sessionId = session.session.id
    const offline = (query.get('scope') ?? '').split(' ').includes(OFFLINE_ACCESS)
    const scope = [...granted, ...(offline ? [OFFLINE_ACCESS] : [])].join(' ')

    // Le choix d'espace est une revendication exclusive par session : un second POST de la même session
    // (double clic, deux onglets), sur n'importe quelle instance, est refusé tout de suite au lieu
    // d'écraser ou d'effacer le choix que le fournisseur est en train de relire. Aucune connexion n'est
    // tenue pendant l'appel au fournisseur, et aucune requête n'en attend une autre.
    const now = new Date()
    const owner = await claimWorkspaceChoice(
      systemDb,
      sessionId,
      tenantId,
      new Date(now.getTime() + WORKSPACE_CHOICE_TTL_MS),
      now,
    )
    if (!owner) return reply.code(409).send({ error: CONSENT_IN_PROGRESS })
    const grantKey = { userId: request.user.id, clientId, tenantId }
    const decide = async () => {
      // Lu avant l'appel : le fournisseur écrit l'autorisation pendant celui-ci.
      const existed = (await findGrant(systemDb, grantKey)) !== null
      const answer = await providerConsent(request, { accept: true, scope, oauth_query: oauthQuery })
      if (answer === 'invalid' || answer === 'conflict') return { status: answer }
      const { url } = answer
      // Contrôle après coup : aucune autorisation sans espace ne doit exister pour ce client et, si un
      // code est émis, l'autorisation enregistrée doit porter cet espace et ces permissions. Sinon l'URL
      // (et son code) n'est pas rendue : le code non remis expire seul.
      const orphans = await deleteConsentsWithoutWorkspace(systemDb, request.user.id, clientId)
      if (orphans > 0) return { status: 'conflict' as const }
      if (hasCode(url, config.authUrl)) {
        const grant = await findGrant(systemDb, grantKey)
        if (sortedScopes(grant?.scopes ?? []) !== sortedScopes(scope.split(' '))) return { status: 'conflict' as const }
      }
      // Trio sans autorisation avant cet appel : aucun jeton légitime ne peut exister (le fournisseur
      // n'émet ici qu'un code, les jetons viennent à son échange). Un jeton de rafraîchissement tourné
      // pendant une révocation (le rafraîchissement ne relit jamais l'autorisation) reprendrait sinon vie
      // avec la nouvelle autorisation.
      if (!existed) await deleteGrantTokens(systemDb, grantKey)
      return { status: 'granted' as const, url }
    }
    let decided: Awaited<ReturnType<typeof decide>>
    let released: boolean
    try {
      decided = await decide()
    } finally {
      // Relâchée sur tous les chemins, erreur du fournisseur comprise.
      released = await releaseWorkspaceChoice(systemDb, sessionId, owner)
    }
    // Le jeton de propriétaire est unique et jamais réutilisé : un relâchement réussi prouve que la
    // revendication n'a pas été reprise (expirée, puis prise par une autre requête de la session) pendant
    // que le fournisseur lisait l'espace. Sinon, le code a pu être lié à l'espace de l'autre requête :
    // l'URL n'est pas rendue. Les autorisations liées à un espace restent, l'autre requête peut en être
    // la propriétaire légitime.
    const outcome = released ? decided : { status: 'conflict' as const }
    if (outcome.status === 'invalid') return reply.code(400).send({ error: INVALID_REQUEST })
    if (outcome.status === 'conflict') {
      request.log.warn({ event: 'oauth.consent.conflict', clientId, tenantId }, 'Consentement OAuth concurrent écarté')
      return reply.code(409).send({ error: CONSENT_IN_PROGRESS })
    }
    const { url } = outcome
    request.log.info(
      { event: 'oauth.consent.granted', clientId, tenantId, scopes: granted },
      'Autorisation OAuth accordée',
    )
    return { url }
  })
}
