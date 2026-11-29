import { INVITATION_TTL_MS } from '@splootlabs/db'
import { SCOPES } from '@splootlabs/shared'
import { LIMITS } from '../validation.js'
import { INSUFFICIENT_SCOPE, INVALID_API_KEY, RATE_LIMITED } from '../principal.js'
import { TERMS_REQUIRED_BODY } from '../legal.js'
import { MEDIA_MAX_FILES } from '../media-quota.js'
import { QUIZ_LIMIT_CODE, WORKSPACE_QUIZ_LIMIT_CODE } from '../quiz-quota.js'
import { dateTime, nullableDateTime, orNull, schemaRef, text, uuid } from './helpers.js'
import {
  CONTENT_SCHEMA_NAMES,
  QUESTION_TYPE_TITLES,
  QUESTION_TYPES,
  RENDERED_CONTENT_SCHEMA_NAMES,
  contentSchemas,
  renderedPayloadByType,
} from './question-content.js'
import type { DocumentContext, Example, JsonSchema, Response } from './types.js'

/** Bornes des opérations de la bibliothèque et des rapports, que leurs modules n'exportent pas. */
export const LIBRARY_LIMITS = {
  /** Résultats d'une recherche par défaut, et au plus. */
  searchDefault: 50,
  searchMax: 100,
  /** Questions d'un tirage, au plus. */
  drawMax: 50,
  /** Identifiants écartés d'un tirage, au plus. */
  excludeMax: 200,
  /** Questions d'une composition, au plus. */
  composeMax: 100,
  /** Longueur d'un critère texte (thème, langue, recherche). */
  filterText: 200,
} as const

export const REPORT_LIMITS = { listDefault: 50, listMax: 200 } as const

/** Longueur maximale d'une adresse e-mail d'invitation. */
export const INVITATION_EMAIL_MAX = 254

/** Chemin d'une image envoyée par `POST /api/media` : `/uploads/<espace>/<identifiant>.<extension>`. */
const UPLOAD_PATH_PATTERN =
  '^/uploads/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\\.(png|jpg|webp|gif)$'

const EXAMPLE_TENANT = '4c6f01f5-85a7-4d83-977a-f6c74d023738'
export const EXAMPLE_IDS = {
  tenant: EXAMPLE_TENANT,
  user: 'QDh6NynTlKG5D3k9xqosj7x90rMXK4wL',
  otherUser: 'w1XbQe0Zr4Vt8oPq2LmN6sKd9FgHj3Ya',
  quiz: '9b2f3c61-0f1e-4c55-9a43-7d8e2b1c6f05',
  question: 'e3a1d7c2-5b84-4f0a-8c6e-2d9f1b7a4c30',
  otherQuestion: '1f6c9e2a-7d3b-4a85-b0e4-5c2f8a9d6e17',
  session: '6d0e8f3a-2c51-4b97-a8f4-0e1b9c7d2a64',
  invitation: '574f6b3f-4bfd-4a5e-ab48-fec5836c2b9e',
  media: `/uploads/${EXAMPLE_TENANT}/d5a2f741-5662-4417-9c18-84708185f24f.png`,
} as const

const PERMISSION: JsonSchema = schemaRef('Permission')

const quizProperties: Record<string, JsonSchema> = {
  id: uuid('Identifiant du quiz.'),
  tenantId: uuid('Espace de travail du quiz.'),
  ownerId: { type: 'string', description: "Identifiant de l'utilisateur auteur du quiz." },
  title: { type: 'string', maxLength: LIMITS.title, description: 'Titre du quiz.' },
  description: { type: ['string', 'null'], maxLength: LIMITS.description, description: 'Description, ou `null`.' },
  cover: {
    type: ['string', 'null'],
    maxLength: LIMITS.cover,
    description: "Adresse de l'image de couverture, ou `null`.",
  },
  source: {
    ...orNull(schemaRef('Source')),
    description: 'Attribution du contenu copié depuis la bibliothèque, ou `null` pour un quiz créé à la main.',
  },
  createdAt: dateTime('Date de création.'),
  updatedAt: dateTime(
    "Date du dernier appel réussi à la modification du quiz (`PATCH`), même s'il n'a rien changé. Les changements de questions, l'archivage et la restauration ne la modifient pas.",
  ),
  archivedAt: nullableDateTime("Date d'archivage, ou `null` pour un quiz actif."),
}

/** Identifiant du catalogue : le serveur refuse une chaîne vide ou faite seulement d'espaces. */
const NON_BLANK_ID: JsonSchema = {
  type: 'string',
  minLength: 1,
  pattern: '\\S',
  description: "Identifiant d'une question du catalogue ; une chaîne faite seulement d'espaces est refusée.",
}

const questionCommon: Record<string, JsonSchema> = {
  prompt: {
    type: 'string',
    minLength: 1,
    maxLength: LIMITS.prompt,
    description: "Énoncé, tel que les joueurs le liront. Il ne peut pas être vide ni fait seulement d'espaces.",
  },
  timeLimit: { type: 'integer', minimum: 1, description: 'Temps de réponse, en secondes.' },
  readingTime: {
    type: 'integer',
    minimum: 0,
    default: 6,
    description:
      "Temps de lecture de l'énoncé avant l'ouverture des réponses, en secondes. 0 supprime la phase de lecture.",
  },
  media: {
    type: 'string',
    pattern: UPLOAD_PATH_PATTERN,
    description:
      "Chemin d'une image envoyée par `POST /api/media` dans l'espace de la clé. Une adresse externe ou l'image d'un autre espace est refusée.",
  },
  mediaAlt: {
    type: 'string',
    maxLength: LIMITS.mediaAlt,
    description: "Texte alternatif de l'image, lu aux joueurs qui ne la voient pas.",
  },
}

