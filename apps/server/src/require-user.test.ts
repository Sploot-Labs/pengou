import { describe, it, expect, afterAll, beforeAll, vi } from 'vitest'
import { and, eq } from 'drizzle-orm'
import { startTestDb, runMigrations, createWorkspace, schema } from '@splootlabs/db'
import { createApiKeyService, createAuth, type ApiKeyService, type Auth } from '@splootlabs/auth'
import { buildServer } from './app.js'
import { registerAuth } from './auth-plugin.js'
import { requirePermission } from './require-permission.js'
import { registerRequireUser, requireUser, resolveContextOr403 } from './require-user.js'
import { registerWhoamiRoute } from './routes/whoami.js'
import { loadConfig, type Scope } from '@splootlabs/shared'

let ctx: Awaited<ReturnType<typeof startTestDb>>

beforeAll(async () => {
  ctx = await startTestDb()
  await runMigrations(ctx.db)
}, 120_000)
afterAll(async () => {
  await ctx?.stop()
})

describe('requireUser', () => {
  it('protège une route : 401 sans session', async () => {
    const auth = createAuth(ctx.db, {
      secret: 'test-secret-at-least-32-chars-long!!',
      baseURL: 'http://localhost:3000',
    })
    const app = await buildServer(loadConfig({ NODE_ENV: 'test' }), { dbStatus: () => 'up' })
    await registerAuth(app, auth)
    registerRequireUser(app, auth)
    app.get('/api/protected', { preHandler: requireUser }, async (req) => ({ id: req.user.id }))
    const res = await app.inject({ method: 'GET', url: '/api/protected' })
    expect(res.statusCode).toBe(401)
    await app.close()
  })

  // Avec un hook `onSend` asynchrone, la réponse d'un garde ne part pas dans le même tour. Un garde
  // qui répondrait sans renvoyer `reply` laisserait Fastify enchaîner sur le gestionnaire de la
  // route, exécuté alors sans utilisateur.
  it("n'exécute jamais le gestionnaire d'une requête refusée, même avec un hook onSend asynchrone", async () => {
    const auth = createAuth(ctx.db, {
      secret: 'test-secret-at-least-32-chars-long!!',
      baseURL: 'http://localhost:3000',
    })
    const app = await buildServer(loadConfig({ NODE_ENV: 'test' }), { dbStatus: () => 'up' })
    await registerAuth(app, auth)
    registerRequireUser(app, auth)
    app.addHook('onSend', async () => {})
    const reached: string[] = []
    app.post('/api/protected-write', { preHandler: requireUser }, async (_req, reply) => {
      reached.push('requireUser')
      return reply.code(400).send({ error: 'gestionnaire atteint' })
    })
    app.post(
      '/api/workspaces/:tenantId/protected-write',
      { preHandler: [requireUser, requirePermission(ctx.db, 'members:manage')] },
      async (_req, reply) => {
        reached.push('requirePermission')
        return reply.code(400).send({ error: 'gestionnaire atteint' })
      },
    )
    const headers = { 'content-type': 'application/json' }

    const anonymous = await app.inject({ method: 'POST', url: '/api/protected-write', payload: {}, headers })
    expect(anonymous.statusCode).toBe(401)
    expect(anonymous.json()).toEqual({ error: 'Non authentifié.' })

    const signUp = await app.inject({
      method: 'POST',
      url: '/api/auth/sign-up/email',
      payload: { email: 'garde-onsend@example.com', password: 'motdepasse-123456', name: 'Garde' },
      headers,
    })
    const cookie = ([] as string[])
      .concat(signUp.headers['set-cookie'] ?? [])
      .map((c) => c.split(';')[0])
      .join('; ')
    const notMember = await app.inject({
      method: 'POST',
      url: '/api/workspaces/00000000-0000-4000-8000-000000000000/protected-write',
      payload: {},
      headers: { ...headers, cookie },
    })
    expect(notMember.statusCode).toBe(403)

    expect(reached).toEqual([])
    await app.close()
  })
})

