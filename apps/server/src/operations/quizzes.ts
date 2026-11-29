import {
  createQuiz as createQuizRow,
  listQuizzes as listQuizRows,
  getQuiz as getQuizRow,
  updateQuiz as updateQuizRow,
  archiveQuiz as archiveQuizRow,
  restoreQuiz as restoreQuizRow,
  deleteQuiz as deleteQuizRow,
  hasPgErrorCode,
  PG_FOREIGN_KEY_VIOLATION,
  withTenantTx,
  type Quiz,
  type QuizListItem,
} from '@splootlabs/db'
import { assertCanOwnAnotherQuiz, assertWorkspaceCanHoldAnotherQuiz } from '../quiz-quota.js'
import { LIMITS, tooLong, isSafeMedia, isUuid } from '../validation.js'
import { fail, ok, type Actor, type OpDeps, type OpResult } from './types.js'

/** `title` non vide requis à la création ; à la modification, s'il est fourni, il doit rester non vide. */
function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0
}

// Bornes de longueur (P2) : évite le stockage/rediffusion de chaînes démesurées.
const MAX_TITLE = LIMITS.title
const MAX_DESCRIPTION = LIMITS.description

const NOT_FOUND = 'Quiz introuvable.'

/** Limite d'un quiz actif sans adresse confirmée, partagée par la création et la restauration. */
async function unverifiedQuotaRefusal(deps: OpDeps, actor: Actor): Promise<OpResult<never> | null> {
  const refused = await assertCanOwnAnotherQuiz(deps.systemDb, actor.user, {
    mailEnabled: deps.mailEnabled,
    tenancyMode: deps.config.tenancyMode,
  })
  return refused ? fail(refused.status, refused.body.error, { code: refused.body.code }) : null
}

/**
 * Contrôles de toute création de quiz (création simple ou groupée, copie et composition depuis la
 * bibliothèque, quiz d'exemple, et les outils MCP qui les appellent) : limite sans adresse confirmée,
 * puis plafond de l'espace. La restauration n'applique que la première, elle ne change pas le nombre
 * de quiz de l'espace.
 */
export async function quotaRefusal(deps: OpDeps, actor: Actor): Promise<OpResult<never> | null> {
  const unverified = await unverifiedQuotaRefusal(deps, actor)
  if (unverified) return unverified
  const refused = await assertWorkspaceCanHoldAnotherQuiz(
    deps.systemDb,
    actor.context.tenantId,
    deps.config.quizMaxPerWorkspace,
  )
  return refused ? fail(refused.status, refused.body.error, { code: refused.body.code }) : null
}

/** Titre et description d'un nouveau quiz, validés sans toucher la base. Partagé avec la création groupée. */
export function parseNewQuiz(input: {
  title?: unknown
  description?: unknown
}): OpResult<{ title: string; description: string | undefined }> {
  if (!isNonEmptyString(input.title)) return fail(400, 'Le titre est requis.')
  if (tooLong(input.title, MAX_TITLE)) return fail(400, `Le titre est trop long (${MAX_TITLE} caractères max).`)
  if (tooLong(input.description, MAX_DESCRIPTION)) {
    return fail(400, `La description est trop longue (${MAX_DESCRIPTION} caractères max).`)
  }
  return ok({ title: input.title, description: isNonEmptyString(input.description) ? input.description : undefined })
}

export async function createQuiz(
  deps: OpDeps,
  actor: Actor,
  input: { title?: unknown; description?: unknown },
): Promise<OpResult<Quiz>> {
  const refused = await quotaRefusal(deps, actor)
  if (refused) return refused

  const parsed = parseNewQuiz(input)
  if (!parsed.ok) return parsed
  const { title, description } = parsed.value

  // Le résultat n'est rendu qu'après le COMMIT (hors du callback) : sinon le client peut enchaîner
  // une requête qui ne voit pas encore le quiz.
  const quiz = await withTenantTx(deps.appDb, actor.context, (scope) =>
    createQuizRow(scope, { ownerId: actor.user.id, title, description }),
  )
  return ok(quiz)
}

export async function listQuizzes(
  deps: OpDeps,
  actor: Actor,
  input: { archived?: boolean },
): Promise<OpResult<QuizListItem[]>> {
  const quizzes = await withTenantTx(deps.appDb, actor.context, (scope) =>
    listQuizRows(scope, { archived: input.archived }),
  )
  return ok(quizzes)
}