/** Variante de création d'une question d'un type : `type` fixé, contenu du type. */
function newQuestionVariant(type: (typeof QUESTION_TYPES)[number]): JsonSchema {
  return {
    title: QUESTION_TYPE_TITLES[type],
    type: 'object',
    required: ['type', 'prompt', 'timeLimit', 'payload'],
    properties: {
      type: { const: type, description: 'Type de la question.' },
      ...questionCommon,
      payload: { ...schemaRef(CONTENT_SCHEMA_NAMES[type]), description: 'Contenu propre au type.' },
    },
  }
}

function schemas(): Record<string, JsonSchema> {
  return {
    Erreur: {
      type: 'object',
      description:
        "Réponse d'erreur. Le message est en français, ou dans la langue demandée par l'en-tête `Accept-Language` (`en` ou `es`), et peut changer ; quand il est présent, le code est stable et c'est lui qu'un script doit tester.",
      required: ['error'],
      properties: {
        error: { type: 'string', description: 'Message lisible, en français par défaut.' },
        code: { type: 'string', description: "Code stable de l'erreur, absent pour certaines erreurs." },
        required: {
          type: 'array',
          items: PERMISSION,
          description: 'Avec `INSUFFICIENT_SCOPE` : les permissions que la route exige.',
        },
      },
    },
    Permission: {
      type: 'string',
      enum: [...SCOPES],
      description: "Permission d'une clé. Les libellés des permissions sont dans `x-pengou-scope-labels`.",
    },
    Role: {
      type: 'string',
      enum: ['owner', 'admin', 'member'],
      description: 'Rôle dans un espace : propriétaire (`owner`), administrateur (`admin`) ou membre (`member`).',
    },
    Ok: {
      type: 'object',
      required: ['ok'],
      properties: { ok: { const: true } },
    },
    Identite: {
      type: 'object',
      required: ['user', 'via', 'workspace', 'scopes', 'expiresAt'],
      properties: {
        user: {
          type: 'object',
          description: 'Propriétaire de la clé.',
          required: ['id', 'email', 'name'],
          properties: {
            id: { type: 'string', description: "Identifiant de l'utilisateur." },
            email: { type: 'string' },
            name: { type: 'string' },
          },
        },
        via: { const: 'api-key', description: "Moyen d'accès : toujours `api-key` avec une clé." },
        workspace: {
          type: 'object',
          description: 'Espace lié à la clé, et rôle actuel du propriétaire dans cet espace.',
          required: ['tenantId', 'role'],
          properties: { tenantId: uuid("Identifiant de l'espace."), role: schemaRef('Role') },
        },
        scopes: {
          type: 'array',
          items: PERMISSION,
          description:
            "Permissions effectivement exercées : celles de la clé que le rôle actuel permet, dans l'ordre du catalogue.",
        },
        expiresAt: dateTime("Date d'expiration de la clé."),
      },
    },
    Source: {
      type: 'object',
      description: "Attribution d'un contenu de la bibliothèque : sa source et sa licence.",
      required: ['name', 'license'],
      properties: {
        name: { type: 'string', description: 'Nom de la source.' },
        license: { type: 'string', description: 'Licence du contenu.' },
        url: { type: 'string', description: 'Adresse de la source.' },
      },
    },
    Quiz: { type: 'object', required: Object.keys(quizProperties), properties: quizProperties },
    QuizResume: {
      type: 'object',
      description: 'Quiz tel que la liste le rend : le quiz et son nombre de questions.',
      required: [...Object.keys(quizProperties), 'questionCount'],
      properties: {
        ...quizProperties,
        questionCount: { type: 'integer', minimum: 0, description: 'Nombre de questions du quiz.' },
      },
    },
    NouveauQuiz: {
      type: 'object',
      required: ['title'],
      properties: {
        title: {
          type: 'string',
          minLength: 1,
          maxLength: LIMITS.title,
          description: "Titre du quiz, qui ne peut pas être vide ni fait seulement d'espaces.",
        },
        description: { type: 'string', maxLength: LIMITS.description, description: 'Description, facultative.' },
      },
    },
    ModificationQuiz: {
      type: 'object',
      description: 'Seuls les champs présents sont modifiés.',
      properties: {
        title: { type: 'string', minLength: 1, maxLength: LIMITS.title, description: 'Nouveau titre, non vide.' },
        description: {
          type: ['string', 'null'],
          maxLength: LIMITS.description,
          description: 'Nouvelle description ; `null` la retire.',
        },
        cover: {
          type: ['string', 'null'],
          maxLength: LIMITS.cover,
          description:
            'Image de couverture : une adresse `http` ou `https`, ou un chemin relatif comme celui que rend `POST /api/media`. `null` la retire.',
        },
      },
    },
    TypeDeQuestion: {
      type: 'string',
      enum: [...QUESTION_TYPES],
      description: `${QUESTION_TYPES.map((type) => `\`${type}\` : ${QUESTION_TYPE_TITLES[type].toLowerCase()}`).join(', ')}.`,
    },
    ...contentSchemas(),
    ContenuDeQuestion: {
      description:
        "Contenu propre au type de la question, tel qu'un corps de requête l'envoie. Les champs inconnus y sont refusés par le schéma (le serveur, lui, les ignore).",
      // `anyOf` et non `oneOf` : un objet vide est à la fois un nuage de mots et des questions de la
      // salle (tous leurs champs sont facultatifs). Le serveur valide le contenu contre le type de la
      // question, ce qui lève l'ambiguïté.
      anyOf: QUESTION_TYPES.map((type) => schemaRef(CONTENT_SCHEMA_NAMES[type])),
    },
    ContenuDeQuestionRendu: {
      description:
        "Contenu propre au type de la question, tel qu'une réponse le rend : celui du `type` de la question. Des champs peuvent s'y ajouter sans préavis.",
      anyOf: QUESTION_TYPES.map((type) => schemaRef(RENDERED_CONTENT_SCHEMA_NAMES[type])),
    },
    Question: {
      type: 'object',
      allOf: renderedPayloadByType(),
      required: [
        'id',
        'quizId',
        'tenantId',
        'type',
        'prompt',
        'media',
        'mediaAlt',
        'timeLimit',
        'readingTime',
        'orderIndex',
        'payload',
        'source',
        'createdAt',
      ],
      properties: {
        id: uuid('Identifiant de la question.'),
        quizId: uuid('Quiz de la question.'),
        tenantId: uuid('Espace de travail du quiz.'),
        type: schemaRef('TypeDeQuestion'),
        prompt: { type: 'string', maxLength: LIMITS.prompt, description: 'Énoncé.' },
        media: { type: ['string', 'null'], description: "Chemin de l'image de la question, ou `null`." },
        mediaAlt: { type: ['string', 'null'], description: "Texte alternatif de l'image, ou `null`." },
        timeLimit: { type: 'integer', minimum: 1, description: 'Temps de réponse, en secondes.' },
        readingTime: { type: 'integer', minimum: 0, description: 'Temps de lecture, en secondes.' },
        orderIndex: {
          type: 'integer',
          minimum: 0,
          description:
            "Rang de la question : le quiz se joue dans l'ordre croissant de ce champ. Une suppression peut y laisser des trous.",
        },
        payload: schemaRef('ContenuDeQuestionRendu'),
        source: {
          ...orNull(schemaRef('Source')),
          description: 'Attribution, pour une question copiée depuis la bibliothèque ; `null` sinon.',
        },
        createdAt: dateTime('Date de création.'),
      },
    },
    NouvelleQuestion: {
      description: 'Question à ajouter. Le contenu (`payload`) dépend du type, qui ne pourra plus changer.',
      oneOf: QUESTION_TYPES.map(newQuestionVariant),
    },
    ModificationQuestion: {
      type: 'object',
      description:
        'Seuls les champs présents sont modifiés. Le type ne change pas : un contenu (`payload`) est validé contre le type de la question.',
      properties: {
        prompt: questionCommon.prompt,
        timeLimit: questionCommon.timeLimit,
        readingTime: { type: 'integer', minimum: 0, description: questionCommon.readingTime.description },
        payload: { ...schemaRef('ContenuDeQuestion'), description: 'Nouveau contenu, du type de la question.' },
        media: {
          ...questionCommon.media,
          type: ['string', 'null'],
          description: `${questionCommon.media.description} \`null\` retire l'image, et son texte alternatif si le corps n'en fournit pas.`,
        },
        mediaAlt: {
          ...questionCommon.mediaAlt,
          type: ['string', 'null'],
          description: "Texte alternatif de l'image ; `null` ou une chaîne vide le retire.",
        },
      },
    },
    OrdreDesQuestions: {
      type: 'object',
      required: ['orderedIds'],
      properties: {
        orderedIds: {
          type: 'array',
          uniqueItems: true,
          items: { type: 'string', format: 'uuid' },
          description:
            "Identifiants de toutes les questions du quiz, chacune une fois, dans le nouvel ordre. Une liste incomplète, avec un doublon ou une question d'un autre quiz répond 404.",
        },
      },
    },
    Theme: {
      type: 'object',
      required: ['id', 'label'],
      properties: {
        id: { type: 'string', description: 'Identifiant du thème, à passer dans le critère `theme`.' },
        label: { type: 'string', description: 'Libellé du thème.' },
      },
    },
    Difficulte: { type: 'string', enum: ['facile', 'moyen', 'difficile'], description: 'Difficulté.' },
    Public: {
      type: 'string',
      enum: ['enfants', 'adultes', 'tous'],
      description: 'Public visé. Comme critère, `enfants` et `adultes` retiennent aussi le contenu marqué `tous`.',
    },
    MetaBibliotheque: {
      type: 'object',
      required: ['themes', 'difficulties', 'audiences', 'languages'],
      properties: {
        themes: { type: 'array', items: schemaRef('Theme'), description: 'Thèmes, par libellé.' },
        difficulties: { type: 'array', items: schemaRef('Difficulte') },
        audiences: { type: 'array', items: schemaRef('Public') },
        languages: {
          type: 'array',
          items: { type: 'string' },
          description: 'Codes des langues présentes dans le catalogue (`fr`, `en`…).',
        },
      },
    },
    QuestionBibliotheque: {
      type: 'object',
      allOf: renderedPayloadByType(),
      required: [
        'id',
        'type',
        'prompt',
        'payload',
        'theme',
        'difficulty',
        'language',
        'audience',
        'timeLimit',
        'readingTime',
        'source',
      ],
      properties: {
        id: { type: 'string', description: 'Identifiant de la question dans le catalogue.' },
        type: schemaRef('TypeDeQuestion'),
        prompt: { type: 'string', description: 'Énoncé.' },
        payload: schemaRef('ContenuDeQuestionRendu'),
        theme: { type: 'string', description: 'Identifiant du thème.' },
        difficulty: schemaRef('Difficulte'),
        language: { type: 'string', description: 'Code de la langue.' },
        audience: schemaRef('Public'),
        timeLimit: { type: 'integer', minimum: 1, description: 'Temps de réponse, en secondes.' },
        readingTime: { type: 'integer', minimum: 0, description: 'Temps de lecture, en secondes.' },
        source: schemaRef('Source'),
      },
    },
    QuizBibliotheque: {
      type: 'object',
      required: [
        'id',
        'title',
        'description',
        'theme',
        'difficulty',
        'language',
        'audience',
        'source',
        'questionCount',
      ],
      properties: {
        id: { type: 'string', description: 'Identifiant du quiz dans le catalogue.' },
        title: { type: 'string' },
        description: { type: ['string', 'null'] },
        theme: { type: 'string', description: 'Identifiant du thème.' },
        difficulty: schemaRef('Difficulte'),
        language: { type: 'string', description: 'Code de la langue.' },
        audience: schemaRef('Public'),
        source: schemaRef('Source'),
        questionCount: { type: 'integer', minimum: 1, description: 'Nombre de questions.' },
      },
    },
    CriteresBibliotheque: {
      type: 'object',
      description: 'Critères facultatifs ; une valeur vide est ignorée.',
      properties: {
        theme: { type: 'string', maxLength: LIBRARY_LIMITS.filterText, description: 'Identifiant du thème.' },
        language: { type: 'string', maxLength: LIBRARY_LIMITS.filterText, description: 'Code de la langue.' },
        difficulty: schemaRef('Difficulte'),
        audience: schemaRef('Public'),
        search: {
          type: 'string',
          maxLength: LIBRARY_LIMITS.filterText,
          description: "Texte cherché dans l'énoncé, sans tenir compte de la casse ni des accents.",
        },
      },
    },
    TirageBibliotheque: {
      type: 'object',
      required: ['count'],
      properties: {
        filters: schemaRef('CriteresBibliotheque'),
        count: {
          type: 'integer',
          minimum: 1,
          maximum: LIBRARY_LIMITS.drawMax,
          description: "Nombre de questions voulues. Le tirage en rend moins si le catalogue n'en a pas assez.",
        },
        excludeIds: {
          type: 'array',
          maxItems: LIBRARY_LIMITS.excludeMax,
          items: NON_BLANK_ID,
          description: 'Identifiants de questions à écarter, par exemple celles déjà tirées.',
        },
      },
    },
    CompositionBibliotheque: {
      type: 'object',
      required: ['title', 'questionIds'],
      properties: {
        title: { type: 'string', minLength: 1, maxLength: LIMITS.title, description: 'Titre du nouveau quiz.' },
        questionIds: {
          type: 'array',
          minItems: 1,
          maxItems: LIBRARY_LIMITS.composeMax,
          uniqueItems: true,
          items: NON_BLANK_ID,
          description: "Questions du catalogue, dans l'ordre du quiz, chacune une fois.",
        },
      },
    },
    ImageEnvoyee: {
      type: 'object',
      required: ['url'],
      properties: {
        url: {
          type: 'string',
          pattern: UPLOAD_PATH_PATTERN,
          description:
            "Chemin de l'image sur l'instance, à passer dans le champ `media` d'une question ou `cover` d'un quiz.",
        },
      },
    },
    StatutDePartie: {
      type: 'string',
      enum: ['lobby', 'active', 'ended', 'abandoned'],
      description:
        "État de la partie : salle d'attente (`lobby`), en cours (`active`), terminée (`ended`) ou abandonnée faute d'activité (`abandoned`).",
    },
    Partie: {
      type: 'object',
      required: ['id', 'pin', 'status', 'startedAt', 'endedAt', 'quizId', 'quizTitle', 'playerCount'],
      properties: {
        id: uuid('Identifiant de la partie.'),
        pin: { type: 'string', description: 'Code que les joueurs ont saisi pour rejoindre la partie.' },
        status: schemaRef('StatutDePartie'),
        startedAt: nullableDateTime("Début de la partie, ou `null` si elle n'a pas commencé."),
        endedAt: nullableDateTime('Fin de la partie, ou `null`.'),
        quizId: uuid('Quiz joué.'),
        quizTitle: { type: 'string', description: 'Titre actuel du quiz joué.' },
        playerCount: { type: 'integer', minimum: 0, description: 'Nombre de joueurs.' },
      },
    },
    RapportDePartie: {
      type: 'object',
      required: ['session', 'questions', 'players'],
      properties: {
        session: {
          type: 'object',
          required: ['id', 'pin', 'status', 'startedAt', 'endedAt', 'quizId', 'quizTitle'],
          properties: {
            id: uuid('Identifiant de la partie.'),
            pin: { type: 'string' },
            status: schemaRef('StatutDePartie'),
            startedAt: nullableDateTime('Début de la partie, ou `null`.'),
            endedAt: nullableDateTime('Fin de la partie, ou `null`.'),
            quizId: uuid('Quiz joué.'),
            quizTitle: { type: 'string' },
          },
        },
        questions: {
          type: 'array',
          description: "Statistiques de chaque question du quiz, dans l'ordre du quiz, y compris sans réponse.",
          items: {
            type: 'object',
            required: [
              'questionId',
              'prompt',
              'type',
              'orderIndex',
              'answerCount',
              'correctCount',
              'avgTimeMs',
              'wordcloud',
              'poll',
              'qna',
            ],
            properties: {
              questionId: uuid('Identifiant de la question.'),
              prompt: { type: 'string' },
              type: schemaRef('TypeDeQuestion'),
              orderIndex: { type: 'integer', minimum: 0 },
              answerCount: {
                type: 'integer',
                minimum: 0,
                description:
                  'Réponses données ; pour un sondage, le nombre de votants ; 0 pour des questions de la salle, dont les votants sont dans `qna`.',
              },
              correctCount: {
                type: ['integer', 'null'],
                minimum: 0,
                description: 'Réponses justes ; `null` pour un nuage de mots, un sondage ou des questions de la salle.',
              },
              avgTimeMs: {
                type: ['number', 'null'],
                description:
                  'Temps de réponse moyen en millisecondes ; `null` sans réponse, et pour un nuage de mots, un sondage ou des questions de la salle.',
              },
              wordcloud: {
                description: 'Pour un nuage de mots, les mots proposés ; `null` pour les autres types.',
                anyOf: [
                  {
                    type: 'object',
                    required: ['participants', 'totalWords', 'words'],
                    properties: {
                      participants: { type: 'integer', minimum: 0, description: 'Joueurs ayant proposé un mot.' },
                      totalWords: {
                        type: 'integer',
                        minimum: 0,
                        description: 'Mots proposés, tous joueurs confondus.',
                      },
                      words: {
                        type: 'array',
                        description: 'Mots regroupés, du plus fréquent au moins fréquent.',
                        items: {
                          type: 'object',
                          required: ['text', 'count'],
                          properties: { text: { type: 'string' }, count: { type: 'integer', minimum: 1 } },
                        },
                      },
                    },
                  },
                  { type: 'null' },
                ],
              },
              poll: {
                description: 'Pour un sondage, la répartition des votes ; `null` pour les autres types.',
                anyOf: [
                  {
                    type: 'object',
                    required: ['voters', 'multiple', 'options'],
                    properties: {
                      voters: { type: 'integer', minimum: 0, description: 'Joueurs ayant voté.' },
                      multiple: { type: 'boolean', description: 'Vrai si plusieurs choix étaient permis.' },
                      options: {
                        type: 'array',
                        items: {
                          type: 'object',
                          required: ['label', 'votes'],
                          properties: { label: { type: 'string' }, votes: { type: 'integer', minimum: 0 } },
                        },
                      },
                    },
                  },
                  { type: 'null' },
                ],
              },
              qna: {
                description:
                  'Pour des questions de la salle, le classement des propositions retenues ; `null` pour les autres types. Une étape passée sans vote rend des compteurs à 0 et une liste vide.',
                anyOf: [
                  {
                    type: 'object',
                    required: ['received', 'voters', 'anonymous', 'items'],
                    properties: {
                      received: {
                        type: 'integer',
                        minimum: 0,
                        description:
                          "Propositions reçues pendant la saisie, y compris celles que l'animateur a retirées.",
                      },
                      voters: { type: 'integer', minimum: 0, description: 'Joueurs ayant voté.' },
                      anonymous: {
                        type: 'boolean',
                        description: "Vrai si l'étape était anonyme : aucun pseudo n'est alors rendu.",
                      },
                      items: {
                        type: 'array',
                        description:
                          "Propositions retenues pour le vote, de la plus votée à la moins votée, à égalité dans leur ordre d'arrivée. Les propositions retirées ne sont pas conservées.",
                        items: {
                          type: 'object',
                          required: ['rank', 'text', 'votes', 'nickname'],
                          properties: {
                            rank: { type: 'integer', minimum: 1, description: 'Rang, à partir de 1.' },
                            text: { type: 'string' },
                            votes: { type: 'integer', minimum: 0 },
                            nickname: {
                              type: ['string', 'null'],
                              description: "Pseudo de l'auteur, ou `null` si l'étape était anonyme.",
                            },
                          },
                        },
                      },
                    },
                  },
                  { type: 'null' },
                ],
              },
            },
          },
        },
        players: {
          type: 'array',
          description: 'Joueurs, du meilleur score au moins bon.',
          items: {
            type: 'object',
            required: ['playerId', 'nickname', 'totalScore', 'correctCount', 'answerCount'],
            properties: {
              playerId: uuid('Identifiant du joueur dans la partie.'),
              nickname: { type: 'string', maxLength: LIMITS.nickname, description: 'Pseudo choisi par le joueur.' },
              totalScore: { type: 'integer', description: 'Score final.' },
              correctCount: {
                type: 'integer',
                minimum: 0,
                description: 'Réponses justes, hors nuages de mots, sondages et questions de la salle.',
              },
              answerCount: {
                type: 'integer',
                minimum: 0,
                description: 'Réponses données, hors nuages de mots, sondages et questions de la salle.',
              },
            },
          },
        },
      },
    },
    Membre: {
      type: 'object',
      required: ['userId', 'email', 'name', 'role', 'createdAt'],
      properties: {
        userId: { type: 'string', description: "Identifiant de l'utilisateur." },
        email: { type: 'string' },
        name: { type: 'string' },
        role: schemaRef('Role'),
        createdAt: dateTime("Date d'arrivée dans l'espace."),
      },
    },
    ChangementDeRole: {
      type: 'object',
      required: ['role'],
      properties: { role: { ...schemaRef('Role'), description: 'Nouveau rôle.' } },
    },
    RoleAttribue: {
      type: 'object',
      required: ['userId', 'role'],
      properties: { userId: { type: 'string' }, role: schemaRef('Role') },
    },
    Invitation: {
      type: 'object',
      required: [
        'id',
        'tenantId',
        'email',
        'role',
        'invitedBy',
        'status',
        'expiresAt',
        'acceptedAt',
        'emailedAt',
        'createdAt',
      ],
      properties: {
        id: uuid("Identifiant de l'invitation."),
        tenantId: uuid('Espace auquel elle donne accès.'),
        email: { type: 'string', description: 'Adresse invitée.' },
        role: { type: 'string', enum: ['admin', 'member'], description: "Rôle donné à l'acceptation." },
        invitedBy: { type: 'string', description: "Utilisateur qui l'a créée ou renvoyée en dernier." },
        status: {
          type: 'string',
          enum: ['pending', 'accepted', 'revoked'],
          description: 'En attente (`pending`), acceptée (`accepted`) ou révoquée (`revoked`).',
        },
        expiresAt: dateTime("Fin de validité de l'invitation."),
        acceptedAt: nullableDateTime("Date d'acceptation, ou `null`."),
        emailedAt: nullableDateTime("Date du dernier envoi par e-mail réussi, ou `null` si aucun e-mail n'est parti."),
        createdAt: dateTime('Date de création.'),
      },
    },
    NouvelleInvitation: {
      type: 'object',
      required: ['email'],
      properties: {
        email: { type: 'string', format: 'email', maxLength: INVITATION_EMAIL_MAX, description: 'Adresse à inviter.' },
        role: {
          type: ['string', 'null'],
          enum: ['admin', 'member', null],
          default: 'member',
          description:
            "Rôle donné à l'acceptation, `member` si le champ est absent ou `null`. Toute autre valeur, `owner` compris, est refusée (400).",
        },
      },
    },
    InvitationEnvoyee: {
      type: 'object',
      required: ['invitation', 'emailSent'],
      properties: {
        invitation: {
          description: "L'invitation, avec son jeton.",
          allOf: [
            schemaRef('Invitation'),
            {
              type: 'object',
              required: ['token'],
              properties: {
                token: {
                  type: 'string',
                  description:
                    "Jeton de l'invitation. Il n'est rendu qu'à la création et au renvoi ; quiconque le détient peut accepter l'invitation.",
                },
              },
            },
          ],
        },
        emailSent: {
          type: 'boolean',
          description: "Vrai si l'e-mail d'invitation est parti. Faux sur une instance sans envoi d'e-mails.",
        },
        emailSkipped: {
          type: 'string',
          enum: ['inviter_unverified'],
          description:
            "Présent quand l'e-mail n'a pas été envoyé parce que l'adresse de l'auteur n'est pas confirmée (instance à plusieurs espaces, comme le service hébergé).",
        },
      },
    },
  }
}

