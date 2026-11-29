import { z } from 'zod'
import { questionPayloadSchemas, questionTypes, type QuestionType } from '@splootlabs/quiz'
import { BULK_QUESTIONS_MAX } from '@splootlabs/shared'
import { archiveQuiz, deleteQuiz, getQuiz, listQuizzes, restoreQuiz, updateQuiz } from '../../operations/quizzes.js'
import {
  addQuestions,
  createQuizWithQuestions,
  deleteQuestion,
  listQuestions,
  reorderQuestions,
  updateQuestion,
} from '../../operations/questions.js'
import { ok } from '../../operations/types.js'
import type { ToolDef } from '../tooling.js'

// Le schéma décrit la structure (types, champs requis, forme du payload par type, 100 questions au
// plus). Les longueurs et les règles métier restent dans les opérations : l'appelant y retrouve les
// messages de l'API.

const quizId = z.string().describe('Identifiant du quiz (champ id rendu par list_quizzes ou get_quiz).')
const questionId = z.string().describe('Identifiant de la question (champ id rendu par get_quiz ou add_questions).')

const prompt = z.string().describe('Énoncé de la question, tel que les joueurs le liront.')
const timeLimit = z.number().describe('Temps de réponse en secondes, entier positif.')
const readingTime = z
  .number()
  .describe("Temps de lecture en secondes avant l'ouverture des réponses, entier positif ou nul (6 par défaut).")
const media = z
  .string()
  .describe(
    "Chemin d'une image déjà envoyée dans l'espace Pengou. Seules les images de l'espace sont acceptées : une adresse externe est refusée.",
  )
const mediaAlt = z.string().describe("Texte alternatif de l'image, pour les lecteurs d'écran.")

const types = Object.keys(questionTypes) as QuestionType[]

/** Une question à créer : union discriminée sur `type`, avec le schéma de payload du type. */
const newQuestion = z.discriminatedUnion(
  'type',
  types.map((type) =>
    z.object({
      type: z.literal(type),
      prompt,
      timeLimit,
      readingTime: readingTime.optional(),
      payload: questionPayloadSchemas[type].describe(
        `Contenu propre au type ${type} ; get_context donne le schéma et un exemple.`,
      ),
      media: media.optional(),
      mediaAlt: mediaAlt.optional(),
    }),
  ) as unknown as [z.ZodObject, ...z.ZodObject[]],
)

const questions = z
  .array(newQuestion)
  .max(BULK_QUESTIONS_MAX)
  .describe(`Questions dans l'ordre voulu, ${BULK_QUESTIONS_MAX} au plus par appel.`)

const READ = { readOnlyHint: true, openWorldHint: false } as const
const WRITE = { readOnlyHint: false, destructiveHint: false, openWorldHint: false } as const
const IDEMPOTENT = { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false } as const
const DESTRUCTIVE = { readOnlyHint: false, destructiveHint: true, openWorldHint: false } as const

