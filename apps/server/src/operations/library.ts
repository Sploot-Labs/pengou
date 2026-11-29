import {
  importQuiz,
  withTenantTx,
  listLibraryThemes,
  listLibraryLanguages,
  searchLibraryQuestions as dbSearchLibraryQuestions,
  listLibraryQuizzes as dbListLibraryQuizzes,
  drawLibraryQuestions as dbDrawLibraryQuestions,
  getLibraryQuestions,
  getLibraryQuiz as dbGetLibraryQuiz,
  type LibraryFilters,
  type LibraryQuestion,
  type LibraryQuizSummary,
  type Quiz,
} from '@splootlabs/db'
import type { Audience, Difficulty } from '@splootlabs/library'
import { LIMITS, tooLong } from '../validation.js'
import { quotaRefusal } from './quizzes.js'
import { fail, ok, type Actor, type OpDeps, type OpResult } from './types.js'

const DIFFICULTIES: Difficulty[] = ['facile', 'moyen', 'difficile']
const AUDIENCES: Audience[] = ['enfants', 'adultes', 'tous']

const DEFAULT_LIMIT = 50
const MAX_LIMIT = 100
const MAX_DRAW = 50
const MAX_EXCLUDE_IDS = 200
const MAX_COMPOSE_IDS = 100
const MAX_FILTER_TEXT = 200

/** Entier sûr positif ou nul : au-delà, Postgres refuserait le décalage ou la limite. */
function isPagingInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
}

const QUIZ_NOT_FOUND = 'Quiz introuvable dans la bibliothèque.'

type FilterResult = { filters: LibraryFilters } | { error: string }

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0
}

/** Valide un objet de critères (query string ou corps) ; les valeurs d'enum inconnues sont refusées. */
export function parseFilters(raw: Record<string, unknown> | undefined, withSearch: boolean): FilterResult {
  const filters: LibraryFilters = {}
  const src = raw ?? {}
  for (const key of ['theme', 'language'] as const) {
    const value = src[key]
    if (value === undefined || value === '') continue
    if (typeof value !== 'string' || value.length > MAX_FILTER_TEXT) return { error: `Critère « ${key} » invalide.` }
    filters[key] = value
  }
  if (src.difficulty !== undefined && src.difficulty !== '') {
    if (!DIFFICULTIES.includes(src.difficulty as Difficulty)) return { error: 'Difficulté inconnue.' }
    filters.difficulty = src.difficulty as Difficulty
  }
  if (src.audience !== undefined && src.audience !== '') {
    if (!AUDIENCES.includes(src.audience as Audience)) return { error: 'Public inconnu.' }
    filters.audience = src.audience as Audience
  }
  if (withSearch && src.search !== undefined && src.search !== '') {
    if (typeof src.search !== 'string' || src.search.length > MAX_FILTER_TEXT) return { error: 'Recherche invalide.' }
    filters.search = src.search
  }
  return { filters }
}

/** Question du catalogue vers la forme attendue par `importQuiz` (copie dans le tenant). */
function toImported(q: LibraryQuestion) {
  return {
    type: q.type,
    prompt: q.prompt,
    payload: q.payload,
    timeLimit: q.timeLimit,
    readingTime: q.readingTime,
    source: q.source,
  }
}

// Lectures : tables du catalogue sans tenant ni RLS, donc `appDb` directement.
export async function libraryMeta(deps: OpDeps): Promise<
  OpResult<{
    themes: Awaited<ReturnType<typeof listLibraryThemes>>
    difficulties: Difficulty[]
    audiences: Audience[]
    languages: string[]
  }>
> {
  const [themes, languages] = await Promise.all([listLibraryThemes(deps.appDb), listLibraryLanguages(deps.appDb)])
  return ok({ themes, difficulties: DIFFICULTIES, audiences: AUDIENCES, languages })
}

export async function listLibraryQuizzes(
  deps: OpDeps,
  input: { filters?: Record<string, unknown> },
): Promise<OpResult<LibraryQuizSummary[]>> {
  const parsed = parseFilters(input.filters, false)
  if ('error' in parsed) return fail(400, parsed.error)
  return ok(await dbListLibraryQuizzes(deps.appDb, parsed.filters))
}

// Aperçu d'un quiz tout prêt : ses questions dans l'ordre, réponses comprises (le front choisit
// de les montrer ou non ; le catalogue est public pour tout utilisateur connecté).
export async function getLibraryQuiz(
  deps: OpDeps,
  id: string,
): Promise<OpResult<NonNullable<Awaited<ReturnType<typeof dbGetLibraryQuiz>>>>> {
  const found = await dbGetLibraryQuiz(deps.appDb, id)
  return found ? ok(found) : fail(404, QUIZ_NOT_FOUND)
}

