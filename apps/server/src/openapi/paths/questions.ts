import type { QuestionType } from '@splootlabs/quiz'
import { QUESTION_HAS_ANSWERS_CODE, QUESTION_HAS_ANSWERS_MESSAGE } from '../../operations/questions.js'
import { LIMITS } from '../../validation.js'
import { EXAMPLE_IDS } from '../components.js'
import { errorResponse, json, jsonResponse, pathParameter, schemaRef, text } from '../helpers.js'
import { operation } from '../operation.js'
import { CONTENT_EXAMPLES, QUESTION_TYPE_TITLES, QUESTION_TYPES } from '../question-content.js'
import type { Example, Paths } from '../types.js'

/** Énoncé et durée des exemples de création, par type (repris de `docs/api.md`). */
const NEW_QUESTIONS: Record<QuestionType, { prompt: string; timeLimit: number }> = {
  mcq: { prompt: 'Quelle est la capitale de la France ?', timeLimit: 20 },
  truefalse: { prompt: 'Les manchots vivent au pôle Nord.', timeLimit: 15 },
  text: { prompt: 'Quel est le plus grand océan ?', timeLimit: 30 },
  slider: { prompt: 'En quelle année a eu lieu la première Coupe du monde de football ?', timeLimit: 30 },
  wordcloud: { prompt: 'Un mot pour décrire votre lundi matin', timeLimit: 45 },
  poll: { prompt: 'Quel jour pour la prochaine réunion ?', timeLimit: 20 },
  qna: { prompt: 'Vos questions pour le comité de direction', timeLimit: 180 },
}

/** Corps de modification d'exemple, par type de la question visée. */
const UPDATES: Record<QuestionType, unknown> = {
  mcq: {
    prompt: 'Quelle ville est la capitale de la France ?',
    payload: {
      options: [
        { label: 'Lyon', correct: false },
        { label: 'Paris', correct: true },
        { label: 'Lille', correct: false },
        { label: 'Nantes', correct: false },
      ],
    },
  },
  truefalse: { timeLimit: 10, readingTime: 3 },
  text: { payload: { answers: ['Pacifique', 'océan Pacifique', 'le Pacifique'] } },
  slider: { payload: { min: 1920, max: 1940, correct: 1930 } },
  wordcloud: { prompt: 'Un mot pour décrire votre vendredi soir' },
  poll: { payload: { options: [{ label: 'Mardi' }, { label: 'Jeudi' }, { label: 'Vendredi' }], multiple: true } },
  qna: { payload: { moderation: 'direct', anonymous: false, voteTimeLimit: 90 } },
}

const byType = (value: (type: QuestionType) => unknown): Record<string, Example> =>
  Object.fromEntries(QUESTION_TYPES.map((type) => [type, { summary: QUESTION_TYPE_TITLES[type], value: value(type) }]))

/** Exemples de création, un par type, nommés par le type. */
export const NEW_QUESTION_EXAMPLES = byType((type) => ({
  type,
  ...NEW_QUESTIONS[type],
  payload: CONTENT_EXAMPLES[type],
}))

/** Exemples de modification, nommés par le type de la question qu'ils visent. */
export const UPDATE_QUESTION_EXAMPLES = byType((type) => UPDATES[type])

const QUESTION_EXAMPLE = {
  id: EXAMPLE_IDS.question,
  quizId: EXAMPLE_IDS.quiz,
  tenantId: EXAMPLE_IDS.tenant,
  type: 'mcq',
  prompt: NEW_QUESTIONS.mcq.prompt,
  media: null,
  mediaAlt: null,
  timeLimit: 20,
  readingTime: 6,
  orderIndex: 0,
  payload: CONTENT_EXAMPLES.mcq,
  source: null,
  createdAt: '2026-11-14T09:13:40.218Z',
}

const quizId = pathParameter('quizId', 'Identifiant du quiz.', { type: 'string', format: 'uuid' })
const questionId = pathParameter('questionId', 'Identifiant de la question (champ `id` de la question).', {
  type: 'string',
  format: 'uuid',
})

const QUIZ_NOT_FOUND = errorResponse(
  "Quiz introuvable, ou hors de portée de la clé (autre espace, ou quiz d'un autre membre pour un simple membre).",
  { error: 'Quiz introuvable.' },
)
const QUESTION_NOT_FOUND = errorResponse("Quiz ou question introuvable, ou question d'un autre quiz.", {
  error: 'Question ou quiz introuvable.',
})

