import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { eq } from 'drizzle-orm'
import { runMigrations, schema, startTestDb } from '@splootlabs/db'
import { buildTestApp, TEST_PASSWORD, type TestApp } from './testing/test-app.js'

// Langue et fuseau de l'utilisateur : posés à l'inscription par interfaceLang et browserTimeZone,
// lus par GET /api/me, mis à jour par PATCH /api/me/preferences.

let ctx: Awaited<ReturnType<typeof startTestDb>>
let t: TestApp

beforeAll(async () => {
  ctx = await startTestDb()
  await runMigrations(ctx.db)
  t = await buildTestApp(ctx)
}, 120_000)

afterAll(async () => {
  await t?.app.close()
  await ctx?.stop()
})

async function signUp(email: string, extra: Record<string, unknown> = {}) {
  const res = await t.app.inject({
    method: 'POST',
    url: '/api/auth/sign-up/email',
    payload: { email, password: TEST_PASSWORD, name: 'Hôte', ...extra },
    headers: { 'content-type': 'application/json' },
  })
  const cookie = ([] as string[])
    .concat(res.headers['set-cookie'] ?? [])
    .map((c) => c.split(';')[0])
    .join('; ')
  return { res, cookie }
}

const me = (cookie: string) => t.app.inject({ method: 'GET', url: '/api/me', headers: { cookie } })
const patch = (payload: Record<string, unknown>, cookie?: string) =>
  t.app.inject({
    method: 'PATCH',
    url: '/api/me/preferences',
    payload,
    headers: { 'content-type': 'application/json', ...(cookie ? { cookie } : {}) },
  })

describe("langue et fuseau de l'utilisateur", () => {
  it('inscription avec interfaceLang et browserTimeZone : GET /api/me les renvoie', async () => {
    const { res, cookie } = await signUp('pref-1@example.org', {
      interfaceLang: 'es',
      browserTimeZone: 'America/Bogota',
    })
    expect(res.statusCode).toBe(200)
    expect((await me(cookie)).json()).toMatchObject({ user: { lang: 'es', timeZone: 'America/Bogota' } })
  })

  it('inscription sans ces champs : lang et timeZone null, inscription réussie', async () => {
    const { res, cookie } = await signUp('pref-2@example.org')
    expect(res.statusCode).toBe(200)
    const { user } = (await me(cookie)).json() as { user: Record<string, unknown> }
    expect(user.lang).toBeNull()
    expect(user.timeZone).toBeNull()
  })

  it('PATCH met à jour, ignore une valeur invalide sans erreur (204)', async () => {
    const { cookie } = await signUp('pref-3@example.org')
    expect((await patch({ lang: 'en', timeZone: 'Asia/Tokyo' }, cookie)).statusCode).toBe(204)
    expect((await me(cookie)).json()).toMatchObject({ user: { lang: 'en', timeZone: 'Asia/Tokyo' } })
    expect((await patch({ lang: 'de', timeZone: 'Nulle/Part' }, cookie)).statusCode).toBe(204)
    expect((await me(cookie)).json()).toMatchObject({ user: { lang: 'en', timeZone: 'Asia/Tokyo' } })
    expect((await patch({ timeZone: 'Europe/Paris' }, cookie)).statusCode).toBe(204)
    expect((await me(cookie)).json()).toMatchObject({ user: { lang: 'en', timeZone: 'Europe/Paris' } })
  })

  it('PATCH : 401 sans session, 403 pour un compte anonyme', async () => {
    expect((await patch({ lang: 'en' })).statusCode).toBe(401)
    const { cookie } = await signUp('pref-4@example.org')
    await ctx.db.update(schema.user).set({ isAnonymous: true }).where(eq(schema.user.email, 'pref-4@example.org'))
    expect((await patch({ lang: 'en' }, cookie)).statusCode).toBe(403)
  })

  it('emails_opt_out_at ne figure pas dans GET /api/me', async () => {
    const { cookie } = await signUp('pref-5@example.org')
    const body = (await me(cookie)).body
    expect(body).not.toContain('emailsOptOutAt')
    expect(body).not.toContain('emails_opt_out_at')
  })
})
