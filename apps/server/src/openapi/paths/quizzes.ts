import { QUIZ_HAS_SESSIONS_CODE, QUIZ_HAS_SESSIONS_MESSAGE } from '../../operations/quizzes.js'
import { LIMITS } from '../../validation.js'
import { EXAMPLE_IDS } from '../components.js'
import { errorResponse, json, jsonResponse, pathParameter, queryParameter, schemaRef, text } from '../helpers.js'
import { operation } from '../operation.js'
import type { Paths } from '../types.js'

/** Quiz tel que l'API le rend, pour les exemples. */
export const QUIZ_EXAMPLE = {
  id: EXAMPLE_IDS.quiz,
  tenantId: EXAMPLE_IDS.tenant,
  ownerId: EXAMPLE_IDS.user,
  title: 'Culture générale',
  description: 'Dix questions pour toute votre équipe',
  cover: null,
  source: null,
  createdAt: '2026-11-14T09:12:03.512Z',
  updatedAt: '2026-11-14T09:12:03.512Z',
  archivedAt: null,
}

const quizId = pathParameter('id', 'Identifiant du quiz (champ `id` rendu par la création ou la liste).', {
  type: 'string',
  format: 'uuid',
})

const NOT_FOUND = errorResponse(
  "Quiz introuvable : il n'existe pas, il est dans un autre espace, ou il appartient à un autre membre alors que la clé est celle d'un simple membre.",
  { error: 'Quiz introuvable.' },
)

const NO_BODY =
  "La requête n'a pas de corps : ne lui donnez pas d'en-tête `content-type: application/json`, qui ferait refuser un corps vide (400)."

