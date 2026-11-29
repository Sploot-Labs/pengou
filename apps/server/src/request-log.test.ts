import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { Writable } from 'node:stream'
import { eq } from 'drizzle-orm'
import { startTestDb, runMigrations, schema } from '@splootlabs/db'
import { createApiKeyService, createAuth } from '@splootlabs/auth'
import { API_KEY_PREFIX, loadConfig } from '@splootlabs/shared'
import { buildServer } from './app'
import { sanitizeLogUrl } from './request-log'
import { registerRequireUser, requireUser } from './require-user'

const TOKEN = 'AbCdEf0123456789xyzQRStuvW'

/** Flux pino capturé en mémoire : une entrée par ligne JSON. */
function captureStream(): { stream: Writable; lines: string[] } {
  const lines: string[] = []
  const stream = new Writable({
    write(chunk, _enc, done) {
      lines.push(...String(chunk).split('\n').filter(Boolean))
      done()
    },
  })
  return { stream, lines }
}

describe('journal des requêtes sans token', () => {
  it("n'écrit ni le token de réinitialisation ni la query string", async () => {
    const { stream, lines } = captureStream()
    const app = await buildServer(loadConfig({ NODE_ENV: 'test' }), { logStream: stream })
    app.get('/api/auth/reset-password/:token', async () => ({ ok: true }))
    app.get('/boom/:token', async () => {
      throw new Error('échec')
    })
    await app.inject({ method: 'GET', url: `/api/auth/reset-password/${TOKEN}?callbackURL=/x` })
    await app.inject({ method: 'GET', url: `/reset-password?token=${TOKEN}` })
    await app.inject({ method: 'GET', url: `/api/auth/verify-email?token=${TOKEN}&callbackURL=%2F` })
    await app.inject({ method: 'GET', url: `/boom/${TOKEN}` })
    await app.close()

    expect(lines.length).toBeGreaterThan(0)
    const urls = lines
      .map((l) => JSON.parse(l))
      .filter((e) => e.req?.url)
      .map((e) => e.req.url)
    expect(urls).toContain('/api/auth/reset-password/AbCdEf…')
    expect(urls).toContain('/reset-password')
    expect(urls).toContain('/api/auth/verify-email')
    for (const line of lines) {
      expect(line).not.toContain(TOKEN)
      expect(line).not.toContain('callbackURL')
    }
  })
})

describe('journal des requêtes par clé API', () => {
  let ctx: Awaited<ReturnType<typeof startTestDb>>

  beforeAll(async () => {
    ctx = await startTestDb()
    await runMigrations(ctx.db)
  }, 120_000)
  afterAll(async () => {
    await ctx?.stop()
  })

  it('note credentialId et jamais le secret, accepté comme refusé', async () => {
    const { stream, lines } = captureStream()
    const config = loadConfig({ NODE_ENV: 'test', TENANCY_MODE: 'multi' })
    const auth = createAuth(ctx.db, {
      secret: 'test-secret-at-least-32-chars-long!!',
      baseURL: 'http://localhost:3000',
      tenancyMode: 'multi',
    })
    const apiKeys = createApiKeyService(ctx.db, auth)
    const app = await buildServer(config, { logStream: stream })
    registerRequireUser(app, auth, null, { systemDb: ctx.db, apiKeys, rateLimitPerMinute: 120 })
    app.get('/api/t/read', { preHandler: requireUser, config: { scopes: ['quizzes:read'] } }, async () => ({
      ok: true,
    }))

    const { user } = await auth.api.signUpEmail({
      body: { email: 'journal-cle@example.com', password: 'motdepasse-123456', name: 'Journal' },
    })
    const [membership] = await ctx.db
      .select({ tenantId: schema.membership.tenantId })
      .from(schema.membership)
      .where(eq(schema.membership.userId, user.id))
    const { secret, key } = await apiKeys.create({
      userId: user.id,
      tenantId: membership.tenantId,
      name: 'Journal',
      scopes: ['quizzes:read'],
      durationDays: 30,
    })
    // Même longueur et même préfixe, dernière lettre changée : refusée par `verify`.
    const wrong = secret.slice(0, -1) + (secret.at(-1) === 'a' ? 'b' : 'a')

    const ok = await app.inject({ method: 'GET', url: '/api/t/read', headers: { authorization: `Bearer ${secret}` } })
    expect(ok.statusCode).toBe(200)
    const refused = await app.inject({
      method: 'GET',
      url: '/api/t/read',
      headers: { authorization: `Bearer ${wrong}` },
    })
    expect(refused.statusCode).toBe(401)
    await app.close()

    const entries = lines.map((l) => JSON.parse(l))
    expect(entries).toContainEqual(
      expect.objectContaining({ via: 'api-key', credentialId: key.id, userId: user.id, level: 30 }),
    )
    expect(entries).toContainEqual(
      expect.objectContaining({ event: 'credential.rejected', via: 'api-key', reason: 'invalid', level: 40 }),
    )
    for (const line of lines) {
      expect(line).not.toContain(secret)
      expect(line).not.toContain(wrong)
      expect(line).not.toContain(secret.slice(API_KEY_PREFIX.length))
    }
  })
})

describe('sanitizeLogUrl', () => {
  it('retire la query et masque les segments à allure de jeton', () => {
    expect(sanitizeLogUrl(`/api/invitations/${TOKEN}/accept?v=abc`)).toBe('/api/invitations/AbCdEf…/accept')
  })

  it('garde les segments de route en kebab-case et les UUID', () => {
    expect(sanitizeLogUrl('/api/auth/send-verification-email')).toBe('/api/auth/send-verification-email')
    const id = '0b9d6c1e-3f2a-4c5b-8d7e-1a2b3c4d5e6f'
    expect(sanitizeLogUrl(`/api/quizzes/${id}`)).toBe(`/api/quizzes/${id}`)
  })

  it('supporte une URL absente', () => {
    expect(sanitizeLogUrl(undefined)).toBe('')
  })
})
