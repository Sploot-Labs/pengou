import {
  createQuestion,
  createQuiz as createQuizRow,
  listQuestions as listQuestionRows,
  getQuestion,
  updateQuestion as updateQuestionRow,
  deleteQuestion as deleteQuestionRow,
  reorderQuestions as reorderQuestionRows,
  hasPgErrorCode,
  PG_FOREIGN_KEY_VIOLATION,
  withTenantTx,
  type Question,
  type Quiz,
} from '@splootlabs/db'
import { validateQuestionPayload, questionTypes, type QuestionType } from '@splootlabs/quiz'
import { createQuiz, parseNewQuiz, quotaRefusal } from './quizzes.js'
import { LIMITS, tooLong, isUploadedMedia, isUuid } from '../validation.js'
import { BULK_QUESTIONS_MAX } from '@splootlabs/shared'
import { fail, ok, type Actor, type OpDeps, type OpResult } from './types.js'

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0
}

function isPositiveInt(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value > 0
}

function isNonNegativeInt(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0
}

function isQuestionType(value: unknown): value is QuestionType {
  return typeof value === 'string' && Object.hasOwn(questionTypes, value)
}

const MAX_PROMPT = LIMITS.prompt
const QUIZ_NOT_FOUND = 'Quiz introuvable.'
const QUESTION_NOT_FOUND = 'Question ou quiz introuvable.'
const REORDER_NOT_FOUND = 'Quiz introuvable ou orderedIds invalide.'

/** Code stable du refus de supprimer une question à laquelle des joueurs ont répondu. */
export const QUESTION_HAS_ANSWERS_CODE = 'question_has_answers'
export const QUESTION_HAS_ANSWERS_MESSAGE =
  'Cette question a déjà reçu des réponses en partie : les rapports en dépendent, elle ne peut plus être supprimée.'

export type QuestionField = 'type' | 'prompt' | 'timeLimit' | 'readingTime' | 'payload' | 'media' | 'mediaAlt'

export type NewQuestion = {
  type: QuestionType
  prompt: string
  timeLimit: number
  readingTime?: number
  payload: unknown
  media?: string
  mediaAlt?: string
}

type ParsedQuestion = { ok: true; value: NewQuestion } | { ok: false; field: QuestionField; error: string }

/** Valide une question entrante sans toucher la base. Partagé par l'ajout unitaire et les appels groupés. */
export function parseQuestionInput(raw: unknown, tenantId: string): ParsedQuestion {
  const body = (raw ?? undefined) as
    | {
        type?: unknown
        prompt?: unknown
        timeLimit?: unknown
        readingTime?: unknown
        payload?: unknown
        media?: unknown
        mediaAlt?: unknown
      }
    | undefined
  const refuse = (field: QuestionField, error: string): ParsedQuestion => ({ ok: false, field, error })

  if (!isQuestionType(body?.type)) return refuse('type', 'Le type de question est invalide.')
  if (!isNonEmptyString(body?.prompt)) return refuse('prompt', "L'énoncé (prompt) est requis.")
  if (tooLong(body.prompt, MAX_PROMPT)) {
    return refuse('prompt', `L'énoncé est trop long (${MAX_PROMPT} caractères max).`)
  }
  if (!isPositiveInt(body?.timeLimit)) return refuse('timeLimit', 'timeLimit doit être un entier positif.')
  // Optionnel à l'ajout (défaut 6 secondes, posé par `createQuestion` en base ; 0 = pas de phase de
  // lecture), mais si fourni, doit être un entier ≥ 0, comme `timeLimit`.
  if (body?.readingTime !== undefined && !isNonNegativeInt(body.readingTime)) {
    return refuse('readingTime', 'readingTime doit être un entier positif ou nul.')
  }

  let payload: unknown
  try {
    payload = validateQuestionPayload(body.type, body.payload)
  } catch {
    return refuse('payload', 'Le payload est invalide pour ce type de question.')
  }

  const media = isNonEmptyString(body?.media) ? body.media : undefined
  if (media !== undefined && !isUploadedMedia(media, tenantId)) {
    return refuse('media', 'media invalide (image envoyée attendue).')
  }

  if (body?.mediaAlt != null && typeof body.mediaAlt !== 'string') {
    return refuse('mediaAlt', 'mediaAlt doit être une chaîne ou null.')
  }
  if (tooLong(body?.mediaAlt, LIMITS.mediaAlt)) {
    return refuse('mediaAlt', `Le texte alternatif est trop long (${LIMITS.mediaAlt} caractères max).`)
  }
  const mediaAlt = isNonEmptyString(body?.mediaAlt) ? body.mediaAlt : undefined

  return {
    ok: true,
    value: {
      type: body.type,
      prompt: body.prompt,
      timeLimit: body.timeLimit,
      readingTime: isNonNegativeInt(body.readingTime) ? body.readingTime : undefined,
      payload,
      media,
      mediaAlt,
    },
  }
}

