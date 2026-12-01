import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { eq, sql } from 'drizzle-orm'
import type { InjectOptions, LightMyRequestResponse } from 'fastify'
import { createFeedbackEmailToken, insertFeedback, runMigrations, schema, startTestDb } from '@splootlabs/db'
import { MemoryMailer } from '@splootlabs/mail'
import { buildTestApp, type TestApp } from './testing/test-app.js'
import { newFeedbackToken, unsubscribeToken } from './email-tokens.js'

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

/**
 * Chaque requête part d'une adresse IP différente : la limite de 20 requêtes par minute et par IP
 * des routes à jeton ne doit pas interférer entre les tests. Le test de la limite fixe son adresse.
 */
const inject = (app: TestApp['app'], opts: InjectOptions): Promise<LightMyRequestResponse> =>
  app.inject({ remoteAddress: `10.0.${Math.floor(++seq / 250)}.${seq % 250}`, ...opts })

async function account(lang: string | null = null) {
  const email = `avis-mail-${++seq}@example.org`
  const h = await t.signUp(email)
  if (lang) await ctx.db.update(schema.user).set({ lang }).where(eq(schema.user.id, h.userId))
  return { ...h, email, name: email.split('@')[0] as string }
}

async function tokenFor(userId: string, expiresAt = new Date(clock + 30 * DAY)) {
  const { token, tokenHash } = newFeedbackToken()
  await createFeedbackEmailToken(ctx.db, { tokenHash, userId, expiresAt })
  return token
}

const getState = (token: string, app = t.app) => inject(app, { method: 'GET', url: `/api/feedback/email/${token}` })
const postFeedback = (
  token: string,
  payload: Record<string, unknown>,
  extra: Record<string, string> = {},
  app = t.app,
) => inject(app, { method: 'POST', url: `/api/feedback/email/${token}`, payload, headers: { ...json, ...extra } })
const unsubscribe = (token: string, opts: Omit<InjectOptions, 'method' | 'url'> = {}, app = t.app) =>
  inject(app, { method: 'POST', url: `/api/emails/unsubscribe?token=${encodeURIComponent(token)}`, ...opts })
const flush = () => new Promise((r) => setTimeout(r, 50))
const rowsOf = (userId: string) =>
  ctx.db.select().from(schema.feedback).where(sql`${schema.feedback.userId} = ${userId}`)
const optOutOf = async (userId: string) =>
  (await ctx.db.select().from(schema.user).where(eq(schema.user.id, userId)))[0]?.emailsOptOutAt ?? null
const secret = () => t.config.authSecret ?? t.config.sessionSecret

