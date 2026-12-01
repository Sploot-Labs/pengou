import { FEEDBACK_COMMENT_MAX } from '@splootlabs/db'
import { isLang, type Lang } from '@splootlabs/shared/i18n'

export type FeedbackInput = { rating: number; comment: string | null; lang?: Lang; source?: 'prompt' | 'link' }

export type FeedbackParse = { ok: true; value: FeedbackInput } | { ok: false; error: string }

const INVALID_RATING = 'Choisissez une note de 1 à 5.'
const INVALID_REQUEST = 'La demande est invalide.'
const COMMENT_TOO_LONG = 'Le commentaire dépasse 2 000 caractères.'

/** Limite quotidienne atteinte (429), commune à la route connectée et à la route à jeton. */
export const DAILY_LIMIT_MESSAGE = "Vous avez déjà envoyé plusieurs avis aujourd'hui. Réessayez demain."
/** Codes machine des refus d'un avis, posés par les deux routes d'envoi. */
export const FEEDBACK_INVALID_CODE = 'FEEDBACK_INVALID'
export const FEEDBACK_RATE_LIMITED_CODE = 'FEEDBACK_RATE_LIMITED'

/**
 * Validation commune d'un avis (routes connectées et routes à jeton). La note est un entier de 1 à 5.
 * Le commentaire est rogné, vide ou blanc devient `null`, et sa longueur se compte en points de code
 * (comme `char_length` en base). Un caractère nul (U+0000) est refusé : PostgreSQL le rejette dans
 * un `text`, et l'erreur 500 qui en résulterait citerait le commentaire dans le journal. Avec
 * `withLangAndSource`, la langue doit être connue et l'origine `prompt` ou `link` (jamais `email`,
 * réservée à la route à jeton) ; sinon ces deux champs sont ignorés.
 */
export function parseFeedbackInput(body: unknown, opts: { withLangAndSource: boolean }): FeedbackParse {
  const b = body && typeof body === 'object' ? (body as Record<string, unknown>) : {}
  const rating = b.rating
  if (typeof rating !== 'number' || !Number.isInteger(rating) || rating < 1 || rating > 5) {
    return { ok: false, error: INVALID_RATING }
  }
  let comment: string | null = null
  if (b.comment !== undefined && b.comment !== null) {
    if (typeof b.comment !== 'string' || b.comment.includes('\u0000')) return { ok: false, error: INVALID_REQUEST }
    const trimmed = b.comment.trim()
    if (Array.from(trimmed).length > FEEDBACK_COMMENT_MAX) return { ok: false, error: COMMENT_TOO_LONG }
    comment = trimmed === '' ? null : trimmed
  }
  if (!opts.withLangAndSource) return { ok: true, value: { rating, comment } }
  if (!isLang(b.lang) || (b.source !== 'prompt' && b.source !== 'link')) {
    return { ok: false, error: INVALID_REQUEST }
  }
  return { ok: true, value: { rating, comment, lang: b.lang, source: b.source } }
}
