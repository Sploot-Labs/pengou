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

const quizId = z.string().describe('Quiz ID (id field returned by list_quizzes or get_quiz).')
const questionId = z.string().describe('Question ID (id field returned by get_quiz or add_questions).')

const prompt = z.string().describe('Question prompt, as players will read it.')
const timeLimit = z.number().describe('Answer time in seconds, a positive integer.')
const readingTime = z
  .number()
  .describe('Reading time in seconds before answers open, a non-negative integer (6 by default).')
const media = z
  .string()
  .describe(
    'Path of an image already uploaded to the Pengou workspace. Only workspace images are accepted: an external URL is rejected.',
  )
const mediaAlt = z.string().describe('Alternative text of the image, for screen readers.')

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
        `Content specific to the ${type} type; get_context gives the schema and an example.`,
      ),
      media: media.optional(),
      mediaAlt: mediaAlt.optional(),
    }),
  ) as unknown as [z.ZodObject, ...z.ZodObject[]],
)

const questions = z
  .array(newQuestion)
  .max(BULK_QUESTIONS_MAX)
  .describe(`Questions in the desired order, at most ${BULK_QUESTIONS_MAX} per call.`)

const READ = { readOnlyHint: true, openWorldHint: false } as const
const WRITE = { readOnlyHint: false, destructiveHint: false, openWorldHint: false } as const
const IDEMPOTENT = { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false } as const
const DESTRUCTIVE = { readOnlyHint: false, destructiveHint: true, openWorldHint: false } as const

export const quizTools: readonly ToolDef[] = [
  {
    name: 'list_quizzes',
    title: 'List quizzes',
    description:
      'Lists the workspace quizzes you can see, with their number of questions. Returns { quizzes }. Only active quizzes are listed by default; archived: true lists the archived ones.',
    scopes: ['quizzes:read'],
    input: z.object({ archived: z.boolean().optional().describe('True to list the archived quizzes.') }),
    annotations: READ,
    run: async (ctx, input: { archived?: boolean }) => {
      const result = await listQuizzes(ctx.deps, ctx.actor, { archived: input.archived })
      return result.ok ? ok({ quizzes: result.value }) : result
    },
  },
  {
    name: 'get_quiz',
    title: 'Get a quiz',
    description:
      'Returns { quiz, questions }: the quiz and its questions in order, with the payload of each one. Fails with a not-found error if the quiz does not exist or is not accessible to you.',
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
    title: 'Create a quiz',
    description:
      "Creates a quiz and, if questions is provided, all its questions in a single all-or-nothing call: if one question is invalid, nothing is created and the message names the faulty question (positions start at 1). Returns { quiz, questions }. Call get_context first to learn the payload expected for each question type. Write the quiz in the user's language unless they ask for another one. An account whose email address is not confirmed is limited to one quiz in some workspaces.",
    scopes: ['quizzes:write'],
    input: z.object({
      title: z.string().describe('Quiz title.'),
      description: z.string().optional().describe('Quiz description.'),
      questions: questions.optional(),
    }),
    annotations: WRITE,
    run: (ctx, input: { title: string; description?: string; questions?: unknown }) =>
      createQuizWithQuestions(ctx.deps, ctx.actor, input),
  },
  {
    name: 'update_quiz',
    title: 'Update a quiz',
    description:
      'Updates the title and/or the description of a quiz. Omitted fields are left unchanged. Returns the updated quiz.',
    scopes: ['quizzes:write'],
    input: z.object({
      quizId,
      title: z.string().optional().describe('New title.'),
      description: z.string().nullable().optional().describe('New description; null to remove it.'),
    }),
    annotations: IDEMPOTENT,
    run: (ctx, input: { quizId: string; title?: string; description?: string | null }) =>
      updateQuiz(ctx.deps, ctx.actor, input.quizId, { title: input.title, description: input.description }),
  },
  {
    name: 'archive_quiz',
    title: 'Archive a quiz',
    description:
      'Archives a quiz: it leaves the default list but can be brought back with restore_quiz. Returns the quiz.',
    scopes: ['quizzes:write'],
    input: z.object({ quizId }),
    annotations: IDEMPOTENT,
    run: (ctx, input: { quizId: string }) => archiveQuiz(ctx.deps, ctx.actor, input.quizId),
  },
  {
    name: 'restore_quiz',
    title: 'Restore a quiz',
    description:
      'Takes a quiz out of the archive. Counts as one more active quiz toward the limit of accounts whose email address is not confirmed. Returns the quiz.',
    scopes: ['quizzes:write'],
    input: z.object({ quizId }),
    annotations: IDEMPOTENT,
    run: (ctx, input: { quizId: string }) => restoreQuiz(ctx.deps, ctx.actor, input.quizId),
  },
  {
    name: 'delete_quiz',
    title: 'Delete a quiz',
    description:
      'Permanently deletes a quiz and its questions. This cannot be undone: to set it aside instead, use archive_quiz.',
    scopes: ['quizzes:write'],
    input: z.object({ quizId }),
    annotations: DESTRUCTIVE,
    run: (ctx, input: { quizId: string }) => deleteQuiz(ctx.deps, ctx.actor, input.quizId),
  },
  {
    name: 'add_questions',
    title: 'Add questions',
    description: `Adds up to ${BULK_QUESTIONS_MAX} questions at the end of a quiz in a single all-or-nothing call: if one is invalid, none is added and the message names the faulty question (positions start at 1). Returns { questions }, the created questions. Call get_context first to learn the payload of each type. Write the questions in the language of the quiz.`,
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
    title: 'Update a question',
    description:
      'Updates a question. Omitted fields are left unchanged. The type of a question cannot change: to change it, delete the question and add a new one. The payload is validated against the question type (see get_context). media only accepts the path of an image already uploaded to the workspace, or null to remove the image. Returns the updated question.',
    scopes: ['quizzes:write'],
    input: z.object({
      quizId,
      questionId,
      prompt: prompt.optional(),
      timeLimit: timeLimit.optional(),
      readingTime: readingTime.optional(),
      payload: z.looseObject({}).optional().describe('Complete new payload, in the format of the question type.'),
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
    title: 'Delete a question',
    description: 'Permanently deletes a question from a quiz. This cannot be undone.',
    scopes: ['quizzes:write'],
    input: z.object({ quizId, questionId }),
    annotations: DESTRUCTIVE,
    run: (ctx, input: { quizId: string; questionId: string }) =>
      deleteQuestion(ctx.deps, ctx.actor, input.quizId, input.questionId),
  },
  {
    name: 'reorder_questions',
    title: 'Reorder questions',
    description:
      'Sets the order of the questions of a quiz. orderedIds lists the IDs of the quiz questions in the new order (see get_quiz).',
    scopes: ['quizzes:write'],
    input: z.object({
      quizId,
      orderedIds: z.array(z.string()).describe('Question IDs, in the new order.'),
    }),
    annotations: IDEMPOTENT,
    run: (ctx, input: { quizId: string; orderedIds: string[] }) =>
      reorderQuestions(ctx.deps, ctx.actor, input.quizId, { orderedIds: input.orderedIds }),
  },
]
