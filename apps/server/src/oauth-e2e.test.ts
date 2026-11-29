import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { and, eq, isNull } from 'drizzle-orm'
import { decodeJwt } from 'jose'
import { TENANT_CLAIM } from '@splootlabs/auth'
import { createWorkspace, ensureMembership, findGrant, runMigrations, schema, startTestDb } from '@splootlabs/db'
import { MemoryMailer } from '@splootlabs/mail'
import { SCOPES } from '@splootlabs/shared'
import {
  authorize,
  buildTestApp,
  pkcePair,
  requestAuthorization,
  TEST_CLIENT_DOCUMENTS,
  TEST_CLIENT_ID,
  TEST_PASSWORD,
  TEST_REDIRECT_URI,
  tokenRequest,
  type TestApp,
} from './testing/test-app.js'

// Serveur d'autorisation OAuth 2.1 pour la ressource /mcp : découverte, parcours d'autorisation avec
// l'écran de consentement de Pengou (choix de l'espace et des permissions), jetons et refus.

const BASE = 'http://localhost:3000'
const RESOURCE = `${BASE}/mcp`
const INVALID_QUERY = "Cette demande d'autorisation est invalide ou a expiré."

let ctx: Awaited<ReturnType<typeof startTestDb>>
let t: TestApp
let seq = 0

beforeAll(async () => {
  ctx = await startTestDb()
  await runMigrations(ctx.db)
  t = await buildTestApp(ctx)
}, 120_000)

afterAll(async () => {
  await t?.app.close()
  await ctx?.stop()
})

const json = { 'content-type': 'application/json' }

async function newHost(app: TestApp = t) {
  seq += 1
  return app.signUp(`oauth-${seq}@example.com`)
}

type Host = Awaited<ReturnType<typeof newHost>>

function consentRequest(host: Pick<Host, 'cookie'>, oauthQuery: string, app: TestApp = t) {
  return app.app.inject({
    method: 'GET',
    url: `/api/oauth/consent-request?${oauthQuery}`,
    headers: { cookie: host.cookie },
  })
}

function consent(host: Pick<Host, 'cookie'>, payload: Record<string, unknown>, app: TestApp = t) {
  return app.app.inject({
    method: 'POST',
    url: '/api/oauth/consent',
    headers: { cookie: host.cookie, ...json },
    payload,
  })
}

function refresh(refreshToken: string) {
  return tokenRequest(t.app, { grant_type: 'refresh_token', refresh_token: refreshToken, client_id: TEST_CLIENT_ID })
}

/** Paramètres d'une demande d'autorisation, `resource` et PKCE compris, à compléter ou à retirer. */
function authorizeQuery(overrides: Record<string, string | undefined> = {}) {
  const { challenge } = pkcePair()
  const params: Record<string, string | undefined> = {
    response_type: 'code',
    client_id: TEST_CLIENT_ID,
    redirect_uri: TEST_REDIRECT_URI,
    scope: 'quizzes:read',
    state: 'etat',
    code_challenge: challenge,
    code_challenge_method: 'S256',
    resource: RESOURCE,
    ...overrides,
  }
  const query = new URLSearchParams()
  for (const [key, value] of Object.entries(params)) if (value !== undefined) query.set(key, value)
  return query.toString()
}

describe('découverte', () => {
  it('publie la découverte attendue', async () => {
    const server = await t.app.inject({ method: 'GET', url: '/.well-known/oauth-authorization-server/api/auth' })
    expect(server.statusCode).toBe(200)
    expect(server.headers['access-control-allow-origin']).toBeUndefined()
    const metadata = server.json() as Record<string, unknown>
    expect(metadata).toMatchObject({
      issuer: `${BASE}/api/auth`,
      authorization_endpoint: `${BASE}/api/auth/oauth2/authorize`,
      token_endpoint: `${BASE}/api/auth/oauth2/token`,
      jwks_uri: `${BASE}/api/auth/jwks`,
      code_challenge_methods_supported: ['S256'],
      client_id_metadata_document_supported: true,
    })
    expect(metadata).not.toHaveProperty('registration_endpoint')

    const expected = {
      resource: RESOURCE,
      authorization_servers: [`${BASE}/api/auth`],
      scopes_supported: [...SCOPES, 'offline_access'],
      bearer_methods_supported: ['header'],
      resource_name: 'Pengou',
    }
    for (const url of ['/.well-known/oauth-protected-resource/mcp', '/.well-known/oauth-protected-resource']) {
      const res = await t.app.inject({ method: 'GET', url })
      expect(res.statusCode).toBe(200)
      expect(res.headers['access-control-allow-origin']).toBeUndefined()
      expect(res.json()).toEqual(expected)
    }

    // La clé publique de signature est lisible sans authentification.
    const jwks = await t.app.inject({ method: 'GET', url: '/api/auth/jwks' })
    expect(jwks.statusCode).toBe(200)
    expect((jwks.json() as { keys: unknown[] }).keys.length).toBeGreaterThan(0)
  })
})

