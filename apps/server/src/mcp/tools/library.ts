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

const theme = z.string().optional().describe('Thème, tel que rendu par get_library_filters (champ themes).')
const language = z.string().optional().describe('Langue du catalogue, telle que rendue par get_library_filters.')
const difficulty = z.string().optional().describe('Difficulté : facile, moyen ou difficile.')
const audience = z.string().optional().describe('Public : enfants, adultes ou tous.')
const search = z.string().optional().describe('Texte à chercher dans les énoncés.')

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
    title: 'Critères de la bibliothèque',
    description:
      'Rend les critères acceptés par les outils de la bibliothèque de questions : themes, languages, difficulties et audiences. Appelez-le avant de filtrer.',
    scopes: ['library:read'],
    annotations: READ,
    run: (ctx) => libraryMeta(ctx.deps),
  },
  {
    name: 'list_library_quizzes',
    title: 'Lister les quiz de la bibliothèque',
    description:
      'Liste les quiz tout prêts de la bibliothèque, éventuellement filtrés par thème, langue, difficulté ou public. Rend { quizzes }.',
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
    title: 'Lire un quiz de la bibliothèque',
    description:
      "Rend { quiz, questions } : un quiz de la bibliothèque et ses questions dans l'ordre, réponses comprises. Répond « Quiz introuvable dans la bibliothèque. » si l'identifiant est inconnu.",
    scopes: ['library:read'],
    input: z.object({
      id: z.string().describe('Identifiant du quiz de la bibliothèque (rendu par list_library_quizzes).'),
    }),
    annotations: READ,
    run: (ctx, input: { id: string }) => getLibraryQuiz(ctx.deps, input.id),
  },
  {
    name: 'search_library_questions',
    title: 'Chercher des questions de la bibliothèque',
    description:
      'Cherche des questions de la bibliothèque par critères et texte, avec pagination (offset, limit ; 100 au plus par page). Rend { items, total }. Les identifiants rendus servent à create_quiz_from_library.',
    scopes: ['library:read'],
    input: z.object({
      theme,
      language,
      difficulty,
      audience,
      search,
      offset: z.number().optional().describe('Nombre de résultats à passer (0 par défaut).'),
      limit: z.number().optional().describe('Taille de la page (50 par défaut, 100 au plus).'),
    }),
    annotations: READ,
    run: (ctx, input: Criteria & { offset?: number; limit?: number }) => {
      const { offset, limit, ...rest } = input
      return searchLibraryQuestions(ctx.deps, { filters: criteria(rest), offset, limit })
    },
  },
  {
    name: 'draw_library_questions',
    title: 'Tirer des questions au hasard',
    description:
      "Tire au hasard count questions de la bibliothèque (de 1 à 50), selon des critères facultatifs, en écartant les identifiants de excludeIds (200 au plus). Rend { items }. Lecture seule : rien n'est copié dans votre espace.",
    scopes: ['library:read'],
    input: z.object({
      filters: z.object({ theme, language, difficulty, audience, search }).optional(),
      count: z.number().describe('Nombre de questions à tirer, entier de 1 à 50.'),
      excludeIds: z.array(z.string()).optional().describe('Identifiants de questions à ne pas retirer.'),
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
    title: 'Copier un quiz de la bibliothèque',
    description:
      'Copie un quiz de la bibliothèque, avec ses questions, dans votre espace : vous en devenez propriétaire. Rend le nouveau quiz. Compte pour la limite des adresses non confirmées.',
    scopes: ['library:read', 'quizzes:write'],
    input: z.object({ id: z.string().describe('Identifiant du quiz de la bibliothèque.') }),
    annotations: WRITE,
    run: (ctx, input: { id: string }) => duplicateLibraryQuiz(ctx.deps, ctx.actor, input.id),
  },
  {
    name: 'create_quiz_from_library',
    title: 'Composer un quiz depuis la bibliothèque',
    description:
      'Crée dans votre espace un quiz intitulé title, composé des questions de la bibliothèque dont vous donnez les identifiants (1 à 100, sans doublon, dans cet ordre). Rend le nouveau quiz.',
    scopes: ['library:read', 'quizzes:write'],
    input: z.object({
      title: z.string().describe('Titre du nouveau quiz.'),
      questionIds: z
        .array(z.string())
        .describe('Identifiants de questions de la bibliothèque (search_library_questions).'),
    }),
    annotations: WRITE,
    run: (ctx, input: { title: string; questionIds: string[] }) => composeFromLibrary(ctx.deps, ctx.actor, input),
  },
]
