import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { sql } from 'drizzle-orm'
import { runMigrations, schema, startTestDb } from '@splootlabs/db'
import { MemoryMailer } from '@splootlabs/mail'
import { buildTestApp, type TestApp } from './testing/test-app.js'

/** Quand `on` est vrai, le rendu de la notification de l'exploitant lève (message truffé de données). */
const renderFailure = vi.hoisted(() => ({ on: false }))
vi.mock('@splootlabs/mail', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@splootlabs/mail')>()
  return {
    ...actual,
    feedbackNotificationMail: (...args: Parameters<typeof actual.feedbackNotificationMail>) => {
      if (renderFailure.on) throw new TypeError('rendu impossible : avis-rendu@example.org Commentaire-secret')
      return actual.feedbackNotificationMail(...args)
    },
  }
})

let ctx: Awaited<ReturnType<typeof startTestDb>>
let t: TestApp
let mailer: MemoryMailer
let clock = Date.parse('2026-12-01T12:00:00Z')
let seq = 0
const HOUR = 3_600_000
const DAY = 24 * HOUR
const json = { 'content-type': 'application/json' }

beforeAll(async () => {
  ctx = await startTestDb()
  await runMigrations(ctx.db)
  mailer = new MemoryMailer()
  t = await buildTestApp(ctx, { env: { FEEDBACK_EMAIL: 'avis@example.org' }, mailer, now: () => clock })
}, 120_000)

afterAll(async () => {
  await t?.app.close()
  await ctx?.stop()
})

function host() {
  return t.signUp(`avis-${++seq}@example.org`)
}

/** Deux parties qui comptent, terminées il y a 3 h et 2 h. */
async function twoGames(h: { userId: string; tenantId: string }) {
  const [quiz] = await ctx.db
    .insert(schema.quiz)
    .values({ tenantId: h.tenantId, ownerId: h.userId, title: 'Quiz' })
    .returning()
  for (const ago of [3 * HOUR, 2 * HOUR]) {
    const [game] = await ctx.db
      .insert(schema.gameSession)
      .values({
        tenantId: h.tenantId,
        quizId: quiz.id,
        hostId: h.userId,
        pin: String(100000 + ++seq),
        status: 'ended',
        endedAt: new Date(clock - ago),
      })
      .returning()
    await ctx.db
      .insert(schema.sessionPlayer)
      .values({ sessionId: game.id, tenantId: h.tenantId, nickname: 'J', joinToken: `jt${++seq}` })
  }
}

const status = async (cookie: string) =>
  (await t.app.inject({ method: 'GET', url: '/api/feedback/status', headers: { cookie } })).json() as {
    prompt: boolean
  }
const dismiss = (cookie: string) => t.app.inject({ method: 'POST', url: '/api/feedback/dismiss', headers: { cookie } })
const post = (cookie: string, payload: Record<string, unknown>, extra: Record<string, string> = {}) =>
  t.app.inject({ method: 'POST', url: '/api/feedback', payload, headers: { cookie, ...json, ...extra } })
const flush = () => new Promise((r) => setTimeout(r, 50))
const rowsOf = (userId: string) =>
  ctx.db.select().from(schema.feedback).where(sql`${schema.feedback.userId} = ${userId}`)

