import { z } from 'zod'
import {
  composeFromLibrary,
  drawLibraryQuestions,
  duplicateLibraryQuiz,
  getLibraryQuiz,
  libraryMeta,
  listLibraryQuizzes,
  searchLibraryQuestions,
} from '../../operations/library.js'
import { ok } from '../../operations/types.js'
import type { ToolDef } from '../tooling.js'

// Les critères sont des chaînes libres : les valeurs inconnues reçoivent le message de l'API
// (« Difficulté inconnue. », « Public inconnu. »), comme sur la route REST.

const theme = z.string().optional().describe('Theme, as returned by get_library_filters (themes field).')
const language = z.string().optional().describe('Catalog language, as returned by get_library_filters.')
const difficulty = z
  .string()
  .optional()
  .describe('Difficulty, one of these French values: facile (easy), moyen (medium) or difficile (hard).')
const audience = z
  .string()
  .optional()
  .describe('Audience, one of these French values: enfants (children), adultes (adults) or tous (everyone).')
const search = z.string().optional().describe('Text to search for in the question prompts.')

type Criteria = { theme?: string; language?: string; difficulty?: string; audience?: string; search?: string }

/** Critères renseignés seulement : un champ absent ne doit pas devenir un critère vide. */
function criteria(input: Criteria): Record<string, unknown> {
  return Object.fromEntries(Object.entries(input).filter(([, value]) => value !== undefined))
}

const READ = { readOnlyHint: true, openWorldHint: false } as const
const WRITE = { readOnlyHint: false, destructiveHint: false, openWorldHint: false } as const

export const libraryTools: readonly ToolDef[] = [
  {
    name: 'get_library_filters',
    title: 'Get library filters',
    description:
      'Returns the filter values accepted by the question library tools: themes, languages, difficulties and audiences. Call it before filtering.',
    scopes: ['library:read'],
    annotations: READ,
    run: (ctx) => libraryMeta(ctx.deps),
  },
  {
    name: 'list_library_quizzes',
    title: 'List library quizzes',
    description:
      'Lists the ready-made quizzes of the library, optionally filtered by theme, language, difficulty or audience. Returns { quizzes }.',
    scopes: ['library:read'],
    input: z.object({ theme, language, difficulty, audience }),
    annotations: READ,
    run: async (ctx, input: Criteria) => {
      const result = await listLibraryQuizzes(ctx.deps, { filters: criteria(input) })
      return result.ok ? ok({ quizzes: result.value }) : result
    },
  },
  {
    name: 'get_library_quiz',
    title: 'Get a library quiz',
    description:
      'Returns { quiz, questions }: a library quiz and its questions in order, answers included. Fails with a not-found error if the ID is unknown.',
    scopes: ['library:read'],
    input: z.object({
      id: z.string().describe('Library quiz ID (returned by list_library_quizzes).'),
    }),
    annotations: READ,
    run: (ctx, input: { id: string }) => getLibraryQuiz(ctx.deps, input.id),
  },
  {
    name: 'search_library_questions',
    title: 'Search library questions',
    description:
      'Searches the library questions by filters and text, with pagination (offset, limit; at most 100 per page). Returns { items, total }. The returned IDs can be passed to create_quiz_from_library.',
    scopes: ['library:read'],
    input: z.object({
      theme,
      language,
      difficulty,
      audience,
      search,
      offset: z.number().optional().describe('Number of results to skip (0 by default).'),
      limit: z.number().optional().describe('Page size (50 by default, at most 100).'),
    }),
    annotations: READ,
    run: (ctx, input: Criteria & { offset?: number; limit?: number }) => {
      const { offset, limit, ...rest } = input
      return searchLibraryQuestions(ctx.deps, { filters: criteria(rest), offset, limit })
    },
  },
  {
    name: 'draw_library_questions',
    title: 'Draw random library questions',
    description:
      'Draws count random questions from the library (1 to 50), with optional filters, leaving out the IDs in excludeIds (at most 200). Returns { items }. Read-only: nothing is copied to your workspace.',
    scopes: ['library:read'],
    input: z.object({
      filters: z.object({ theme, language, difficulty, audience, search }).optional(),
      count: z.number().describe('Number of questions to draw, an integer from 1 to 50.'),
      excludeIds: z.array(z.string()).optional().describe('IDs of questions that must not be drawn.'),
    }),
    annotations: READ,
    run: (ctx, input: { filters?: Criteria; count: number; excludeIds?: string[] }) =>
      drawLibraryQuestions(ctx.deps, {
        filters: input.filters ? criteria(input.filters) : undefined,
        count: input.count,
        excludeIds: input.excludeIds,
      }),
  },
  {
    name: 'copy_library_quiz',
    title: 'Copy a library quiz',
    description:
      'Copies a library quiz, with its questions, to your workspace: you become its owner. Returns the new quiz. Counts toward the quiz limit of accounts whose email address is not confirmed.',
    scopes: ['library:read', 'quizzes:write'],
    input: z.object({ id: z.string().describe('Library quiz ID.') }),
    annotations: WRITE,
    run: (ctx, input: { id: string }) => duplicateLibraryQuiz(ctx.deps, ctx.actor, input.id),
  },
  {
    name: 'create_quiz_from_library',
    title: 'Create a quiz from library questions',
    description:
      'Creates a quiz named title in your workspace, made of the library questions whose IDs you give (1 to 100, no duplicates, in that order). Returns the new quiz.',
    scopes: ['library:read', 'quizzes:write'],
    input: z.object({
      title: z.string().describe('Title of the new quiz.'),
      questionIds: z.array(z.string()).describe('Library question IDs (from search_library_questions).'),
    }),
    annotations: WRITE,
    run: (ctx, input: { title: string; questionIds: string[] }) => composeFromLibrary(ctx.deps, ctx.actor, input),
  },
]