describe('resolveContextOr403 : ne masque QUE le refus de membership en 403', () => {
  it('mode multi, sans membership sur le tenant demandé → 403 (pas 500)', async () => {
    const config = loadConfig({ NODE_ENV: 'test', TENANCY_MODE: 'multi' })
    const auth = createAuth(ctx.db, {
      secret: 'test-secret-at-least-32-chars-long!!',
      baseURL: 'http://localhost:3000',
      tenancyMode: config.tenancyMode,
    })
    const app = await buildServer(config, { dbStatus: () => 'up' })
    await registerAuth(app, auth)
    registerRequireUser(app, auth)
    app.get('/api/scoped', { preHandler: requireUser }, async (req, reply) => {
      const context = await resolveContextOr403(req, reply, ctx.db, config)
      if (!context) return
      return { tenantId: context.tenantId }
    })

    const signUp = await app.inject({
      method: 'POST',
      url: '/api/auth/sign-up/email',
      payload: { email: 'scope-403@example.com', password: 'motdepasse-123456', name: 'Sans Membership' },
      headers: { 'content-type': 'application/json' },
    })
    const rawCookies = signUp.headers['set-cookie']
    const cookie = Array.isArray(rawCookies)
      ? rawCookies.map((c) => c.split(';')[0]).join('; ')
      : String(rawCookies).split(';')[0]

    // Tenant existant mais auquel l'utilisateur n'a jamais été rattaché : `resolveTenantId`
    // lève « accès refusé : aucune appartenance à ce tenant » → doit devenir 403, pas 500.
    const res = await app.inject({
      method: 'GET',
      url: '/api/scoped',
      headers: { cookie, 'x-tenant-id': '00000000-0000-0000-0000-000000000000' },
    })
    expect(res.statusCode).toBe(403)

    await app.close()
  })

  it('mode multi, erreur NON liée au membership (tenant explicite manquant) → 500, pas 403', async () => {
    const config = loadConfig({ NODE_ENV: 'test', TENANCY_MODE: 'multi' })
    const auth = createAuth(ctx.db, {
      secret: 'test-secret-at-least-32-chars-long!!',
      baseURL: 'http://localhost:3000',
      tenancyMode: config.tenancyMode,
    })
    const app = await buildServer(config, { dbStatus: () => 'up' })
    await registerAuth(app, auth)
    registerRequireUser(app, auth)
    app.get('/api/scoped', { preHandler: requireUser }, async (req, reply) => {
      const context = await resolveContextOr403(req, reply, ctx.db, config)
      if (!context) return
      return { tenantId: context.tenantId }
    })

    const signUp = await app.inject({
      method: 'POST',
      url: '/api/auth/sign-up/email',
      payload: { email: 'scope-500@example.com', password: 'motdepasse-123456', name: 'Sans Tenant Explicite' },
      headers: { 'content-type': 'application/json' },
    })
    const rawCookies = signUp.headers['set-cookie']
    const cookie = Array.isArray(rawCookies)
      ? rawCookies.map((c) => c.split(';')[0]).join('; ')
      : String(rawCookies).split(';')[0]

    // Pas de header x-tenant-id : `resolveTenantId` lève « mode multi : un tenant explicite
    // est requis » — un message qui NE contient PAS « accès refusé ». `resolveScopeOr403`
    // doit relancer cette erreur (500, sans son message), pas la maquiller en 403.
    const res = await app.inject({ method: 'GET', url: '/api/scoped', headers: { cookie } })
    expect(res.statusCode).toBe(500)
    expect(res.json()).toEqual({ error: 'Une erreur interne est survenue.' })

    await app.close()
  })
})

describe('requireUser et hôte invité', () => {
  it("refuse l'invité sur une route ordinaire et le laisse passer sur une route guestAllowed", async () => {
    const auth = createAuth(ctx.db, {
      secret: 'test-secret-at-least-32-chars-long!!',
      baseURL: 'http://localhost:3000',
      tenancyMode: 'multi',
    })
    const app = await buildServer(loadConfig({ NODE_ENV: 'test' }), { dbStatus: () => 'up' })
    await registerAuth(app, auth)
    registerRequireUser(app, auth)
    app.addHook('onSend', async () => {})
    let reached = false
    app.post('/api/ordinaire', { preHandler: requireUser }, async () => {
      reached = true
      return { ok: true }
    })
    app.get('/api/ouverte-aux-invites', { preHandler: requireUser, config: { guestAllowed: true } }, async (req) => ({
      isAnonymous: req.user.isAnonymous,
    }))

    const guest = await auth.api.signInAnonymous({ headers: new Headers(), returnHeaders: true })
    const cookie = guest.headers
      .getSetCookie()
      .map((c) => c.split(';')[0])
      .join('; ')

    const refused = await app.inject({
      method: 'POST',
      url: '/api/ordinaire',
      payload: {},
      headers: { cookie, 'content-type': 'application/json' },
    })
    expect(refused.statusCode).toBe(403)
    expect(refused.json()).toEqual({
      error: 'Créez un compte gratuit pour utiliser cette fonction.',
      code: 'GUEST_NOT_ALLOWED',
    })
    expect(reached).toBe(false)

    const allowed = await app.inject({ method: 'GET', url: '/api/ouverte-aux-invites', headers: { cookie } })
    expect(allowed.statusCode).toBe(200)
    expect(allowed.json()).toEqual({ isAnonymous: true })
    await app.close()
  })
})