export async function addQuestion(
  deps: OpDeps,
  actor: Actor,
  quizId: string,
  input: unknown,
): Promise<OpResult<Question>> {
  if (!isUuid(quizId)) return fail(404, QUIZ_NOT_FOUND)
  const parsed = parseQuestionInput(input, actor.context.tenantId)
  if (!parsed.ok) return fail(400, parsed.error)

  // Résultat rendu APRÈS le COMMIT (hors du callback) : voir `createQuiz`.
  const question = await withTenantTx(deps.appDb, actor.context, (scope) => createQuestion(scope, quizId, parsed.value))
  return question ? ok(question) : fail(404, QUIZ_NOT_FOUND)
}

/**
 * Valide toutes les questions d'un appel groupé avant la moindre écriture : nombre, puis chaque
 * question dans l'ordre. La première fautive est désignée par sa position (à partir de 1) et, dans
 * `details`, par son index et son champ.
 */
function parseQuestionBatch(inputs: unknown, tenantId: string, minimum: number): OpResult<NewQuestion[]> {
  if (!Array.isArray(inputs)) return fail(400, 'questions doit être un tableau.')
  if (inputs.length > BULK_QUESTIONS_MAX) {
    return fail(400, `Trop de questions (${BULK_QUESTIONS_MAX} max par appel).`)
  }
  if (inputs.length < minimum) return fail(400, 'Ajoutez au moins une question.')
  const parsed: NewQuestion[] = []
  for (const [index, raw] of inputs.entries()) {
    const question = parseQuestionInput(raw, tenantId)
    if (!question.ok) {
      return fail(400, `Question ${index + 1} : ${question.error}`, { details: { index, field: question.field } })
    }
    parsed.push(question.value)
  }
  return ok(parsed)
}

/** Ajout groupé, tout ou rien : une seule transaction, après validation de chaque question. */
export async function addQuestions(
  deps: OpDeps,
  actor: Actor,
  quizId: string,
  inputs: unknown,
): Promise<OpResult<Question[]>> {
  if (!isUuid(quizId)) return fail(404, QUIZ_NOT_FOUND)
  const parsed = parseQuestionBatch(inputs, actor.context.tenantId, 1)
  if (!parsed.ok) return parsed

  // Le quiz est vérifié à la première insertion (`createQuestion` rend null s'il n'est pas visible),
  // donc avant toute écriture.
  const created = await withTenantTx(deps.appDb, actor.context, async (scope) => {
    const rows: Question[] = []
    for (const question of parsed.value) {
      const row = await createQuestion(scope, quizId, question)
      if (!row) return null
      rows.push(row)
    }
    return rows
  })
  return created ? ok(created) : fail(404, QUIZ_NOT_FOUND)
}

/**
 * Quiz et questions créés ensemble, tout ou rien. Ordre des contrôles : quota, titre et description,
 * nombre de questions, chaque question, puis une seule transaction. Sans `questions`, équivaut à
 * `createQuiz`.
 */
export async function createQuizWithQuestions(
  deps: OpDeps,
  actor: Actor,
  input: { title?: unknown; description?: unknown; questions?: unknown },
): Promise<OpResult<{ quiz: Quiz; questions: Question[] }>> {
  if (input.questions === undefined) {
    const quiz = await createQuiz(deps, actor, input)
    return quiz.ok ? ok({ quiz: quiz.value, questions: [] }) : quiz
  }
  const refused = await quotaRefusal(deps, actor)
  if (refused) return refused
  const header = parseNewQuiz(input)
  if (!header.ok) return header
  const parsed = parseQuestionBatch(input.questions, actor.context.tenantId, 0)
  if (!parsed.ok) return parsed

  const created = await withTenantTx(deps.appDb, actor.context, async (scope) => {
    const quiz = await createQuizRow(scope, { ownerId: actor.user.id, ...header.value })
    const questions: Question[] = []
    for (const question of parsed.value) {
      const row = await createQuestion(scope, quiz.id, question)
      if (!row) throw new Error('Quiz créé introuvable dans sa propre transaction')
      questions.push(row)
    }
    return { quiz, questions }
  })
  return ok(created)
}

export async function listQuestions(deps: OpDeps, actor: Actor, quizId: string): Promise<OpResult<Question[]>> {
  if (!isUuid(quizId)) return fail(404, QUIZ_NOT_FOUND)
  const questions = await withTenantTx(deps.appDb, actor.context, (scope) => listQuestionRows(scope, quizId))
  return questions ? ok(questions) : fail(404, QUIZ_NOT_FOUND)
}

/**
 * Revalidation du payload à la modification : le type d'une question est IMMUABLE via cette
 * opération (aucun champ `type` dans la mise à jour). Si `payload` est fourni, on va chercher le
 * type RÉELLEMENT STOCKÉ via `getQuestion` et on valide contre celui-ci : tout `type` envoyé par
 * le client est ignoré pour la validation (il ne peut jamais faire dévier le schéma utilisé).
 * Sans cela, un client pourrait déclarer un type différent du type stocké et faire persister un
 * payload mal formé pour le moteur de scoring.
 */
