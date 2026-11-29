import { EXAMPLE_IDS, REPORT_LIMITS } from '../components.js'
import { errorResponse, jsonResponse, pathParameter, queryParameter, schemaRef, text } from '../helpers.js'
import { operation } from '../operation.js'
import type { Paths } from '../types.js'

const sessionId = pathParameter('sessionId', 'Identifiant de la partie (champ `id` de la liste des parties).', {
  type: 'string',
  format: 'uuid',
})

const SESSION_NOT_FOUND = errorResponse(
  "Partie introuvable : elle n'existe pas, elle est dans un autre espace, ou un autre membre l'a animée alors que la clé est celle d'un simple membre.",
  { error: 'Partie introuvable.' },
)

const SESSION_EXAMPLE = {
  id: EXAMPLE_IDS.session,
  pin: '482913',
  status: 'ended',
  startedAt: '2026-11-14T14:02:10.441Z',
  endedAt: '2026-11-14T14:11:52.903Z',
  quizId: EXAMPLE_IDS.quiz,
  quizTitle: 'Culture générale',
}

const REPORT_EXAMPLE = {
  session: SESSION_EXAMPLE,
  questions: [
    {
      questionId: EXAMPLE_IDS.question,
      prompt: 'Quelle est la capitale de la France ?',
      type: 'mcq',
      orderIndex: 0,
      answerCount: 2,
      correctCount: 1,
      avgTimeMs: 4350,
      wordcloud: null,
      poll: null,
      qna: null,
    },
    {
      questionId: EXAMPLE_IDS.otherQuestion,
      prompt: 'Quel jour pour la prochaine réunion ?',
      type: 'poll',
      orderIndex: 1,
      answerCount: 2,
      correctCount: null,
      avgTimeMs: null,
      wordcloud: null,
      qna: null,
      poll: {
        voters: 2,
        multiple: false,
        options: [
          { label: 'Mardi', votes: 1 },
          { label: 'Jeudi', votes: 1 },
        ],
      },
    },
  ],
  players: [
    {
      playerId: '0a7c3e91-4d2b-4f68-9e15-b83d6a2c4f70',
      nickname: 'Alice',
      totalScore: 900,
      correctCount: 1,
      answerCount: 1,
    },
    {
      playerId: '8e2d5b14-9c3a-47f1-a6e0-2f4b7d9c1e38',
      nickname: 'Bruno',
      totalScore: 0,
      correctCount: 0,
      answerCount: 1,
    },
  ],
}

const CSV_EXAMPLE = [
  'Partie 482913 — Culture générale',
  '',
  'Joueurs',
  'Pseudo,Score total,Réponses correctes,Réponses données',
  'Alice,900,1,1',
  'Bruno,0,0,1',
  '',
  'Questions',
  '# ,Énoncé,Réponses données,Réponses correctes,Temps moyen (ms)',
  '1,Quelle est la capitale de la France ?,2,1,4350',
  '2,Quel jour pour la prochaine réunion ?,2,,',
  '',
  'Sondage : Quel jour pour la prochaine réunion ? (2 participants)',
  'Choix,Votes,Pourcentage',
  'Mardi,1,50',
  'Jeudi,1,50',
  '',
].join('\r\n')

export function reportPaths(): Paths {
  return {
    '/api/sessions': {
      get: operation({
        operationId: 'listSessions',
        tag: 'Rapports de partie',
        scopes: ['reports:read'],
        summary: 'Lister les parties',
        description: text(
          "Rend les parties de l'espace, les plus récentes d'abord, avec leur nombre de joueurs. Un propriétaire ou un administrateur voit toutes les parties de l'espace, un simple membre seulement celles qu'il a animées.",
          'Une valeur invalide de `limit` ou de `status` est ignorée plutôt que refusée.',
        ),
        parameters: [
          queryParameter(
            'limit',
            `Nombre de parties, ${REPORT_LIMITS.listMax} au plus : une valeur supérieure est ramenée à ${REPORT_LIMITS.listMax}.`,
            { type: 'integer', minimum: 1, maximum: REPORT_LIMITS.listMax, default: REPORT_LIMITS.listDefault },
          ),
          {
            ...queryParameter(
              'status',
              'Statuts à retenir, séparés par des virgules (par exemple `ended,abandoned`). Les valeurs inconnues sont ignorées ; sans valeur connue, toutes les parties sont rendues.',
              { type: 'array', items: schemaRef('StatutDePartie') },
            ),
            style: 'form',
            explode: false,
          },
        ],
        responses: {
          '200': jsonResponse("Parties de l'espace.", { type: 'array', items: schemaRef('Partie') }, [
            { ...SESSION_EXAMPLE, playerCount: 2 },
          ]),
        },
        forbidden: 'AccesRefuse',
      }),
    },
    '/api/sessions/{sessionId}': {
      get: operation({
        operationId: 'getSessionReport',
        tag: 'Rapports de partie',
        scopes: ['reports:read'],
        summary: "Lire le rapport d'une partie",
        description: text(
          'Rend le rapport complet de la partie : la partie, les statistiques de chaque question du quiz et le classement des joueurs.',
          "Les nuages de mots, les sondages et les questions de la salle n'ont pas de bonne réponse : leurs statistiques sont dans `wordcloud`, `poll` et `qna`, et ils ne comptent pas dans les réponses des joueurs.",
        ),
        parameters: [sessionId],
        responses: {
          '200': jsonResponse('Rapport de la partie.', schemaRef('RapportDePartie'), REPORT_EXAMPLE),
          '404': SESSION_NOT_FOUND,
        },
        forbidden: 'AccesRefuse',
      }),
    },
    '/api/sessions/{sessionId}/export.csv': {
      get: operation({
        operationId: 'exportSessionReport',
        tag: 'Rapports de partie',
        scopes: ['reports:read'],
        summary: 'Exporter le rapport en CSV',
        description: text(
          "Rend le rapport de la partie dans un fichier CSV : les scores des joueurs, puis les statistiques par question, puis une section par nuage de mots, par sondage et par étape de questions de la salle. Le séparateur est la virgule. Les titres des sections et des colonnes sont en français par défaut, en anglais ou en espagnol avec le paramètre `lang` ou l'en-tête `Accept-Language` ; le contenu saisi par l'hôte et les joueurs n'est jamais traduit.",
          "Le fichier est en UTF-8 et commence par une marque d'ordre des octets, pour que les tableurs en lisent bien les accents.",
        ),
        parameters: [
          sessionId,
          queryParameter(
            'lang',
            "Langue des titres des sections et des colonnes. Sans ce paramètre, celle de l'en-tête `Accept-Language`, puis le français.",
            { type: 'string', enum: ['fr', 'en', 'es'] },
          ),
        ],
        responses: {
          '200': {
            description: 'Le rapport, en fichier CSV.',
            headers: {
              'Content-Disposition': {
                description: 'Nom de fichier proposé, tiré du code de la partie : `pengou-partie-<code>.csv`.',
                schema: { type: 'string' },
              },
            },
            content: { 'text/csv': { schema: { type: 'string' }, example: CSV_EXAMPLE } },
          },
          '404': SESSION_NOT_FOUND,
        },
        forbidden: 'AccesRefuse',
      }),
    },
  }
}
