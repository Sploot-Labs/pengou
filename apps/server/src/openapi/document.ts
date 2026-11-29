import { SCOPE_LABELS } from '@splootlabs/shared'
import { INTERNAL_ERROR_MESSAGE } from '../app.js'
import { buildComponents } from './components.js'
import { text } from './helpers.js'
import { accountPaths } from './paths/account.js'
import { libraryPaths } from './paths/library.js'
import { mediaPaths } from './paths/media.js'
import { questionPaths } from './paths/questions.js'
import { quizPaths } from './paths/quizzes.js'
import { reportPaths } from './paths/reports.js'
import { workspacePaths } from './paths/workspace.js'
import { TAG_NAMES, type OpenApiDocument, type TagName } from './types.js'

/**
 * Version du contrat d'API décrit par ce document, pas celle de l'application. Majeure pour un
 * changement incompatible du périmètre stable (route retirée, champ renommé ou supprimé, permission
 * exigée modifiée, code d'erreur changé), mineure pour un ajout compatible, correctif pour une
 * description corrigée sans changement de comportement. Règle et historique : `docs/api.md`,
 * « Version du contrat ». `contract.test.ts` échoue dès que le contrat ou ce numéro change, pour
 * que la décision soit prise au moment de la modification.
 */
export const API_VERSION = '1.0.0'

export type BuildOptions = {
  /** Adresse publique de l'instance (`BETTER_AUTH_URL`), sans `/api`. */
  baseUrl: string
  /** Requêtes par minute et par clé (`API_RATE_LIMIT_PER_MINUTE`). */
  rateLimitPerMinute: number
  /** Plafond de quiz par espace (`QUIZ_MAX_PER_WORKSPACE`), `null` sans plafond. */
  quizMaxPerWorkspace: number | null
  /** Espace d'images d'un espace de travail, en octets (`MEDIA_QUOTA_MB`). */
  mediaQuotaBytes: number
}

const TAG_DESCRIPTIONS: Record<TagName, string> = {
  Compte: "La clé elle-même : à qui elle appartient et ce qu'elle permet.",
  Quiz: "Les quiz de l'espace : création, lecture, modification, archivage et suppression.",
  Questions: "Les questions d'un quiz, de tous les types : ajout, modification, suppression et ordre.",
  Bibliothèque:
    'Le catalogue de questions et de quiz tout prêts, commun à tous les espaces : recherche, tirage au hasard, et copie dans votre espace.',
  Images: "L'envoi des images qui illustrent les questions et les quiz.",
  'Rapports de partie': 'Les résultats des parties jouées : liste, rapport détaillé et export CSV.',
  'Espace de travail': "Les membres de l'espace et les invitations, pour un propriétaire ou un administrateur.",
}

/**
 * Description OpenAPI 3.1 des routes ouvertes aux clés API, écrite à la main. Les bornes, le
 * catalogue des permissions et les contenus de question viennent du code ; `openapi/*.test.ts`
 * vérifie le reste contre l'inventaire des routes et contre les réponses réelles.
 */
export function buildOpenApiDocument(options: BuildOptions): OpenApiDocument {
  const baseUrl = options.baseUrl.replace(/\/+$/, '')
  const context = {
    rateLimitPerMinute: options.rateLimitPerMinute,
    quizMaxPerWorkspace: options.quizMaxPerWorkspace,
    mediaQuotaBytes: options.mediaQuotaBytes,
  }
  return {
    openapi: '3.1.0',
    info: {
      title: 'API de Pengou',
      version: API_VERSION,
      description: text(
        "L'API de Pengou pilote vos quiz depuis un script ou un outil d'automatisation : créer des quiz et leurs questions, puiser dans la bibliothèque, envoyer des images, lire les rapports de partie et gérer les membres de l'espace. Les parties en direct se jouent dans l'application et n'en font pas partie.",
        "Chaque requête porte une clé API dans l'en-tête `Authorization: Bearer pengou_...`. Une clé est liée à un espace de travail et porte des permissions ; chaque opération indique celles qu'elle exige. L'en-tête `x-tenant-id` est inutile, la clé désignant déjà son espace.",
        'Une requête qui modifie des données (`POST`, `PUT`, `PATCH` ou `DELETE`) et porte un en-tête `Origin` étranger à l\'instance, ou, sans `Origin`, un en-tête `Sec-Fetch-Site` qui vaut `cross-site` ou `same-site`, est refusée avant même la lecture de la clé : 403 `{"error": "Origine non autorisée."}`, même avec une clé valide. Un script n\'envoie pas ces en-têtes ; un navigateur, si.',
        'Les corps de requête et de réponse sont en JSON, sauf l\'envoi d\'image et l\'export CSV. Pour toute opération, suppressions comprises, un corps JSON est lu dès que la requête porte l\'en-tête `content-type: application/json` : n\'envoyez cet en-tête qu\'avec un corps. Un corps vide (`FST_ERR_CTP_EMPTY_JSON_BODY`) ou mal formé (`FST_ERR_CTP_INVALID_JSON_BODY`) est refusé (400) avant même d\'atteindre l\'opération, et un corps de plus de 1 Mio (1 048 576 octets) l\'est aussi (413, `FST_ERR_CTP_BODY_TOO_LARGE`). Ces refus sont en anglais, de la forme `{"statusCode": 400, "code": "FST_ERR_...", "error": "Bad Request", "message": "..."}`.',
        'Les longueurs maximales des textes (titre, description, énoncé, texte alternatif, libellés, critères de recherche...) se comptent en unités UTF-16, comme `String.length` en JavaScript, et non en caractères : un émoji en compte souvent deux. Le mot-clé `maxLength` des schémas, qui compte des caractères, peut donc laisser passer un texte que le serveur refuse (400).',
        `Les autres erreurs ont la forme \`{"error": "message", "code": "CODE"}\` : le message est en français par défaut, en anglais ou en espagnol quand la requête le demande par l'en-tête \`Accept-Language\` (\`en\` ou \`es\`) ; le code, quand il est présent, est stable et ne dépend pas de la langue. Exception : la limite générale par adresse IP répond elle aussi en anglais, sans code (voir les réponses 429). Une erreur interne du serveur répond 500, sans code ni détail : \`{"error": "${INTERNAL_ERROR_MESSAGE}"}\`. Chaque clé est limitée à ${options.rateLimitPerMinute} requêtes par minute. Des champs peuvent s'ajouter aux réponses sans préavis : ignorez ceux que vous ne connaissez pas.`,
      ),
    },
    servers: [{ url: baseUrl }],
    tags: TAG_NAMES.map((name) => ({ name, description: TAG_DESCRIPTIONS[name] })),
    paths: {
      ...accountPaths(),
      ...quizPaths(),
      ...questionPaths(),
      ...libraryPaths(),
      ...mediaPaths(),
      ...reportPaths(),
      ...workspacePaths(baseUrl),
    },
    components: buildComponents(context),
    'x-pengou-scope-labels': { ...SCOPE_LABELS },
  }
}