describe("avis depuis l'e-mail", () => {
  it('GET ne modifie rien : trois GET, état toujours valid, aucun avis', async () => {
    const h = await account()
    const token = await tokenFor(h.userId)
    for (let i = 0; i < 3; i++) {
      const res = await getState(token)
      expect(res.statusCode).toBe(200)
      expect(res.json()).toEqual({ state: 'valid' })
    }
    expect(await rowsOf(h.userId)).toHaveLength(0)
  })

  it('POST valide : 201, avis origine email dans la langue du compte, notification envoyée', async () => {
    const h = await account('es')
    const token = await tokenFor(h.userId)
    mailer.sent.length = 0
    const res = await postFeedback(token, { rating: 5, comment: '  Genial  ' })
    expect(res.statusCode).toBe(201)
    expect(res.json()).toEqual({ ok: true })
    const rows = await rowsOf(h.userId)
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({ rating: 5, comment: 'Genial', lang: 'es', source: 'email' })
    expect((await getState(token)).json()).toEqual({ state: 'used' })
    await flush()
    expect(mailer.sent.filter((m) => m.kind === 'feedback')).toHaveLength(1)
    expect(mailer.sent.find((m) => m.kind === 'feedback')).toMatchObject({
      to: 'avis@example.org',
      subject: 'Nouvel avis Pengou : 5/5',
    })
  })

  it('POST sans langue enregistrée : avis en français', async () => {
    const h = await account()
    const token = await tokenFor(h.userId)
    expect((await postFeedback(token, { rating: 3 })).statusCode).toBe(201)
    expect((await rowsOf(h.userId))[0]).toMatchObject({ lang: 'fr', source: 'email', comment: null })
  })

  it('POST deux fois : 409 « Votre avis a déjà été enregistré avec ce lien. »', async () => {
    const h = await account()
    const token = await tokenFor(h.userId)
    expect((await postFeedback(token, { rating: 4 })).statusCode).toBe(201)
    const again = await postFeedback(token, { rating: 1 })
    expect(again.statusCode).toBe(409)
    expect(again.json()).toEqual({
      error: 'Votre avis a déjà été enregistré avec ce lien.',
      code: 'FEEDBACK_LINK_USED',
    })
    const en = await postFeedback(token, { rating: 1 }, { 'accept-language': 'en' })
    expect(en.json()).toEqual({
      error: 'Your feedback has already been recorded with this link.',
      code: 'FEEDBACK_LINK_USED',
    })
    expect(await rowsOf(h.userId)).toHaveLength(1)
  })

  it('jeton expiré : GET expired, POST 410 « Ce lien a expiré. »', async () => {
    const h = await account()
    const token = await tokenFor(h.userId, new Date(clock - HOUR))
    expect((await getState(token)).json()).toEqual({ state: 'expired' })
    const res = await postFeedback(token, { rating: 4 })
    expect(res.statusCode).toBe(410)
    expect(res.json()).toEqual({ error: 'Ce lien a expiré.', code: 'FEEDBACK_LINK_EXPIRED' })
    expect(await rowsOf(h.userId)).toHaveLength(0)
  })

  it('jeton inconnu : 404 « Ce lien est introuvable. »', async () => {
    const unknown = { error: 'Ce lien est introuvable.', code: 'FEEDBACK_LINK_UNKNOWN' }
    for (const token of [newFeedbackToken().token, 'court', `${newFeedbackToken().token}x`]) {
      const get = await getState(token)
      expect(get.statusCode, token).toBe(404)
      expect(get.json()).toEqual(unknown)
      const post = await postFeedback(token, { rating: 4 })
      expect(post.statusCode, token).toBe(404)
      expect(post.json()).toEqual(unknown)
    }
  })

  it('note invalide : 400, jeton toujours valid', async () => {
    const h = await account()
    const token = await tokenFor(h.userId)
    const res = await postFeedback(token, { rating: 0 })
    expect(res.statusCode).toBe(400)
    expect(res.json()).toEqual({ error: 'Choisissez une note de 1 à 5.', code: 'FEEDBACK_INVALID' })
    expect((await getState(token)).json()).toEqual({ state: 'valid' })
  })

  it('commentaire contenant un caractère nul : 400, jeton toujours valid, aucun avis', async () => {
    const h = await account()
    const token = await tokenFor(h.userId)
    const res = await postFeedback(token, { rating: 4, comment: 'avant\u0000après' })
    expect(res.statusCode).toBe(400)
    expect(res.json()).toEqual({ error: 'La demande est invalide.', code: 'FEEDBACK_INVALID' })
    expect((await getState(token)).json()).toEqual({ state: 'valid' })
    expect(await rowsOf(h.userId)).toHaveLength(0)
  })

  it('deux POST simultanés : un 201 et un 409', async () => {
    const h = await account()
    const token = await tokenFor(h.userId)
    const [a, b] = await Promise.all([postFeedback(token, { rating: 4 }), postFeedback(token, { rating: 2 })])
    expect([a.statusCode, b.statusCode].sort()).toEqual([201, 409])
    expect(await rowsOf(h.userId)).toHaveLength(1)
  })

  it('cinq avis en 24 heures : 429, jeton non consommé, aucun avis ajouté', async () => {
    const h = await account()
    for (let i = 0; i < 5; i++) {
      await insertFeedback(ctx.db, {
        userId: h.userId,
        rating: 3,
        comment: null,
        lang: 'fr',
        source: 'link',
        createdAt: new Date(clock - HOUR),
      })
    }
    const token = await tokenFor(h.userId)
    const res = await postFeedback(token, { rating: 5 })
    expect(res.statusCode).toBe(429)
    expect(res.json()).toEqual({
      error: "Vous avez déjà envoyé plusieurs avis aujourd'hui. Réessayez demain.",
      code: 'FEEDBACK_RATE_LIMITED',
    })
    expect((await getState(token)).json()).toEqual({ state: 'valid' })
    expect(await rowsOf(h.userId)).toHaveLength(5)
  })

  it("aucune réponse ne contient le nom ni l'adresse du compte", async () => {
    const h = await account()
    const token = await tokenFor(h.userId)
    const expired = await tokenFor(h.userId, new Date(clock - HOUR))
    const bodies = [
      (await getState(token)).body,
      (await postFeedback(token, { rating: 9 })).body,
      (await postFeedback(token, { rating: 4, comment: 'Merci' })).body,
      (await postFeedback(token, { rating: 4 })).body,
      (await getState(token)).body,
      (await getState(expired)).body,
      (await postFeedback(expired, { rating: 4 })).body,
      (await unsubscribe(unsubscribeToken(secret(), h.userId))).body,
      (await unsubscribe('faux.jeton')).body,
    ]
    for (const body of bodies) {
      expect(body).not.toContain(h.email)
      expect(body).not.toContain(h.name)
      expect(body).not.toContain(h.userId)
      expect(body).not.toContain('Merci')
    }
  })

  it("aucun journal ne contient le jeton, l'adresse, le nom ni le commentaire", async () => {
    const lines: string[] = []
    const logMailer = new MemoryMailer()
    const logged = await buildTestApp(ctx, {
      env: { FEEDBACK_EMAIL: 'avis@example.org' },
      mailer: logMailer,
      now: () => clock,
      logStream: { write: (line) => void lines.push(line) },
    })
    const name = `avis-journal-${++seq}`
    const email = `${name}@example.org`
    const h = await logged.signUp(email)
    const token = await tokenFor(h.userId)
    const unsub = unsubscribeToken(secret(), h.userId)
    lines.length = 0
    await getState(token, logged.app)
    await postFeedback(token, { rating: 4, comment: 'Commentaire-secret' }, {}, logged.app)
    await postFeedback(token, { rating: 4 }, {}, logged.app)
    await unsubscribe(unsub, {}, logged.app)
    await unsubscribe('faux.jeton', {}, logged.app)
    await flush()
    expect(logMailer.sent.filter((m) => m.kind === 'feedback')).toHaveLength(1)
    expect(lines.length).toBeGreaterThan(0)
    const all = lines.join('\n')
    for (const secretText of [token, unsub, h.userId, email, name, 'Commentaire-secret']) {
      expect(all).not.toContain(secretText)
    }
    await logged.app.close()
  })

  it("POST en origine étrangère sur la route d'avis : 403, la garde d'origine s'applique", async () => {
    const h = await account()
    const token = await tokenFor(h.userId)
    const res = await postFeedback(token, { rating: 4 }, { origin: 'https://mail.example' })
    expect(res.statusCode).toBe(403)
    expect((await getState(token)).json()).toEqual({ state: 'valid' })
  })
})

