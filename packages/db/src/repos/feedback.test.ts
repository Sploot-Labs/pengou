import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { eq, sql } from 'drizzle-orm'
import { createWorkspace, runMigrations, schema, startTestDb, type Db } from '../index.js'
import {
  countFeedbackSince,
  dismissFeedbackPrompt,
  feedbackPromptDue,
  insertFeedback,
  listFeedbackReport,
  setUserPreferences,
  listMorningCandidates,
  reserveFeedbackEmail,
  createFeedbackEmailToken,
  getFeedbackEmailTokenState,
  redeemFeedbackEmailToken,
  optOutEmails,
} from './feedback.js'

let ctx: Awaited<ReturnType<typeof startTestDb>>
let db: Db
let seq = 0

const HOUR = 3_600_000
const DAY = 24 * HOUR
const now = new Date('2026-12-01T12:00:00Z')
const before = (ms: number) => new Date(now.getTime() - ms)

type Owner = { id: string; tenantId: string }

async function account(opts: { guest?: boolean } = {}): Promise<Owner> {
  const id = `u${++seq}`
  await db.insert(schema.user).values({
    id,
    name: `Hôte ${id}`,
    email: `${id}@example.org`,
    isAnonymous: opts.guest ?? false,
  })
  const workspace = await createWorkspace(db, { name: `Espace ${id}`, ownerId: id })
  return { id, tenantId: workspace.id }
}

async function quizOf(owner: Owner): Promise<string> {
  const [quiz] = await db
    .insert(schema.quiz)
    .values({ tenantId: owner.tenantId, ownerId: owner.id, title: 'Quiz' })
    .returning()
  return quiz.id
}

async function game(
  owner: Owner,
  quizId: string,
  opts: { status?: 'lobby' | 'active' | 'ended' | 'abandoned'; endedAt?: Date; players?: number },
): Promise<string> {
  const [row] = await db
    .insert(schema.gameSession)
    .values({
      tenantId: owner.tenantId,
      quizId,
      hostId: owner.id,
      pin: String(100000 + ++seq),
      status: opts.status ?? 'ended',
      endedAt: opts.endedAt ?? null,
    })
    .returning()
  for (let i = 0; i < (opts.players ?? 0); i++) {
    await db.insert(schema.sessionPlayer).values({
      sessionId: row.id,
      tenantId: owner.tenantId,
      nickname: `J${i}`,
      joinToken: `t${++seq}`,
    })
  }
  return row.id
}

/** Deux parties qui comptent, terminées il y a 3 h et 2 h. */
async function twoGames(owner: Owner, quizId?: string): Promise<void> {
  const q = quizId ?? (await quizOf(owner))
  await game(owner, q, { endedAt: before(3 * HOUR), players: 1 })
  await game(owner, q, { endedAt: before(2 * HOUR), players: 2 })
}

async function countRows(table: string): Promise<number> {
  const rows = (await db.execute(sql.raw(`select count(*)::int as n from "${table}"`))) as unknown as Array<{
    n: number
  }>
  return rows[0].n
}

beforeAll(async () => {
  ctx = await startTestDb()
  await runMigrations(ctx.db)
  db = ctx.db
}, 120_000)

afterAll(async () => {
  await ctx?.stop()
})

beforeEach(async () => {
  // L'ordre compte : les joueurs partent avec la partie, les parties avant les quiz et les espaces.
  for (const table of ['game_session', 'quiz', 'tenant', 'user']) {
    await db.execute(sql.raw(`delete from "${table}"`))
  }
})

