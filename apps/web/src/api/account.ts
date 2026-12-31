import type { Lang } from '@splootlabs/shared/i18n'
import { apiGet, apiPost, ApiError } from './client'

/** delete : espace supprimé ; empty : espace unique vidé ; transfer : rattaché à un propriétaire ; choose : successeur à désigner. */
export type SpaceOutcome = 'delete' | 'empty' | 'transfer' | 'choose'

export interface AccountSpace {
  tenantId: string
  name: string
  outcome: SpaceOutcome
  /** Tout l'espace pour `delete` et `empty`, le seul contenu de la personne pour `transfer` et `choose`. */
  quizCount: number
  sessionCount: number
  /** Autres membres, seulement pour `choose`. */
  candidates: { userId: string; name: string; email: string }[]
}

export type DeletionBlocker = 'live-session' | 'successor-required' | 'signup-closed' | 'plan-changed'

export interface ContentCount {
  quizzes: number
  sessions: number
}

export interface DeletionPlan {
  spaces: AccountSpace[]
  /** Parties en salon ou en cours qui bloquent la suppression. `reachable` : l'écran hôte est ouvert à la personne. */
  liveSessions: { id: string; quizTitle: string; reachable: boolean }[]
  /** Vrai seulement si les inscriptions fermées bloquent la suppression. */
  signupClosed: boolean
  /** Contenu laissé dans des espaces quittés : gardé s'il y reste un membre, supprimé sinon. */
  leftContent: { kept: ContentCount; deleted: ContentCount }
}

export type AccountDeletionPlan = DeletionPlan & {
  hasPassword: boolean
  /** Instance à espace unique : son nom est interne, l'écran dit « cet espace ». */
  singleSpace: boolean
}

export interface AccountDeletionInput {
  password: string
  /** Espaces que l'écran a annoncés comme supprimés ou vidés, tirés du récapitulatif affiché. */
  confirmedWipes: string[]
  /** Espace vers membre qui en devient propriétaire. */
  successors: Record<string, string>
}

/** Mot de passe faux (403). */
export const WRONG_PASSWORD = 'WRONG_PASSWORD'
/** Compte sans mot de passe (400). */
export const PASSWORD_NOT_SET = 'PASSWORD_NOT_SET'
/** Suppression refusée (409), voir `deletionBlockers`. */
export const ACCOUNT_DELETION_BLOCKED = 'ACCOUNT_DELETION_BLOCKED'

/** Adresse du ZIP des données du compte. Les CSV qu'il contient suivent la langue de l'interface. */
export function accountExportUrl(lang: Lang): string {
  return `/api/account/export?lang=${lang}`
}

/** Ce que la suppression du compte ferait maintenant. */
export function fetchDeletionPlan(): Promise<AccountDeletionPlan> {
  return apiGet<AccountDeletionPlan>('/api/account/deletion')
}

/** Suppression immédiate et définitive. Un refus est une `ApiError`, à lire avec `deletionBlockers`. */
export async function deleteAccount(input: AccountDeletionInput): Promise<void> {
  await apiPost('/api/account/delete', input)
}

/** Blocages d'une suppression refusée. Liste vide : le compte n'existe déjà plus. `null` : une autre erreur. */
export function deletionBlockers(err: unknown): DeletionBlocker[] | null {
  if (!(err instanceof ApiError) || err.code !== ACCOUNT_DELETION_BLOCKED) return null
  const blockers = (err.body as { blockers?: unknown } | undefined)?.blockers
  return Array.isArray(blockers) ? (blockers as DeletionBlocker[]) : null
}
