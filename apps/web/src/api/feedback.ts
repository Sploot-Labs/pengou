/**
 * Client des avis des utilisateurs. Les corps d'erreur `{ error }` (400, 429, 404, 409, 410) sont
 * déjà traduits par le serveur selon `Accept-Language` : `ApiError.message` est affichable tel quel.
 */
import { getLang } from '../i18n/lang'
import { apiGet, apiPost, ApiError } from './client'

export type FeedbackSource = 'prompt' | 'link'
export type EmailFeedbackState = 'valid' | 'used' | 'expired' | 'unknown'

/** Faut-il proposer l'encart d'avis à l'hôte connecté ? */
export function fetchFeedbackStatus(): Promise<{ prompt: boolean }> {
  return apiGet<{ prompt: boolean }>('/api/feedback/status')
}

/** « Plus tard » : le serveur masque l'encart pour un temps (204, sans corps). */
export async function dismissFeedbackPrompt(): Promise<void> {
  await apiPost<void>('/api/feedback/dismiss')
}

export async function sendFeedback(input: { rating: number; comment: string; source: FeedbackSource }): Promise<void> {
  await apiPost<{ ok: true }>('/api/feedback', {
    rating: input.rating,
    comment: input.comment,
    lang: getLang(),
    source: input.source,
  })
}

/** État d'un jeton d'e-mail. Un 404 (jeton inconnu) devient `'unknown'` ; les autres erreurs remontent. */
export async function fetchEmailFeedbackState(token: string): Promise<EmailFeedbackState> {
  try {
    const { state } = await apiGet<{ state: 'valid' | 'used' | 'expired' }>(
      `/api/feedback/email/${encodeURIComponent(token)}`,
    )
    return state
  } catch (err) {
    if (err instanceof ApiError && err.status === 404) return 'unknown'
    throw err
  }
}

export async function sendEmailFeedback(token: string, input: { rating: number; comment: string }): Promise<void> {
  await apiPost<void>(`/api/feedback/email/${encodeURIComponent(token)}`, {
    rating: input.rating,
    comment: input.comment,
  })
}

/** Désinscription des e-mails que Pengou envoie de lui-même, comme les demandes d'avis (204). Le jeton voyage en paramètre de requête, encodé. */
export async function unsubscribeEmails(token: string): Promise<void> {
  await apiPost<void>(`/api/emails/unsubscribe?token=${encodeURIComponent(token)}`)
}