describe('désinscription', () => {
  it('désinscription un clic : corps form-urlencoded List-Unsubscribe=One-Click, Origin étrangère, 204 et emails_opt_out_at posé', async () => {
    const h = await account()
    const token = unsubscribeToken(secret(), h.userId)
    const res = await inject(t.app, {
      method: 'POST',
      url: `/api/emails/unsubscribe?token=${token}`,
      headers: { 'content-type': 'application/x-www-form-urlencoded', origin: 'https://mail.example' },
      payload: 'List-Unsubscribe=One-Click',
    })
    expect(res.statusCode).toBe(204)
    expect(res.body).toBe('')
    expect((await optOutOf(h.userId))?.getTime()).toBe(clock)
  })

  it('désinscription un clic en multipart/form-data, Sec-Fetch-Site cross-site : 204', async () => {
    const h = await account()
    const boundary = '----pengou'
    const res = await unsubscribe(unsubscribeToken(secret(), h.userId), {
      headers: { 'content-type': `multipart/form-data; boundary=${boundary}`, 'sec-fetch-site': 'cross-site' },
      payload: `--${boundary}\r\nContent-Disposition: form-data; name="List-Unsubscribe"\r\n\r\nOne-Click\r\n--${boundary}--\r\n`,
    })
    expect(res.statusCode).toBe(204)
    expect(await optOutOf(h.userId)).not.toBeNull()
  })

  it('désinscription répétée : 204, date inchangée ; jeton invalide : 400 « Lien de désinscription invalide. »', async () => {
    const h = await account()
    const token = unsubscribeToken(secret(), h.userId)
    const saved = clock
    expect((await unsubscribe(token)).statusCode).toBe(204)
    clock += DAY
    expect((await unsubscribe(token)).statusCode).toBe(204)
    clock = saved
    expect((await optOutOf(h.userId))?.getTime()).toBe(saved)

    const other = await account()
    const forged = `${Buffer.from(other.userId).toString('base64url')}.${token.split('.')[1]}`
    for (const url of [
      `/api/emails/unsubscribe?token=${forged}`,
      '/api/emails/unsubscribe?token=',
      '/api/emails/unsubscribe',
      `/api/emails/unsubscribe?token=${token}&token=${token}`,
    ]) {
      const res = await inject(t.app, { method: 'POST', url })
      expect(res.statusCode, url).toBe(400)
      expect(res.json()).toEqual({ error: 'Lien de désinscription invalide.', code: 'UNSUBSCRIBE_LINK_INVALID' })
    }
    expect(await optOutOf(other.userId)).toBeNull()
    const es = await unsubscribe(forged, { headers: { 'accept-language': 'es' } })
    expect(es.json()).toEqual({ error: 'Enlace de baja no válido.', code: 'UNSUBSCRIBE_LINK_INVALID' })
  })

  it('POST depuis la page (sans corps, même origine) : 204', async () => {
    const h = await account()
    const res = await unsubscribe(unsubscribeToken(secret(), h.userId), {
      headers: { origin: new URL(t.config.authUrl).origin },
    })
    expect(res.statusCode).toBe(204)
    expect(await optOutOf(h.userId)).not.toBeNull()
  })

  it("le formulaire reste confiné à la désinscription : le reste de l'API garde son refus 415", async () => {
    const h = await account()
    const form = { 'content-type': 'application/x-www-form-urlencoded' }
    const connected = await inject(t.app, {
      method: 'POST',
      url: '/api/feedback',
      headers: { ...form, cookie: h.cookie },
      payload: 'rating=4&lang=fr&source=link',
    })
    expect(connected.statusCode).toBe(415)
    const token = await tokenFor(h.userId)
    const email = await inject(t.app, {
      method: 'POST',
      url: `/api/feedback/email/${token}`,
      headers: form,
      payload: 'rating=4',
    })
    expect(email.statusCode).toBe(415)
    const multipart = await inject(t.app, {
      method: 'POST',
      url: '/api/feedback',
      headers: { 'content-type': 'multipart/form-data; boundary=x', cookie: h.cookie },
      payload: '--x--\r\n',
    })
    expect(multipart.statusCode).toBe(415)
    expect(await rowsOf(h.userId)).toHaveLength(0)
    expect((await getState(token)).json()).toEqual({ state: 'valid' })
  })
})