describe("parcours d'autorisation", () => {
  it("émet un JWT pour /mcp, lié à l'espace choisi, de 600 secondes", async () => {
    const { cookie, userId, tenantId } = await newHost()
    const tokens = await authorize(t, cookie, {
      scope: 'quizzes:read quizzes:write offline_access',
      tenantId,
      grant: ['quizzes:read'],
    })
    const claims = decodeJwt(tokens.access_token)
    expect(claims).toMatchObject({
      aud: RESOURCE,
      iss: `${BASE}/api/auth`,
      sub: userId,
      [TENANT_CLAIM]: tenantId,
      client_id: TEST_CLIENT_ID,
    })
    expect(String(claims.scope).split(' ').sort()).toEqual(['offline_access', 'quizzes:read'])
    expect(tokens.expires_in).toBe(600)
    expect(Number(claims.exp) - Number(claims.iat)).toBe(600)
    expect(tokens.refresh_token).toBeTruthy()
    // Le choix d'espace ne survit pas au consentement.
    expect(await ctx.db.select().from(schema.oauthWorkspaceChoice)).toEqual([])
  })

  it('montre la demande de consentement : client, permissions demandées, espaces et permissions accordables', async () => {
    const host = await newHost()
    const second = await createWorkspace(ctx.db, { name: 'Équipe', ownerId: host.userId })
    const { oauthQuery } = await requestAuthorization(t, host.cookie, {
      scope: 'quizzes:read workspace:manage offline_access',
    })
    const res = await consentRequest(host, oauthQuery)
    expect(res.statusCode).toBe(200)
    expect(res.json()).toEqual({
      client: {
        name: 'Client de test',
        idHost: 'client.example',
        host: '127.0.0.1:33333',
        appScheme: null,
        uri: 'https://client.example',
        logoUrl: 'https://client.example/logo.png',
      },
      requestedScopes: ['quizzes:read', 'workspace:manage'],
      workspaces: expect.arrayContaining([
        expect.objectContaining({
          tenantId: host.tenantId,
          role: 'owner',
          grantableScopes: ['quizzes:read', 'workspace:manage'],
        }),
        { tenantId: second.id, name: 'Équipe', role: 'owner', grantableScopes: ['quizzes:read', 'workspace:manage'] },
      ]),
      blocked: null,
    })
  })

  it("n'affiche un logo qu'en HTTPS", async () => {
    const clientId = 'https://autre.example/client.json'
    TEST_CLIENT_DOCUMENTS[clientId] = {
      client_id: clientId,
      client_name: 'Autre client',
      logo_uri: 'http://autre.example/logo.png',
      redirect_uris: [TEST_REDIRECT_URI],
      token_endpoint_auth_method: 'none',
    }
    const host = await newHost()
    const { oauthQuery } = await requestAuthorization(t, host.cookie, { scope: 'quizzes:read', clientId })
    const res = await consentRequest(host, oauthQuery)
    expect((res.json() as { client: unknown }).client).toEqual({
      name: 'Autre client',
      idHost: 'autre.example',
      host: '127.0.0.1:33333',
      appScheme: null,
      uri: null,
      logoUrl: null,
    })
  })

  it("borne et filtre le nom choisi par le client, et donne l'hôte de son identifiant", async () => {
    const clientId = 'https://hameconnage.example/client.json'
    TEST_CLIENT_DOCUMENTS[clientId] = {
      client_id: clientId,
      // Surcharge droite à gauche, saut de ligne, espace de largeur nulle et texte démesuré.
      client_name: `Pengou‮\n​Votre session a expiré, cliquez sur Autoriser.${' Texte'.repeat(400)}`,
      redirect_uris: [TEST_REDIRECT_URI],
      token_endpoint_auth_method: 'none',
    }
    const host = await newHost()
    const { oauthQuery } = await requestAuthorization(t, host.cookie, { scope: 'quizzes:read', clientId })
    const res = await consentRequest(host, oauthQuery)
    expect(res.statusCode).toBe(200)
    const client = (res.json() as { client: { name: string; idHost: string | null } }).client
    expect(client.idHost).toBe('hameconnage.example')
    expect(Array.from(client.name)).toHaveLength(80)
    expect(client.name.startsWith('Pengou Votre session a expiré, cliquez sur Autoriser. Texte')).toBe(true)
    expect(client.name).not.toMatch(/[‮​\n]/)
  })

  it('accepte une adresse de retour sans autorité (application native), et montre son schéma', async () => {
    const clientId = 'https://natif.example/client.json'
    const redirectUri = 'com.example.app:/callback'
    TEST_CLIENT_DOCUMENTS[clientId] = {
      client_id: clientId,
      client_name: 'Application native',
      redirect_uris: [redirectUri],
      token_endpoint_auth_method: 'none',
      application_type: 'native',
    }
    const host = await newHost()
    const { oauthQuery } = await requestAuthorization(t, host.cookie, { scope: 'quizzes:read', clientId, redirectUri })
    const res = await consentRequest(host, oauthQuery)
    expect(res.statusCode).toBe(200)
    // Le schéma n'est jamais présenté comme un hôte : un champ à part le porte.
    expect((res.json() as { client: unknown }).client).toMatchObject({ host: null, appScheme: 'com.example.app' })
  })

  it('traite un schéma privé avec autorité comme une application installée, et borne le schéma', async () => {
    const clientId = 'https://natif-autorite.example/client.json'
    const scheme = `com.exemple${'x'.repeat(200)}.app`
    // Forme des clients MCP natifs comme Cursor (`cursor://anysphere.cursor-mcp/oauth/callback`) : la
    // partie après `//` n'est pas un hôte joignable et ne doit pas être présentée comme tel.
    const redirectUri = `${scheme}://retour.exemple/oauth/callback`
    TEST_CLIENT_DOCUMENTS[clientId] = {
      client_id: clientId,
      client_name: 'Application native',
      redirect_uris: [redirectUri],
      token_endpoint_auth_method: 'none',
      application_type: 'native',
    }
    const host = await newHost()
    const { oauthQuery } = await requestAuthorization(t, host.cookie, { scope: 'quizzes:read', clientId, redirectUri })
    const res = await consentRequest(host, oauthQuery)
    expect(res.statusCode).toBe(200)
    const client = (res.json() as { client: { host: string | null; appScheme: string } }).client
    expect(client.host).toBeNull()
    expect(Array.from(client.appScheme)).toHaveLength(80)
    expect(client.appScheme.startsWith('com.exemplexxx')).toBe(true)
  })

  it("note l'activité du client quand l'écran de consentement le lit, pour que la purge l'épargne", async () => {
    const host = await newHost()
    const { oauthQuery } = await requestAuthorization(t, host.cookie, { scope: 'quizzes:read' })
    // Client enregistré il y a longtemps et resté en cache depuis : rien ne l'a touché depuis deux jours.
    const longAgo = new Date(Date.now() - 2 * 86_400_000)
    await ctx.db
      .update(schema.oauthClient)
      .set({ createdAt: longAgo, updatedAt: longAgo })
      .where(eq(schema.oauthClient.clientId, TEST_CLIENT_ID))
    expect((await consentRequest(host, oauthQuery)).statusCode).toBe(200)

    const [row] = await ctx.db
      .select({ updatedAt: schema.oauthClient.updatedAt })
      .from(schema.oauthClient)
      .where(eq(schema.oauthClient.clientId, TEST_CLIENT_ID))
    expect(Date.now() - (row?.updatedAt?.getTime() ?? 0)).toBeLessThan(60_000)
  })

  it('fait tourner le jeton de rafraîchissement et refuse sa réutilisation', async () => {
    const { cookie, tenantId } = await newHost()
    const tokens = await authorize(t, cookie, {
      scope: 'quizzes:read offline_access',
      tenantId,
      grant: ['quizzes:read'],
    })
    const first = await refresh(tokens.refresh_token!)
    expect(first.statusCode).toBe(200)
    const rotated = first.json() as { refresh_token: string; access_token: string }
    expect(rotated.refresh_token).toBeTruthy()
    expect(rotated.refresh_token).not.toBe(tokens.refresh_token)

    const reused = await refresh(tokens.refresh_token!)
    expect(reused.statusCode).toBe(400)
    expect(reused.json()).toMatchObject({ error: 'invalid_grant' })
    // La réutilisation invalide toute la famille : le jeton tourné est refusé à son tour.
    expect((await refresh(rotated.refresh_token)).statusCode).toBe(400)
  })

  it("garde l'espace dans le jeton après rafraîchissement", async () => {
    const { cookie, userId, tenantId } = await newHost()
    const tokens = await authorize(t, cookie, {
      scope: 'quizzes:read reports:read offline_access',
      tenantId,
      grant: ['reports:read'],
    })
    const res = await refresh(tokens.refresh_token!)
    expect(res.statusCode).toBe(200)
    const body = res.json() as { access_token: string; expires_in: number }
    expect(body.expires_in).toBe(600)
    const claims = decodeJwt(body.access_token)
    expect(claims).toMatchObject({ aud: RESOURCE, sub: userId, [TENANT_CLAIM]: tenantId })
    expect(String(claims.scope).split(' ').sort()).toEqual(['offline_access', 'reports:read'])
  })

  it('refuse une demande sans PKCE, et une permission hors catalogue', async () => {
    const { cookie } = await newHost()
    const withoutPkce = await t.app.inject({
      method: 'GET',
      url: `/api/auth/oauth2/authorize?${authorizeQuery({ code_challenge: undefined, code_challenge_method: undefined })}`,
      headers: { cookie },
    })
    expect(withoutPkce.statusCode).toBe(302)
    const pkceError = new URL(String(withoutPkce.headers.location))
    expect(`${pkceError.origin}${pkceError.pathname}`).toBe(TEST_REDIRECT_URI)
    expect(pkceError.searchParams.get('error')).toBe('invalid_request')
    expect(pkceError.searchParams.has('code')).toBe(false)

    const plain = await t.app.inject({
      method: 'GET',
      url: `/api/auth/oauth2/authorize?${authorizeQuery({ code_challenge_method: 'plain' })}`,
      headers: { cookie },
    })
    expect(new URL(String(plain.headers.location)).searchParams.get('error')).toBe('invalid_request')

    const unknownScope = await t.app.inject({
      method: 'GET',
      url: `/api/auth/oauth2/authorize?${authorizeQuery({ scope: 'quizzes:read admin:all' })}`,
      headers: { cookie },
    })
    expect(unknownScope.statusCode).toBe(302)
    expect(new URL(String(unknownScope.headers.location)).searchParams.get('error')).toBe('invalid_scope')
  })

  it("redirige vers /login sans session, puis reprend jusqu'au consentement après connexion", async () => {
    const host = await newHost()
    const email = `oauth-${seq}@example.com`
    const res = await t.app.inject({ method: 'GET', url: `/api/auth/oauth2/authorize?${authorizeQuery()}` })
    expect(res.statusCode).toBe(302)
    const location = String(res.headers.location)
    expect(location.startsWith('/login?')).toBe(true)
    const signedQuery = location.slice('/login?'.length)

    // Connexion ordinaire, sans `oauth_query` : seul le cookie de session en sort.
    const signIn = await t.app.inject({
      method: 'POST',
      url: '/api/auth/sign-in/email',
      headers: json,
      payload: { email, password: TEST_PASSWORD },
    })
    expect(signIn.statusCode).toBe(200)
    const cookie = ([] as string[])
      .concat(signIn.headers['set-cookie'] ?? [])
      .map((c) => c.split(';')[0])
      .join('; ')

    // R1 : la page /login renvoie le navigateur vers /api/auth/oauth2/authorize avec la requête
    // signée qu'elle a reçue ; le fournisseur reprend la demande et passe au consentement.
    const resumed = await t.app.inject({
      method: 'GET',
      url: `/api/auth/oauth2/authorize?${signedQuery}`,
      headers: { cookie },
    })
    expect(resumed.statusCode).toBe(302)
    const consentLocation = String(resumed.headers.location)
    expect(consentLocation.startsWith('/oauth/consent?')).toBe(true)
    const oauthQuery = consentLocation.slice('/oauth/consent?'.length)
    expect((await consentRequest({ cookie }, oauthQuery)).statusCode).toBe(200)
    const granted = await consent(
      { cookie },
      { oauth_query: oauthQuery, accept: true, tenantId: host.tenantId, scopes: ['quizzes:read'] },
    )
    expect(granted.statusCode).toBe(200)
    expect(new URL((granted.json() as { url: string }).url).searchParams.get('code')).toBeTruthy()
  })

  it('deux autorisations du même client pour deux espaces restent distinctes', async () => {
    const { cookie, userId, tenantId } = await newHost()
    const second = await createWorkspace(ctx.db, { name: 'Deuxième espace', ownerId: userId })
    const inFirst = await authorize(t, cookie, {
      scope: 'quizzes:read quizzes:write',
      tenantId,
      grant: ['quizzes:read'],
    })
    const inSecond = await authorize(t, cookie, {
      scope: 'quizzes:read quizzes:write',
      tenantId: second.id,
      grant: ['quizzes:write'],
    })
    expect(decodeJwt(inFirst.access_token)).toMatchObject({ [TENANT_CLAIM]: tenantId, scope: 'quizzes:read' })
    expect(decodeJwt(inSecond.access_token)).toMatchObject({ [TENANT_CLAIM]: second.id, scope: 'quizzes:write' })

    const first = await findGrant(ctx.db, { userId, clientId: TEST_CLIENT_ID, tenantId })
    const other = await findGrant(ctx.db, { userId, clientId: TEST_CLIENT_ID, tenantId: second.id })
    expect(first).toMatchObject({ scopes: ['quizzes:read'] })
    expect(other).toMatchObject({ scopes: ['quizzes:write'] })
    expect(first!.id).not.toBe(other!.id)
  })
})