describe('avis : routes connectées', () => {
  it('status : faux pour un nouveau compte, vrai après deux parties anciennes', async () => {
    const h = await host()
    expect(await status(h.cookie)).toEqual({ prompt: false })
    await twoGames(h)
    expect(await status(h.cookie)).toEqual({ prompt: true })
  })

  it('dismiss : faux, puis vrai 14 jours plus tard ; deux refus, faux pour toujours', async () => {
    const h = await host()
    await twoGames(h)
    const res = await dismiss(h.cookie)
    expect(res.statusCode).toBe(204)
    expect(await status(h.cookie)).toEqual({ prompt: false })
    const saved = clock
    clock += 14 * DAY + HOUR
    expect(await status(h.cookie)).toEqual({ prompt: true })
    await dismiss(h.cookie)
    clock += 400 * DAY
    expect(await status(h.cookie)).toEqual({ prompt: false })
    clock = saved
  })

  it.each(['prompt', 'link'])('POST enregistre (origine %s), répond 201, puis status faux', async (source) => {
    const h = await host()
    await twoGames(h)
    const res = await post(h.cookie, { rating: 4, comment: ' Bravo ', lang: 'fr', source })
    expect(res.statusCode).toBe(201)
    expect(res.json()).toEqual({ ok: true })
    const rows = await rowsOf(h.userId)
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({ rating: 4, comment: 'Bravo', lang: 'fr', source })
    expect(await status(h.cookie)).toEqual({ prompt: false })
  })

  it('refuse une note invalide en 400', async () => {
    const h = await host()
    const res = await post(h.cookie, { rating: 9, lang: 'fr', source: 'prompt' })
    expect(res.statusCode).toBe(400)
    expect(res.json()).toEqual({ error: 'Choisissez une note de 1 à 5.', code: 'FEEDBACK_INVALID' })
  })

  it('refuse un commentaire contenant un caractère nul : 400, aucun avis', async () => {
    const h = await host()
    const res = await post(h.cookie, { rating: 4, comment: 'avant\u0000après', lang: 'fr', source: 'prompt' })
    expect(res.statusCode).toBe(400)
    expect(res.json()).toEqual({ error: 'La demande est invalide.', code: 'FEEDBACK_INVALID' })
    expect(await rowsOf(h.userId)).toHaveLength(0)
  })

  it('notification envoyée à FEEDBACK_EMAIL, kind feedback', async () => {
    const h = await host()
    mailer.sent.length = 0
    await post(h.cookie, { rating: 4, comment: 'Super', lang: 'fr', source: 'prompt' })
    await flush()
    expect(mailer.sent.filter((m) => m.kind === 'feedback')).toHaveLength(1)
    expect(mailer.sent.find((m) => m.kind === 'feedback')).toMatchObject({
      to: 'avis@example.org',
      kind: 'feedback',
      subject: 'Nouvel avis Pengou : 4/5',
    })
  })

  it('envoi de la notification en échec : 201 quand même et avis en base', async () => {
    const h = await host()
    mailer.sent.length = 0
    mailer.failNext()
    const res = await post(h.cookie, { rating: 2, lang: 'fr', source: 'link' })
    await flush()
    expect(res.statusCode).toBe(201)
    expect(mailer.sent.filter((m) => m.kind === 'feedback')).toHaveLength(0)
    expect(await rowsOf(h.userId)).toHaveLength(1)
  })

  it('rendu de la notification en échec : 201, avis en base, erreur journalisée sans données', async () => {
    const lines: string[] = []
    const logged = await buildTestApp(ctx, {
      env: { FEEDBACK_EMAIL: 'avis@example.org' },
      mailer: new MemoryMailer(),
      now: () => clock,
      logStream: { write: (line) => void lines.push(line) },
    })
    const name = `avis-rendu-${++seq}`
    const h = await logged.signUp(`${name}@example.org`)
    lines.length = 0
    renderFailure.on = true
    try {
      const res = await logged.app.inject({
        method: 'POST',
        url: '/api/feedback',
        payload: { rating: 3, comment: 'Commentaire-secret', lang: 'fr', source: 'link' },
        headers: { cookie: h.cookie, ...json },
      })
      await flush()
      expect(res.statusCode).toBe(201)
    } finally {
      renderFailure.on = false
      await logged.app.close()
    }
    expect(await rowsOf(h.userId)).toHaveLength(1)
    const errors = lines.map((line) => JSON.parse(line) as Record<string, unknown>).filter((l) => l.kind === 'feedback')
    expect(errors).toHaveLength(1)
    expect(errors[0]).toMatchObject({ level: 50, kind: 'feedback', err: 'TypeError' })
    const all = lines.join('\n')
    for (const secretText of [name, 'Commentaire-secret', 'rendu impossible', h.userId]) {
      expect(all).not.toContain(secretText)
    }
  })

  it('sans FEEDBACK_EMAIL : avis enregistré, aucun e-mail', async () => {
    const quietMailer = new MemoryMailer()
    const quiet = await buildTestApp(ctx, { mailer: quietMailer, now: () => clock })
    const h = await quiet.signUp(`avis-quiet-${++seq}@example.org`)
    const res = await quiet.app.inject({
      method: 'POST',
      url: '/api/feedback',
      payload: { rating: 5, lang: 'en', source: 'prompt' },
      headers: { cookie: h.cookie, ...json },
    })
    await flush()
    expect(res.statusCode).toBe(201)
    expect(quietMailer.sent.filter((m) => m.kind === 'feedback')).toHaveLength(0)
    expect(await rowsOf(h.userId)).toHaveLength(1)
    await quiet.app.close()
  })

  it('sixième avis en 24 heures : 429 FEEDBACK_RATE_LIMITED, message traduit', async () => {
    const h = await host()
    for (let i = 0; i < 5; i++) {
      expect((await post(h.cookie, { rating: 3, lang: 'fr', source: 'link' })).statusCode).toBe(201)
    }
    const fr = await post(h.cookie, { rating: 3, lang: 'fr', source: 'link' })
    expect(fr.statusCode).toBe(429)
    expect(fr.json()).toEqual({
      error: "Vous avez déjà envoyé plusieurs avis aujourd'hui. Réessayez demain.",
      code: 'FEEDBACK_RATE_LIMITED',
    })
    const en = await post(h.cookie, { rating: 3, lang: 'en', source: 'link' }, { 'accept-language': 'en' })
    expect(en.statusCode).toBe(429)
    expect(en.json()).toEqual({
      error: 'You have already sent feedback several times today. Try again tomorrow.',
      code: 'FEEDBACK_RATE_LIMITED',
    })
    const es = await post(h.cookie, { rating: 3, lang: 'es', source: 'link' }, { 'accept-language': 'es' })
    expect(es.statusCode).toBe(429)
    expect((es.json() as { error: string }).error).toBe(
      'Ya has dado tu opinión varias veces hoy. Vuelve a intentarlo mañana.',
    )
  })

  it('compte anonyme : 403 GUEST_NOT_ALLOWED sur les trois routes', async () => {
    const guest = await t.auth.api.signInAnonymous({ headers: new Headers(), returnHeaders: true })
    const cookie = guest.headers
      .getSetCookie()
      .map((c) => c.split(';')[0])
      .join('; ')
    for (const [method, url] of [
      ['GET', '/api/feedback/status'],
      ['POST', '/api/feedback/dismiss'],
      ['POST', '/api/feedback'],
    ] as const) {
      const res = await t.app.inject({
        method,
        url,
        headers: { cookie, ...(url === '/api/feedback' ? json : {}) },
        ...(url === '/api/feedback' ? { payload: { rating: 3, lang: 'fr', source: 'prompt' } } : {}),
      })
      expect(res.statusCode, `${method} ${url}`).toBe(403)
      expect(res.json()).toMatchObject({ code: 'GUEST_NOT_ALLOWED' })
    }
  })

  it("clé d'API : refusée sur les trois routes", async () => {
    const h = await host()
    const { secret } = await t.apiKeys.create({
      userId: h.userId,
      tenantId: h.tenantId,
      name: 'Script',
      scopes: ['quizzes:read'],
      durationDays: 90,
    })
    for (const [method, url] of [
      ['GET', '/api/feedback/status'],
      ['POST', '/api/feedback/dismiss'],
      ['POST', '/api/feedback'],
    ] as const) {
      const res = await t.app.inject({
        method,
        url,
        headers: { authorization: `Bearer ${secret}`, ...(url === '/api/feedback' ? json : {}) },
        ...(url === '/api/feedback' ? { payload: { rating: 3, lang: 'fr', source: 'prompt' } } : {}),
      })
      expect([401, 403], `${method} ${url}`).toContain(res.statusCode)
    }
    expect(await rowsOf(h.userId)).toHaveLength(0)
  })
})
