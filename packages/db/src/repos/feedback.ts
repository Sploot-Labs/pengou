import { desc, eq, sql } from 'drizzle-orm'
import type { Lang } from '@splootlabs/shared/i18n'
import type { Db } from '../client.js'
import { user } from '../auth-schema.js'
import { feedback, feedbackEmailToken, feedbackPrompt } from '../schema.js'

// Avis des utilisateurs. Toutes ces fonctions tournent sur la connexion privilégiée : les tables
// d'avis n'ont ni RLS ni droit pour app_role, et l'éligibilité de l'encart regarde les parties de
// tous les espaces de l'utilisateur.

export const FEEDBACK_SOURCES = ['prompt', 'link', 'email'] as const
export type FeedbackSource = (typeof FEEDBACK_SOURCES)[number]

/** Longueur maximale d'un commentaire, en points de code (comme `char_length` en base). */
export const FEEDBACK_COMMENT_MAX = 2000
/** Avis au plus par utilisateur et par fenêtre de 24 heures, toutes voies confondues. */
export const FEEDBACK_MAX_PER_DAY = 5

/** Transaction Drizzle, pour insérer un avis en même temps que la consommation d'un jeton. */
export type FeedbackTx = Parameters<Parameters<Db['transaction']>[0]>[0]

export type FeedbackWithAuthor = {
  id: string
  rating: number
  comment: string | null
  lang: Lang
  source: FeedbackSource
  createdAt: Date
  authorName: string
  authorEmail: string
}

export type FeedbackReportRow = Omit<FeedbackWithAuthor, 'id'>

// Délai après la dernière partie terminée avant de proposer l'encart (retour du podium).
const PROMPT_DELAY_MS = 3_600_000
// Durée de masquage après un refus de l'encart.
const DISMISS_HIDE_MS = 14 * 86_400_000
// Au deuxième refus, l'encart ne revient plus.
const MAX_DISMISSALS = 2

/**
 * Vrai si l'encart d'avis doit s'afficher sur l'accueil : compte non anonyme, au moins deux parties
 * qui comptent (terminées, avec au moins un joueur, tous espaces confondus), dernière partie terminée
 * depuis au moins une heure, aucune partie en salle d'attente ni en cours (la demande ne s'affiche pas
 * pendant une partie), aucun avis donné, et encart ni masqué ni refusé deux fois.
 */
export async function feedbackPromptDue(db: Db, userId: string, now: Date): Promise<boolean> {
  const at = now.toISOString()
  const rows = (await db.execute(sql`
    select (
      not u.is_anonymous
      and (
        select count(*) from game_session g
        where g.host_id = u.id and g.status = 'ended'
          and exists (select 1 from session_player p where p.session_id = g.id)
      ) >= 2
      and coalesce((
        select max(g.ended_at) from game_session g where g.host_id = u.id and g.status = 'ended'
      ) <= ${at}::timestamptz - ${PROMPT_DELAY_MS} * interval '1 millisecond', false)
      and not exists (
        select 1 from game_session g where g.host_id = u.id and g.status in ('lobby', 'active')
      )
      and not exists (select 1 from feedback f where f.user_id = u.id)
      and not exists (
        select 1 from feedback_prompt fp
        where fp.user_id = u.id
          and (fp.dismiss_count >= ${MAX_DISMISSALS} or fp.hidden_until > ${at}::timestamptz)
      )
    ) as due
    from "user" u
    where u.id = ${userId}
  `)) as unknown as Array<{ due: boolean }>
  return rows[0]?.due === true
}

/** Enregistre un refus : un de plus, et masquage de 14 jours à partir de `now`. */
export async function dismissFeedbackPrompt(db: Db, userId: string, now: Date): Promise<void> {
  const hiddenUntil = new Date(now.getTime() + DISMISS_HIDE_MS)
  await db
    .insert(feedbackPrompt)
    .values({ userId, dismissCount: 1, hiddenUntil, lastDismissedAt: now })
    .onConflictDoUpdate({
      target: feedbackPrompt.userId,
      set: {
        dismissCount: sql`${feedbackPrompt.dismissCount} + 1`,
        hiddenUntil,
        lastDismissedAt: now,
      },
    })
}