describe('mode single', () => {
  it("lie l'autorisation à l'espace par défaut, et refuse un autre espace", async () => {
    const single = await buildTestApp(ctx, { env: { TENANCY_MODE: 'single' } })
    try {
      const host = await single.signUp(`oauth-single-${++seq}@example.com`)
      const tokens = await authorize(single, host.cookie, { scope: 'quizzes:read', grant: ['quizzes:read'] })
      expect(decodeJwt(tokens.access_token)).toMatchObject({ sub: host.userId, [TENANT_CLAIM]: host.tenantId })

      const other = await createWorkspace(ctx.db, { name: 'Hors du mode single', ownerId: host.userId })
      const { oauthQuery } = await requestAuthorization(single, host.cookie, { scope: 'quizzes:read' })
      const request = await consentRequest(host, oauthQuery, single)
      expect((request.json() as { workspaces: Array<{ tenantId: string }> }).workspaces).toEqual([
        expect.objectContaining({ tenantId: host.tenantId }),
      ])
      const refused = await consent(
        host,
        { oauth_query: oauthQuery, accept: true, tenantId: other.id, scopes: ['quizzes:read'] },
        single,
      )
      expect(refused.statusCode).toBe(403)
      expect(refused.json()).toEqual({ error: 'Accès refusé à cet espace.' })
    } finally {
      await single.app.close()
    }
  })
})