describe('feedbackPromptDue', () => {
  it('faux sans partie, avec une seule partie, ou avec deux dont une sans joueur', async () => {
    const owner = await account()
    expect(await feedbackPromptDue(db, owner.id, now)).toBe(false)
    const quizId = await quizOf(owner)
    await game(owner, quizId, { endedAt: before(3 * HOUR), players: 1 })
    expect(await feedbackPromptDue(db, owner.id, now)).toBe(false)
    await game(owner, quizId, { endedAt: before(2 * HOUR), players: 0 })
    expect(await feedbackPromptDue(db, owner.id, now)).toBe(false)
  })

  it("vrai avec deux parties terminées avec joueurs, la dernière il y a plus d'une heure", async () => {
    const owner = await account()
    await twoGames(owner)
    expect(await feedbackPromptDue(db, owner.id, now)).toBe(true)
  })

  it("faux si la dernière partie terminée date de moins d'une heure (retour du podium)", async () => {
    const owner = await account()
    const quizId = await quizOf(owner)
    await twoGames(owner, quizId)
    await game(owner, quizId, { endedAt: before(30 * 60_000), players: 0 })
    expect(await feedbackPromptDue(db, owner.id, now)).toBe(false)
  })

  it('les parties abandoned ne comptent pas', async () => {
    const owner = await account()
    const quizId = await quizOf(owner)
    await game(owner, quizId, { endedAt: before(3 * HOUR), players: 1 })
    await game(owner, quizId, { status: 'abandoned', endedAt: before(2 * HOUR), players: 2 })
    expect(await feedbackPromptDue(db, owner.id, now)).toBe(false)
  })

  it("compte les parties de tous les espaces de l'utilisateur", async () => {
    const owner = await account()
    const second = await createWorkspace(db, { name: 'Second espace', ownerId: owner.id })
    const other: Owner = { id: owner.id, tenantId: second.id }
    await game(owner, await quizOf(owner), { endedAt: before(3 * HOUR), players: 1 })
    await game(other, await quizOf(other), { endedAt: before(2 * HOUR), players: 1 })
    expect(await feedbackPromptDue(db, owner.id, now)).toBe(true)
  })

  it.each(['lobby', 'active'] as const)(
    "faux tant qu'une partie de l'hôte est au statut %s, vrai une fois qu'elle est finie",
    async (status) => {
      const owner = await account()
      const quizId = await quizOf(owner)
      await twoGames(owner, quizId)
      // Partie en cours dans un autre espace : elle compte aussi.
      const second = await createWorkspace(db, { name: `Autre ${status}`, ownerId: owner.id })
      const other: Owner = { id: owner.id, tenantId: second.id }
      const running = await game(other, await quizOf(other), { status })
      expect(await feedbackPromptDue(db, owner.id, now)).toBe(false)
      await db
        .update(schema.gameSession)
        .set({ status: 'abandoned', endedAt: before(2 * HOUR) })
        .where(eq(schema.gameSession.id, running))
      expect(await feedbackPromptDue(db, owner.id, now)).toBe(true)
    },
  )

  it('faux pour un compte anonyme', async () => {
    const guest = await account({ guest: true })
    await twoGames(guest)
    expect(await feedbackPromptDue(db, guest.id, now)).toBe(false)
  })

  it("faux dès qu'un avis existe, quelle que soit son origine", async () => {
    for (const source of ['prompt', 'link', 'email'] as const) {
      const owner = await account()
      await twoGames(owner)
      expect(await feedbackPromptDue(db, owner.id, now)).toBe(true)
      await insertFeedback(db, { userId: owner.id, rating: 4, comment: null, lang: 'fr', source })
      expect(await feedbackPromptDue(db, owner.id, now)).toBe(false)
    }
  })
})

describe('dismissFeedbackPrompt', () => {
  it("masque 14 jours puis l'encart revient", async () => {
    const owner = await account()
    await twoGames(owner)
    await dismissFeedbackPrompt(db, owner.id, now)
    expect(await feedbackPromptDue(db, owner.id, new Date(now.getTime() + 13 * DAY))).toBe(false)
    expect(await feedbackPromptDue(db, owner.id, new Date(now.getTime() + 14 * DAY + 1000))).toBe(true)
  })

  it('au deuxième refus, plus jamais', async () => {
    const owner = await account()
    await twoGames(owner)
    await dismissFeedbackPrompt(db, owner.id, now)
    await dismissFeedbackPrompt(db, owner.id, new Date(now.getTime() + 15 * DAY))
    expect(await feedbackPromptDue(db, owner.id, new Date(now.getTime() + 60 * DAY))).toBe(false)
    const [row] = await db.select().from(schema.feedbackPrompt).where(eq(schema.feedbackPrompt.userId, owner.id))
    expect(row.dismissCount).toBe(2)
  })
})

