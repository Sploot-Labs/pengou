import { z } from 'zod'
import { questionPayloadSchemas, questionTypes, type QuestionType } from '@splootlabs/quiz'
import type { JsonSchema } from './types.js'

/** Types de question, dans l'ordre du registre. */
export const QUESTION_TYPES = Object.keys(questionTypes) as QuestionType[]

/** Libellé de chaque type, titre de sa variante dans le document. */
export const QUESTION_TYPE_TITLES: Record<QuestionType, string> = {
  mcq: 'Choix multiples',
  truefalse: 'Vrai ou faux',
  text: 'Réponse libre',
  slider: 'Curseur',
  wordcloud: 'Nuage de mots',
  poll: 'Sondage',
  qna: 'Questions de la salle',
}

/** Nom du schéma de contenu de chaque type dans `components.schemas`. */
export const CONTENT_SCHEMA_NAMES: Record<QuestionType, string> = {
  mcq: 'ContenuChoixMultiples',
  truefalse: 'ContenuVraiOuFaux',
  text: 'ContenuReponseLibre',
  slider: 'ContenuCurseur',
  wordcloud: 'ContenuNuageDeMots',
  poll: 'ContenuSondage',
  qna: 'ContenuQuestionsDeLaSalle',
}

/**
 * Ce que le schéma JSON ne sait pas dire (règles croisées des `refine` de zod) et le sens de chaque
 * champ. Une propriété citée ici doit exister dans le schéma zod : `contentSchemas` lève sinon.
 */
const CONTENT_TEXTS: Record<QuestionType, { description: string; properties: Record<string, string> }> = {
  mcq: {
    description:
      'Question à choix multiples : de 2 à 6 options, dont au moins une correcte. Le joueur choisit une option, et sa réponse est juste si cette option est correcte.',
    properties: {
      options: "Options proposées aux joueurs, dans l'ordre d'affichage. Au moins une doit être correcte.",
    },
  },
  truefalse: {
    description: 'Affirmation à juger vraie ou fausse.',
    properties: { correct: "Vrai si l'affirmation est vraie." },
  },
  text: {
    description:
      'Réponse libre saisie par les joueurs, comparée aux réponses acceptées sans tenir compte des accents ni, par défaut, de la casse.',
    properties: {
      answers: 'Réponses acceptées, de 1 à 20.',
      caseSensitive: 'Vrai pour que la casse compte dans la comparaison.',
    },
  },
  slider: {
    description:
      'Valeur numérique à placer sur un curseur. `min` doit être inférieur à `max`, et `correct` compris entre les deux.',
    properties: {
      min: 'Borne basse du curseur.',
      max: 'Borne haute du curseur, supérieure à `min`.',
      correct: 'Bonne réponse, entre `min` et `max`.',
      step: 'Pas du curseur, strictement positif. Facultatif.',
    },
  },
  wordcloud: {
    description:
      'Nuage de mots : les joueurs proposent des mots, sans bonne réponse ni points. Le contenu est un objet vide.',
    properties: {},
  },
  poll: {
    description: 'Sondage : de 2 à 6 options, sans bonne réponse ni points.',
    properties: {
      options: "Options proposées aux joueurs, dans l'ordre d'affichage.",
      multiple: 'Vrai pour autoriser plusieurs choix par joueur.',
    },
  },
  qna: {
    description:
      "Questions de la salle : les joueurs proposent des textes (200 caractères au plus, 3 par joueur et 500 par partie), l'animateur prépare la liste, puis les joueurs votent pour 3 propositions au plus ; sans bonne réponse ni points. Le `timeLimit` de la question est la durée de la saisie. Tous les champs du contenu sont facultatifs : un objet vide donne les valeurs par défaut.",
    properties: {
      moderation:
        "`validated` : une proposition ne s'affiche qu'une fois retenue par l'animateur. `direct` : elle s'affiche dès son arrivée, et l'animateur peut la retirer. Par défaut `validated`.",
      anonymous:
        "Vrai pour que rien ne relie une proposition à son auteur une fois l'étape terminée ; faux pour afficher le pseudo de l'auteur à côté de sa proposition, dans la partie, le rapport et l'export. Par défaut vrai.",
      voteTimeLimit: 'Durée du vote, en secondes, de 10 à 600. Par défaut 60.',
    },
  },
}

/** Nom du schéma de contenu de chaque type tel que les réponses le rendent. */
export const RENDERED_CONTENT_SCHEMA_NAMES = Object.fromEntries(
  QUESTION_TYPES.map((type) => [type, `${CONTENT_SCHEMA_NAMES[type]}Rendu`]),
) as Record<QuestionType, string>