const EXAMPLES = {
  invalidKey: { error: 'Clé API invalide, expirée ou révoquée.', code: INVALID_API_KEY },
  missingKey: { error: 'Non authentifié.' },
  insufficientScope: {
    error: "Cette clé API n'a pas les permissions nécessaires.",
    code: INSUFFICIENT_SCOPE,
    required: ['quizzes:write'],
  },
  terms: { ...TERMS_REQUIRED_BODY },
  otherTenant: { error: 'Accès refusé à ce tenant.' },
  otherWorkspace: { error: 'Accès refusé à ce workspace.' },
  quizQuota: { error: "Confirmez votre adresse e-mail pour créer d'autres quiz.", code: QUIZ_LIMIT_CODE },
  rateLimited: { error: 'Trop de requêtes avec cette clé API. Réessayez dans un instant.', code: RATE_LIMITED },
  ipRateLimited: { statusCode: 429, error: 'Too Many Requests', message: 'Rate limit exceeded, retry in 1 minute' },
} as const

const example = (summary: string, value: unknown): Example => ({ summary, value })

const RETRY_AFTER = {
  'Retry-After': {
    description: 'Nombre de secondes à attendre avant de réessayer.',
    schema: { type: 'integer', minimum: 0 },
  },
}

/** Réponse 403 : causes communes à toutes les routes, plus celles de l'opération. */
function forbidden(causes: string[], examples: Record<string, Example>): Response {
  return {
    description: text(...causes),
    content: { 'application/json': { schema: schemaRef('Erreur'), examples } },
  }
}