export function questionPaths(): Paths {
  return {
    '/api/quizzes/{quizId}/questions': {
      get: operation({
        operationId: 'listQuestions',
        tag: 'Questions',
        scopes: ['quizzes:read'],
        summary: "Lister les questions d'un quiz",
        description: text("Rend toutes les questions du quiz, réponses comprises, dans l'ordre du quiz."),
        parameters: [quizId],
        responses: {
          '200': jsonResponse('Questions du quiz.', { type: 'array', items: schemaRef('Question') }, [
            QUESTION_EXAMPLE,
          ]),
          '404': QUIZ_NOT_FOUND,
        },
        forbidden: 'AccesRefuse',
      }),
      post: operation({
        operationId: 'createQuestion',
        tag: 'Questions',
        scopes: ['quizzes:write'],
        summary: 'Ajouter une question',
        description: text(
          `Ajoute une question à la fin du quiz. Chaque question a un \`type\`, un énoncé \`prompt\` (${LIMITS.prompt} caractères au plus), une durée de réponse \`timeLimit\` en secondes et un contenu \`payload\` qui dépend du type. Le type ne pourra plus changer.`,
          'La phase de lecture `readingTime` vaut 6 secondes si elle est absente. Une image se joint avec `media`, le chemin rendu par `POST /api/media`, et son texte alternatif `mediaAlt`.',
          'Une question invalide répond 400 avec un message qui nomme le champ en défaut.',
        ),
        parameters: [quizId],
        requestBody: {
          required: true,
          content: { 'application/json': { schema: schemaRef('NouvelleQuestion'), examples: NEW_QUESTION_EXAMPLES } },
        },
        responses: {
          '201': jsonResponse('Question ajoutée.', schemaRef('Question'), QUESTION_EXAMPLE),
          '400': errorResponse('Question invalide : le message nomme le champ en défaut.', {
            error: 'Le payload est invalide pour ce type de question.',
          }),
          '404': QUIZ_NOT_FOUND,
        },
        forbidden: 'AccesRefuseEcriture',
      }),
    },
    '/api/quizzes/{quizId}/questions/{questionId}': {
      patch: operation({
        operationId: 'updateQuestion',
        tag: 'Questions',
        scopes: ['quizzes:write'],
        summary: 'Modifier une question',
        description: text(
          "Modifie les champs présents dans le corps, avec les mêmes règles qu'à l'ajout. Le type ne change pas : un champ `type` est ignoré, et un nouveau contenu `payload` doit être celui du type de la question, qu'il remplace en entier.",
        ),
        parameters: [quizId, questionId],
        requestBody: {
          required: true,
          content: {
            'application/json': { schema: schemaRef('ModificationQuestion'), examples: UPDATE_QUESTION_EXAMPLES },
          },
        },
        responses: {
          '200': jsonResponse('Question modifiée.', schemaRef('Question'), {
            ...QUESTION_EXAMPLE,
            ...(UPDATES.mcq as object),
          }),
          '400': errorResponse('Champ invalide, ou contenu qui ne correspond pas au type de la question.', {
            error: 'Le payload est invalide pour ce type de question.',
          }),
          '404': QUESTION_NOT_FOUND,
        },
        forbidden: 'AccesRefuseEcriture',
      }),
      delete: operation({
        operationId: 'deleteQuestion',
        tag: 'Questions',
        scopes: ['quizzes:write'],
        summary: 'Supprimer une question',
        description: text(
          'Supprime la question. Les autres gardent leur ordre.',
          `Une question à laquelle des joueurs ont déjà répondu en partie ne peut plus être supprimée, car les rapports de partie en dépendent : la requête est refusée (409, code \`${QUESTION_HAS_ANSWERS_CODE}\`) et la question reste intacte.`,
        ),
        parameters: [quizId, questionId],
        responses: {
          '204': { description: 'Question supprimée, sans corps de réponse.' },
          '404': QUESTION_NOT_FOUND,
          '409': errorResponse("Des joueurs ont déjà répondu à cette question en partie. Rien n'est supprimé.", {
            error: QUESTION_HAS_ANSWERS_MESSAGE,
            code: QUESTION_HAS_ANSWERS_CODE,
          }),
        },
        forbidden: 'AccesRefuseEcriture',
      }),
    },
    '/api/quizzes/{quizId}/questions/order': {
      put: operation({
        operationId: 'reorderQuestions',
        tag: 'Questions',
        scopes: ['quizzes:write'],
        summary: 'Réordonner les questions',
        description: text(
          'Donne au quiz un nouvel ordre de questions. La liste doit contenir toutes les questions du quiz, chacune une seule fois : une liste incomplète, avec un doublon ou un identifiant étranger au quiz est refusée (404) et rien ne change.',
        ),
        parameters: [quizId],
        requestBody: {
          required: true,
          content: json(schemaRef('OrdreDesQuestions'), {
            orderedIds: [EXAMPLE_IDS.otherQuestion, EXAMPLE_IDS.question],
          }),
        },
        responses: {
          '200': jsonResponse('Nouvel ordre enregistré.', schemaRef('Ok'), { ok: true }),
          '400': errorResponse("`orderedIds` absent ou qui n'est pas un tableau de chaînes.", {
            error: 'orderedIds doit être un tableau de chaînes.',
          }),
          '404': errorResponse("Quiz introuvable, ou liste qui n'est pas exactement celle des questions du quiz.", {
            error: 'Quiz introuvable ou orderedIds invalide.',
          }),
        },
        forbidden: 'AccesRefuseEcriture',
      }),
    },
  }
}
