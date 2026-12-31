/** Violation d'unicité de Postgres. */
export const PG_UNIQUE_VIOLATION = '23505'
/** Violation de clé étrangère de Postgres : une ligne encore référencée ailleurs. */
export const PG_FOREIGN_KEY_VIOLATION = '23503'
/** Interblocage détecté par Postgres, qui a annulé cette transaction. */
export const PG_DEADLOCK_DETECTED = '40P01'

/** Nombre maximal de `cause` suivies depuis l'erreur levée. */
const MAX_CAUSE_DEPTH = 5

/**
 * L'erreur levée puis ses causes successives, objets seulement. Drizzle enveloppe l'erreur du pilote
 * Postgres, qui porte seule le code SQLSTATE, dans une erreur « Failed query » sans code (Better Auth
 * fait de même avec son adaptateur) : il faut descendre la chaîne pour savoir ce que la base a refusé.
 * Descente bornée, et arrêtée sur une chaîne circulaire.
 */
export function* errorChain(error: unknown): Generator<object> {
  if (error === null || typeof error !== 'object') return
  const seen = new Set<unknown>([error])
  yield error
  let current: object = error
  for (let depth = 0; depth < MAX_CAUSE_DEPTH; depth++) {
    const cause = (current as { cause?: unknown }).cause
    if (cause === null || typeof cause !== 'object' || seen.has(cause)) return
    seen.add(cause)
    yield cause
    current = cause
  }
}

/** Vrai si l'erreur, ou l'une de ses causes, porte ce code SQLSTATE de Postgres. */
export function hasPgErrorCode(error: unknown, code: string): boolean {
  for (const link of errorChain(error)) {
    if ((link as { code?: unknown }).code === code) return true
  }
  return false
}
