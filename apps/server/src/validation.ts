/** Helpers de validation d'entrée partagés par les routes (bornes de longueur, sûreté des URLs
 * de média/couverture). Centralisés ici pour éviter la dérive entre routes (P2). */

export const LIMITS = {
  title: 200,
  description: 2000,
  prompt: 500,
  media: 2048,
  mediaAlt: 200,
  cover: 2048,
  nickname: 32,
} as const

const UUID_PATTERN = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}'
const UPLOADED_FILE = new RegExp(`^${UUID_PATTERN}\\.(png|jpg|webp|gif)$`)
const UUID = new RegExp(`^${UUID_PATTERN}$`, 'i')

/** Vrai si `value` a la forme d'un UUID. Un identifiant d'une autre forme ne peut désigner aucune ligne :
 * les opérations le traitent comme inconnu, sans interroger la base (qui lèverait sur une colonne `uuid`). */
export function isUuid(value: unknown): value is string {
  return typeof value === 'string' && UUID.test(value)
}

/** Vrai si `value` est le chemin d'une image envoyée par `POST /api/media` dans ce workspace. Aucune
 * adresse externe : le téléphone d'un joueur ne doit jamais contacter un site tiers pendant une
 * partie. Aucune image d'un autre workspace : son propriétaire reste seul à décider de son usage. */
export function isUploadedMedia(value: string, tenantId: string): boolean {
  const prefix = `/uploads/${tenantId}/`
  return value.startsWith(prefix) && UPLOADED_FILE.test(value.slice(prefix.length))
}

/** Vrai si `value` est une chaîne dépassant `max` caractères. */
export function tooLong(value: unknown, max: number): boolean {
  return typeof value === 'string' && value.length > max
}

/**
 * Sûreté d'une URL de média / couverture (anti-XSS latent + abus stockage). Approche
 * ALLOWLIST plutôt que denylist : au lieu d'énumérer les schémas dangereux (javascript:,
 * data:, vbscript:, …), on n'autorise QUE des références sûres :
 *   - une référence relative (pas de schéma « xxx: » avant un « / ») — ex. `clip.mp4`, `/media/x.webm`
 *   - une URL http(s)
 * Tout autre schéma (`data:`, `javascript:`, `foo:`, …) est refusé. Refuse aussi les caractères
 * de contrôle (injection d'en-tête / bruit) et borne la longueur.
 */
export function isSafeMedia(value: string, max: number = LIMITS.media): boolean {
  if (value.length > max) return false
  for (let i = 0; i < value.length; i++) {
    const c = value.charCodeAt(i)
    if (c < 0x20 || c === 0x7f) return false // caractères de contrôle
  }
  // Un schéma d'URL est une suite « lettre [lettre|chiffre|+|-|.]* : ». S'il y en a un, il doit
  // être http/https. Sinon (référence relative, pas de « : » de schéma), on accepte.
  const scheme = /^([a-zA-Z][a-zA-Z0-9+.-]*):/.exec(value.trimStart())
  if (scheme && scheme[1].toLowerCase() !== 'http' && scheme[1].toLowerCase() !== 'https') {
    return false
  }
  return true
}