describe('insertFeedback', () => {
  it("rend l'avis avec le nom et l'adresse de l'auteur", async () => {
    const owner = await account()
    const created = await insertFeedback(db, {
      userId: owner.id,
      rating: 5,
      comment: 'Super',
      lang: 'en',
      source: 'link',
    })
    expect(created).toMatchObject({
      rating: 5,
      comment: 'Super',
      lang: 'en',
      source: 'link',
      authorName: `Hôte ${owner.id}`,
      authorEmail: `${owner.id}@example.org`,
    })
    expect(created.id).toMatch(/^[0-9a-f-]{36}$/)
    expect(created.createdAt).toBeInstanceOf(Date)
  })

  it('la base refuse une note hors 1..5 et un commentaire de 2 001 caractères', async () => {
    const owner = await account()
    const base = { userId: owner.id, comment: null, lang: 'fr' as const, source: 'prompt' as const }
    await expect(insertFeedback(db, { ...base, rating: 0 })).rejects.toThrow()
    await expect(insertFeedback(db, { ...base, rating: 6 })).rejects.toThrow()
    await expect(insertFeedback(db, { ...base, rating: 3, comment: 'a'.repeat(2001) })).rejects.toThrow()
    await insertFeedback(db, { ...base, rating: 3, comment: 'a'.repeat(2000) })
  })

  it('accepte 2 000 émojis (char_length compte les points de code)', async () => {
    const owner = await account()
    const comment = '😀'.repeat(2000)
    const created = await insertFeedback(db, { userId: owner.id, rating: 4, comment, lang: 'fr', source: 'prompt' })
    expect(created.comment).toBe(comment)
  })

  it('suppression du compte : avis, état et jetons partent en cascade', async () => {
    const owner = await account()
    await insertFeedback(db, { userId: owner.id, rating: 4, comment: null, lang: 'fr', source: 'prompt' })
    await dismissFeedbackPrompt(db, owner.id, now)
    await db.insert(schema.feedbackEmailToken).values({
      tokenHash: `h${seq}`,
      userId: owner.id,
      expiresAt: new Date(now.getTime() + DAY),
    })
    await db.delete(schema.user).where(eq(schema.user.id, owner.id))
    for (const table of ['feedback', 'feedback_prompt', 'feedback_email_token']) {
      expect(await countRows(table)).toBe(0)
    }
  })
})

it('countFeedbackSince ne compte que la fenêtre demandée et cet utilisateur', async () => {
  const a = await account()
  const b = await account()
  const mk = (userId: string, createdAt: Date) =>
    insertFeedback(db, { userId, rating: 3, comment: null, lang: 'fr', source: 'prompt', createdAt })
  await mk(a.id, before(30 * HOUR))
  await mk(a.id, before(2 * HOUR))
  await mk(a.id, before(HOUR))
  await mk(b.id, before(HOUR))
  expect(await countFeedbackSince(db, a.id, before(24 * HOUR))).toBe(2)
  expect(await countFeedbackSince(db, a.id, before(48 * HOUR))).toBe(3)
  expect(await countFeedbackSince(db, b.id, before(24 * HOUR))).toBe(1)
})

it('listFeedbackReport : du plus récent au plus ancien, avec auteur', async () => {
  const a = await account()
  const b = await account()
  await insertFeedback(db, {
    userId: a.id,
    rating: 1,
    comment: 'vieux',
    lang: 'fr',
    source: 'prompt',
    createdAt: before(3 * DAY),
  })
  await insertFeedback(db, {
    userId: b.id,
    rating: 5,
    comment: null,
    lang: 'es',
    source: 'email',
    createdAt: before(DAY),
  })
  const rows = await listFeedbackReport(db)
  expect(rows.map((r) => r.rating)).toEqual([5, 1])
  expect(rows[0]).toMatchObject({ lang: 'es', source: 'email', comment: null, authorEmail: `${b.id}@example.org` })
  expect(rows[1]).toMatchObject({ authorName: `Hôte ${a.id}`, comment: 'vieux' })
  expect('id' in rows[0]).toBe(false)
})

it('setUserPreferences : écrit lang et time_zone, ignore les champs absents', async () => {
  const owner = await account()
  const read = async () => {
    const [row] = await db.select().from(schema.user).where(eq(schema.user.id, owner.id))
    return row
  }
  await setUserPreferences(db, owner.id, { lang: 'es', timeZone: 'America/Los_Angeles' })
  expect(await read()).toMatchObject({ lang: 'es', timeZone: 'America/Los_Angeles' })
  await setUserPreferences(db, owner.id, { lang: 'en' })
  expect(await read()).toMatchObject({ lang: 'en', timeZone: 'America/Los_Angeles' })
  await setUserPreferences(db, owner.id, { timeZone: 'Asia/Tokyo' })
  expect(await read()).toMatchObject({ lang: 'en', timeZone: 'Asia/Tokyo' })
  await setUserPreferences(db, owner.id, {})
  expect(await read()).toMatchObject({ lang: 'en', timeZone: 'Asia/Tokyo' })
})

async function verify(owner: Owner, patch: Partial<typeof schema.user.$inferInsert> = {}): Promise<void> {
  await db
    .update(schema.user)
    .set({ emailVerified: true, ...patch })
    .where(eq(schema.user.id, owner.id))
}