export function quizPaths(): Paths {
  return {
    '/api/quizzes': {
      get: operation({
        operationId: 'listQuizzes',
        tag: 'Quiz',
        scopes: ['quizzes:read'],
        summary: 'Lister les quiz',
        description: text(
          "Rend les quiz de l'espace de la clé avec leur nombre de questions. Un propriétaire ou un administrateur voit tous les quiz de l'espace, un simple membre seulement les siens.",
          "Par défaut, seuls les quiz actifs sont rendus ; `archived=true` rend uniquement les quiz archivés. La liste n'est pas paginée.",
        ),
        parameters: [
          queryParameter('archived', 'Vrai (`true` ou `1`) pour lister les quiz archivés au lieu des quiz actifs.', {
            type: 'boolean',
            default: false,
          }),
        ],
        responses: {
          '200': jsonResponse("Quiz de l'espace.", { type: 'array', items: schemaRef('QuizResume') }, [
            { ...QUIZ_EXAMPLE, questionCount: 10 },
          ]),
        },
        forbidden: 'AccesRefuse',
      }),
      post: operation({
        operationId: 'createQuiz',
        tag: 'Quiz',
        scopes: ['quizzes:write'],
        summary: 'Créer un quiz',
        description: text(
          `Crée un quiz vide dans l'espace de la clé, au nom du propriétaire de la clé. Le titre est obligatoire (${LIMITS.title} caractères au plus) et la description facultative (${LIMITS.description} caractères au plus).`,
          "Les questions s'ajoutent ensuite une à une avec `POST /api/quizzes/{quizId}/questions`.",
        ),
        requestBody: {
          required: true,
          content: json(schemaRef('NouveauQuiz'), {
            title: 'Culture générale',
            description: 'Dix questions pour toute votre équipe',
          }),
        },
        responses: {
          '201': jsonResponse('Quiz créé.', schemaRef('Quiz'), QUIZ_EXAMPLE),
          '400': errorResponse(
            "Titre absent ou vide, titre ou description trop long, ou corps qui n'est pas du JSON.",
            {
              error: 'Le titre est requis.',
            },
          ),
        },
        forbidden: 'AccesRefuseCreation',
      }),
    },
    '/api/quizzes/{id}': {
      get: operation({
        operationId: 'getQuiz',
        tag: 'Quiz',
        scopes: ['quizzes:read'],
        summary: 'Lire un quiz',
        description: text(
          'Rend le quiz, actif ou archivé, sans ses questions : elles se lisent avec `GET /api/quizzes/{quizId}/questions`.',
        ),
        parameters: [quizId],
        responses: {
          '200': jsonResponse('Le quiz.', schemaRef('Quiz'), QUIZ_EXAMPLE),
          '404': NOT_FOUND,
        },
        forbidden: 'AccesRefuse',
      }),
      patch: operation({
        operationId: 'updateQuiz',
        tag: 'Quiz',
        scopes: ['quizzes:write'],
        summary: 'Modifier un quiz',
        description: text(
          "Modifie le titre, la description ou l'image de couverture. Seuls les champs présents dans le corps changent. Toute modification réussie, même avec un corps vide (`{}`), met `updatedAt` à l'heure de la requête.",
        ),
        parameters: [quizId],
        requestBody: {
          required: true,
          content: json(schemaRef('ModificationQuiz'), {
            title: 'Culture générale, saison 2',
            description: null,
          }),
        },
        responses: {
          '200': jsonResponse('Quiz modifié.', schemaRef('Quiz'), {
            ...QUIZ_EXAMPLE,
            title: 'Culture générale, saison 2',
            description: null,
            updatedAt: '2026-11-14T10:02:41.087Z',
          }),
          '400': errorResponse('Titre vide ou trop long, description trop longue, ou couverture invalide.', {
            error: 'Le titre ne peut pas être vide.',
          }),
          '404': NOT_FOUND,
        },
        forbidden: 'AccesRefuseEcriture',
      }),
      delete: operation({
        operationId: 'deleteQuiz',
        tag: 'Quiz',
        scopes: ['quizzes:write'],
        summary: 'Supprimer un quiz',
        description: text(
          'Supprime définitivement le quiz et ses questions.',
          `Un quiz qui a déjà été joué ne peut pas être supprimé, car ses rapports de partie en dépendent : la requête est refusée (409, code \`${QUIZ_HAS_SESSIONS_CODE}\`) et le quiz reste intact. Archivez-le plutôt avec \`POST /api/quizzes/{id}/archive\`.`,
        ),
        parameters: [quizId],
        responses: {
          '200': jsonResponse('Quiz supprimé.', schemaRef('Ok'), { ok: true }),
          '404': NOT_FOUND,
          '409': errorResponse(
            "Le quiz a déjà été joué : au moins une partie, terminée ou non, le référence. Rien n'est supprimé.",
            { error: QUIZ_HAS_SESSIONS_MESSAGE, code: QUIZ_HAS_SESSIONS_CODE },
          ),
        },
        forbidden: 'AccesRefuseEcriture',
      }),
    },
    '/api/quizzes/{id}/archive': {
      post: operation({
        operationId: 'archiveQuiz',
        tag: 'Quiz',
        scopes: ['quizzes:write'],
        summary: 'Archiver un quiz',
        description: text(
          "Archive le quiz : il disparaît de la liste des quiz actifs et ne peut plus être lancé, mais il reste lisible et se restaure à tout moment. Archiver un quiz déjà archivé met à jour sa date d'archivage.",
          NO_BODY,
        ),
        parameters: [quizId],
        responses: {
          '200': jsonResponse('Quiz archivé.', schemaRef('Quiz'), {
            ...QUIZ_EXAMPLE,
            archivedAt: '2026-11-14T10:15:27.630Z',
          }),
          '404': NOT_FOUND,
        },
        forbidden: 'AccesRefuseEcriture',
      }),
    },
    '/api/quizzes/{id}/restore': {
      post: operation({
        operationId: 'restoreQuiz',
        tag: 'Quiz',
        scopes: ['quizzes:write'],
        summary: 'Restaurer un quiz archivé',
        description: text(
          'Rend le quiz de nouveau actif. Restaurer un quiz actif ne change rien.',
          "Comme une création, la restauration est soumise à la limite des comptes à l'adresse non confirmée. Le plafond de quiz de l'espace, lui, compte déjà les quiz archivés et ne s'y applique pas.",
          NO_BODY,
        ),
        parameters: [quizId],
        responses: {
          '200': jsonResponse('Quiz restauré.', schemaRef('Quiz'), QUIZ_EXAMPLE),
          '404': NOT_FOUND,
        },
        forbidden: 'AccesRefuseRestauration',
      }),
    },
  }
}