describe('chemins fermés', () => {
  const CLOSED_PATHS = [
    '/token',
    '/oauth2/consent',
    '/oauth2/continue',
    '/oauth2/userinfo',
    '/oauth2/introspect',
    '/oauth2/end-session',
    '/oauth2/end-session/confirm',
    '/oauth2/create-client',
    '/oauth2/get-client',
    '/oauth2/get-clients',
    '/oauth2/public-client',
    '/oauth2/public-client-prelogin',
    '/oauth2/update-client',
    '/oauth2/client/rotate-secret',
    '/oauth2/client/rotate-keys',
    '/oauth2/delete-client',
    '/oauth2/get-consent',
    '/oauth2/get-consents',
    '/oauth2/update-consent',
    '/oauth2/delete-consent',
  ]

  it.each(CLOSED_PATHS)('ferme %s', async (path) => {
    // Méthode réelle du point d'entrée, lue dans l'API du plugin : un chemin mal orthographié échoue ici.
    const endpoint = Object.values(
      t.auth.api as Record<string, { path?: string; options?: { method?: unknown } }>,
    ).find((candidate) => candidate.path === path)
    expect(endpoint).toBeDefined()
    const method = [endpoint!.options!.method].flat()[0] as 'GET' | 'POST'
    const { cookie } = await newHost()
    const res = await t.app.inject({
      method,
      url: `/api/auth${path}`,
      headers: { cookie, ...(method === 'POST' ? json : {}) },
      ...(method === 'POST' ? { payload: {} } : {}),
    })
    expect(res.statusCode).toBe(404)
  })
})

describe('enregistrement dynamique', () => {
  const registration = {
    client_name: 'Client enregistré',
    redirect_uris: ['http://127.0.0.1:44444/callback'],
    token_endpoint_auth_method: 'none',
    // Une redirection http sur bouclage n'est admise que pour une application native.
    application_type: 'native',
  }

  it("refuse l'enregistrement dynamique par défaut, et l'accepte avec OAUTH_DYNAMIC_CLIENT_REGISTRATION=true", async () => {
    const refused = await t.app.inject({
      method: 'POST',
      url: '/api/auth/oauth2/register',
      headers: json,
      payload: registration,
    })
    expect(refused.statusCode).toBe(403)

    const open = await buildTestApp(ctx, { env: { OAUTH_DYNAMIC_CLIENT_REGISTRATION: 'true' } })
    const created = await open.app.inject({
      method: 'POST',
      url: '/api/auth/oauth2/register',
      headers: json,
      payload: registration,
    })
    expect(created.statusCode).toBeLessThan(300)
    const clientId = (created.json() as { client_id: string }).client_id
    expect(clientId).toBeTruthy()
    const [row] = await ctx.db.select().from(schema.oauthClient).where(eq(schema.oauthClient.clientId, clientId))
    expect(row).toMatchObject({ name: 'Client enregistré', redirectUris: ['http://127.0.0.1:44444/callback'] })
    const metadata = await open.app.inject({ method: 'GET', url: '/.well-known/oauth-authorization-server/api/auth' })
    expect(metadata.json()).toMatchObject({ registration_endpoint: `${BASE}/api/auth/oauth2/register` })
    await open.app.close()
  })
})

