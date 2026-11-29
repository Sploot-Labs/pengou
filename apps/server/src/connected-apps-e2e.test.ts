import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createWorkspace, runMigrations, startTestDb } from '@splootlabs/db'
import {
  authorize,
  buildTestApp,
  TEST_CLIENT_DOCUMENTS,
  TEST_CLIENT_ID,
  TEST_REDIRECT_URI,
  tokenRequest,
  type TestApp,
} from './testing/test-app.js'

// Applications connectées : l'hôte voit les autorisations OAuth de l'espace actif et les révoque. La
// révocation vaut dès la requête suivante : refresh refusé, et /mcp refuse même un jeton encore valide.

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

const INITIALIZE = {
  jsonrpc: '2.0',
  id: 1,
  method: 'initialize',
  params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'essai', version: '0.0.0' } },
}

async function newHost() {
  seq += 1
  return t.signUp(`apps-${seq}@example.com`)
}

type Host = Awaited<ReturnType<typeof newHost>>

function list(host: Pick<Host, 'cookie'>, tenantId: string) {
  return t.app.inject({
    method: 'GET',
    url: '/api/connected-apps',
    headers: { cookie: host.cookie, 'x-tenant-id': tenantId },
  })
}

function revoke(host: Pick<Host, 'cookie' | 'tenantId'>, id: string, tenantId: string = host.tenantId) {
  return t.app.inject({
    method: 'DELETE',
    url: `/api/connected-apps/${id}`,
    headers: { cookie: host.cookie, 'x-tenant-id': tenantId },
  })
}

function postMcp(token: string) {
  return t.app.inject({
    method: 'POST',
    url: '/mcp',
    headers: {
      'content-type': 'application/json',
      accept: 'application/json, text/event-stream',
      authorization: `Bearer ${token}`,
    },
    payload: INITIALIZE,
  })
}

function refresh(refreshToken: string) {
  return tokenRequest(t.app, { grant_type: 'refresh_token', refresh_token: refreshToken, client_id: TEST_CLIENT_ID })
}

async function connect(host: Host, tenantId = host.tenantId) {
  return authorize(t, host.cookie, {
    scope: 'quizzes:read offline_access',
    tenantId,
    grant: ['quizzes:read'],
  })
}

