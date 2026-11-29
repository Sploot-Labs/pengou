import type { AddressInfo } from 'node:net'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { eq } from 'drizzle-orm'
import { decodeJwt } from 'jose'
import { Client, SdkHttpError, StreamableHTTPClientTransport } from '@modelcontextprotocol/client'
import {
  createWorkspace,
  ensureMembership,
  findGrant,
  removeMember,
  revokeGrant,
  runMigrations,
  schema,
  setMemberRole,
  startTestDb,
  withTenantTx,
} from '@splootlabs/db'
import { questionPayloadExamples } from '@splootlabs/quiz'
import { SCOPES } from '@splootlabs/shared'
import { authorize, buildTestApp, TEST_CLIENT_ID, type TestApp } from './testing/test-app.js'

// Ressource MCP de bout en bout : jetons émis par le vrai parcours OAuth, serveur à l'écoute, client du
// SDK. Les applications annexes (limite, CGU, journal, MCP coupé) partagent la base : elles lisent les
// mêmes clés de signature et vérifient donc les jetons émis par l'application principale.

const RESOURCE_METADATA = 'http://localhost:3000/.well-known/oauth-protected-resource/mcp'
const INITIALIZE = {
  jsonrpc: '2.0',
  id: 1,
  method: 'initialize',
  params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'essai', version: '0.0.0' } },
}

let ctx: Awaited<ReturnType<typeof startTestDb>>
let t: TestApp
let baseUrl: string
let clockOffsetMs = 0
let seq = 0

beforeAll(async () => {
  ctx = await startTestDb()
  await runMigrations(ctx.db)
  t = await buildTestApp(ctx, { now: () => Date.now() + clockOffsetMs })
  await t.app.listen({ port: 0, host: '127.0.0.1' })
  baseUrl = `http://127.0.0.1:${(t.app.server.address() as AddressInfo).port}`
}, 120_000)

afterAll(async () => {
  await t?.app.close()
  await ctx?.stop()
})

async function newHost() {
  seq += 1
  return t.signUp(`mcp-${seq}@example.com`)
}

/** Hôte et jeton d'accès pour son espace personnel, avec les permissions accordées. */
async function hostWithToken(grant: Array<(typeof SCOPES)[number]> = ['quizzes:read']) {
  const host = await newHost()
  const tokens = await authorize(t, host.cookie, {
    scope: [...grant, 'offline_access'].join(' '),
    tenantId: host.tenantId,
    grant,
  })
  return { ...host, token: tokens.access_token }
}

async function connect(token: string, mode?: 'auto', contentTypes?: Set<string>): Promise<Client> {
  const transport = new StreamableHTTPClientTransport(new URL(`${baseUrl}/mcp`), {
    requestInit: { headers: { Authorization: `Bearer ${token}` } },
    // Types des réponses 200 reçues : JSON simple ou flux SSE recopiés par Fastify.
    fetch: async (input, init) => {
      const response = await fetch(input, init)
      if (response.status === 200) contentTypes?.add(response.headers.get('content-type') ?? '')
      return response
    },
  })
  const client = new Client({ name: 'essai', version: '0.0.0' }, mode ? { versionNegotiation: { mode } } : undefined)
  await client.connect(transport)
  return client
}

async function getContext(token: string) {
  const client = await connect(token)
  try {
    const result = await client.callTool({ name: 'get_context', arguments: {} })
    expect(result.isError).toBeFalsy()
    return result.structuredContent as Record<string, unknown> & { scopes: string[] }
  } finally {
    await client.close()
  }
}

/** Requête brute sur /mcp (une initialisation 2025, valide pour un serveur sans état). */
function postMcp(app: TestApp, authorization?: string) {
  return app.app.inject({
    method: 'POST',
    url: '/mcp',
    headers: {
      'content-type': 'application/json',
      accept: 'application/json, text/event-stream',
      ...(authorization === undefined ? {} : { authorization }),
    },
    payload: INITIALIZE,
  })
}