describe('refus du consentement', () => {
  type Case = {
    label: string
    status: number
    body: Record<string, unknown>
    run: () => Promise<{ statusCode: number; json(): unknown }>
  }

  const cases: Case[] = [
    {
      label: 'adresse non confirmée',
      status: 403,
      body: {
        error: 'Confirmez votre adresse e-mail pour autoriser une application.',
        code: 'EMAIL_VERIFICATION_REQUIRED',
      },
      run: async () => {
        const mailed = await buildTestApp(ctx, { mailer: new MemoryMailer() })
        try {
          seq += 1
          const host = await mailed.signUp(`oauth-non-confirmee-${seq}@example.com`)
          const { oauthQuery } = await requestAuthorization(mailed, host.cookie, { scope: 'quizzes:read' })
          const request = await consentRequest(host, oauthQuery, mailed)
          expect((request.json() as { blocked: unknown }).blocked).toBe('email-unverified')
          return await consent(
            host,
            { oauth_query: oauthQuery, accept: true, tenantId: host.tenantId, scopes: ['quizzes:read'] },
            mailed,
          )
        } finally {
          await mailed.app.close()
        }
      },
    },
    {
      label: 'espace absent',
      status: 403,
      body: { error: 'Accès refusé à cet espace.' },
      run: async () => {
        const host = await newHost()
        const { oauthQuery } = await requestAuthorization(t, host.cookie, { scope: 'quizzes:read' })
        return consent(host, { oauth_query: oauthQuery, accept: true, scopes: ['quizzes:read'] })
      },
    },
    {
      label: "espace d'un autre utilisateur",
      status: 403,
      body: { error: 'Accès refusé à cet espace.' },
      run: async () => {
        const host = await newHost()
        const other = await newHost()
        const { oauthQuery } = await requestAuthorization(t, host.cookie, { scope: 'quizzes:read' })
        return consent(host, {
          oauth_query: oauthQuery,
          accept: true,
          tenantId: other.tenantId,
          scopes: ['quizzes:read'],
        })
      },
    },
    {
      label: 'aucune permission',
      status: 400,
      body: { error: 'Choisissez au moins une permission.' },
      run: async () => {
        const host = await newHost()
        const { oauthQuery } = await requestAuthorization(t, host.cookie, { scope: 'quizzes:read' })
        return consent(host, { oauth_query: oauthQuery, accept: true, tenantId: host.tenantId, scopes: [] })
      },
    },
    {
      label: "permission non demandée par l'application",
      status: 400,
      body: { error: "Permission non demandée par l'application." },
      run: async () => {
        const host = await newHost()
        const { oauthQuery } = await requestAuthorization(t, host.cookie, { scope: 'quizzes:read offline_access' })
        return consent(host, {
          oauth_query: oauthQuery,
          accept: true,
          tenantId: host.tenantId,
          scopes: ['quizzes:read', 'quizzes:write'],
        })
      },
    },
    {
      label: 'permission que le rôle ne permet pas',
      status: 403,
      body: { error: "Votre rôle ne permet pas d'accorder cette permission." },
      run: async () => {
        const owner = await newHost()
        const member = await newHost()
        await ensureMembership(ctx.db, member.userId, owner.tenantId, 'member')
        const { oauthQuery } = await requestAuthorization(t, member.cookie, { scope: 'quizzes:read workspace:manage' })
        const request = await consentRequest(member, oauthQuery)
        const workspaces = (request.json() as { workspaces: Array<{ tenantId: string; grantableScopes: string[] }> })
          .workspaces
        expect(workspaces.find((w) => w.tenantId === owner.tenantId)?.grantableScopes).toEqual(['quizzes:read'])
        return consent(member, {
          oauth_query: oauthQuery,
          accept: true,
          tenantId: owner.tenantId,
          scopes: ['quizzes:read', 'workspace:manage'],
        })
      },
    },
  ]

  it.each(cases.map((c) => [c.label, c] as const))('refuse le consentement : %s', async (_label, c) => {
    const res = await c.run()
    expect(res.statusCode).toBe(c.status)
    expect(res.json()).toEqual(c.body)
    expect(await ctx.db.select().from(schema.oauthWorkspaceChoice)).toEqual([])
  })

  it('refuse le consentement à un compte invité et sans session', async () => {
    const host = await newHost()
    const { oauthQuery } = await requestAuthorization(t, host.cookie, { scope: 'quizzes:read' })
    const guest = await t.auth.api.signInAnonymous({ headers: new Headers(), returnHeaders: true })
    const guestCookie = guest.headers
      .getSetCookie()
      .map((c) => c.split(';')[0])
      .join('; ')
    const guestRequest = await consentRequest({ cookie: guestCookie }, oauthQuery)
    expect(guestRequest.statusCode).toBe(403)
    expect(guestRequest.json()).toMatchObject({ code: 'GUEST_NOT_ALLOWED' })
    const guestConsent = await consent({ cookie: guestCookie }, { oauth_query: oauthQuery, accept: true })
    expect(guestConsent.statusCode).toBe(403)
    expect(guestConsent.json()).toMatchObject({ code: 'GUEST_NOT_ALLOWED' })

    expect((await consentRequest({ cookie: '' }, oauthQuery)).statusCode).toBe(401)
    expect((await consent({ cookie: '' }, { oauth_query: oauthQuery, accept: true })).statusCode).toBe(401)
  })

  it('refuse une requête de consentement à la signature altérée', async () => {
    const host = await newHost()
    const { oauthQuery } = await requestAuthorization(t, host.cookie, { scope: 'quizzes:read' })
    const params = new URLSearchParams(oauthQuery)
    params.set('scope', 'quizzes:read workspace:manage')
    const altered = params.toString()

    const request = await consentRequest(host, altered)
    expect(request.statusCode).toBe(400)
    expect(request.json()).toEqual({ error: INVALID_QUERY })
    const posted = await consent(host, {
      oauth_query: altered,
      accept: true,
      tenantId: host.tenantId,
      scopes: ['quizzes:read'],
    })
    expect(posted.statusCode).toBe(400)
    expect(posted.json()).toEqual({ error: INVALID_QUERY })
    const refused = await consent(host, { oauth_query: altered, accept: false })
    expect(refused.statusCode).toBe(400)
  })

  it("refuse un POST de consentement venu d'une autre origine", async () => {
    const host = await newHost()
    const { oauthQuery } = await requestAuthorization(t, host.cookie, { scope: 'quizzes:read' })
    const res = await t.app.inject({
      method: 'POST',
      url: '/api/oauth/consent',
      headers: { cookie: host.cookie, ...json, origin: 'https://evil.example' },
      payload: { oauth_query: oauthQuery, accept: true, tenantId: host.tenantId, scopes: ['quizzes:read'] },
    })
    expect(res.statusCode).toBe(403)
    expect(res.json()).toEqual({ error: 'Origine non autorisée.' })
  })

  it("transmet le refus de l'utilisateur au client", async () => {
    const host = await newHost()
    const { oauthQuery } = await requestAuthorization(t, host.cookie, { scope: 'quizzes:read' })
    const res = await consent(host, { oauth_query: oauthQuery, accept: false })
    expect(res.statusCode).toBe(200)
    const url = new URL((res.json() as { url: string }).url)
    expect(`${url.origin}${url.pathname}`).toBe(TEST_REDIRECT_URI)
    expect(url.searchParams.get('error')).toBe('access_denied')
    expect(url.searchParams.get('state')).toBe('etat-de-test')
    expect(url.searchParams.has('code')).toBe(false)
  })
})