describe('limite par adresse IP', () => {
  it('limite par IP : la 21e requête dans la minute répond 429', async () => {
    const h = await account()
    const routes: Array<{ ip: string; opts: InjectOptions }> = [
      { ip: '203.0.113.1', opts: { method: 'GET', url: `/api/feedback/email/${newFeedbackToken().token}` } },
      {
        ip: '203.0.113.2',
        opts: { method: 'POST', url: `/api/feedback/email/${newFeedbackToken().token}`, payload: { rating: 4 } },
      },
      {
        ip: '203.0.113.3',
        opts: { method: 'POST', url: `/api/emails/unsubscribe?token=${unsubscribeToken(secret(), h.userId)}` },
      },
    ]
    for (const { ip, opts } of routes) {
      for (let i = 0; i < 20; i++) {
        const res = await t.app.inject({ ...opts, remoteAddress: ip })
        expect(res.statusCode, `${opts.method} ${opts.url} n°${i + 1}`).not.toBe(429)
      }
      const last = await t.app.inject({ ...opts, remoteAddress: ip })
      expect(last.statusCode, `${opts.method} ${opts.url}`).toBe(429)
      // Une autre adresse n'est pas touchée.
      expect((await t.app.inject({ ...opts, remoteAddress: '198.51.100.9' })).statusCode).not.toBe(429)
    }
  })
})