export async function updateQuestion(
  deps: OpDeps,
  actor: Actor,
  quizId: string,
  questionId: string,
  input: unknown,
): Promise<OpResult<Question>> {
  if (!isUuid(quizId) || !isUuid(questionId)) return fail(404, QUESTION_NOT_FOUND)
  const body = (input ?? undefined) as
    | {
        prompt?: unknown
        timeLimit?: unknown
        readingTime?: unknown
        payload?: unknown
        media?: unknown
        mediaAlt?: unknown
      }
    | undefined

  const patch: Partial<{
    prompt: string
    timeLimit: number
    readingTime: number
    payload: unknown
    media: string | null
    mediaAlt: string | null
  }> = {}

  if (body?.prompt !== undefined) {
    if (!isNonEmptyString(body.prompt)) return fail(400, "L'énoncé (prompt) ne peut pas être vide.")
    if (tooLong(body.prompt, MAX_PROMPT)) return fail(400, `L'énoncé est trop long (${MAX_PROMPT} caractères max).`)
    patch.prompt = body.prompt
  }
  if (body?.timeLimit !== undefined) {
    if (!isPositiveInt(body.timeLimit)) return fail(400, 'timeLimit doit être un entier positif.')
    patch.timeLimit = body.timeLimit
  }
  if (body?.readingTime !== undefined) {
    if (!isNonNegativeInt(body.readingTime)) return fail(400, 'readingTime doit être un entier positif ou nul.')
    patch.readingTime = body.readingTime
  }
  if (body?.media !== undefined) {
    if (body.media !== null && typeof body.media !== 'string') return fail(400, 'media doit être une chaîne ou null.')
    if (typeof body.media === 'string' && !isUploadedMedia(body.media, actor.context.tenantId)) {
      return fail(400, 'media invalide (image envoyée attendue).')
    }
    patch.media = body.media
    // Retirer l'image retire aussi son texte alternatif, sauf si le corps en fournit un.
    if (body.media === null && body.mediaAlt === undefined) patch.mediaAlt = null
  }
  if (body?.mediaAlt !== undefined) {
    if (body.mediaAlt !== null && typeof body.mediaAlt !== 'string') {
      return fail(400, 'mediaAlt doit être une chaîne ou null.')
    }
    if (tooLong(body.mediaAlt, LIMITS.mediaAlt)) {
      return fail(400, `Le texte alternatif est trop long (${LIMITS.mediaAlt} caractères max).`)
    }
    // Chaîne vide ou blanche : pas de texte alternatif (comme à l'ajout).
    patch.mediaAlt = isNonEmptyString(body.mediaAlt) ? body.mediaAlt : null
  }

  return withTenantTx(deps.appDb, actor.context, async (scope): Promise<OpResult<Question>> => {
    if (body?.payload !== undefined) {
      const existing = await getQuestion(scope, quizId, questionId)
      if (!existing) return fail(404, QUESTION_NOT_FOUND)
      try {
        patch.payload = validateQuestionPayload(existing.type as QuestionType, body.payload)
      } catch {
        return fail(400, 'Le payload est invalide pour ce type de question.')
      }
    }
    const question = await updateQuestionRow(scope, quizId, questionId, patch)
    return question ? ok(question) : fail(404, QUESTION_NOT_FOUND)
  })
}

export async function deleteQuestion(
  deps: OpDeps,
  actor: Actor,
  quizId: string,
  questionId: string,
): Promise<OpResult<null>> {
  if (!isUuid(quizId) || !isUuid(questionId)) return fail(404, QUESTION_NOT_FOUND)
  let deleted: boolean
  try {
    deleted = await withTenantTx(deps.appDb, actor.context, (scope) => deleteQuestionRow(scope, quizId, questionId))
  } catch (error) {
    // Les réponses des joueurs (`answer_record.question_id`) gardent la question, sans suppression en
    // cascade : les rapports en dépendent. La violation interrompt la transaction, d'où la capture
    // autour d'elle.
    if (hasPgErrorCode(error, PG_FOREIGN_KEY_VIOLATION)) {
      return fail(409, QUESTION_HAS_ANSWERS_MESSAGE, { code: QUESTION_HAS_ANSWERS_CODE })
    }
    throw error
  }
  return deleted ? ok(null) : fail(404, QUESTION_NOT_FOUND)
}

export async function reorderQuestions(
  deps: OpDeps,
  actor: Actor,
  quizId: string,
  input: { orderedIds?: unknown },
): Promise<OpResult<{ ok: true }>> {
  if (!isUuid(quizId)) return fail(404, REORDER_NOT_FOUND)
  const orderedIds = input?.orderedIds
  if (!Array.isArray(orderedIds) || !orderedIds.every((id) => typeof id === 'string')) {
    return fail(400, 'orderedIds doit être un tableau de chaînes.')
  }
  const done = await withTenantTx(deps.appDb, actor.context, (scope) =>
    reorderQuestionRows(scope, quizId, orderedIds as string[]),
  )
  return done ? ok({ ok: true }) : fail(404, REORDER_NOT_FOUND)
}