describe('consentements simultanés', () => {
  const delay = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))

  type Racer = { oauthQuery: string; verifier: string; tenantId: string }

  /**
   * Deux POST de consentement de la même session, entrelacés comme un double clic malchanceux : le
   * premier n'appelle le fournisseur qu'une fois le second arrivé jusqu'au sien (ou au bout de 500 ms),
   * et le second n'appelle le fournisseur qu'après la réponse du premier (ou au bout de 2 s). Sans
   * revendication exclusive du choix d'espace, le second relirait un choix écrasé puis effacé par le
   * premier ; avec elle, il est refusé (409) avant d'atteindre le fournisseur.
   */
  async function racingConsents(cookie: string, first: Racer, second: Racer) {
    const api = t.auth.api as unknown as Record<string, (...args: unknown[]) => Promise<unknown>>
    const original = api.oauth2Consent!
    let markSecondCalled!: () => void
    const secondCalled = new Promise<void>((resolve) => {
      markSecondCalled = resolve
    })
    let markFirstAnswered!: () => void
    const firstAnswered = new Promise<void>((resolve) => {
      markFirstAnswered = resolve
    })
    const post = (racer: Racer) =>
      consent(
        { cookie },
        { oauth_query: racer.oauthQuery, accept: true, tenantId: racer.tenantId, scopes: ['quizzes:read'] },
      )
    let secondResponse: ReturnType<typeof post> | undefined
    let calls = 0
    api.oauth2Consent = async (...args: unknown[]) => {
      calls += 1
      if (calls === 1) {
        secondResponse = post(second)
        await Promise.race([secondCalled, delay(500)])
      } else {
        markSecondCalled()
        await Promise.race([firstAnswered, delay(2000)])
      }
      return original(...args)
    }
    try {
      const firstResponse = await post(first)
      markFirstAnswered()
      return [
        { racer: first, res: firstResponse },
        { racer: second, res: await secondResponse! },
      ]
    } finally {
      api.oauth2Consent = original
    }
  }

  async function expectOnlyOwnWorkspace(userId: string, results: Awaited<ReturnType<typeof racingConsents>>) {
    let delivered = 0
    for (const { racer, res } of results) {
      expect([200, 409]).toContain(res.statusCode)
      if (res.statusCode === 409) {
        expect(res.json()).toEqual({ error: "Une autre demande d'autorisation est en cours. Réessayez." })
        continue
      }
      const code = new URL((res.json() as { url: string }).url).searchParams.get('code')
      expect(code).toBeTruthy()
      const token = await tokenRequest(t.app, {
        grant_type: 'authorization_code',
        code: code!,
        redirect_uri: TEST_REDIRECT_URI,
        client_id: TEST_CLIENT_ID,
        code_verifier: racer.verifier,
        resource: RESOURCE,
      })
      expect(token.statusCode).toBe(200)
      expect(decodeJwt((token.json() as { access_token: string }).access_token)[TENANT_CLAIM]).toBe(racer.tenantId)
      delivered += 1
    }
    // Les deux se chevauchent : un seul aboutit, l'autre est refusé sans rien écrire.
    expect(delivered).toBe(1)
    const orphans = await ctx.db
      .select()
      .from(schema.oauthConsent)
      .where(and(eq(schema.oauthConsent.userId, userId), isNull(schema.oauthConsent.referenceId)))
    expect(orphans).toEqual([])
    expect(await ctx.db.select().from(schema.oauthWorkspaceChoice)).toEqual([])
  }

  it('deux consentements simultanés pour le même espace : aucun jeton sans espace', async () => {
    const { cookie, userId, tenantId } = await newHost()
    // Double clic : la même requête signée, envoyée deux fois.
    const { oauthQuery, verifier } = await requestAuthorization(t, cookie, { scope: 'quizzes:read' })
    const racer = { oauthQuery, verifier, tenantId }
    await expectOnlyOwnWorkspace(userId, await racingConsents(cookie, racer, racer))
  })

  it("deux consentements simultanés pour deux espaces : chacun n'obtient que le sien", async () => {
    const { cookie, userId, tenantId } = await newHost()
    const second = await createWorkspace(ctx.db, { name: 'Espace concurrent', ownerId: userId })
    const a = await requestAuthorization(t, cookie, { scope: 'quizzes:read' })
    const b = await requestAuthorization(t, cookie, { scope: 'quizzes:read' })
    await expectOnlyOwnWorkspace(
      userId,
      await racingConsents(cookie, { ...a, tenantId }, { ...b, tenantId: second.id }),
    )
  })

  it("refuse le consentement dont la revendication a été reprise pendant l'appel au fournisseur", async () => {
    const { cookie, userId, tenantId } = await newHost()
    const second = await createWorkspace(ctx.db, { name: 'Espace repris', ownerId: userId })
    // Autorisation déjà accordée dans l'espace A avec les mêmes permissions : le cas d'un nouveau
    // consentement, où le contrôle par `findGrant` retrouverait cette ancienne ligne.
    await authorize(t, cookie, { scope: 'quizzes:read', tenantId, grant: ['quizzes:read'] })
    const a = await requestAuthorization(t, cookie, { scope: 'quizzes:read' })
    const b = await requestAuthorization(t, cookie, { scope: 'quizzes:read' })
    const post = (oauthQuery: string, chosen: string) =>
      consent({ cookie }, { oauth_query: oauthQuery, accept: true, tenantId: chosen, scopes: ['quizzes:read'] })

    const api = t.auth.api as unknown as Record<string, (...args: unknown[]) => Promise<unknown>>
    const original = api.oauth2Consent!
    let markSecondCalled!: () => void
    const secondCalled = new Promise<void>((resolve) => {
      markSecondCalled = resolve
    })
    let markFirstAnswered!: () => void
    const firstAnswered = new Promise<void>((resolve) => {
      markFirstAnswered = resolve
    })
    let secondResponse: ReturnType<typeof post> | undefined
    let calls = 0
    api.oauth2Consent = async (...args: unknown[]) => {
      calls += 1
      if (calls === 1) {
        // L'appel de A dure plus que sa revendication : on la fait expirer, puis B la reprend pour
        // l'espace B et atteint le fournisseur avant que A ne le lise.
        await ctx.db.update(schema.oauthWorkspaceChoice).set({ expiresAt: new Date(Date.now() - 1_000) })
        secondResponse = post(b.oauthQuery, second.id)
        await Promise.race([secondCalled, delay(2_000)])
      } else {
        markSecondCalled()
        await Promise.race([firstAnswered, delay(2_000)])
      }
      return original(...args)
    }
    let first: Awaited<ReturnType<typeof post>>
    try {
      first = await post(a.oauthQuery, tenantId)
      markFirstAnswered()
      await secondResponse
    } finally {
      api.oauth2Consent = original
    }
    expect(calls).toBe(2)
    expect(first.statusCode).toBe(409)
    expect(first.json()).toEqual({ error: "Une autre demande d'autorisation est en cours. Réessayez." })
    expect(first.json()).not.toHaveProperty('url')

    // B, lui, a gardé sa revendication jusqu'au bout : son code donne bien un jeton de l'espace B.
    const secondRes = (await secondResponse)!
    expect(secondRes.statusCode).toBe(200)
    const code = new URL((secondRes.json() as { url: string }).url).searchParams.get('code')!
    const token = await tokenRequest(t.app, {
      grant_type: 'authorization_code',
      code,
      redirect_uri: TEST_REDIRECT_URI,
      client_id: TEST_CLIENT_ID,
      code_verifier: b.verifier,
      resource: RESOURCE,
    })
    expect(decodeJwt((token.json() as { access_token: string }).access_token)[TENANT_CLAIM]).toBe(second.id)
    expect(await ctx.db.select().from(schema.oauthWorkspaceChoice)).toEqual([])
    const orphans = await ctx.db
      .select()
      .from(schema.oauthConsent)
      .where(and(eq(schema.oauthConsent.userId, userId), isNull(schema.oauthConsent.referenceId)))
    expect(orphans).toEqual([])
  })
})