/** Insère un avis et le rend avec le nom et l'adresse de son auteur. */
export async function insertFeedback(
  db: Db | FeedbackTx,
  input: {
    userId: string
    rating: number
    comment: string | null
    lang: Lang
    source: FeedbackSource
    createdAt?: Date
  },
): Promise<FeedbackWithAuthor> {
  const [row] = await db
    .insert(feedback)
    .values({
      userId: input.userId,
      rating: input.rating,
      comment: input.comment,
      lang: input.lang,
      source: input.source,
      ...(input.createdAt ? { createdAt: input.createdAt } : {}),
    })
    .returning()
  const [author] = await db
    .select({ name: user.name, email: user.email })
    .from(user)
    .where(eq(user.id, input.userId))
    .limit(1)
  return {
    id: row.id,
    rating: row.rating,
    comment: row.comment,
    lang: row.lang as Lang,
    source: row.source as FeedbackSource,
    createdAt: row.createdAt,
    authorName: author.name,
    authorEmail: author.email,
  }
}

/** Nombre d'avis de l'utilisateur déposés depuis `since` (borne incluse). */
export async function countFeedbackSince(db: Db | FeedbackTx, userId: string, since: Date): Promise<number> {
  const [row] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(feedback)
    .where(sql`${feedback.userId} = ${userId} and ${feedback.createdAt} >= ${since.toISOString()}::timestamptz`)
  return row?.n ?? 0
}

/** Tous les avis avec leur auteur, du plus récent au plus ancien. */
export async function listFeedbackReport(db: Db): Promise<FeedbackReportRow[]> {
  const rows = await db
    .select({
      rating: feedback.rating,
      comment: feedback.comment,
      lang: feedback.lang,
      source: feedback.source,
      createdAt: feedback.createdAt,
      authorName: user.name,
      authorEmail: user.email,
    })
    .from(feedback)
    .innerJoin(user, eq(user.id, feedback.userId))
    .orderBy(desc(feedback.createdAt))
  return rows.map((r) => ({ ...r, lang: r.lang as Lang, source: r.source as FeedbackSource }))
}

/** Enregistre la langue et le fuseau du compte ; un champ absent n'est pas touché. */
export async function setUserPreferences(
  db: Db,
  userId: string,
  prefs: { lang?: Lang; timeZone?: string },
): Promise<void> {
  const set: { lang?: Lang; timeZone?: string } = {}
  if (prefs.lang !== undefined) set.lang = prefs.lang
  if (prefs.timeZone !== undefined) set.timeZone = prefs.timeZone
  if (Object.keys(set).length === 0) return
  await db.update(user).set(set).where(eq(user.id, userId))
}

// E-mail du lendemain : candidats, réservation de l'envoi, jetons à usage unique, désinscription.

/** Fenêtre de recherche : couvre « la veille » dans tout fuseau, le filtre fin est fait côté serveur. */
const MORNING_WINDOW_MS = 48 * 3_600_000

export type MorningCandidate = {
  userId: string
  email: string
  name: string
  lang: Lang | null
  timeZone: string | null
  secondEndedAt: Date
}

/**
 * Comptes dont la deuxième partie qui compte s'est terminée dans les 48 dernières heures et qui
 * peuvent encore recevoir l'e-mail : adresse vérifiée, compte non anonyme, non désinscrit, sans avis
 * ni refus, e-mail pas déjà envoyé.
 */
export async function listMorningCandidates(db: Db, now: Date): Promise<MorningCandidate[]> {
  const at = now.toISOString()
  const rows = (await db.execute(sql`
    with counted as (
      select gs.host_id, gs.ended_at,
             row_number() over (partition by gs.host_id order by gs.ended_at, gs.id) as rn
      from game_session gs
      where gs.status = 'ended' and gs.ended_at is not null
        and exists (select 1 from session_player sp where sp.session_id = gs.id)
    )
    select u.id as "userId", u.email, u.name, u.lang, u.time_zone as "timeZone",
           c.ended_at as "secondEndedAt"
    from counted c
    join "user" u on u.id = c.host_id
    left join feedback_prompt fp on fp.user_id = u.id
    where c.rn = 2
      and c.ended_at > ${at}::timestamptz - ${MORNING_WINDOW_MS} * interval '1 millisecond'
      and u.is_anonymous = false and u.email_verified = true and u.emails_opt_out_at is null
      and (fp.user_id is null or (fp.dismiss_count = 0 and fp.email_sent_at is null))
      and not exists (select 1 from feedback f where f.user_id = u.id)
    order by c.ended_at, u.id
  `)) as unknown as Array<Omit<MorningCandidate, 'secondEndedAt'> & { secondEndedAt: Date | string }>
  return rows.map((r) => ({ ...r, secondEndedAt: new Date(r.secondEndedAt) }))
}

/**
 * Réserve l'envoi de l'e-mail du lendemain : vrai pour un seul appelant, même à deux en parallèle.
 * Faux si l'e-mail est déjà réservé ou si un refus a été enregistré entre-temps.
 */
