import type { Lang } from '@splootlabs/shared/i18n'
import type { OpenApiDocument } from '../types.js'
import { openApiEn } from './en.js'
import { openApiEs } from './es.js'

/**
 * Traduction de la description OpenAPI. Le document est écrit en français (`openapi/document.ts`) ;
 * ses textes destinés au lecteur sont traduits à la sortie, d'après un catalogue dont les clés sont
 * les textes français exacts, comme pour les messages du serveur (`i18n/catalog.ts`). La structure,
 * les schémas, les exemples et tout ce qu'un outil lit ne changent pas d'une langue à l'autre.
 *
 * Un texte qui porte un réglage de l'instance (limite de débit, plafond de quiz, quota d'images,
 * adresse publique) a pour clé un gabarit à marqueurs `{{nom}}` : la valeur réelle est retrouvée dans
 * le texte français et reportée dans la traduction. Les accolades doubles évitent toute confusion avec
 * les `{paramètre}` de chemin et le JSON que citent les descriptions.
 */
export const openApiCatalog: Record<Exclude<Lang, 'fr'>, Readonly<Record<string, string>>> = {
  en: openApiEn,
  es: openApiEs,
}

/** Propriétés dont la valeur est un texte destiné au lecteur. */
const TEXT_KEYS = new Set(['description', 'summary', 'title'])

/** Objets dont les clés sont des noms (de propriété, de schéma, de réponse, de chemin), jamais des mots-clés. */
const NAME_MAPS = new Set([
  'properties',
  'patternProperties',
  '$defs',
  'schemas',
  'responses',
  'parameters',
  'headers',
  'securitySchemes',
  'paths',
  'content',
  'encoding',
])

/** Données d'exemple et valeurs littérales : recopiées telles quelles, jamais traduites. */
const LITERAL_KEYS = new Set(['example', 'default', 'const', 'enum'])

/** Libellés des permissions, par permission. */
const SCOPE_LABELS_KEY = 'x-pengou-scope-labels'

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

/**
 * Copie du document où chaque texte destiné au lecteur est passé par `tr` : descriptions, résumés,
 * titres, noms des rubriques (à leur déclaration et sur chaque opération), résumés des exemples nommés
 * et libellés des permissions. Tout le reste est recopié.
 */
export function mapTexts(document: unknown, tr: (text: string) => string): unknown {
  const text = (value: unknown): unknown => (typeof value === 'string' ? tr(value) : value)

  const visitExamples = (value: unknown): unknown => {
    // Exemples nommés d'un contenu : `{ nom: { summary, description, value } }`. Un tableau est la liste
    // de valeurs d'exemple d'un schéma, donc des données.
    if (!isRecord(value)) return value
    return Object.fromEntries(
      Object.entries(value).map(([name, example]) => {
        if (!isRecord(example)) return [name, example]
        const copy: Record<string, unknown> = { ...example }
        if ('summary' in copy) copy.summary = text(copy.summary)
        if ('description' in copy) copy.description = text(copy.description)
        return [name, copy]
      }),
    )
  }

  const visitObject = (object: Record<string, unknown>): Record<string, unknown> => {
    const out: Record<string, unknown> = {}
    for (const [key, value] of Object.entries(object)) {
      if (LITERAL_KEYS.has(key)) out[key] = value
      else if (key === 'examples') out[key] = visitExamples(value)
      else if (key === SCOPE_LABELS_KEY && isRecord(value)) {
        out[key] = Object.fromEntries(Object.entries(value).map(([scope, label]) => [scope, text(label)]))
      } else if (NAME_MAPS.has(key) && isRecord(value)) {
        out[key] = Object.fromEntries(Object.entries(value).map(([name, child]) => [name, visit(child, null)]))
      } else if (TEXT_KEYS.has(key) && typeof value === 'string') out[key] = tr(value)
      else out[key] = visit(value, key)
    }
    return out
  }

  const visit = (node: unknown, key: string | null): unknown => {
    if (Array.isArray(node)) {
      // `tags` : noms des rubriques d'une opération, ou déclarations `{ name, description }` du document.
      if (key === 'tags') {
        return node.map((item) => {
          if (typeof item === 'string') return tr(item)
          if (!isRecord(item)) return item
          const tag = visitObject(item)
          return 'name' in tag ? { ...tag, name: text(tag.name) } : tag
        })
      }
      return node.map((item) => visit(item, null))
    }
    return isRecord(node) ? visitObject(node) : node
  }

  return visit(document, null)
}

/** Textes destinés au lecteur, sans doublon, dans l'ordre du document. */
export function collectTexts(document: unknown): string[] {
  const seen = new Set<string>()
  mapTexts(document, (text) => {
    seen.add(text)
    return text
  })
  return [...seen]
}

const MARKER = /\{\{(\w+)\}\}/g

type Pattern = { key: string; names: string[]; regex: RegExp }

/** Clés à marqueurs compilées : texte échappé, chaque `{{nom}}` capturant `(.+?)`, ancré. */
function compilePatterns(keys: readonly string[]): Pattern[] {
  return keys
    .filter((key) => key.includes('{{'))
    .map((key) => {
      const names: string[] = []
      const source = key
        .split(/(\{\{\w+\}\})/)
        .map((part) => {
          const marker = /^\{\{(\w+)\}\}$/.exec(part)
          if (marker) {
            names.push(marker[1] as string)
            return '(.+?)'
          }
          return part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
        })
        .join('')
      return { key, names, regex: new RegExp(`^${source}$`, 's') }
    })
}

const patterns: Record<Exclude<Lang, 'fr'>, Pattern[]> = {
  en: compilePatterns(Object.keys(openApiEn)),
  es: compilePatterns(Object.keys(openApiEs)),
}

/** Clé du catalogue qui couvre ce texte français (exacte, ou gabarit à marqueurs), sinon `null`. */
export function catalogKeyOf(text: string, lang: Exclude<Lang, 'fr'>): string | null {
  if (Object.hasOwn(openApiCatalog[lang], text)) return text
  return patterns[lang].find(({ regex }) => regex.test(text))?.key ?? null
}

/** Traduction d'un texte français de la description, ou `null` si le catalogue ne le connaît pas. */
export function translateOpenApiText(text: string, lang: Exclude<Lang, 'fr'>): string | null {
  const catalog = openApiCatalog[lang]
  if (Object.hasOwn(catalog, text)) return catalog[text] as string
  for (const { key, names, regex } of patterns[lang]) {
    const match = regex.exec(text)
    if (!match) continue
    const values = new Map(names.map((name, index) => [name, match[index + 1] as string]))
    return (catalog[key] as string).replace(MARKER, (whole, name: string) => values.get(name) ?? whole)
  }
  return null
}

/**
 * Le document dans la langue demandée. En français, il est rendu tel quel ; un texte absent du
 * catalogue reste en français plutôt que de disparaître (`localize.test.ts` vérifie qu'il n'y en a pas).
 */
export function localizeOpenApiDocument(document: OpenApiDocument, lang: Lang): unknown {
  if (lang === 'fr') return document
  return mapTexts(document, (text) => translateOpenApiText(text, lang) ?? text)
}
