import {
  createFeedbackEmailToken,
  listMorningCandidates,
  reserveFeedbackEmail,
  type Db,
  type MorningCandidate,
} from '@splootlabs/db'
import { feedbackRequestMail, sendAndLog, trimBase, type Mailer, type MailLogger } from '@splootlabs/mail'
import { isTimeZone } from '@splootlabs/shared'
import { DEFAULT_LANG, isLang } from '@splootlabs/shared/i18n'
import { newFeedbackToken, unsubscribeToken } from './email-tokens.js'

// E-mail de demande d'avis du lendemain matin, déclenché par la tâche horaire du serveur.

/** Fuseau de repli : compte sans fuseau enregistré, ou fuseau devenu invalide. */
export const FEEDBACK_DEFAULT_TIME_ZONE = 'Europe/Paris'
/** Durée de validité du jeton porté par les étoiles de l'e-mail. */
export const FEEDBACK_TOKEN_TTL_MS = 30 * 86_400_000

/** Fenêtre d'envoi à l'heure locale : de 9 h à midi, borne haute exclue. */
const MORNING_START_HOUR = 9
const MORNING_END_HOUR = 12

/** Date calendaire locale (en jours depuis l'époque) et heure locale d'un instant dans un fuseau. */
function localDayAndHour(date: Date, timeZone: string): { day: number; hour: number } {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
    hour: 'numeric',
    hourCycle: 'h23',
  }).formatToParts(date)
  const part = (type: Intl.DateTimeFormatPartTypes) => Number(parts.find((p) => p.type === type)?.value)
  return {
    day: Date.UTC(part('year'), part('month') - 1, part('day')) / 86_400_000,
    hour: part('hour'),
  }
}

/**
 * Vrai si `now` tombe entre 9 h et midi (heure locale) le lendemain calendaire du jour où la
 * deuxième partie s'est terminée, dans le fuseau donné. Un fuseau invalide est remplacé par Paris.
 */
export function isMorningAfter(secondEndedAt: Date, now: Date, timeZone: string): boolean {
  const zone = isTimeZone(timeZone) ? timeZone : FEEDBACK_DEFAULT_TIME_ZONE
  const end = localDayAndHour(secondEndedAt, zone)
  const current = localDayAndHour(now, zone)
  return current.hour >= MORNING_START_HOUR && current.hour < MORNING_END_HOUR && current.day === end.day + 1
}

export type MorningFeedbackDeps = {
  systemDb: Db
  mailer: Mailer
  mailLogger: MailLogger
  transport: string
  /** Adresse publique de l'application (`BETTER_AUTH_URL`) : base de tous les liens. */
  baseUrl: string
  /** Secret de signature des jetons de désinscription. */
  secret: string
}

/** Nature d'une erreur, sans son message : celui d'une requête en échec peut citer ses paramètres. */
function errorKind(error: unknown): { err: string; code?: string } {
  const err = error instanceof Error ? error.name : typeof error
  const cause = error instanceof Error ? (error.cause as { code?: unknown } | undefined) : undefined
  const code = (error as { code?: unknown } | null)?.code ?? cause?.code
  return typeof code === 'string' ? { err, code } : { err }
}

/**
 * Envoie l'e-mail de demande d'avis aux comptes dont c'est le matin du lendemain de la deuxième
 * partie. Pour chacun : réservation conditionnelle (un seul gagnant, même à deux passages
 * simultanés), jeton haché en base, puis envoi. Un envoi échoué n'est pas retenté : la réservation
 * reste posée. Renvoie le nombre d'e-mails partis. Ne lève jamais ; les journaux ne contiennent ni
 * adresse, ni nom, ni jeton.
 */
export async function runMorningFeedback(deps: MorningFeedbackDeps, now: Date): Promise<number> {
  if (!deps.mailer.enabled) return 0
  const { systemDb, mailer, mailLogger, transport } = deps
  const base = trimBase(deps.baseUrl)
  let candidates: MorningCandidate[]
  try {
    candidates = await listMorningCandidates(systemDb, now)
  } catch (error) {
    mailLogger.error(
      { kind: 'feedback-request', ...errorKind(error) },
      "Recherche des destinataires de l'e-mail d'avis échouée",
    )
    return 0
  }
  let sent = 0
  for (const candidate of candidates) {
    try {
      if (!isMorningAfter(candidate.secondEndedAt, now, candidate.timeZone ?? FEEDBACK_DEFAULT_TIME_ZONE)) continue
      if (!(await reserveFeedbackEmail(systemDb, candidate.userId, now))) continue
      const { token, tokenHash } = newFeedbackToken()
      await createFeedbackEmailToken(systemDb, {
        tokenHash,
        userId: candidate.userId,
        expiresAt: new Date(now.getTime() + FEEDBACK_TOKEN_TTL_MS),
      })
      const lang = isLang(candidate.lang) ? candidate.lang : DEFAULT_LANG
      const star = encodeURIComponent(token)
      const unsub = encodeURIComponent(unsubscribeToken(deps.secret, candidate.userId))
      const starUrl = (note: number) => `${base}/avis/${star}?note=${note}&lang=${lang}`
      const rendered = feedbackRequestMail({
        baseUrl: base,
        name: candidate.name,
        starUrls: [starUrl(1), starUrl(2), starUrl(3), starUrl(4), starUrl(5)],
        unsubscribeUrl: `${base}/desinscription/${unsub}?lang=${lang}`,
        lang,
      })
      const ok = await sendAndLog(
        mailer,
        {
          ...rendered,
          to: candidate.email,
          kind: 'feedback-request',
          headers: {
            'List-Unsubscribe': `<${base}/api/emails/unsubscribe?token=${unsub}>`,
            'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
          },
        },
        mailLogger,
        transport,
      )
      if (ok) sent++
    } catch (error) {
      // Base, rendu : le compte est passé, les suivants ne sont pas affectés.
      mailLogger.error(
        { kind: 'feedback-request', transport, ...errorKind(error) },
        "Préparation de l'e-mail d'avis échouée",
      )
    }
  }
  return sent
}
