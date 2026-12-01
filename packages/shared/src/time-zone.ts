/** Longueur maximale d'un identifiant de fuseau horaire (les identifiants IANA restent bien en deçà). */
const TIME_ZONE_MAX = 64

/** Vrai pour un identifiant de fuseau IANA (ex. `Europe/Paris`) que le moteur Intl reconnaît. */
export function isTimeZone(value: unknown): value is string {
  if (typeof value !== 'string' || value.length === 0 || value.length > TIME_ZONE_MAX) return false
  try {
    new Intl.DateTimeFormat('en', { timeZone: value })
    return true
  } catch {
    return false
  }
}
