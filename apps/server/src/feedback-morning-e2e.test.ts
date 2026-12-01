import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { eq } from 'drizzle-orm'
import { insertFeedback, runMigrations, schema, startTestDb, type Db } from '@splootlabs/db'
import { MemoryMailer, trimBase, type MailLogger, type OutgoingMail } from '@splootlabs/mail'
import { buildTestApp, type TestApp } from './testing/test-app.js'
import { runMorningFeedback } from './feedback-morning.js'

let ctx: Awaited<ReturnType<typeof startTestDb>>
let t: TestApp
let seq = 0
const HOUR = 3_600_000
const DAY = 24 * HOUR

beforeAll(async () => {
  ctx = await startTestDb()
  await runMigrations(ctx.db)
  t = await buildTestApp(ctx)
}, 120_000)

afterAll(async () => {
  await t?.app.close()
  await ctx?.stop()
})

/**
 * Chaque test vit sur ses propres jours, trois jours après le précédent : la fenêtre de 48 h de
 * `listMorningCandidates` ne voit jamais les comptes des autres tests. Hiver : Paris à UTC+1.
 */
let dayCursor = Date.parse('2027-01-04T00:00:00Z')
function scenario() {
  dayCursor += 3 * DAY
  const day = dayCursor
  return {
    /** 21 h à Paris le jour J : fin de la deuxième partie. */
    end: new Date(day + 20 * HOUR),
    /** 9 h 30 à Paris le lendemain. */
    morning: new Date(day + DAY + 8.5 * HOUR),
    at: (offsetMs: number) => new Date(day + offsetMs),
  }
}

type Logged = { level: string; obj: object; msg: string }
let logs: Logged[] = []
const mailLogger: MailLogger = {
  info: (obj, msg) => logs.push({ level: 'info', obj, msg }),
  warn: (obj, msg) => logs.push({ level: 'warn', obj, msg }),
  error: (obj, msg) => logs.push({ level: 'error', obj, msg }),
}

const secret = () => t.config.authSecret ?? t.config.sessionSecret
const base = () => trimBase(t.config.authUrl)
const deps = (mailer: MemoryMailer, systemDb: Db = ctx.db) => ({
  systemDb,
  mailer,
  mailLogger,
  transport: 'memory',
  baseUrl: t.config.authUrl,
  secret: secret(),
})

async function host(opts: { lang?: string; timeZone?: string; verified?: boolean; anonymous?: boolean } = {}) {
  const email = `matin-${++seq}@example.org`
  const h = await t.signUp(email)
  await ctx.db
    .update(schema.user)
    .set({
      emailVerified: opts.verified ?? true,
      isAnonymous: opts.anonymous ?? false,
      lang: opts.lang ?? null,
      timeZone: opts.timeZone ?? null,
    })
    .where(eq(schema.user.id, h.userId))
  return { ...h, email, name: email.split('@')[0] as string }
}

/** Deux parties qui comptent ; la deuxième se termine à `secondEnd`, la première deux heures avant. */
async function twoGames(h: { userId: string; tenantId: string }, secondEnd: Date) {
  const [quiz] = await ctx.db
    .insert(schema.quiz)
    .values({ tenantId: h.tenantId, ownerId: h.userId, title: 'Quiz' })
    .returning()
  for (const endedAt of [new Date(secondEnd.getTime() - 2 * HOUR), secondEnd]) {
    const [game] = await ctx.db
      .insert(schema.gameSession)
      .values({
        tenantId: h.tenantId,
        quizId: quiz.id,
        hostId: h.userId,
        pin: String(100000 + ++seq),
        status: 'ended',
        endedAt,
      })
      .returning()
    await ctx.db
      .insert(schema.sessionPlayer)
      .values({ sessionId: game.id, tenantId: h.tenantId, nickname: 'J', joinToken: `jt${++seq}` })
  }
}

const requestsTo = (mailer: MemoryMailer, to: string) =>
  mailer.sent.filter((m) => m.kind === 'feedback-request' && m.to === to)
const promptOf = async (userId: string) =>
  (await ctx.db.select().from(schema.feedbackPrompt).where(eq(schema.feedbackPrompt.userId, userId)))[0] ?? null
const starUrls = (mail: OutgoingMail) => [...mail.text.matchAll(/★(\d) (\S+)/g)].map((m) => m[2] as string)
const tokenOf = (url: string) => /\/avis\/([^?]+)\?/.exec(url)?.[1] as string