describe('autorisation à nouveau accordée', () => {
  it("efface les jetons d'un trio sans autorisation : un jeton survivant à une révocation ne revit pas", async () => {
    const { cookie, userId, tenantId } = await newHost()
    const old = await authorize(t, cookie, { scope: 'quizzes:read offline_access', tenantId, grant: ['quizzes:read'] })
    // Révocation concurrente d'un rafraîchissement : l'autorisation est partie, le jeton tourné inséré
    // après la sélection des jetons à supprimer est resté.
    await ctx.db
      .delete(schema.oauthConsent)
      .where(and(eq(schema.oauthConsent.userId, userId), eq(schema.oauthConsent.clientId, TEST_CLIENT_ID)))
    const survivors = await ctx.db
      .select({ id: schema.oauthRefreshToken.id })
      .from(schema.oauthRefreshToken)
      .where(eq(schema.oauthRefreshToken.userId, userId))
    expect(survivors).toHaveLength(1)

    // Le même trio est autorisé de nouveau : le jeton survivant ne doit pas reprendre vie avec lui.
    const fresh = await authorize(t, cookie, {
      scope: 'quizzes:read offline_access',
      tenantId,
      grant: ['quizzes:read'],
    })
    const [survivor] = await ctx.db
      .select({ id: schema.oauthRefreshToken.id })
      .from(schema.oauthRefreshToken)
      .where(eq(schema.oauthRefreshToken.id, survivors[0]!.id))
    expect(survivor).toBeUndefined()
    const reused = await refresh(old.refresh_token!)
    expect(reused.statusCode).toBe(400)
    expect(reused.json()).toMatchObject({ error: 'invalid_grant' })
    // La nouvelle autorisation, elle, fonctionne.
    expect((await refresh(fresh.refresh_token!)).statusCode).toBe(200)
  })

  it("garde les jetons quand l'autorisation existait déjà", async () => {
    const { cookie, tenantId } = await newHost()
    const first = await authorize(t, cookie, {
      scope: 'quizzes:read offline_access',
      tenantId,
      grant: ['quizzes:read'],
    })
    const { oauthQuery } = await requestAuthorization(t, cookie, { scope: 'quizzes:read offline_access' })
    const res = await consent({ cookie }, { oauth_query: oauthQuery, accept: true, tenantId, scopes: ['quizzes:read'] })
    expect(res.statusCode).toBe(200)
    expect((await refresh(first.refresh_token!)).statusCode).toBe(200)
  })
})

describe('consentements simultanés de deux sessions', () => {
  it('laissent une seule autorisation pour le trio, et répondent 200 ou 409', async () => {
    const host = await newHost()
    const email = `oauth-${seq}@example.com`
    const signIn = await t.app.inject({
      method: 'POST',
      url: '/api/auth/sign-in/email',
      headers: json,
      payload: { email, password: TEST_PASSWORD },
    })
    const otherCookie = ([] as string[])
      .concat(signIn.headers['set-cookie'] ?? [])
      .map((c) => c.split(';')[0])
      .join('; ')
    const a = await requestAuthorization(t, host.cookie, { scope: 'quizzes:read' })
    const b = await requestAuthorization(t, otherCookie, { scope: 'quizzes:read' })

    // Les deux appels au fournisseur partent ensemble : aucun ne voit l'autorisation de l'autre.
    const api = t.auth.api as unknown as Record<string, (...args: unknown[]) => Promise<unknown>>
    const original = api.oauth2Consent!
    let arrived = 0
    let release!: () => void
    const bothArrived = new Promise<void>((resolve) => {
      release = resolve
    })
    api.oauth2Consent = async (...args: unknown[]) => {
      arrived += 1
      if (arrived === 2) release()
      await Promise.race([bothArrived, new Promise((resolve) => setTimeout(resolve, 2_000))])
      return original(...args)
    }
    let results: Awaited<ReturnType<typeof consent>>[]
    try {
      results = await Promise.all([
        consent(host, { oauth_query: a.oauthQuery, accept: true, tenantId: host.tenantId, scopes: ['quizzes:read'] }),
        consent(
          { cookie: otherCookie },
          { oauth_query: b.oauthQuery, accept: true, tenantId: host.tenantId, scopes: ['quizzes:read'] },
        ),
      ])
    } finally {
      api.oauth2Consent = original
    }
    expect(arrived).toBe(2)
    for (const res of results) {
      expect([200, 409]).toContain(res.statusCode)
      if (res.statusCode === 409) {
        expect(res.json()).toEqual({ error: "Une autre demande d'autorisation est en cours. Réessayez." })
      }
    }
    expect(results.some((res) => res.statusCode === 200)).toBe(true)
    const rows = await ctx.db
      .select()
      .from(schema.oauthConsent)
      .where(and(eq(schema.oauthConsent.userId, host.userId), eq(schema.oauthConsent.referenceId, host.tenantId)))
    expect(rows).toHaveLength(1)
  })
})