export async function reserveFeedbackEmail(db: Db, userId: string, now: Date): Promise<boolean> {
  const rows = await db
    .insert(feedbackPrompt)
    .values({ userId, emailSentAt: now })
    .onConflictDoUpdate({
      target: feedbackPrompt.userId,
      set: { emailSentAt: now },
      setWhere: sql`${feedbackPrompt.emailSentAt} is null and ${feedbackPrompt.dismissCount} = 0`,
    })
    .returning({ userId: feedbackPrompt.userId })
  return rows.length > 0
}

/** Enregistre le hachage d'un jeton d'e-mail (le jeton en clair ne touche jamais la base). */
export async function createFeedbackEmailToken(
  db: Db,
  input: { tokenHash: string; userId: string; expiresAt: Date },
): Promise<void> {
  await db.insert(feedbackEmailToken).values(input)
}

export type FeedbackTokenState = 'valid' | 'used' | 'expired'

/** État d'un jeton sans le consommer ; null si le hachage est inconnu. */
export async function getFeedbackEmailTokenState(
  db: Db | FeedbackTx,
  tokenHash: string,
  now: Date,
): Promise<FeedbackTokenState | null> {
  const [row] = await db
    .select({ usedAt: feedbackEmailToken.usedAt, expiresAt: feedbackEmailToken.expiresAt })
    .from(feedbackEmailToken)
    .where(eq(feedbackEmailToken.tokenHash, tokenHash))
    .limit(1)
  if (!row) return null
  if (row.usedAt) return 'used'
  return row.expiresAt.getTime() > now.getTime() ? 'valid' : 'expired'
}

type RedeemResult =
  | { ok: true; feedback: FeedbackWithAuthor }
  | { ok: false; reason: 'unknown' | 'used' | 'expired' | 'rate_limited' }

/** Annule la transaction du rachat quand la limite quotidienne est atteinte. */
class DailyLimitReached extends Error {}

const DAY_MS = 86_400_000

/**
 * Consomme le jeton et enregistre l'avis dans la même transaction. Un seul de deux rachats
 * simultanés réussit (le `update … where used_at is null` sérialise). La langue de l'avis est celle
 * du compte, `fr` à défaut, et sa date est `now`.
 *
 * Avec `maxPerDay`, si l'utilisateur a déjà déposé autant d'avis depuis `now - 24 h`, toutes voies
 * confondues, la transaction est annulée : le jeton reste utilisable et le résultat est
 * `rate_limited`.
 */
export async function redeemFeedbackEmailToken(
  db: Db,
  tokenHash: string,
  now: Date,
  input: { rating: number; comment: string | null },
  opts: { maxPerDay?: number } = {},
): Promise<RedeemResult> {
  try {
    return await db.transaction(async (tx): Promise<RedeemResult> => {
      const [claimed] = await tx
        .update(feedbackEmailToken)
        .set({ usedAt: now })
        .where(
          sql`${feedbackEmailToken.tokenHash} = ${tokenHash} and ${feedbackEmailToken.usedAt} is null and ${feedbackEmailToken.expiresAt} > ${now.toISOString()}::timestamptz`,
        )
        .returning({ userId: feedbackEmailToken.userId })
      if (!claimed) {
        const state = await getFeedbackEmailTokenState(tx, tokenHash, now)
        // 'valid' ne peut pas se produire ici ; par prudence on le rend comme « used ».
        return { ok: false, reason: state === null ? 'unknown' : state === 'expired' ? 'expired' : 'used' }
      }
      if (opts.maxPerDay !== undefined) {
        const recent = await countFeedbackSince(tx, claimed.userId, new Date(now.getTime() - DAY_MS))
        if (recent >= opts.maxPerDay) throw new DailyLimitReached()
      }
      const [account] = await tx.select({ lang: user.lang }).from(user).where(eq(user.id, claimed.userId)).limit(1)
      const created = await insertFeedback(tx, {
        userId: claimed.userId,
        rating: input.rating,
        comment: input.comment,
        lang: (account?.lang as Lang | null | undefined) ?? 'fr',
        source: 'email',
        createdAt: now,
      })
      return { ok: true, feedback: created }
    })
  } catch (error) {
    if (error instanceof DailyLimitReached) return { ok: false, reason: 'rate_limited' }
    throw error
  }
}

/** Désinscrit des e-mails de l'application ; la première date est conservée. */
export async function optOutEmails(db: Db, userId: string, now: Date): Promise<void> {
  await db
    .update(user)
    .set({ emailsOptOutAt: sql`coalesce(${user.emailsOptOutAt}, ${now.toISOString()}::timestamptz)` })
    .where(eq(user.id, userId))
}
