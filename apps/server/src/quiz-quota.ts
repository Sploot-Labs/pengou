import { and, eq, isNull, sql } from 'drizzle-orm'
import { schema, type Db } from '@splootlabs/db'

export const QUIZ_LIMIT_CODE = 'email_unverified_quiz_limit'
export const WORKSPACE_QUIZ_LIMIT_CODE = 'workspace_quiz_limit'

const QUIZ_LIMIT_MESSAGE = "Confirmez votre adresse e-mail pour créer d'autres quiz."

type QuotaOpts = { mailEnabled: boolean; tenancyMode: 'single' | 'multi' }

/** La limite vise l'inscription ouverte : envoi d'e-mails actif, mode multi, adresse non confirmée. */
export function quizQuotaApplies(opts: QuotaOpts & { emailVerified: boolean }): boolean {
  return opts.mailEnabled && opts.tenancyMode === 'multi' && !opts.emailVerified
}

/** Renvoie la réponse de refus (403) si l'utilisateur ne peut pas posséder un quiz de plus, sinon `null`.
 * Comptage sur `systemDb` (hors RLS) : quiz non archivés de l'utilisateur, tous espaces confondus. */
export async function assertCanOwnAnotherQuiz(
  systemDb: Db,
  user: { id: string; emailVerified: boolean },
  opts: QuotaOpts,
): Promise<null | { status: 403; body: { error: string; code: typeof QUIZ_LIMIT_CODE } }> {
  if (!quizQuotaApplies({ ...opts, emailVerified: user.emailVerified })) return null
  const [row] = await systemDb
    .select({ n: sql<number>`count(*)::int` })
    .from(schema.quiz)
    .where(and(eq(schema.quiz.ownerId, user.id), isNull(schema.quiz.archivedAt)))
  if ((row?.n ?? 0) < 1) return null
  return { status: 403, body: { error: QUIZ_LIMIT_MESSAGE, code: QUIZ_LIMIT_CODE } }
}

/**
 * Refus (403) si l'espace a atteint `max` quiz, archivés compris, sinon `null` ; `max` nul : pas de
 * plafond. Comptage sur `systemDb` (hors RLS) : tous les quiz de l'espace, quel qu'en soit l'auteur.
 * Plafond souple : le comptage et l'insertion qui suit ne sont pas atomiques, des créations
 * simultanées peuvent le dépasser de quelques quiz. C'est accepté : il borne l'abus, pas un quota
 * facturé, et une transaction sérialisée sur chaque création coûterait plus qu'elle ne protège.
 */
export async function assertWorkspaceCanHoldAnotherQuiz(
  systemDb: Db,
  tenantId: string,
  max: number | null,
): Promise<null | { status: 403; body: { error: string; code: typeof WORKSPACE_QUIZ_LIMIT_CODE } }> {
  if (max === null) return null
  const [row] = await systemDb
    .select({ n: sql<number>`count(*)::int` })
    .from(schema.quiz)
    .where(eq(schema.quiz.tenantId, tenantId))
  if ((row?.n ?? 0) < max) return null
  return {
    status: 403,
    body: {
      error: `Cet espace a atteint le nombre maximal de quiz (${max}). Supprimez des quiz pour en créer d'autres.`,
      code: WORKSPACE_QUIZ_LIMIT_CODE,
    },
  }
}