/** Compte vérifié avec deux parties qui comptent, la deuxième terminée il y a `secondAgo`. */
async function eligible(secondAgo = 5 * HOUR): Promise<Owner> {
  const owner = await account()
  await verify(owner)
  const q = await quizOf(owner)
  await game(owner, q, { endedAt: before(secondAgo + 2 * HOUR), players: 1 })
  await game(owner, q, { endedAt: before(secondAgo), players: 1 })
  return owner
}

describe('listMorningCandidates', () => {
  it("rend le compte dont la deuxième partie qui compte s'est terminée dans les 48 dernières heures, avec secondEndedAt", async () => {
    const owner = await eligible(20 * HOUR)
    const rows = await listMorningCandidates(db, now)
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({
      userId: owner.id,
      email: `${owner.id}@example.org`,
      name: `Hôte ${owner.id}`,
      lang: null,
      timeZone: null,
    })
    expect(rows[0].secondEndedAt.getTime()).toBe(before(20 * HOUR).getTime())
  })

  it('secondEndedAt est la fin de la deuxième partie, pas de la troisième', async () => {
    const owner = await eligible(20 * HOUR)
    await game(owner, await quizOf(owner), { endedAt: before(HOUR), players: 1 })
    const rows = await listMorningCandidates(db, now)
    expect(rows).toHaveLength(1)
    expect(rows[0].secondEndedAt.getTime()).toBe(before(20 * HOUR).getTime())
  })

  it('exclut : adresse non vérifiée, compte anonyme, désinscrit, avis déjà donné, refus déjà enregistré, e-mail déjà envoyé', async () => {
    const unverified = await eligible()
    await verify(unverified, { emailVerified: false })
    const guest = await eligible()
    await verify(guest, { isAnonymous: true })
    const optedOut = await eligible()
    await optOutEmails(db, optedOut.id, now)
    const rated = await eligible()
    await insertFeedback(db, { userId: rated.id, rating: 4, comment: null, lang: 'fr', source: 'link' })
    const dismissed = await eligible()
    await dismissFeedbackPrompt(db, dismissed.id, now)
    const sent = await eligible()
    expect(await reserveFeedbackEmail(db, sent.id, now)).toBe(true)
    const ok = await eligible()
    expect((await listMorningCandidates(db, now)).map((r) => r.userId)).toEqual([ok.id])
  })

  it('exclut une deuxième partie terminée il y a plus de 48 heures', async () => {
    await eligible(49 * HOUR)
    expect(await listMorningCandidates(db, now)).toEqual([])
  })
})

describe('reserveFeedbackEmail', () => {
  it('vrai une fois, faux ensuite', async () => {
    const owner = await eligible()
    expect(await reserveFeedbackEmail(db, owner.id, now)).toBe(true)
    expect(await reserveFeedbackEmail(db, owner.id, now)).toBe(false)
  })

  it('deux réservations simultanées : une seule réussit', async () => {
    const owner = await eligible()
    const results = await Promise.all([
      reserveFeedbackEmail(db, owner.id, now),
      reserveFeedbackEmail(db, owner.id, now),
    ])
    expect(results.filter(Boolean)).toHaveLength(1)
  })

  it('faux si un refus a été enregistré entre-temps', async () => {
    const owner = await eligible()
    await dismissFeedbackPrompt(db, owner.id, now)
    expect(await reserveFeedbackEmail(db, owner.id, now)).toBe(false)
  })
})