/**
 * Ferme (`additionalProperties: false`) ou ouvre (mot-clé retiré) chaque objet du schéma.
 *
 * Fermés, pour les corps de requête : c'est ce qui rend les variantes exclusives (un contenu de
 * sondage n'est pas aussi un contenu de choix multiples, un objet non vide n'est pas un nuage de
 * mots), à une exception près : l'objet vide, nuage de mots ou questions de la salle aux valeurs par
 * défaut. Le serveur, lui, ignore les champs inconnus.
 *
 * Ouverts, pour les réponses : un contenu peut gagner un champ sans casser un client qui les
 * valide, comme le promet la description générale.
 */
function setObjectsClosed(schema: unknown, closed: boolean): unknown {
  if (Array.isArray(schema)) return schema.map((item) => setObjectsClosed(item, closed))
  if (schema === null || typeof schema !== 'object') return schema
  const out: JsonSchema = {}
  for (const [key, value] of Object.entries(schema)) {
    if (key === 'additionalProperties') continue
    if (key === 'properties' && value && typeof value === 'object') {
      out.properties = Object.fromEntries(
        Object.entries(value).map(([name, sub]) => [name, setObjectsClosed(sub, closed)]),
      )
    } else {
      out[key] = setObjectsClosed(value, closed)
    }
  }
  if (closed && out.type === 'object') out.additionalProperties = false
  return out
}

/**
 * Schéma du contenu d'un type, converti depuis son schéma zod. `request` : l'entrée acceptée par
 * l'API (`io: 'input'`, champs à valeur par défaut facultatifs), objets fermés. `response` : la
 * sortie que l'API rend (`io: 'output'` : `caseSensitive` et `multiple`, toujours rendus, y sont
 * obligatoires), objets ouverts.
 */
function contentSchema(type: QuestionType, use: 'request' | 'response'): JsonSchema {
  const { $schema: _dialect, ...converted } = z.toJSONSchema(questionPayloadSchemas[type], {
    io: use === 'request' ? 'input' : 'output',
    target: 'draft-2020-12',
  }) as JsonSchema
  const shaped = setObjectsClosed(converted, use === 'request') as JsonSchema
  const properties = (shaped.properties ?? {}) as Record<string, JsonSchema>
  const texts = CONTENT_TEXTS[type]
  for (const [name, description] of Object.entries(texts.properties)) {
    const property = properties[name]
    if (!property) throw new Error(`Contenu ${type} : propriété ${name} absente du schéma zod.`)
    properties[name] = { description, ...property }
  }
  return { title: QUESTION_TYPE_TITLES[type], description: texts.description, ...shaped }
}

/** Schémas des contenus par type, de requête puis de réponse, nommés comme dans `components.schemas`. */
export function contentSchemas(): Record<string, JsonSchema> {
  return Object.fromEntries([
    ...QUESTION_TYPES.map((type) => [CONTENT_SCHEMA_NAMES[type], contentSchema(type, 'request')]),
    ...QUESTION_TYPES.map((type) => [RENDERED_CONTENT_SCHEMA_NAMES[type], contentSchema(type, 'response')]),
  ])
}

/**
 * Lie le contenu rendu au type de la question (`if`/`then` par type) : ouverts, les schémas de
 * contenu ne sont plus exclusifs (un nuage de mots accepte tout objet), c'est donc le champ `type`
 * qui désigne celui qui s'applique.
 */
export function renderedPayloadByType(): JsonSchema[] {
  return QUESTION_TYPES.map((type) => ({
    if: { properties: { type: { const: type } }, required: ['type'] },
    // biome-ignore lint/suspicious/noThenProperty: mot-clé `then` de JSON Schema, pas une promesse.
    then: { properties: { payload: { $ref: `#/components/schemas/${RENDERED_CONTENT_SCHEMA_NAMES[type]}` } } },
  }))
}

/** Un contenu valide par type, repris des exemples de `docs/api.md`. */
export const CONTENT_EXAMPLES: Record<QuestionType, unknown> = {
  mcq: {
    options: [
      { label: 'Lyon', correct: false },
      { label: 'Paris', correct: true },
      { label: 'Lille', correct: false },
    ],
  },
  truefalse: { correct: false },
  text: { answers: ['Pacifique', 'océan Pacifique'], caseSensitive: false },
  slider: { min: 1900, max: 1950, correct: 1930, step: 1 },
  wordcloud: {},
  poll: { options: [{ label: 'Mardi' }, { label: 'Jeudi' }], multiple: false },
  qna: { moderation: 'validated', anonymous: true, voteTimeLimit: 60 },
}
