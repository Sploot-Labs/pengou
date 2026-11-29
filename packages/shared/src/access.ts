import { hasPermission, type Role } from './authz.js'

/**
 * Catalogue des permissions qu'une clé API ou un jeton OAuth peut porter.
 * Pur, sans dépendance : consommable côté serveur, paquet d'authentification et front.
 */
export const SCOPES = [
  'quizzes:read',
  'quizzes:write',
  'library:read',
  'media:write',
  'reports:read',
  'workspace:manage',
] as const

export type Scope = (typeof SCOPES)[number]

export function isScope(value: unknown): value is Scope {
  return typeof value === 'string' && (SCOPES as readonly string[]).includes(value)
}

/** Tableau de permissions connues, sans doublon, ou `null` si une valeur est inconnue ou si ce n'est pas un tableau. */
export function parseScopes(value: unknown): Scope[] | null {
  if (!Array.isArray(value)) return null
  const seen = new Set<Scope>()
  for (const item of value) {
    if (!isScope(item)) return null
    seen.add(item)
  }
  return [...seen]
}

/** Permissions qu'un rôle peut exercer : toutes, sauf `workspace:manage` sans la capacité `members:manage`. */
export function scopesAllowedForRole(role: Role): Scope[] {
  return SCOPES.filter((scope) => scope !== 'workspace:manage' || hasPermission(role, 'members:manage'))
}

/** Intersection des permissions accordées et de celles que le rôle permet. */
export function effectiveScopes(granted: Iterable<Scope>, role: Role): Set<Scope> {
  const allowed = new Set(scopesAllowedForRole(role))
  const result = new Set<Scope>()
  for (const scope of granted) if (allowed.has(scope)) result.add(scope)
  return result
}

/**
 * Libellé d'interface de chaque permission, phrase à l'infinitif. Texte français, qui sert de clé de
 * traduction : le type littéral oblige le catalogue du web à le traduire.
 */
export const SCOPE_LABELS = {
  'quizzes:read': 'Lire vos quiz et leurs questions',
  'quizzes:write': 'Créer, modifier et supprimer des quiz',
  'library:read': 'Consulter la bibliothèque de questions',
  'media:write': 'Envoyer des images',
  'reports:read': 'Lire les rapports de partie',
  'workspace:manage': 'Gérer les membres et les invitations',
} as const satisfies Record<Scope, string>

export const SENSITIVE_SCOPES: readonly Scope[] = ['workspace:manage']

export const API_KEY_PREFIX = 'pengou_'
export const API_KEY_DURATIONS_DAYS = [30, 90, 365] as const
export const API_KEY_DEFAULT_DURATION_DAYS = 90
export const API_KEY_MAX_ACTIVE = 10
export const API_KEY_NAME_MAX = 80
export const BULK_QUESTIONS_MAX = 100