export const quizTools: readonly ToolDef[] = [
  {
    name: 'list_quizzes',
    title: 'Lister les quiz',
    description:
      "Liste les quiz de l'espace visibles pour vous, avec leur nombre de questions. Rend { quizzes }. Par défaut seuls les quiz actifs sont listés ; archived: true liste les quiz archivés.",
    scopes: ['quizzes:read'],
    input: z.object({ archived: z.boolean().optional().describe('Vrai pour lister les quiz archivés.') }),
    annotations: READ,
    run: async (ctx, input: { archived?: boolean }) => {
      const result = await listQuizzes(ctx.deps, ctx.actor, { archived: input.archived })
      return result.ok ? ok({ quizzes: result.value }) : result
    },
  },
  {
    name: 'get_quiz',
    title: 'Lire un quiz',
    description:
      "Rend { quiz, questions } : le quiz et ses questions dans l'ordre, avec le payload de chacune. Répond « Quiz introuvable. » si le quiz n'existe pas ou ne vous est pas accessible.",
    scopes: ['quizzes:read'],
    input: z.object({ quizId }),
    annotations: READ,
    run: async (ctx, input: { quizId: string }) => {
      const quiz = await getQuiz(ctx.deps, ctx.actor, input.quizId)
      if (!quiz.ok) return quiz
      const list = await listQuestions(ctx.deps, ctx.actor, input.quizId)
      if (!list.ok) return list
      return ok({ quiz: quiz.value, questions: list.value })
    },
  },
  {
    name: 'create_quiz',
    title: 'Créer un quiz',
    description:
      "Crée un quiz et, si questions est fourni, toutes ses questions en un seul appel, tout ou rien : si une question est invalide, rien n'est créé et le message désigne la question fautive (position à partir de 1). Rend { quiz, questions }. Appelez d'abord get_context pour connaître le payload attendu pour chaque type de question. Une adresse e-mail non confirmée est limitée à un quiz dans certains espaces.",
    scopes: ['quizzes:write'],
    input: z.object({
      title: z.string().describe('Titre du quiz.'),
      description: z.string().optional().describe('Description du quiz.'),
      questions: questions.optional(),
    }),
    annotations: WRITE,
    run: (ctx, input: { title: string; description?: string; questions?: unknown }) =>
      createQuizWithQuestions(ctx.deps, ctx.actor, input),
  },
  {
    name: 'update_quiz',
    title: 'Modifier un quiz',
    description:
      "Modifie le titre et/ou la description d'un quiz. Les champs omis restent inchangés. Rend le quiz mis à jour.",
    scopes: ['quizzes:write'],
    input: z.object({
      quizId,
      title: z.string().optional().describe('Nouveau titre.'),
      description: z.string().nullable().optional().describe('Nouvelle description ; null pour la retirer.'),
    }),
    annotations: IDEMPOTENT,
    run: (ctx, input: { quizId: string; title?: string; description?: string | null }) =>
      updateQuiz(ctx.deps, ctx.actor, input.quizId, { title: input.title, description: input.description }),
  },
  {
    name: 'archive_quiz',
    title: 'Archiver un quiz',
    description:
      'Archive un quiz : il quitte la liste par défaut mais reste récupérable avec restore_quiz. Rend le quiz.',
    scopes: ['quizzes:write'],
    input: z.object({ quizId }),
    annotations: IDEMPOTENT,
    run: (ctx, input: { quizId: string }) => archiveQuiz(ctx.deps, ctx.actor, input.quizId),
  },
  {
    name: 'restore_quiz',
    title: 'Restaurer un quiz',
    description:
      'Sort un quiz des archives. Compte comme un quiz actif de plus pour la limite des adresses non confirmées. Rend le quiz.',
    scopes: ['quizzes:write'],
    input: z.object({ quizId }),
    annotations: IDEMPOTENT,
    run: (ctx, input: { quizId: string }) => restoreQuiz(ctx.deps, ctx.actor, input.quizId),
  },
  {
    name: 'delete_quiz',
    title: 'Supprimer un quiz',
    description:
      'Supprime définitivement un quiz et ses questions. Cette action est irréversible : pour le mettre de côté, utilisez archive_quiz.',
    scopes: ['quizzes:write'],
    input: z.object({ quizId }),
    annotations: DESTRUCTIVE,
    run: (ctx, input: { quizId: string }) => deleteQuiz(ctx.deps, ctx.actor, input.quizId),
  },
  {
    name: 'add_questions',
    title: 'Ajouter des questions',
    description: `Ajoute à la fin d'un quiz jusqu'à ${BULK_QUESTIONS_MAX} questions en un seul appel, tout ou rien : si l'une est invalide, aucune n'est ajoutée et le message désigne la question fautive (position à partir de 1). Rend { questions }, les questions créées. Appelez d'abord get_context pour connaître le payload de chaque type.`,
    scopes: ['quizzes:write'],
    input: z.object({ quizId, questions: questions.min(1) }),
    annotations: WRITE,
    run: async (ctx, input: { quizId: string; questions: unknown[] }) => {
      const result = await addQuestions(ctx.deps, ctx.actor, input.quizId, input.questions)
      return result.ok ? ok({ questions: result.value }) : result
    },
  },
  {
    name: 'update_question',
    title: 'Modifier une question',
    description:
      "Modifie une question. Les champs omis restent inchangés. Le type d'une question ne change pas : pour en changer, supprimez-la et ajoutez-en une nouvelle. Le payload est validé selon le type de la question (voir get_context). media n'accepte que le chemin d'une image déjà envoyée dans l'espace, ou null pour retirer l'image. Rend la question mise à jour.",
    scopes: ['quizzes:write'],
    input: z.object({
      quizId,
      questionId,
      prompt: prompt.optional(),
      timeLimit: timeLimit.optional(),
      readingTime: readingTime.optional(),
      payload: z.unknown().optional().describe('Nouveau payload complet, au format du type de la question.'),
      media: media.nullable().optional(),
      mediaAlt: mediaAlt.nullable().optional(),
    }),
    annotations: IDEMPOTENT,
    run: (ctx, input: { quizId: string; questionId: string } & Record<string, unknown>) => {
      const { quizId: quiz, questionId: question, ...patch } = input
      return updateQuestion(ctx.deps, ctx.actor, quiz, question, patch)
    },
  },
  {
    name: 'delete_question',
    title: 'Supprimer une question',
    description: "Supprime définitivement une question d'un quiz. Cette action est irréversible.",
    scopes: ['quizzes:write'],
    input: z.object({ quizId, questionId }),
    annotations: DESTRUCTIVE,
    run: (ctx, input: { quizId: string; questionId: string }) =>
      deleteQuestion(ctx.deps, ctx.actor, input.quizId, input.questionId),
  },
  {
    name: 'reorder_questions',
    title: 'Réordonner les questions',
    description:
      "Fixe l'ordre des questions d'un quiz. orderedIds liste les identifiants des questions du quiz dans le nouvel ordre (voir get_quiz).",
    scopes: ['quizzes:write'],
    input: z.object({
      quizId,
      orderedIds: z.array(z.string()).describe('Identifiants des questions, dans le nouvel ordre.'),
    }),
    annotations: IDEMPOTENT,
    run: (ctx, input: { quizId: string; orderedIds: string[] }) =>
      reorderQuestions(ctx.deps, ctx.actor, input.quizId, { orderedIds: input.orderedIds }),
  },
]