async function workspaceName(tenantId: string): Promise<string> {
  const [row] = await ctx.db
    .select({ name: schema.tenant.name })
    .from(schema.tenant)
    .where(eq(schema.tenant.id, tenantId))
  return row.name
}

/** Application annexe sur la même base, fermée après `fn`. */
async function withApp(env: Record<string, string>, fn: (app: TestApp) => Promise<void>, logStream?: TestLog) {
  const app = await buildTestApp(ctx, { env, logStream })
  try {
    await fn(app)
  } finally {
    await app.app.close()
  }
}

type TestLog = { write(line: string): void; text(): string }

function memoryLog(): TestLog {
  const lines: string[] = []
  return { write: (line) => void lines.push(line), text: () => lines.join('') }
}

describe('/mcp', () => {
  it('liste get_context seul et rend le contexte', async () => {
    const host = await hostWithToken(['quizzes:read'])
    const expiresAt = new Date((decodeJwt(host.token).exp as number) * 1000).toISOString()
    for (const mode of [undefined, 'auto'] as const) {
      const contentTypes = new Set<string>()
      const client = await connect(host.token, mode, contentTypes)
      try {
        expect(client.getProtocolEra()).toBe(mode === 'auto' ? 'modern' : 'legacy')
        const { tools } = await client.listTools()
        expect(tools.map((tool) => tool.name).sort()).toEqual(['get_context', 'get_quiz', 'list_quizzes'])
        expect(tools[0].annotations).toMatchObject({ readOnlyHint: true })

        const result = await client.callTool({ name: 'get_context', arguments: {} })
        expect(result.isError).toBeFalsy()
        const context = result.structuredContent as {
          questionTypes: Array<{ type: string; scored: boolean; payloadSchema: { type: string }; example: unknown }>
        }
        expect(context).toMatchObject({
          workspace: { tenantId: host.tenantId, name: await workspaceName(host.tenantId), role: 'owner' },
          scopes: ['quizzes:read'],
          expiresAt,
          limits: { title: 200, description: 2000, prompt: 500, mediaAlt: 200, questionsPerCall: 100 },
        })
        expect(context.questionTypes.map(({ type, scored }) => [type, scored])).toEqual([
          ['mcq', true],
          ['truefalse', true],
          ['text', true],
          ['slider', true],
          ['wordcloud', false],
          ['poll', false],
          ['qna', false],
        ])
        for (const entry of context.questionTypes) {
          expect(entry.payloadSchema.type).toBe('object')
          expect(entry.example).toEqual(questionPayloadExamples[entry.type as keyof typeof questionPayloadExamples])
        }
        expect(result.content).toEqual([{ type: 'text', text: JSON.stringify(result.structuredContent) }])
        // Réponse web du SDK recopiée par Fastify : flux SSE pour 2025, JSON simple pour 2026-07-28.
        expect([...contentTypes]).toEqual([mode === 'auto' ? 'application/json' : 'text/event-stream'])
      } finally {
        await client.close()
      }
    }
  })

  it('recalcule les permissions avec le rôle courant, à chaque requête', async () => {
    const owner = await newHost()
    const admin = await newHost()
    const workspace = await createWorkspace(ctx.db, { name: `Espace ${++seq}`, ownerId: owner.userId })
    await ensureMembership(ctx.db, admin.userId, workspace.id, 'admin')
    const tokens = await authorize(t, admin.cookie, {
      scope: 'quizzes:read workspace:manage',
      tenantId: workspace.id,
      grant: ['quizzes:read', 'workspace:manage'],
    })
    expect((await getContext(tokens.access_token)).scopes).toEqual(['quizzes:read', 'workspace:manage'])

    await withTenantTx(ctx.appDb, { tenantId: workspace.id }, (scope) => setMemberRole(scope, admin.userId, 'member'))
    const context = await getContext(tokens.access_token)
    expect(context.scopes).toEqual(['quizzes:read'])
    expect(context.workspace).toMatchObject({ role: 'member' })
  })

  it('répond 401 sans jeton, en pointant vers les métadonnées de la ressource', async () => {
    for (const authorization of [undefined, 'Basic dXNlcjpwYXNz']) {
      const res = await postMcp(t, authorization)
      expect(res.statusCode).toBe(401)
      expect(res.headers['www-authenticate']).toBe(`Bearer resource_metadata="${RESOURCE_METADATA}"`)
      expect(res.json()).toMatchObject({ code: 'INVALID_API_KEY' })
    }
    const client = new Client({ name: 'essai', version: '0.0.0' })
    const refused = await client
      .connect(new StreamableHTTPClientTransport(new URL(`${baseUrl}/mcp`)))
      .catch((error: unknown) => error)
    expect(refused).toBeInstanceOf(SdkHttpError)
    expect((refused as SdkHttpError).status).toBe(401)
    await client.close()
  })

  it('refuse une clé API sur /mcp, et un jeton OAuth sur /api/quizzes', async () => {
    const host = await hostWithToken(['quizzes:read'])
    const { secret } = await t.apiKeys.create({
      userId: host.userId,
      tenantId: host.tenantId,
      name: 'Essai',
      scopes: ['quizzes:read'],
      durationDays: 90,
    })
    const withKey = await postMcp(t, `Bearer ${secret}`)
    expect(withKey.statusCode).toBe(401)
    expect(withKey.headers['www-authenticate']).toBe(
      `Bearer resource_metadata="${RESOURCE_METADATA}", error="invalid_token"`,
    )

    const withToken = await t.app.inject({
      method: 'GET',
      url: '/api/quizzes',
      headers: { authorization: `Bearer ${host.token}` },
    })
    expect(withToken.statusCode).toBe(401)
    expect(withToken.json()).toMatchObject({ code: 'INVALID_API_KEY' })
  })

  it('refuse un jeton altéré, un jeton expiré et un jeton opaque', async () => {
    const host = await hostWithToken(['quizzes:read'])
    expect((await postMcp(t, `Bearer ${host.token}`)).statusCode).toBe(200)

    // Permissions élargies dans la charge utile, signature d'origine.
    const [header, payload, signature] = host.token.split('.')
    const claims = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as Record<string, unknown>
    claims.scope = SCOPES.join(' ')
    const tampered = `${header}.${Buffer.from(JSON.stringify(claims)).toString('base64url')}.${signature}`
    const altered = await postMcp(t, `Bearer ${tampered}`)
    expect(altered.statusCode).toBe(401)
    expect(altered.headers['www-authenticate']).toContain('error="invalid_token"')

    clockOffsetMs = 11 * 60 * 1000
    try {
      expect((await postMcp(t, `Bearer ${host.token}`)).statusCode).toBe(401)
    } finally {
      clockOffsetMs = 0
    }

    // Sans `resource`, le fournisseur émet un jeton opaque, qui n'est pas destiné à /mcp.
    const opaque = await authorize(t, host.cookie, {
      scope: 'quizzes:read',
      tenantId: host.tenantId,
      grant: ['quizzes:read'],
      resource: null,
    })
    expect(opaque.access_token.split('.')).toHaveLength(1)
    expect((await postMcp(t, `Bearer ${opaque.access_token}`)).statusCode).toBe(401)
  })

  it("refuse dès que l'autorisation est supprimée", async () => {
    const host = await hostWithToken(['quizzes:read'])
    expect((await postMcp(t, `Bearer ${host.token}`)).statusCode).toBe(200)
    const grant = await findGrant(ctx.db, { userId: host.userId, clientId: TEST_CLIENT_ID, tenantId: host.tenantId })
    expect(grant).not.toBeNull()
    expect(await revokeGrant(ctx.db, host.userId, grant!.id)).toBe(true)

    const res = await postMcp(t, `Bearer ${host.token}`)
    expect(res.statusCode).toBe(401)
    expect(res.headers['www-authenticate']).toContain('error="invalid_token"')
  })

  it("refuse un utilisateur retiré de l'espace, et attend les CGU", async () => {
    const owner = await newHost()
    const member = await newHost()
    const workspace = await createWorkspace(ctx.db, { name: `Espace ${++seq}`, ownerId: owner.userId })
    await ensureMembership(ctx.db, member.userId, workspace.id, 'member')
    const tokens = await authorize(t, member.cookie, {
      scope: 'quizzes:read',
      tenantId: workspace.id,
      grant: ['quizzes:read'],
    })
    expect((await postMcp(t, `Bearer ${tokens.access_token}`)).statusCode).toBe(200)

    // CGU plus récentes que celles acceptées : 403, comme sur l'API.
    await withApp(
      {
        LEGAL_TERMS_VERSION: '2026-01-01',
        LEGAL_TERMS_URL: 'https://example.com/cgu',
        LEGAL_PRIVACY_URL: 'https://example.com/confidentialite',
      },
      async (legal) => {
        const res = await postMcp(legal, `Bearer ${tokens.access_token}`)
        expect(res.statusCode).toBe(403)
        expect(res.json()).toMatchObject({ code: 'TERMS_ACCEPTANCE_REQUIRED' })
      },
    )

    await withTenantTx(ctx.appDb, { tenantId: workspace.id }, (scope) => removeMember(scope, member.userId))
    const removed = await postMcp(t, `Bearer ${tokens.access_token}`)
    expect(removed.statusCode).toBe(401)
    expect(removed.headers['www-authenticate']).toContain('error="invalid_token"')
  })

  it('limite le débit par utilisateur', async () => {
    const host = await hostWithToken(['quizzes:read'])
    await withApp({ API_RATE_LIMIT_PER_MINUTE: '3' }, async (limited) => {
      for (let i = 0; i < 3; i++) expect((await postMcp(limited, `Bearer ${host.token}`)).statusCode).toBe(200)
      const res = await postMcp(limited, `Bearer ${host.token}`)
      expect(res.statusCode).toBe(429)
      expect(res.json()).toMatchObject({ code: 'RATE_LIMITED' })
      expect(Number(res.headers['retry-after'])).toBeGreaterThan(0)
    })
  })

  it("sert la requête même avec un en-tête Host mal formé : l'URL vient de la ressource configurée", async () => {
    const host = await hostWithToken(['quizzes:read'])
    for (const hostHeader of ['exemple invalide', '[::1', 'a:b:c']) {
      const res = await t.app.inject({
        method: 'POST',
        url: '/mcp',
        headers: {
          host: hostHeader,
          'content-type': 'application/json',
          accept: 'application/json, text/event-stream',
          authorization: `Bearer ${host.token}`,
        },
        payload: INITIALIZE,
      })
      expect(res.statusCode, hostHeader).toBe(200)
    }
  })

  it('répond 405 à GET et à DELETE', async () => {
    for (const method of ['GET', 'DELETE'] as const) {
      const res = await t.app.inject({ method, url: '/mcp' })
      expect(res.statusCode).toBe(405)
      expect(res.headers.allow).toBe('POST')
    }
  })

  it('répond 404 quand le MCP est coupé', async () => {
    const host = await hostWithToken(['quizzes:read'])
    for (const env of [{ MCP_ENABLED: 'false' }, { BETTER_AUTH_URL: 'http://192.168.1.20:3000' }]) {
      await withApp(env, async (off) => {
        expect((await postMcp(off, `Bearer ${host.token}`)).statusCode).toBe(404)
        expect((await off.app.inject({ method: 'GET', url: '/mcp' })).statusCode).toBe(404)
      })
    }
  })

  it('ne journalise jamais le jeton', async () => {
    const host = await hostWithToken(['quizzes:read'])
    const grant = await findGrant(ctx.db, { userId: host.userId, clientId: TEST_CLIENT_ID, tenantId: host.tenantId })
    const log = memoryLog()
    await withApp(
      {},
      async (logged) => {
        expect((await postMcp(logged, `Bearer ${host.token}`)).statusCode).toBe(200)
        expect((await postMcp(logged, `Bearer ${host.token}x`)).statusCode).toBe(401)
      },
      log,
    )
    const text = log.text()
    expect(text).toContain(grant!.id)
    expect(text).toContain('"event":"credential.rejected"')
    expect(text).not.toContain(host.token)
    expect(text).not.toContain(host.token.split('.')[2])
  })
})