export async function searchLibraryQuestions(
  deps: OpDeps,
  input: { filters?: Record<string, unknown>; offset?: number; limit?: number },
): Promise<OpResult<Awaited<ReturnType<typeof dbSearchLibraryQuestions>>>> {
  const parsed = parseFilters(input.filters, true)
  if ('error' in parsed) return fail(400, parsed.error)
  // Contrôlés ici pour que REST et MCP aient la même règle (et le même message).
  if (input.offset !== undefined && !isPagingInteger(input.offset)) return fail(400, 'Décalage invalide.')
  if (input.limit !== undefined && !isPagingInteger(input.limit)) return fail(400, 'Limite invalide.')
  const limit = input.limit
  return ok(
    await dbSearchLibraryQuestions(deps.appDb, parsed.filters, {
      offset: input.offset ?? 0,
      limit: Math.min(limit === undefined || limit < 1 ? DEFAULT_LIMIT : limit, MAX_LIMIT),
    }),
  )
}

export async function drawLibraryQuestions(
  deps: OpDeps,
  input: { filters?: unknown; count?: unknown; excludeIds?: unknown },
): Promise<OpResult<{ items: LibraryQuestion[] }>> {
  const rawFilters = input.filters
  if (
    rawFilters !== undefined &&
    (typeof rawFilters !== 'object' || rawFilters === null || Array.isArray(rawFilters))
  ) {
    return fail(400, 'Critères invalides.')
  }
  const parsed = parseFilters(rawFilters as Record<string, unknown> | undefined, true)
  if ('error' in parsed) return fail(400, parsed.error)
  const count = input.count
  if (typeof count !== 'number' || !Number.isInteger(count) || count < 1 || count > MAX_DRAW) {
    return fail(400, `Le nombre de questions doit être un entier de 1 à ${MAX_DRAW}.`)
  }
  const excludeIds = input.excludeIds ?? []
  if (!Array.isArray(excludeIds) || excludeIds.length > MAX_EXCLUDE_IDS || !excludeIds.every(isNonEmptyString)) {
    return fail(400, `Les questions à exclure doivent être au plus ${MAX_EXCLUDE_IDS} identifiants.`)
  }
  return ok({ items: await dbDrawLibraryQuestions(deps.appDb, parsed.filters, count, excludeIds as string[]) })
}

// Écritures : le catalogue est lu d'abord, puis la copie est écrite dans le tenant de l'utilisateur.
export async function duplicateLibraryQuiz(deps: OpDeps, actor: Actor, id: string): Promise<OpResult<Quiz>> {
  const refused = await quotaRefusal(deps, actor)
  if (refused) return refused

  const found = await dbGetLibraryQuiz(deps.appDb, id)
  if (!found) return fail(404, QUIZ_NOT_FOUND)

  // Résultat rendu APRÈS le COMMIT (hors du callback) : l'éditeur ouvre aussitôt la copie.
  const created = await withTenantTx(deps.appDb, actor.context, (scope) =>
    importQuiz(scope, {
      ownerId: actor.user.id,
      title: found.quiz.title,
      description: found.quiz.description,
      source: found.quiz.source,
      questions: found.questions.map(toImported),
    }),
  )
  return ok(created)
}

export async function composeFromLibrary(
  deps: OpDeps,
  actor: Actor,
  input: { title?: unknown; questionIds?: unknown },
): Promise<OpResult<Quiz>> {
  const refused = await quotaRefusal(deps, actor)
  if (refused) return refused

  if (!isNonEmptyString(input.title)) return fail(400, 'Le titre est requis.')
  if (tooLong(input.title, LIMITS.title)) {
    return fail(400, `Le titre est trop long (${LIMITS.title} caractères max).`)
  }
  const ids = input.questionIds
  if (!Array.isArray(ids) || ids.length === 0 || !ids.every(isNonEmptyString)) {
    return fail(400, 'Choisissez au moins une question.')
  }
  if (ids.length > MAX_COMPOSE_IDS) return fail(400, `Trop de questions (${MAX_COMPOSE_IDS} max).`)
  if (new Set(ids).size !== ids.length) return fail(400, 'Une même question ne peut pas être choisie deux fois.')

  const questions = await getLibraryQuestions(deps.appDb, ids as string[])
  if (!questions) return fail(404, 'Question introuvable dans la bibliothèque.')

  const title = input.title
  const created = await withTenantTx(deps.appDb, actor.context, (scope) =>
    importQuiz(scope, { ownerId: actor.user.id, title, source: null, questions: questions.map(toImported) }),
  )
  return ok(created)
}
