import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { eq } from 'drizzle-orm'
import { runMigrations, schema, startTestDb } from '@splootlabs/db'
import { MemoryMailer } from '@splootlabs/mail'
import {
  authorize,
  buildTestApp,
  TEST_CLIENT_ID,
  TEST_PASSWORD,
  tokenRequest,
  type TestApp,
} from './testing/test-app.js'

// Changement de mot de passe par l'hôte connecté (POST /api/auth/change-password, sans écran dans le
// web) : comme une réinitialisation, il révoque les clés API et les applications connectées, avec ou
// sans envoi d'e-mails, et prévient le titulaire quand l'envoi est actif.

let ctx: Awaited<ReturnType<typeof startTestDb>>
let seq = 0

beforeAll(async () => {
  ctx = await startTestDb()
  await runMigrations(ctx.db)
}, 120_000)

afterAll(async () => {
  await ctx?.stop()
})

const NEW_PASSWORD = 'nouveau-motdepasse-456'

async function newHost(t: TestApp) {
  seq += 1
  const email = `changement-${seq}@example.com`
  const host = await t.signUp(email)
  // Avec un mailer actif, le consentement OAuth exige une adresse confirmée.
  await ctx.db.update(schema.user).set({ emailVerified: true }).where(eq(schema.user.id, host.userId))
  return { ...host, email }
}

type Host = Awaited<ReturnType<typeof newHost>>

async function createKey(t: TestApp, host: Host): Promise<string> {
  const res = await t.app.inject({
    method: 'POST',
    url: '/api/api-keys',
    headers: { cookie: host.cookie, 'content-type': 'application/json', 'x-tenant-id': host.tenantId },
    payload: { name: 'Script', scopes: ['quizzes:read'] },
  })
  expect(res.statusCode).toBe(201)
  return (res.json() as { secret: string }).secret
}

function changePassword(t: TestApp, host: Host, body: Record<string, unknown>) {
  return t.app.inject({
    method: 'POST',
    url: '/api/auth/change-password',
    headers: { cookie: host.cookie, 'content-type': 'application/json', origin: new URL(t.config.authUrl).origin },
    payload: body,
  })
}

const withKey = (t: TestApp, secret: string) =>
  t.app.inject({ method: 'GET', url: '/api/quizzes', headers: { authorization: `Bearer ${secret}` } })

describe('e2e : changement du mot de passe', () => {
  it("révoque les clés et les autorisations OAuth sans envoi d'e-mails", async () => {
    const t = await buildTestApp(ctx)
    const host = await newHost(t)
    const other = await newHost(t)
    const secret = await createKey(t, host)
    const theirs = await createKey(t, other)
    const tokens = await authorize(t, host.cookie, {
      scope: 'quizzes:read offline_access',
      tenantId: host.tenantId,
      grant: ['quizzes:read'],
    })
    expect((await withKey(t, secret)).statusCode).toBe(200)

    const changed = await changePassword(t, host, { currentPassword: TEST_PASSWORD, newPassword: NEW_PASSWORD })
    expect(changed.statusCode).toBe(200)

    const after = await withKey(t, secret)
    expect(after.statusCode).toBe(401)
    expect(after.json()).toMatchObject({ code: 'INVALID_API_KEY' })
    const listed = await t.app.inject({
      method: 'GET',
      url: '/api/api-keys',
      headers: { cookie: host.cookie, 'x-tenant-id': host.tenantId },
    })
    expect((listed.json() as { keys: unknown[] }).keys).toEqual([])
    const refresh = await tokenRequest(t.app, {
      grant_type: 'refresh_token',
      refresh_token: tokens.refresh_token!,
      client_id: TEST_CLIENT_ID,
    })
    expect(refresh.statusCode).toBe(400)
    // L'autre utilisateur n'est pas touché.
    expect((await withKey(t, theirs)).statusCode).toBe(200)
    await t.app.close()
  })

  it('ne révoque rien quand le changement est refusé', async () => {
    const t = await buildTestApp(ctx)
    const host = await newHost(t)
    const secret = await createKey(t, host)

    const refused = await changePassword(t, host, { currentPassword: 'pas-le-bon-123', newPassword: NEW_PASSWORD })
    expect(refused.statusCode).toBe(400)
    expect((await withKey(t, secret)).statusCode).toBe(200)
    await t.app.close()
  })

  it("prévient le titulaire, sans annoncer une déconnexion qui n'a pas eu lieu", async () => {
    const mailer = new MemoryMailer()
    const t = await buildTestApp(ctx, { mailer })
    const host = await newHost(t)
    const secret = await createKey(t, host)
    mailer.sent.length = 0

    const changed = await changePassword(t, host, { currentPassword: TEST_PASSWORD, newPassword: NEW_PASSWORD })
    expect(changed.statusCode).toBe(200)
    expect((await withKey(t, secret)).statusCode).toBe(401)

    await vi.waitFor(() => expect(mailer.sent).toHaveLength(1))
    const [mail] = mailer.sent
    expect(mail.kind).toBe('password-changed')
    expect(mail.to).toBe(host.email)
    expect(mail.text).toContain(`${t.config.authUrl}/forgot-password`)
    expect(mail.text).toContain(
      'Par sécurité, les clés API et les applications connectées de ce compte ont été révoquées.',
    )
    expect(mail.text).not.toContain('appareils')
    await t.app.close()
  })

  it('dit que les autres appareils sont déconnectés quand la demande le prévoit', async () => {
    const mailer = new MemoryMailer()
    const t = await buildTestApp(ctx, { mailer })
    const host = await newHost(t)
    mailer.sent.length = 0

    const changed = await changePassword(t, host, {
      currentPassword: TEST_PASSWORD,
      newPassword: NEW_PASSWORD,
      revokeOtherSessions: true,
    })
    expect(changed.statusCode).toBe(200)

    await vi.waitFor(() => expect(mailer.sent).toHaveLength(1))
    expect(mailer.sent[0].text).toContain(
      'Par sécurité, les autres appareils connectés à ce compte ont été déconnectés, et ses clés API et applications connectées ont été révoquées.',
    )
    await t.app.close()
  })
})