describe('applications connectées', () => {
  it("liste les applications de l'espace actif, pas celles d'un autre espace ni d'un autre utilisateur", async () => {
    const host = await newHost()
    const other = await newHost()
    const second = await createWorkspace(ctx.db, { name: 'Second espace', ownerId: host.userId })
    await connect(host)
    await connect(other)

    const res = await list(host, host.tenantId)
    expect(res.statusCode).toBe(200)
    const { apps } = res.json() as { apps: Array<Record<string, unknown>> }
    expect(apps).toHaveLength(1)
    expect(apps[0]).toMatchObject({
      clientName: 'Client de test',
      clientHost: 'client.example',
      scopes: ['quizzes:read'],
    })
    expect(typeof apps[0].id).toBe('string')
    expect(Number.isNaN(Date.parse(apps[0].createdAt as string))).toBe(false)
    expect(JSON.stringify(apps)).not.toContain('offline_access')

    expect(((await list(host, second.id)).json() as { apps: unknown[] }).apps).toEqual([])
    await connect(host, second.id)
    expect(((await list(host, second.id)).json() as { apps: unknown[] }).apps).toHaveLength(1)
    expect(((await list(other, other.tenantId)).json() as { apps: unknown[] }).apps).toHaveLength(1)
  })

  it("montre le nom du client borné et filtré, ou à défaut l'hôte de son identifiant", async () => {
    const hostile = 'https://nom-hostile.example/client.json'
    const nameless = 'https://sans-nom.example/client.json'
    TEST_CLIENT_DOCUMENTS[hostile] = {
      client_id: hostile,
      client_name: `‮Assistant⁩\n  officiel ${'x'.repeat(300)}`,
      redirect_uris: [TEST_REDIRECT_URI],
      token_endpoint_auth_method: 'none',
    }
    TEST_CLIENT_DOCUMENTS[nameless] = {
      client_id: nameless,
      client_name: '​‏',
      redirect_uris: [TEST_REDIRECT_URI],
      token_endpoint_auth_method: 'none',
    }
    const host = await newHost()
    for (const clientId of [hostile, nameless]) {
      await authorize(t, host.cookie, {
        scope: 'quizzes:read',
        tenantId: host.tenantId,
        grant: ['quizzes:read'],
        clientId,
      })
    }
    const { apps } = (await list(host, host.tenantId)).json() as { apps: Array<{ clientName: string }> }
    const names = apps.map((app) => app.clientName)
    expect(names).toContain('sans-nom.example')
    const shown = names.find((name) => name.startsWith('Assistant officiel x'))
    expect(shown).toBeDefined()
    expect(Array.from(shown!)).toHaveLength(80)
  })

  it("montre l'hôte vérifié de l'identifiant, même quand le document ne déclare aucune adresse", async () => {
    // Le fournisseur refuse déjà un `client_uri` d'une autre origine que l'identifiant ; sans
    // `client_uri`, l'hôte affiché reste celui où Pengou a lu le document.
    const silent = 'https://sans-adresse.example/client.json'
    TEST_CLIENT_DOCUMENTS[silent] = {
      client_id: silent,
      client_name: 'Claude',
      redirect_uris: [TEST_REDIRECT_URI],
      token_endpoint_auth_method: 'none',
    }
    const host = await newHost()
    await authorize(t, host.cookie, {
      scope: 'quizzes:read',
      tenantId: host.tenantId,
      grant: ['quizzes:read'],
      clientId: silent,
    })
    const { apps } = (await list(host, host.tenantId)).json() as { apps: Array<Record<string, unknown>> }
    expect(apps).toHaveLength(1)
    expect(apps[0]).toMatchObject({ clientName: 'Claude', clientHost: 'sans-adresse.example' })
  })

  it("ne montre aucun hôte pour un client enregistré dynamiquement, même s'il déclare une adresse", async () => {
    const open = await buildTestApp(ctx, { env: { OAUTH_DYNAMIC_CLIENT_REGISTRATION: 'true' } })
    try {
      const registered = await open.app.inject({
        method: 'POST',
        url: '/api/auth/oauth2/register',
        headers: { 'content-type': 'application/json' },
        payload: {
          client_name: 'Client enregistré',
          client_uri: 'https://claude.ai',
          redirect_uris: [TEST_REDIRECT_URI],
          token_endpoint_auth_method: 'none',
          application_type: 'native',
        },
      })
      expect(registered.statusCode).toBeLessThan(300)
      const clientId = (registered.json() as { client_id: string }).client_id
      seq += 1
      const host = await open.signUp(`apps-dynamique-${seq}@example.com`)
      await authorize(open, host.cookie, {
        scope: 'quizzes:read',
        tenantId: host.tenantId,
        grant: ['quizzes:read'],
        clientId,
      })
      const res = await open.app.inject({
        method: 'GET',
        url: '/api/connected-apps',
        headers: { cookie: host.cookie, 'x-tenant-id': host.tenantId },
      })
      const { apps } = res.json() as { apps: Array<Record<string, unknown>> }
      expect(apps).toHaveLength(1)
      expect(apps[0]).toMatchObject({ clientName: 'Client enregistré', clientHost: null })
    } finally {
      await open.app.close()
    }
  })

  it("révoque : le jeton de rafraîchissement est refusé et /mcp répond 401 avec un jeton d'accès encore valide", async () => {
    const host = await newHost()
    const tokens = await connect(host)
    expect((await postMcp(tokens.access_token)).statusCode).toBe(200)
    const { apps } = (await list(host, host.tenantId)).json() as { apps: Array<{ id: string }> }

    const res = await revoke(host, apps[0].id, host.tenantId)
    expect(res.statusCode).toBe(204)

    expect(((await list(host, host.tenantId)).json() as { apps: unknown[] }).apps).toEqual([])
    expect((await refresh(tokens.refresh_token!)).statusCode).toBe(400)
    expect((await postMcp(tokens.access_token)).statusCode).toBe(401)
    expect((await revoke(host, apps[0].id)).statusCode).toBe(404)
  })

  it("ne révoque pas l'autorisation d'un autre utilisateur", async () => {
    const host = await newHost()
    const other = await newHost()
    const tokens = await connect(other)
    const { apps } = (await list(other, other.tenantId)).json() as { apps: Array<{ id: string }> }

    const res = await revoke(host, apps[0].id)
    expect(res.statusCode).toBe(404)
    expect(res.json()).toEqual({ error: 'Application introuvable.' })
    expect((await postMcp(tokens.access_token)).statusCode).toBe(200)
    expect(((await list(other, other.tenantId)).json() as { apps: unknown[] }).apps).toHaveLength(1)
  })

  it("laisse intacte l'autorisation du même client dans un autre espace", async () => {
    const host = await newHost()
    const second = await createWorkspace(ctx.db, { name: 'Autre espace', ownerId: host.userId })
    const first = await connect(host)
    const other = await connect(host, second.id)
    const { apps } = (await list(host, host.tenantId)).json() as { apps: Array<{ id: string }> }

    expect((await revoke(host, apps[0].id, host.tenantId)).statusCode).toBe(204)

    expect((await postMcp(first.access_token)).statusCode).toBe(401)
    expect((await refresh(first.refresh_token!)).statusCode).toBe(400)
    expect((await postMcp(other.access_token)).statusCode).toBe(200)
    expect(((await list(host, second.id)).json() as { apps: unknown[] }).apps).toHaveLength(1)
    expect((await refresh(other.refresh_token!)).statusCode).toBe(200)
  })

  it('refuse ces routes à une clé API, à un jeton OAuth et à un compte invité', async () => {
    const host = await newHost()
    const tokens = await connect(host)
    const { secret } = await t.apiKeys.create({
      userId: host.userId,
      tenantId: host.tenantId,
      name: 'Script',
      scopes: ['quizzes:read'],
      durationDays: 90,
    })
    const id = '00000000-0000-4000-8000-000000000000'
    for (const [method, url] of [
      ['GET', '/api/connected-apps'],
      ['DELETE', `/api/connected-apps/${id}`],
    ] as const) {
      const withKey = await t.app.inject({ method, url, headers: { authorization: `Bearer ${secret}` } })
      expect(withKey.statusCode, `clé ${method} ${url}`).toBe(403)
      expect(withKey.json()).toMatchObject({ code: 'INSUFFICIENT_SCOPE' })
      // Un jeton OAuth n'est pas une clé API : les routes REST le traitent comme une clé invalide.
      const withToken = await t.app.inject({ method, url, headers: { authorization: `Bearer ${tokens.access_token}` } })
      expect(withToken.statusCode, `jeton ${method} ${url}`).toBe(401)
      expect(withToken.json()).toMatchObject({ code: 'INVALID_API_KEY' })
    }
    // L'autorisation est toujours là.
    expect((await postMcp(tokens.access_token)).statusCode).toBe(200)

    const guest = await t.auth.api.signInAnonymous({ headers: new Headers(), returnHeaders: true })
    const cookie = guest.headers
      .getSetCookie()
      .map((c) => c.split(';')[0])
      .join('; ')
    const res = await t.app.inject({ method: 'GET', url: '/api/connected-apps', headers: { cookie } })
    expect(res.statusCode).toBe(403)
    expect(res.json()).toMatchObject({ code: 'GUEST_NOT_ALLOWED' })
  })
})
