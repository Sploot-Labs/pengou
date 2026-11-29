import { LIMITS } from '../../validation.js'
import { LIBRARY_LIMITS } from '../components.js'
import { errorResponse, json, jsonResponse, pathParameter, queryParameter, schemaRef, text } from '../helpers.js'
import { operation } from '../operation.js'
import type { Parameter, Paths } from '../types.js'
import { QUIZ_EXAMPLE } from './quizzes.js'

// Exemples tirés du catalogue livré.
const SOURCE_EXAMPLE = {
  name: 'OpenQuizzDB, Philippe Bresoux',
  license: 'CC BY-SA 4.0',
  url: 'https://www.openquizzdb.org',
}

const LIBRARY_QUESTION_EXAMPLE = {
  id: 'oqdb-0467-2',
  type: 'mcq',
  prompt: 'De quelle couleur est généralement habillé un ballon de basket-ball ?',
  payload: {
    options: [
      { label: 'Orange', correct: true },
      { label: 'Noire', correct: false },
      { label: 'Grise', correct: false },
      { label: 'Jaune', correct: false },
    ],
  },
  theme: 'culture-generale',
  difficulty: 'moyen',
  language: 'fr',
  audience: 'tous',
  timeLimit: 20,
  readingTime: 6,
  source: SOURCE_EXAMPLE,
}

const LIBRARY_QUIZ_EXAMPLE = {
  id: 'oqdb-quiz-civilisations-anciennes',
  title: 'Civilisations anciennes',
  description:
    "D'après les quiz OpenQuizzDB « Égypte ancienne », « Toutânkhamon », « Gladiateurs », « Teotihuacan » et « Machu Picchu ».",
  theme: 'histoire',
  difficulty: 'moyen',
  language: 'fr',
  audience: 'tous',
  source: SOURCE_EXAMPLE,
  questionCount: 19,
}

/** Critères en paramètres d'adresse ; `search` seulement pour les questions. */
function filterParameters(withSearch: boolean): Parameter[] {
  const textFilter = (description: string) => ({ type: 'string', maxLength: LIBRARY_LIMITS.filterText, description })
  const parameters: Parameter[] = [
    queryParameter(
      'theme',
      'Identifiant du thème (voir `GET /api/library/meta`).',
      textFilter('Identifiant du thème.'),
    ),
    queryParameter('language', 'Code de la langue, par exemple `fr` ou `en`.', textFilter('Code de la langue.')),
    queryParameter('difficulty', 'Difficulté.', schemaRef('Difficulte')),
    queryParameter(
      'audience',
      'Public visé. `enfants` et `adultes` retiennent aussi le contenu marqué `tous`.',
      schemaRef('Public'),
    ),
  ]
  if (withSearch) {
    parameters.push(
      queryParameter(
        'search',
        "Texte cherché dans l'énoncé, sans tenir compte de la casse ni des accents.",
        textFilter('Texte cherché.'),
      ),
    )
  }
  return parameters
}

const FILTER_ERROR = errorResponse('Critère invalide : difficulté ou public inconnu, ou texte trop long.', {
  error: 'Difficulté inconnue.',
})

const LIBRARY_QUIZ_NOT_FOUND = errorResponse('Quiz introuvable dans la bibliothèque.', {
  error: 'Quiz introuvable dans la bibliothèque.',
})

const libraryQuizId = pathParameter('id', 'Identifiant du quiz dans le catalogue (champ `id` de la liste).', {
  type: 'string',
})