describe('requireUser, clé API', () => {
  const config = loadConfig({ NODE_ENV: 'test', TENANCY_MODE: 'multi' })
  let seq = 0

  /** Cookie de session tiré des en-têtes d'une inscription. */
  function cookieOf(setCookie: string | string[] | undefined): string {
    return ([] as string[])
      .concat(setCookie ?? [])
      .map((c) => c.split(';')[0])
      .join('; ')
  }

  /**
   * Application d'essai : un hôte inscrit (espace personnel, mode multi), une clé créée par le
   * service et trois routes. `/api/t/read` rend le principal mis à plat et le contexte résolu.
   */
  async function keyApp(
    opts: { scopes?: Scope[]; termsVersion?: string; rateLimitPerMinute?: number; withAccess?: boolean } = {},
  ) {
    const auth: Auth = createAuth(ctx.db, {
      secret: 'test-secret-at-least-32-chars-long!!',
      baseURL: 'http://localhost:3000',
      tenancyMode: 'multi',
    })
    const apiKeys: ApiKeyService = createApiKeyService(ctx.db, auth)
    const app = await buildServer(config, { dbStatus: () => 'up' })
    await registerAuth(app, auth)
    registerRequireUser(
      app,
      auth,
      opts.termsVersion ?? null,
      opts.withAccess === false
        ? undefined
        : { systemDb: ctx.db, apiKeys, rateLimitPerMinute: opts.rateLimitPerMinute ?? 120 },
    )
    // Hook onSend asynchrone : un refus qui ne renverrait pas `reply` exécuterait le gestionnaire.
    app.addHook('onSend', async () => {})
    registerWhoamiRoute(app)
    app.get('/api/t/read', { preHandler: requireUser, config: { scopes: ['quizzes:read'] } }, async (req, reply) => {
      const context = await resolveContextOr403(req, reply, ctx.db, config)
      if (!context) return reply
      const p = req.principal
      return {
        via: p.via,
        userId: p.user.id,
        requestUserId: req.user.id,
        tenantId: p.tenantId,
        role: p.role,
        scopes: p.scopes ? [...p.scopes] : undefined,
        credentialId: p.credentialId,
        context,
      }
    })
    app.get('/api/t/closed', { preHandler: requireUser }, async () => ({ reached: true }))
    app.get(
      '/api/workspaces/:tenantId/t',
      {
        preHandler: [requireUser, requirePermission(ctx.db, 'members:manage')],
        config: { scopes: ['workspace:manage'] },
      },
      async (req) => ({ workspace: req.workspace }),
    )

    seq += 1
    const signUp = await app.inject({
      method: 'POST',
      url: '/api/auth/sign-up/email',
      payload: { email: `cle-api-${seq}@example.com`, password: 'motdepasse-123456', name: `Clé ${seq}` },
      headers: { 'content-type': 'application/json' },
    })
    const cookie = cookieOf(signUp.headers['set-cookie'])
    const userId = (signUp.json() as { user: { id: string } }).user.id
    const [membership] = await ctx.db
      .select({ tenantId: schema.membership.tenantId })
      .from(schema.membership)
      .where(eq(schema.membership.userId, userId))
    const tenantId = membership.tenantId
    const { secret, key } = await apiKeys.create({
      userId,
      tenantId,
      name: 'Essai',
      scopes: opts.scopes ?? ['quizzes:read'],
      durationDays: 90,
    })
    return { app, auth, apiKeys, cookie, userId, tenantId, secret, keyId: key.id }
  }

  const bearer = (secret: string) => ({ authorization: `Bearer ${secret}` })

  it('laisse passer une clé qui a la permission et pose le principal', async () => {
    const { app, secret, tenantId, userId, keyId } = await keyApp()
    const res = await app.inject({ method: 'GET', url: '/api/t/read', headers: { authorization: `Bearer ${secret}` } })
    expect(res.statusCode).toBe(200)
    expect(res.json()).toMatchObject({
      via: 'api-key',
      tenantId,
      userId,
      requestUserId: userId,
      role: 'owner',
      scopes: ['quizzes:read'],
      credentialId: keyId,
      context: { tenantId },
    })
    await app.close()
  })

  it('accepte le schéma bearer en minuscules', async () => {
    const { app, secret } = await keyApp()
    const res = await app.inject({ method: 'GET', url: '/api/t/read', headers: { authorization: `bearer ${secret}` } })
    expect(res.statusCode).toBe(200)
    await app.close()
  })

  it('refuse une route qui ne déclare rien', async () => {
    const { app, secret } = await keyApp()
    const res = await app.inject({ method: 'GET', url: '/api/t/closed', headers: bearer(secret) })
    expect(res.statusCode).toBe(403)
    expect(res.json()).toMatchObject({ code: 'INSUFFICIENT_SCOPE' })
    expect(res.json()).not.toHaveProperty('reached')
    await app.close()
  })

  it('refuse une permission manquante en la nommant', async () => {
    const { app, secret } = await keyApp({ scopes: ['reports:read'] })
    const res = await app.inject({ method: 'GET', url: '/api/t/read', headers: bearer(secret) })
    expect(res.statusCode).toBe(403)
    expect(res.json()).toMatchObject({ code: 'INSUFFICIENT_SCOPE', required: ['quizzes:read'] })
    await app.close()
  })

  it.each([`pengou_${'x'.repeat(64)}`, 'eyJhbGciOiJSUzI1NiJ9.e30.sig', ''])('refuse le jeton %s', async (token) => {
    const { app } = await keyApp()
    const res = await app.inject({ method: 'GET', url: '/api/t/read', headers: { authorization: `Bearer ${token}` } })
    expect(res.statusCode).toBe(401)
    expect(res.json()).toMatchObject({ code: 'INVALID_API_KEY' })
    expect(res.headers['www-authenticate']).toBe('Bearer')
    await app.close()
  })

  it("ne se replie pas sur le cookie quand l'en-tête Bearer est invalide", async () => {
    const { app, cookie, tenantId } = await keyApp()
    const withCookie = await app.inject({
      method: 'GET',
      url: '/api/t/read',
      headers: { cookie, 'x-tenant-id': tenantId },
    })
    expect(withCookie.statusCode).toBe(200)
    const res = await app.inject({
      method: 'GET',
      url: '/api/t/read',
      headers: { cookie, 'x-tenant-id': tenantId, authorization: `Bearer pengou_${'y'.repeat(64)}` },
    })
    expect(res.statusCode).toBe(401)
    expect(res.json()).toMatchObject({ code: 'INVALID_API_KEY' })
    await app.close()
  })

  it('refuse une clé quand les clés sont désactivées', async () => {
    const { app, secret } = await keyApp({ withAccess: false })
    const res = await app.inject({ method: 'GET', url: '/api/t/read', headers: bearer(secret) })
    expect(res.statusCode).toBe(401)
    expect(res.json()).toMatchObject({ code: 'INVALID_API_KEY' })
    expect(res.headers['www-authenticate']).toBe('Bearer')
    await app.close()
  })

  it('refuse la clé tant que les CGU sont à accepter', async () => {
    const { app, secret } = await keyApp({ termsVersion: '2026-01-01' })
    const res = await app.inject({ method: 'GET', url: '/api/t/read', headers: bearer(secret) })
    expect(res.statusCode).toBe(403)
    expect(res.json()).toMatchObject({ code: 'TERMS_ACCEPTANCE_REQUIRED' })
    await app.close()
  })

  it("refuse la clé d'un compte invité et d'un utilisateur retiré de l'espace", async () => {
    const { app, auth, apiKeys, secret, userId, tenantId } = await keyApp()

    const guest = await auth.api.signInAnonymous({ headers: new Headers(), returnHeaders: true })
    const guestId = guest.response?.user.id as string
    const [guestMembership] = await ctx.db
      .select({ tenantId: schema.membership.tenantId })
      .from(schema.membership)
      .where(eq(schema.membership.userId, guestId))
    const guestKey = await apiKeys.create({
      userId: guestId,
      tenantId: guestMembership.tenantId,
      name: 'Invité',
      scopes: ['quizzes:read'],
      durationDays: 30,
    })
    const asGuest = await app.inject({ method: 'GET', url: '/api/t/read', headers: bearer(guestKey.secret) })
    expect(asGuest.statusCode).toBe(401)
    expect(asGuest.json()).toMatchObject({ code: 'INVALID_API_KEY' })

    expect((await app.inject({ method: 'GET', url: '/api/t/read', headers: bearer(secret) })).statusCode).toBe(200)
    await ctx.db
      .delete(schema.membership)
      .where(and(eq(schema.membership.userId, userId), eq(schema.membership.tenantId, tenantId)))
    const removed = await app.inject({ method: 'GET', url: '/api/t/read', headers: bearer(secret) })
    expect(removed.statusCode).toBe(401)
    expect(removed.json()).toMatchObject({ code: 'INVALID_API_KEY' })
    await app.close()
  })

  it('limite le débit par clé', async () => {
    const { app, secret } = await keyApp({ rateLimitPerMinute: 3 })
    for (let i = 0; i < 3; i += 1) {
      expect((await app.inject({ method: 'GET', url: '/api/t/read', headers: bearer(secret) })).statusCode).toBe(200)
    }
    const res = await app.inject({ method: 'GET', url: '/api/t/read', headers: bearer(secret) })
    expect(res.statusCode).toBe(429)
    expect(res.json()).toMatchObject({ code: 'RATE_LIMITED' })
    expect(res.headers['retry-after']).toBeDefined()
    await app.close()
  })

  it("refuse un x-tenant-id ou un :tenantId d'un autre espace", async () => {
    const { app, secret, tenantId, userId } = await keyApp({ scopes: ['quizzes:read', 'workspace:manage'] })
    // Le titulaire est aussi propriétaire du second espace : seule la clé le lui ferme.
    const other = await createWorkspace(ctx.db, { name: 'Second espace', ownerId: userId })

    const sameTenant = await app.inject({
      method: 'GET',
      url: '/api/t/read',
      headers: { ...bearer(secret), 'x-tenant-id': tenantId.toUpperCase() },
    })
    expect(sameTenant.statusCode).toBe(200)
    const otherHeader = await app.inject({
      method: 'GET',
      url: '/api/t/read',
      headers: { ...bearer(secret), 'x-tenant-id': other.id },
    })
    expect(otherHeader.statusCode).toBe(403)

    const ownParam = await app.inject({ method: 'GET', url: `/api/workspaces/${tenantId}/t`, headers: bearer(secret) })
    expect(ownParam.statusCode).toBe(200)
    expect(ownParam.json()).toEqual({ workspace: { tenantId, role: 'owner' } })
    const otherParam = await app.inject({
      method: 'GET',
      url: `/api/workspaces/${other.id}/t`,
      headers: bearer(secret),
    })
    expect(otherParam.statusCode).toBe(403)
    expect(otherParam.json()).toEqual({ error: 'Accès refusé à ce workspace.' })
    await app.close()
  })

  it('note le dernier usage de la clé', async () => {
    const { app, secret, keyId } = await keyApp()
    expect((await app.inject({ method: 'GET', url: '/api/t/read', headers: bearer(secret) })).statusCode).toBe(200)
    await vi.waitFor(async () => {
      const [row] = await ctx.db
        .select({ lastRequest: schema.apikey.lastRequest })
        .from(schema.apikey)
        .where(eq(schema.apikey.id, keyId))
      expect(row.lastRequest).not.toBeNull()
    })
    await app.close()
  })

  it('garde le chemin session inchangé', async () => {
    const { app, cookie, tenantId, userId } = await keyApp()
    const res = await app.inject({ method: 'GET', url: '/api/t/read', headers: { cookie, 'x-tenant-id': tenantId } })
    expect(res.statusCode).toBe(200)
    const body = res.json()
    expect(body).toMatchObject({ via: 'session', userId, requestUserId: userId, context: { tenantId } })
    expect(body.scopes).toBeUndefined()
    expect(body.tenantId).toBeUndefined()
    expect(body.role).toBeUndefined()
    // Une route qui ne déclare aucune permission reste ouverte à la session.
    const closed = await app.inject({ method: 'GET', url: '/api/t/closed', headers: { cookie } })
    expect(closed.statusCode).toBe(200)
    await app.close()
  })

  it('répond à GET /api/whoami pour une clé et pour une session', async () => {
    const { app, secret, cookie, tenantId, userId } = await keyApp({ scopes: ['reports:read', 'quizzes:read'] })
    const asKey = await app.inject({ method: 'GET', url: '/api/whoami', headers: bearer(secret) })
    expect(asKey.statusCode).toBe(200)
    const keyBody = asKey.json()
    expect(keyBody).toMatchObject({
      user: { id: userId },
      via: 'api-key',
      workspace: { tenantId, role: 'owner' },
      scopes: ['quizzes:read', 'reports:read'],
    })
    expect(Object.keys(keyBody.user).sort()).toEqual(['email', 'id', 'name'])
    expect(Date.parse(keyBody.expiresAt)).toBeGreaterThan(Date.now())

    const asSession = await app.inject({ method: 'GET', url: '/api/whoami', headers: { cookie } })
    expect(asSession.statusCode).toBe(200)
    expect(asSession.json()).toMatchObject({
      user: { id: userId },
      via: 'session',
      workspace: null,
      scopes: null,
      expiresAt: null,
    })
    await app.close()
  })
})
