import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto'

// Jetons portés par les e-mails : lien d'avis à usage unique et lien de désinscription.

/**
 * Jeton de l'e-mail d'avis : 32 octets aléatoires en base64url (43 caractères), et son empreinte
 * SHA-256 en hexadécimal. Seule l'empreinte est enregistrée en base.
 */
export function newFeedbackToken(): { token: string; tokenHash: string } {
  const token = randomBytes(32).toString('base64url')
  return { token, tokenHash: hashFeedbackToken(token) }
}

/** Empreinte SHA-256 (hexadécimal) d'un jeton d'avis, telle qu'enregistrée en base. */
export function hashFeedbackToken(token: string): string {
  return createHash('sha256').update(token).digest('hex')
}

/** Format exact d'un jeton d'avis : 43 caractères base64url, sans remplissage. */
export const FEEDBACK_TOKEN_FORMAT = /^[A-Za-z0-9_-]{43}$/

/** Libellé de dérivation : une clé propre à la désinscription, distincte des autres usages du secret. */
const UNSUBSCRIBE_KEY_LABEL = 'pengou/emails-unsubscribe/v1'
const BASE64URL = /^[A-Za-z0-9_-]+$/

function unsubscribeSignature(secret: string, userId: string): string {
  const key = createHmac('sha256', secret).update(UNSUBSCRIBE_KEY_LABEL).digest()
  return createHmac('sha256', key).update(userId).digest('base64url')
}

/**
 * Jeton de désinscription : `<identifiant en base64url>.<HMAC en base64url>`, sans date d'expiration
 * (on peut se désinscrire depuis un vieil e-mail). Changer le secret invalide tous les jetons émis.
 */
export function unsubscribeToken(secret: string, userId: string): string {
  return `${Buffer.from(userId, 'utf8').toString('base64url')}.${unsubscribeSignature(secret, userId)}`
}

/**
 * Identifiant porté par un jeton de désinscription authentique, sinon null. La signature est
 * comparée en temps constant ; un encodage non canonique (remplissage, caractères parasites) est
 * refusé.
 */
export function verifyUnsubscribeToken(secret: string, token: string): string | null {
  const parts = token.split('.')
  if (parts.length !== 2) return null
  const [idPart, signature] = parts as [string, string]
  if (!BASE64URL.test(idPart) || !BASE64URL.test(signature)) return null
  const userId = Buffer.from(idPart, 'base64url').toString('utf8')
  if (userId === '' || Buffer.from(userId, 'utf8').toString('base64url') !== idPart) return null
  const expected = Buffer.from(unsubscribeSignature(secret, userId))
  const received = Buffer.from(signature)
  return expected.length === received.length && timingSafeEqual(expected, received) ? userId : null
}