const ORIGIN_CAUSE =
  "Sans code, avant même la lecture de la clé : la requête porte un en-tête `Origin` étranger à l'instance, ou, sans `Origin`, un en-tête `Sec-Fetch-Site` qui vaut `cross-site` ou `same-site`. Un script n'envoie pas ces en-têtes ; un navigateur, si."

/**
 * Réponse 403 d'une opération qui modifie (`POST`, `PUT`, `PATCH`, `DELETE`) : la garde d'origine
 * (`origin-guard.ts`) refuse ces seules méthodes, d'où une cause et un exemple de plus.
 */
function forbiddenWrite(causes: string[], examples: Record<string, Example>): Response {
  return forbidden([...causes, ORIGIN_CAUSE], {
    ...examples,
    origin: example('Origine non autorisée', { error: 'Origine non autorisée.' }),
  })
}

const SCOPE_CAUSE =
  "`INSUFFICIENT_SCOPE` : la clé n'a pas les permissions de la route, ou plus le rôle qui les permet (un utilisateur devenu simple membre perd `workspace:manage`). Le champ `required` liste les permissions exigées."
const TERMS_CAUSE =
  "`TERMS_ACCEPTANCE_REQUIRED` : l'instance a publié de nouvelles conditions d'utilisation que le propriétaire de la clé n'a pas encore acceptées. Il doit se connecter à l'application pour les accepter."