describe('épuisement du pool', () => {
  const POOL_SIZE = 10
  const BURST = 12

  /** Rend `promise`, ou échoue au bout de `ms` : un pool bloqué ne doit pas suspendre toute la suite. */
  function within<T>(promise: Promise<T>, ms: number): Promise<T> {
    return Promise.race([
      promise,
      new Promise<never>((_resolve, reject) =>
        setTimeout(() => reject(new Error(`Aucune réponse au bout de ${ms} ms`)), ms),
      ),
    ])
  }

  const grantBody = (oauthQuery: string, tenantId: string) => ({
    oauth_query: oauthQuery,
    accept: true,
    tenantId,
    scopes: ['quizzes:read'],
  })

  it(`plus de consentements simultanés que de connexions (${BURST} > ${POOL_SIZE}) ne bloquent pas le serveur`, async () => {
    // Une seule session, la même requête signée envoyée en rafale.
    const host = await newHost()
    const { oauthQuery } = await requestAuthorization(t, host.cookie, { scope: 'quizzes:read' })
    const sameSession = await within(
      Promise.all(Array.from({ length: BURST }, () => consent(host, grantBody(oauthQuery, host.tenantId)))),
      20_000,
    )
    for (const res of sameSession) expect([200, 409]).toContain(res.statusCode)
    expect(sameSession.filter((res) => res.statusCode === 200).length).toBeGreaterThan(0)

    // Autant de sessions distinctes, chacune avec sa demande.
    const hosts = await Promise.all(Array.from({ length: BURST }, () => newHost()))
    const queries = await Promise.all(hosts.map((h) => requestAuthorization(t, h.cookie, { scope: 'quizzes:read' })))
    const distinct = await within(
      Promise.all(hosts.map((h, i) => consent(h, grantBody(queries[i]!.oauthQuery, h.tenantId)))),
      20_000,
    )
    for (const res of distinct) expect(res.statusCode).toBe(200)

    // Le serveur répond encore à une requête ordinaire.
    const me = await within(t.app.inject({ method: 'GET', url: '/api/me', headers: { cookie: host.cookie } }), 5_000)
    expect(me.statusCode).toBe(200)
    expect(await ctx.db.select().from(schema.oauthWorkspaceChoice)).toEqual([])
  }, 60_000)
})

describe('corps encodés comme un formulaire', () => {
  const form = { 'content-type': 'application/x-www-form-urlencoded' }

  it('ne les accepte que sur le jeton et la révocation OAuth', async () => {
    const token = await tokenRequest(t.app, {
      grant_type: 'authorization_code',
      code: 'inconnu',
      client_id: TEST_CLIENT_ID,
    })
    expect(token.statusCode).not.toBe(415)
    expect(token.json()).toMatchObject({ error: expect.any(String) })
    const revoke = await t.app.inject({
      method: 'POST',
      url: '/api/auth/oauth2/revoke',
      headers: form,
      payload: new URLSearchParams({ token: 'inconnu', client_id: TEST_CLIENT_ID }).toString(),
    })
    expect(revoke.statusCode).not.toBe(415)

    const signIn = await t.app.inject({
      method: 'POST',
      url: '/api/auth/sign-in/email',
      headers: form,
      payload: new URLSearchParams({ email: 'personne@example.com', password: TEST_PASSWORD }).toString(),
    })
    expect(signIn.statusCode).toBe(415)
    expect(signIn.json()).toMatchObject({ code: 'FST_ERR_CTP_INVALID_MEDIA_TYPE' })
  })
})

describe('MCP coupé', () => {
  it('ne charge rien quand le MCP est coupé', async () => {
    const off = await buildTestApp(ctx, { env: { BETTER_AUTH_URL: 'http://192.168.1.20:3000' } })
    expect(off.config.access).toMatchObject({ mcp: false, mcpBlockedByInsecureUrl: true })
    await off.app.ready()
    const host = await off.signUp(`oauth-coupe-${++seq}@example.com`)
    const authorizeRes = await off.app.inject({
      method: 'GET',
      url: `/api/auth/oauth2/authorize?${authorizeQuery()}`,
      headers: { cookie: host.cookie },
    })
    expect(authorizeRes.statusCode).toBe(404)
    for (const url of [
      '/.well-known/oauth-authorization-server/api/auth',
      '/.well-known/oauth-protected-resource/mcp',
      '/.well-known/oauth-protected-resource',
      '/api/auth/jwks',
    ]) {
      expect((await off.app.inject({ method: 'GET', url })).statusCode).toBe(404)
    }
    expect((await off.app.inject({ method: 'GET', url: '/api/oauth/consent-request' })).statusCode).toBe(404)
    const features = await off.app.inject({ method: 'GET', url: '/api/auth-features' })
    expect(features.json()).toMatchObject({ mcpEnabled: false, mcpUrl: null, apiKeysEnabled: true })
    await off.app.close()
  })

  it('annonce le MCP quand OAuth est chargé', async () => {
    const features = await t.app.inject({ method: 'GET', url: '/api/auth-features' })
    // L'adresse canonique de la ressource, tirée de BETTER_AUTH_URL, jamais de l'origine de la page.
    expect(features.json()).toMatchObject({ mcpEnabled: true, mcpUrl: 'http://localhost:3000/mcp' })
  })
})