describe("e-mail d'avis du lendemain matin", () => {
  it('compte éligible : un e-mail feedback-request, en anglais si lang = en, avec les deux en-têtes de désinscription', async () => {
    const s = scenario()
    const h = await host({ lang: 'en', timeZone: 'Europe/Paris' })
    await twoGames(h, s.end)
    const mailer = new MemoryMailer()
    expect(await runMorningFeedback(deps(mailer), s.morning)).toBe(1)
    const [mail] = requestsTo(mailer, h.email)
    expect(requestsTo(mailer, h.email)).toHaveLength(1)
    expect(mail?.subject).toBe('Two games on Pengou, what did you think?')
    expect(mail?.text).toContain(`Hello ${h.name},`)
    const unsub = /\/desinscription\/([^?\s]+)\?lang=en/.exec(mail?.text ?? '')?.[1] as string
    expect(unsub).toBeTruthy()
    expect(mail?.text).toContain(`${base()}/desinscription/${unsub}?lang=en`)
    expect(mail?.headers).toEqual({
      'List-Unsubscribe': `<${base()}/api/emails/unsubscribe?token=${unsub}>`,
      'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
    })
    expect((await promptOf(h.userId))?.emailSentAt?.toISOString()).toBe(s.morning.toISOString())

    // Le POST « un clic » d'une messagerie sur l'adresse de l'en-tête désinscrit le compte.
    const target = new URL(/^<(.*)>$/.exec(mail?.headers?.['List-Unsubscribe'] ?? '')?.[1] as string)
    const res = await t.app.inject({
      method: 'POST',
      url: `${target.pathname}${target.search}`,
      payload: 'List-Unsubscribe=One-Click',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      remoteAddress: '10.9.0.1',
    })
    expect(res.statusCode).toBe(204)
    const [row] = await ctx.db.select().from(schema.user).where(eq(schema.user.id, h.userId))
    expect(row?.emailsOptOutAt).not.toBeNull()
  })

  it('les liens des étoiles mènent à un jeton valide (GET /api/feedback/email/:token → valid)', async () => {
    const s = scenario()
    const h = await host({ lang: 'es' })
    await twoGames(h, s.end)
    const mailer = new MemoryMailer()
    await runMorningFeedback(deps(mailer), s.morning)
    const [mail] = requestsTo(mailer, h.email)
    const urls = starUrls(mail as OutgoingMail)
    expect(urls).toHaveLength(5)
    const token = tokenOf(urls[0] as string)
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/)
    expect(urls).toEqual([1, 2, 3, 4, 5].map((n) => `${base()}/avis/${token}?note=${n}&lang=es`))
    expect(mail?.html).toContain(`${base()}/avis/${token}?note=5&amp;lang=es`)
    const res = await t.app.inject({ method: 'GET', url: `/api/feedback/email/${token}`, remoteAddress: '10.9.0.2' })
    expect(res.statusCode).toBe(200)
    expect(res.json()).toEqual({ state: 'valid' })
    // Le jeton n'est en base que haché, et expire 30 jours après l'envoi.
    const tokens = await ctx.db
      .select()
      .from(schema.feedbackEmailToken)
      .where(eq(schema.feedbackEmailToken.userId, h.userId))
    expect(tokens).toHaveLength(1)
    expect(tokens[0]?.tokenHash).not.toBe(token)
    expect(tokens[0]?.expiresAt.toISOString()).toBe(new Date(s.morning.getTime() + 30 * DAY).toISOString())
  })

  it('deux passages, en série ou simultanés : un seul e-mail', async () => {
    const s = scenario()
    const h = await host()
    await twoGames(h, s.end)
    const mailer = new MemoryMailer()
    const counts = await Promise.all([
      runMorningFeedback(deps(mailer), s.morning),
      runMorningFeedback(deps(mailer), s.morning),
    ])
    expect(counts[0] + counts[1]).toBe(1)
    expect(await runMorningFeedback(deps(mailer), new Date(s.morning.getTime() + HOUR))).toBe(0)
    expect(requestsTo(mailer, h.email)).toHaveLength(1)
    const tokens = await ctx.db
      .select()
      .from(schema.feedbackEmailToken)
      .where(eq(schema.feedbackEmailToken.userId, h.userId))
    expect(tokens).toHaveLength(1)
  })

  it('hors fenêtre : rien ; le lendemain après midi : rien, jamais de rattrapage', async () => {
    const s = scenario()
    const h = await host()
    await twoGames(h, s.end)
    const mailer = new MemoryMailer()
    // Le soir même, la nuit, à 8 h 59, à midi, l'après-midi, puis le surlendemain matin.
    for (const offset of [22 * HOUR, DAY + 2 * HOUR, DAY + 7 * HOUR + 59 * 60_000, DAY + 11 * HOUR, DAY + 15 * HOUR]) {
      expect(await runMorningFeedback(deps(mailer), s.at(offset))).toBe(0)
    }
    expect(await runMorningFeedback(deps(mailer), s.at(2 * DAY + 8.5 * HOUR))).toBe(0)
    expect(requestsTo(mailer, h.email)).toHaveLength(0)
    expect(await promptOf(h.userId)).toBeNull()
  })

  it('non vérifié, anonyme, désinscrit, refus ou avis existant : rien', async () => {
    const s = scenario()
    const unverified = await host({ verified: false })
    const anonymous = await host({ anonymous: true })
    const optedOut = await host()
    const dismissed = await host()
    const reviewed = await host()
    for (const h of [unverified, anonymous, optedOut, dismissed, reviewed]) await twoGames(h, s.end)
    await ctx.db.update(schema.user).set({ emailsOptOutAt: s.end }).where(eq(schema.user.id, optedOut.userId))
    await ctx.db
      .insert(schema.feedbackPrompt)
      .values({ userId: dismissed.userId, dismissCount: 1, lastDismissedAt: s.end })
    await insertFeedback(ctx.db, { userId: reviewed.userId, rating: 4, comment: null, lang: 'fr', source: 'prompt' })
    const mailer = new MemoryMailer()
    expect(await runMorningFeedback(deps(mailer), s.morning)).toBe(0)
    expect(mailer.sent).toHaveLength(0)
  })

  it('mailer inactif : rien envoyé et rien réservé', async () => {
    const s = scenario()
    const h = await host()
    await twoGames(h, s.end)
    const inactive = new MemoryMailer({ enabled: false })
    expect(await runMorningFeedback(deps(inactive), s.morning)).toBe(0)
    expect(inactive.sent).toHaveLength(0)
    expect(await promptOf(h.userId)).toBeNull()
    // Le transport configuré plus tard dans la matinée, l'e-mail part encore.
    const mailer = new MemoryMailer()
    expect(await runMorningFeedback(deps(mailer), new Date(s.morning.getTime() + HOUR))).toBe(1)
    expect(requestsTo(mailer, h.email)).toHaveLength(1)
  })

  it('envoi en échec : réservation conservée, pas de nouvel essai au passage suivant', async () => {
    const s = scenario()
    const first = await host()
    const second = await host()
    await twoGames(first, new Date(s.end.getTime() - HOUR))
    await twoGames(second, s.end)
    const mailer = new MemoryMailer()
    mailer.failNext()
    logs = []
    // Le premier candidat échoue, le suivant part quand même.
    expect(await runMorningFeedback(deps(mailer), s.morning)).toBe(1)
    expect(requestsTo(mailer, first.email)).toHaveLength(0)
    expect(requestsTo(mailer, second.email)).toHaveLength(1)
    expect((await promptOf(first.userId))?.emailSentAt).not.toBeNull()
    expect(await runMorningFeedback(deps(mailer), new Date(s.morning.getTime() + HOUR))).toBe(0)
    expect(requestsTo(mailer, first.email)).toHaveLength(0)
    expect(logs.some((l) => l.level === 'error')).toBe(true)
    const written = JSON.stringify(logs)
    for (const secretValue of [first.email, first.name, second.email, second.name]) {
      expect(written).not.toContain(secretValue)
    }
  })

  it('erreur de base : journalisée sans donnée personnelle, jamais levée', async () => {
    const s = scenario()
    const broken = {
      execute: () => Promise.reject(new Error('connexion perdue pour secret@example.org')),
    } as unknown as Db
    logs = []
    await expect(runMorningFeedback(deps(new MemoryMailer(), broken), s.morning)).resolves.toBe(0)
    expect(logs.some((l) => l.level === 'error')).toBe(true)
    expect(JSON.stringify(logs)).not.toContain('secret@example.org')
  })

  it("sans lang ni time_zone : français, à l'heure de Paris", async () => {
    const s = scenario()
    const h = await host()
    await twoGames(h, s.end)
    const mailer = new MemoryMailer()
    // 9 h 30 en UTC, 10 h 30 à Paris ; 8 h 30 en UTC, 9 h 30 à Paris ; 7 h 30 en UTC, 8 h 30 à Paris.
    expect(await runMorningFeedback(deps(mailer), s.at(DAY + 7.5 * HOUR))).toBe(0)
    expect(await runMorningFeedback(deps(mailer), s.morning)).toBe(1)
    const [mail] = requestsTo(mailer, h.email)
    expect(mail?.subject).toBe("Deux parties sur Pengou, qu'en avez-vous pensé ?")
    expect(starUrls(mail as OutgoingMail).every((u) => u.endsWith('&lang=fr'))).toBe(true)
    expect(mail?.text).toContain('?lang=fr')
  })

  it('fuseau enregistré : Tokyo reçoit le matin de Tokyo, invalide : repli sur Paris', async () => {
    const s = scenario()
    const tokyo = await host({ timeZone: 'Asia/Tokyo' })
    const invalid = await host({ timeZone: 'Mars/Olympus' })
    // Tokyo : fin à 23 h le jour J (14 h UTC) ; Paris : fin à 21 h le jour J.
    await twoGames(tokyo, s.at(14 * HOUR))
    await twoGames(invalid, s.end)
    const mailer = new MemoryMailer()
    // 9 h 30 à Tokyo, 1 h 30 à Paris.
    expect(await runMorningFeedback(deps(mailer), s.at(DAY + 0.5 * HOUR))).toBe(1)
    expect(requestsTo(mailer, tokyo.email)).toHaveLength(1)
    expect(requestsTo(mailer, invalid.email)).toHaveLength(0)
    // 9 h 30 à Paris : le fuseau invalide est traité à l'heure de Paris.
    expect(await runMorningFeedback(deps(mailer), s.morning)).toBe(1)
    expect(requestsTo(mailer, invalid.email)).toHaveLength(1)
  })
})