const TENANT_CAUSE = "Sans code : l'en-tête facultatif `x-tenant-id` désigne un autre espace que celui de la clé."
const WORKSPACE_CAUSE = 'Sans code : le paramètre `tenantId` désigne un autre espace que celui de la clé.'
const UNVERIFIED_QUIZ_CAUSE = `\`${QUIZ_LIMIT_CODE}\` : sur une instance à plusieurs espaces qui envoie des e-mails, comme le service hébergé, un compte à l'adresse non confirmée ne possède qu'un quiz actif. Il doit confirmer son adresse pour en créer d'autres.`

/** Plafond de quiz par espace : cause et exemple du refus, rien si l'instance n'en a pas. */
function workspaceCapRefusal(max: number | null): { causes: string[]; examples: Record<string, Example> } {
  if (max === null) return { causes: [], examples: {} }
  return {
    causes: [
      `\`${WORKSPACE_QUIZ_LIMIT_CODE}\` : l'espace compte déjà ${max} quiz, archivés compris, le maximum de cette instance. Supprimez des quiz pour en créer d'autres.`,
    ],
    examples: {
      workspaceCap: example("Plafond de l'espace", {
        error: `Cet espace a atteint le nombre maximal de quiz (${max}). Supprimez des quiz pour en créer d'autres.`,
        code: WORKSPACE_QUIZ_LIMIT_CODE,
      }),
    },
  }
}