export function libraryPaths(): Paths {
  return {
    '/api/library/meta': {
      get: operation({
        operationId: 'getLibraryMeta',
        tag: 'Bibliothèque',
        scopes: ['library:read'],
        summary: 'Lister les critères disponibles',
        description: text(
          'Rend les thèmes, les difficultés, les publics et les langues du catalogue, les valeurs à utiliser dans les critères des autres routes de la bibliothèque.',
        ),
        responses: {
          '200': jsonResponse('Critères du catalogue.', schemaRef('MetaBibliotheque'), {
            themes: [
              { id: 'histoire', label: 'Histoire' },
              { id: 'sciences', label: 'Sciences' },
            ],
            difficulties: ['facile', 'moyen', 'difficile'],
            audiences: ['enfants', 'adultes', 'tous'],
            languages: ['en', 'fr'],
          }),
        },
        forbidden: 'PermissionsInsuffisantes',
      }),
    },
    '/api/library/quizzes': {
      get: operation({
        operationId: 'listLibraryQuizzes',
        tag: 'Bibliothèque',
        scopes: ['library:read'],
        summary: 'Lister les quiz tout prêts',
        description: text(
          "Rend les quiz tout prêts du catalogue qui répondent aux critères, triés par titre. La liste n'est pas paginée. Le critère `search` n'existe pas ici et serait ignoré.",
        ),
        parameters: filterParameters(false),
        responses: {
          '200': jsonResponse('Quiz du catalogue.', { type: 'array', items: schemaRef('QuizBibliotheque') }, [
            LIBRARY_QUIZ_EXAMPLE,
          ]),
          '400': FILTER_ERROR,
        },
        forbidden: 'PermissionsInsuffisantes',
      }),
    },
    '/api/library/quizzes/{id}': {
      get: operation({
        operationId: 'getLibraryQuiz',
        tag: 'Bibliothèque',
        scopes: ['library:read'],
        summary: 'Lire un quiz tout prêt',
        description: text("Rend le quiz du catalogue et ses questions dans l'ordre, réponses comprises."),
        parameters: [libraryQuizId],
        responses: {
          '200': jsonResponse(
            'Le quiz et ses questions.',
            {
              type: 'object',
              required: ['quiz', 'questions'],
              properties: {
                quiz: schemaRef('QuizBibliotheque'),
                questions: { type: 'array', items: schemaRef('QuestionBibliotheque') },
              },
            },
            { quiz: LIBRARY_QUIZ_EXAMPLE, questions: [LIBRARY_QUESTION_EXAMPLE] },
          ),
          '404': LIBRARY_QUIZ_NOT_FOUND,
        },
        forbidden: 'PermissionsInsuffisantes',
      }),
    },
    '/api/library/questions': {
      get: operation({
        operationId: 'searchLibraryQuestions',
        tag: 'Bibliothèque',
        scopes: ['library:read'],
        summary: 'Parcourir les questions',
        description: text(
          `Rend une page de questions du catalogue qui répondent aux critères, triées par identifiant, et leur nombre total. Les pages se parcourent avec \`offset\` et \`limit\` (${LIBRARY_LIMITS.searchMax} au plus).`,
          'Pour tirer des questions au hasard plutôt que parcourir, utilisez `POST /api/library/draw`.',
        ),
        parameters: [
          ...filterParameters(true),
          queryParameter('offset', 'Nombre de questions à sauter, pour lire la page suivante.', {
            type: 'integer',
            minimum: 0,
            default: 0,
          }),
          queryParameter(
            'limit',
            `Taille de la page. 0 donne la valeur par défaut, une valeur supérieure à ${LIBRARY_LIMITS.searchMax} est ramenée à ${LIBRARY_LIMITS.searchMax}.`,
            { type: 'integer', minimum: 0, maximum: LIBRARY_LIMITS.searchMax, default: LIBRARY_LIMITS.searchDefault },
          ),
        ],
        responses: {
          '200': jsonResponse(
            'Une page de questions.',
            {
              type: 'object',
              required: ['items', 'total'],
              properties: {
                items: { type: 'array', items: schemaRef('QuestionBibliotheque') },
                total: { type: 'integer', minimum: 0, description: 'Nombre de questions qui répondent aux critères.' },
              },
            },
            { items: [LIBRARY_QUESTION_EXAMPLE], total: 1 },
          ),
          '400': errorResponse("Critère invalide, ou `offset` ou `limit` qui n'est pas un entier positif ou nul.", {
            error: 'Limite invalide.',
          }),
        },
        forbidden: 'PermissionsInsuffisantes',
      }),
    },
    '/api/library/draw': {
      post: operation({
        operationId: 'drawLibraryQuestions',
        tag: 'Bibliothèque',
        scopes: ['library:read'],
        summary: 'Tirer des questions au hasard',
        description: text(
          `Tire au hasard, sans doublon, de 1 à ${LIBRARY_LIMITS.drawMax} questions du catalogue qui répondent aux critères. \`excludeIds\` écarte des questions déjà vues. Le tirage en rend moins que demandé si le catalogue n'en a pas assez.`,
          'Les questions tirées ne sont copiées nulle part : pour en faire un quiz, passez leurs identifiants à `POST /api/library/compose`.',
        ),
        requestBody: {
          required: true,
          content: json(schemaRef('TirageBibliotheque'), { filters: { language: 'fr', theme: 'histoire' }, count: 5 }),
        },
        responses: {
          '200': jsonResponse(
            'Questions tirées.',
            {
              type: 'object',
              required: ['items'],
              properties: { items: { type: 'array', items: schemaRef('QuestionBibliotheque') } },
            },
            { items: [LIBRARY_QUESTION_EXAMPLE] },
          ),
          '400': errorResponse("Critères invalides, nombre hors bornes, ou trop d'identifiants à écarter.", {
            error: `Le nombre de questions doit être un entier de 1 à ${LIBRARY_LIMITS.drawMax}.`,
          }),
        },
        forbidden: 'PermissionsInsuffisantesEcriture',
      }),
    },
    '/api/library/quizzes/{id}/duplicate': {
      post: operation({
        operationId: 'duplicateLibraryQuiz',
        tag: 'Bibliothèque',
        scopes: ['library:read', 'quizzes:write'],
        summary: 'Copier un quiz tout prêt',
        description: text(
          "Copie le quiz du catalogue et ses questions dans l'espace de la clé, au nom du propriétaire de la clé. La copie se modifie ensuite comme tout autre quiz ; elle garde l'attribution de sa source.",
          "La requête n'a pas de corps : ne lui donnez pas d'en-tête `content-type: application/json`, qui ferait refuser un corps vide (400).",
        ),
        parameters: [libraryQuizId],
        responses: {
          '201': jsonResponse("Quiz copié dans l'espace.", schemaRef('Quiz'), {
            ...QUIZ_EXAMPLE,
            title: LIBRARY_QUIZ_EXAMPLE.title,
            description: LIBRARY_QUIZ_EXAMPLE.description,
            source: SOURCE_EXAMPLE,
          }),
          '404': LIBRARY_QUIZ_NOT_FOUND,
        },
        forbidden: 'AccesRefuseCreation',
      }),
    },
    '/api/library/compose': {
      post: operation({
        operationId: 'composeLibraryQuiz',
        tag: 'Bibliothèque',
        scopes: ['library:read', 'quizzes:write'],
        summary: 'Composer un quiz de questions choisies',
        description: text(
          `Crée dans l'espace de la clé un quiz fait des questions du catalogue choisies, dans l'ordre donné : de 1 à ${LIBRARY_LIMITS.composeMax} questions distinctes, et un titre de ${LIMITS.title} caractères au plus. Les questions copiées gardent l'attribution de leur source.`,
        ),
        requestBody: {
          required: true,
          content: json(schemaRef('CompositionBibliotheque'), {
            title: 'Ma sélection',
            questionIds: ['oqdb-0467-2', 'oqdb-0027-1'],
          }),
        },
        responses: {
          '201': jsonResponse('Quiz créé.', schemaRef('Quiz'), {
            ...QUIZ_EXAMPLE,
            title: 'Ma sélection',
            description: null,
          }),
          '400': errorResponse('Titre absent ou trop long, liste vide, trop longue ou avec un doublon.', {
            error: 'Une même question ne peut pas être choisie deux fois.',
          }),
          '404': errorResponse('Une des questions est inconnue du catalogue.', {
            error: 'Question introuvable dans la bibliothèque.',
          }),
        },
        forbidden: 'AccesRefuseCreation',
      }),
    },
  }
}