describe("jetons d'e-mail", () => {
  const future = new Date(now.getTime() + 30 * DAY)

  it('état valid, puis used après rachat, expired après expires_at, null si inconnu', async () => {
    const owner = await eligible()
    await createFeedbackEmailToken(db, { tokenHash: 'h1', userId: owner.id, expiresAt: future })
    expect(await getFeedbackEmailTokenState(db, 'h1', now)).toBe('valid')
    expect(await getFeedbackEmailTokenState(db, 'h1', new Date(future.getTime() + 1))).toBe('expired')
    expect(await getFeedbackEmailTokenState(db, 'inconnu', now)).toBeNull()
    expect((await redeemFeedbackEmailToken(db, 'h1', now, { rating: 5, comment: null })).ok).toBe(true)
    expect(await getFeedbackEmailTokenState(db, 'h1', now)).toBe('used')
  })

  it("le rachat enregistre l'avis en origine email, dans la langue du compte, fr si elle est nulle", async () => {
    const es = await eligible()
    await verify(es, { lang: 'es' })
    await createFeedbackEmailToken(db, { tokenHash: 'es', userId: es.id, expiresAt: future })
    const r1 = await redeemFeedbackEmailToken(db, 'es', now, { rating: 4, comment: 'bien' })
    expect(r1.ok && r1.feedback).toMatchObject({ lang: 'es', source: 'email', rating: 4, comment: 'bien' })
    const nul = await eligible()
    await createFeedbackEmailToken(db, { tokenHash: 'nul', userId: nul.id, expiresAt: future })
    const r2 = await redeemFeedbackEmailToken(db, 'nul', now, { rating: 2, comment: null })
    expect(r2.ok && r2.feedback).toMatchObject({ lang: 'fr', source: 'email' })
    expect(await redeemFeedbackEmailToken(db, 'nul', now, { rating: 2, comment: null })).toEqual({
      ok: false,
      reason: 'used',
    })
    expect(await redeemFeedbackEmailToken(db, 'zzz', now, { rating: 2, comment: null })).toEqual({
      ok: false,
      reason: 'unknown',
    })
  })

  it("deux rachats simultanés : un seul ok, l'autre reason used", async () => {
    const owner = await eligible()
    await createFeedbackEmailToken(db, { tokenHash: 'p', userId: owner.id, expiresAt: future })
    const redeem = () => redeemFeedbackEmailToken(db, 'p', now, { rating: 3, comment: null })
    const [a, b] = await Promise.all([redeem(), redeem()])
    expect([a.ok, b.ok].filter(Boolean)).toHaveLength(1)
    const failed = a.ok ? b : a
    expect(failed).toEqual({ ok: false, reason: 'used' })
    expect(await countRows('feedback')).toBe(1)
  })

  it('jeton expiré : reason expired et aucun avis', async () => {
    const owner = await eligible()
    await createFeedbackEmailToken(db, { tokenHash: 'x', userId: owner.id, expiresAt: before(HOUR) })
    expect(await redeemFeedbackEmailToken(db, 'x', now, { rating: 3, comment: null })).toEqual({
      ok: false,
      reason: 'expired',
    })
    expect(await countRows('feedback')).toBe(0)
    expect(await getFeedbackEmailTokenState(db, 'x', now)).toBe('expired')
  })

  const anyFeedback = (owner: Owner, createdAt: Date) =>
    insertFeedback(db, { userId: owner.id, rating: 3, comment: null, lang: 'fr', source: 'link', createdAt })

  it('limite par jour atteinte : reason rate_limited, jeton toujours valid, aucun avis ajouté', async () => {
    const owner = await eligible()
    for (let i = 0; i < 5; i++) await anyFeedback(owner, before(HOUR))
    await createFeedbackEmailToken(db, { tokenHash: 'lim', userId: owner.id, expiresAt: future })
    expect(await redeemFeedbackEmailToken(db, 'lim', now, { rating: 4, comment: 'x' }, { maxPerDay: 5 })).toEqual({
      ok: false,
      reason: 'rate_limited',
    })
    expect(await getFeedbackEmailTokenState(db, 'lim', now)).toBe('valid')
    expect(await countRows('feedback')).toBe(5)
  })

  it("limite par jour : les avis de plus de 24 heures ne comptent pas, et l'avis prend la date du rachat", async () => {
    const owner = await eligible()
    for (let i = 0; i < 4; i++) await anyFeedback(owner, before(HOUR))
    for (let i = 0; i < 3; i++) await anyFeedback(owner, before(DAY + HOUR))
    await createFeedbackEmailToken(db, { tokenHash: 'ok', userId: owner.id, expiresAt: future })
    const r = await redeemFeedbackEmailToken(db, 'ok', now, { rating: 4, comment: null }, { maxPerDay: 5 })
    expect(r.ok && r.feedback.createdAt.getTime()).toBe(now.getTime())
    expect(await getFeedbackEmailTokenState(db, 'ok', now)).toBe('used')
  })
})

it('optOutEmails pose emails_opt_out_at une fois et ne le change plus', async () => {
  const owner = await account()
  const read = async () => (await db.select().from(schema.user).where(eq(schema.user.id, owner.id)))[0].emailsOptOutAt
  expect(await read()).toBeNull()
  await optOutEmails(db, owner.id, now)
  expect((await read())?.getTime()).toBe(now.getTime())
  await optOutEmails(db, owner.id, new Date(now.getTime() + DAY))
  expect((await read())?.getTime()).toBe(now.getTime())
})