const COMMON_FORBIDDEN_EXAMPLES = {
  insufficientScope: example('Permission manquante', EXAMPLES.insufficientScope),
  terms: example("Conditions d'utilisation à accepter", EXAMPLES.terms),
}

function responses(context: DocumentContext): Record<string, Response> {
  const tenantExamples = { ...COMMON_FORBIDDEN_EXAMPLES, otherTenant: example('Autre espace', EXAMPLES.otherTenant) }
  const workspaceExamples = {
    ...COMMON_FORBIDDEN_EXAMPLES,
    otherWorkspace: example('Autre espace', EXAMPLES.otherWorkspace),
  }
  const workspaceCap = workspaceCapRefusal(context.quizMaxPerWorkspace)
  const rateLimitCauses = [
    `\`RATE_LIMITED\` : la clé a dépassé sa limite de ${context.rateLimitPerMinute} requêtes par minute. La requête n'a pas été traitée.`,
    "Sans code, avec les champs `statusCode` et `message` : la limite générale par adresse IP, qui s'applique en plus, est dépassée.",
  ]
  const rateLimitExamples = {
    key: example('Limite de la clé', EXAMPLES.rateLimited),
    ip: example("Limite de l'adresse IP", EXAMPLES.ipRateLimited),
  }
  return {
    CleInvalide: {
      description: text(
        "`INVALID_API_KEY`, avec l'en-tête `WWW-Authenticate: Bearer` : l'en-tête `Authorization` porte le schéma `Bearer`, mais la clé est vide, inconnue, expirée ou révoquée, ou son propriétaire n'a plus accès à l'espace. Les causes ne sont volontairement pas distinguées.",
        "Sans code ni `WWW-Authenticate` : la requête n'a pas d'en-tête `Authorization`, ou il porte un autre schéma que `Bearer` (`Basic`, par exemple). La route cherche alors une session de l'application et n'en trouve pas.",
      ),
      headers: {
        'WWW-Authenticate': {
          description: 'Seulement avec `INVALID_API_KEY`, et vaut alors `Bearer`.',
          schema: { type: 'string', const: 'Bearer' },
        },
      },
      content: {
        'application/json': {
          schema: schemaRef('Erreur'),
          examples: {
            invalidKey: example('Clé invalide, expirée ou révoquée', EXAMPLES.invalidKey),
            missingKey: example('Aucune clé dans la requête', EXAMPLES.missingKey),
          },
        },
      },
    },
    LimiteDeDebit: {
      description: text(...rateLimitCauses),
      headers: RETRY_AFTER,
      content: { 'application/json': { schema: schemaRef('Erreur'), examples: rateLimitExamples } },
    },
    LimiteDeDebitInvitations: {
      description: text(
        ...rateLimitCauses,
        "Sans code : plus de 20 invitations créées ou renvoyées en une heure par l'utilisateur, toutes routes confondues.",
      ),
      headers: RETRY_AFTER,
      content: {
        'application/json': {
          schema: schemaRef('Erreur'),
          examples: {
            ...rateLimitExamples,
            invitations: example("Trop d'invitations", {
              error: "Trop d'invitations envoyées en une heure. Réessayez plus tard.",
            }),
          },
        },
      },
    },
    ConditionsAAccepter: forbidden([TERMS_CAUSE], { terms: COMMON_FORBIDDEN_EXAMPLES.terms }),
    PermissionsInsuffisantes: forbidden([SCOPE_CAUSE, TERMS_CAUSE], COMMON_FORBIDDEN_EXAMPLES),
    PermissionsInsuffisantesEcriture: forbiddenWrite([SCOPE_CAUSE, TERMS_CAUSE], COMMON_FORBIDDEN_EXAMPLES),
    AccesRefuse: forbidden([SCOPE_CAUSE, TERMS_CAUSE, TENANT_CAUSE], tenantExamples),
    AccesRefuseEcriture: forbiddenWrite([SCOPE_CAUSE, TERMS_CAUSE, TENANT_CAUSE], tenantExamples),
    AccesRefuseCreation: forbiddenWrite(
      [SCOPE_CAUSE, TERMS_CAUSE, TENANT_CAUSE, UNVERIFIED_QUIZ_CAUSE, ...workspaceCap.causes],
      { ...tenantExamples, quota: example('Adresse non confirmée', EXAMPLES.quizQuota), ...workspaceCap.examples },
    ),
    AccesRefuseRestauration: forbiddenWrite([SCOPE_CAUSE, TERMS_CAUSE, TENANT_CAUSE, UNVERIFIED_QUIZ_CAUSE], {
      ...tenantExamples,
      quota: example('Adresse non confirmée', EXAMPLES.quizQuota),
    }),
    AccesRefuseImage: forbiddenWrite(
      [
        SCOPE_CAUSE,
        TERMS_CAUSE,
        TENANT_CAUSE,
        `Sans code : l'espace d'images de l'espace de travail est plein ou compte déjà ${MEDIA_MAX_FILES} images, ou, pour un compte à l'adresse non confirmée, son espace réduit est plein. Ce plafond ne s'applique que sur une instance à plusieurs espaces, comme le service hébergé.`,
      ],
      {
        ...tenantExamples,
        unverified: example('Adresse non confirmée', {
          error: "Confirmez votre adresse e-mail pour envoyer d'autres images.",
        }),
        // Même arrondi que le message du serveur (`mediaQuotaRefusal`).
        full: example('Espace plein', {
          error: `Espace images du workspace plein (${Math.round(context.mediaQuotaBytes / (1024 * 1024))} Mo max).`,
        }),
      },
    ),
    AccesRefuseEspace: forbidden([SCOPE_CAUSE, TERMS_CAUSE, WORKSPACE_CAUSE], workspaceExamples),
    AccesRefuseEspaceEcriture: forbiddenWrite([SCOPE_CAUSE, TERMS_CAUSE, WORKSPACE_CAUSE], workspaceExamples),
    AccesRefuseMembre: forbiddenWrite(
      [
        SCOPE_CAUSE,
        TERMS_CAUSE,
        WORKSPACE_CAUSE,
        "Sans code : seul un propriétaire peut nommer un propriétaire ou changer le rôle d'un propriétaire. Un administrateur reçoit ce refus.",
      ],
      {
        ...workspaceExamples,
        ownerOnly: example('Réservé aux propriétaires', { error: 'Seul un owner peut gérer les rôles owner.' }),
      },
    ),
    AccesRefuseRetrait: forbiddenWrite(
      [
        SCOPE_CAUSE,
        TERMS_CAUSE,
        WORKSPACE_CAUSE,
        'Sans code : seul un propriétaire peut retirer un propriétaire. Un administrateur reçoit ce refus.',
      ],
      {
        ...workspaceExamples,
        ownerOnly: example('Réservé aux propriétaires', { error: 'Seul un owner peut retirer un owner.' }),
      },
    ),
  }
}

export const INVITATION_DAYS = Math.round(INVITATION_TTL_MS / 86_400_000)

export function buildComponents(context: DocumentContext) {
  return {
    securitySchemes: {
      apiKey: {
        type: 'http' as const,
        scheme: 'bearer' as const,
        description: text(
          "Clé API créée dans l'application, sur l'écran « Accès API et IA ». Elle commence par `pengou_` et se passe dans l'en-tête `Authorization: Bearer pengou_...`, jamais dans l'adresse.",
          "Une clé est liée à un seul espace de travail et ne donne jamais plus de droits que son propriétaire n'en a dans cet espace.",
        ),
      },
    },
    schemas: schemas(),
    responses: responses(context),
  }
}