export async function getQuiz(deps: OpDeps, actor: Actor, quizId: string): Promise<OpResult<Quiz>> {
  if (!isUuid(quizId)) return fail(404, NOT_FOUND)
  const quiz = await withTenantTx(deps.appDb, actor.context, (scope) => getQuizRow(scope, quizId))
  return quiz ? ok(quiz) : fail(404, NOT_FOUND)
}

export async function updateQuiz(
  deps: OpDeps,
  actor: Actor,
  quizId: string,
  input: { title?: unknown; description?: unknown; cover?: unknown },
): Promise<OpResult<Quiz>> {
  if (!isUuid(quizId)) return fail(404, NOT_FOUND)
  const patch: Partial<{ title: string; description: string | null; cover: string | null }> = {}
  if (input.title !== undefined) {
    if (!isNonEmptyString(input.title)) return fail(400, 'Le titre ne peut pas être vide.')
    if (tooLong(input.title, MAX_TITLE)) return fail(400, `Le titre est trop long (${MAX_TITLE} caractères max).`)
    patch.title = input.title
  }
  if (input.description !== undefined) {
    if (input.description !== null && typeof input.description !== 'string') {
      return fail(400, 'La description doit être une chaîne ou null.')
    }
    if (tooLong(input.description, MAX_DESCRIPTION)) {
      return fail(400, `La description est trop longue (${MAX_DESCRIPTION} caractères max).`)
    }
    patch.description = input.description
  }
  if (input.cover !== undefined) {
    if (input.cover !== null && typeof input.cover !== 'string') {
      return fail(400, 'La couverture doit être une chaîne ou null.')
    }
    // Même durcissement que `media` (P2) : la couverture est une URL d'image, bornée, avec les
    // schémas dangereux refusés (anti-XSS latent, abus de stockage).
    if (typeof input.cover === 'string' && !isSafeMedia(input.cover, LIMITS.cover)) {
      return fail(400, 'Couverture invalide (URL http(s) ou référence relative attendue).')
    }
    patch.cover = input.cover
  }

  const quiz = await withTenantTx(deps.appDb, actor.context, (scope) => updateQuizRow(scope, quizId, patch))
  return quiz ? ok(quiz) : fail(404, NOT_FOUND)
}

/** Archivage : mêmes droits que la modification. Un quiz hors de portée répond 404. */
export async function archiveQuiz(deps: OpDeps, actor: Actor, quizId: string): Promise<OpResult<Quiz>> {
  if (!isUuid(quizId)) return fail(404, NOT_FOUND)
  const quiz = await withTenantTx(deps.appDb, actor.context, (scope) => archiveQuizRow(scope, quizId))
  return quiz ? ok(quiz) : fail(404, NOT_FOUND)
}

export async function restoreQuiz(deps: OpDeps, actor: Actor, quizId: string): Promise<OpResult<Quiz>> {
  if (!isUuid(quizId)) return fail(404, NOT_FOUND)
  // Désarchiver crée un quiz actif de plus : même limite que la création pour une adresse non
  // confirmée. Le plafond de l'espace compte déjà les quiz archivés.
  const refused = await unverifiedQuotaRefusal(deps, actor)
  if (refused) return refused
  const quiz = await withTenantTx(deps.appDb, actor.context, (scope) => restoreQuizRow(scope, quizId))
  return quiz ? ok(quiz) : fail(404, NOT_FOUND)
}

/** Code stable du refus de supprimer un quiz que des parties référencent. */
export const QUIZ_HAS_SESSIONS_CODE = 'quiz_has_sessions'
export const QUIZ_HAS_SESSIONS_MESSAGE =
  'Ce quiz a déjà été joué : ses rapports de partie en dépendent. Archivez-le plutôt que de le supprimer.'

export async function deleteQuiz(deps: OpDeps, actor: Actor, quizId: string): Promise<OpResult<{ ok: true }>> {
  if (!isUuid(quizId)) return fail(404, NOT_FOUND)
  let deleted: boolean
  try {
    deleted = await withTenantTx(deps.appDb, actor.context, (scope) => deleteQuizRow(scope, quizId))
  } catch (error) {
    // Les parties jouées (`game_session.quiz_id`) gardent le quiz, sans suppression en cascade : les
    // rapports en dépendent. La violation interrompt la transaction, d'où la capture autour d'elle.
    if (hasPgErrorCode(error, PG_FOREIGN_KEY_VIOLATION)) {
      return fail(409, QUIZ_HAS_SESSIONS_MESSAGE, { code: QUIZ_HAS_SESSIONS_CODE })
    }
    throw error
  }
  return deleted ? ok({ ok: true }) : fail(404, NOT_FOUND)
}
