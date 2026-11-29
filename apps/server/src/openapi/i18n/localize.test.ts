import { describe, expect, it } from 'vitest'
import { buildOpenApiDocument, type BuildOptions } from '../document.js'
import {
  catalogKeyOf,
  collectTexts,
  localizeOpenApiDocument,
  mapTexts,
  openApiCatalog,
  translateOpenApiText,
} from './localize.js'

// Garde-fou de la traduction de la description OpenAPI : aucun texte du document n'échappe aux
// catalogues, quels que soient les réglages de l'instance, et la traduction ne touche qu'aux textes.

const LANGS = ['en', 'es'] as const

const base: BuildOptions = {
  baseUrl: 'https://quiz.example.org',
  rateLimitPerMinute: 77,
  quizMaxPerWorkspace: 500,
  mediaQuotaBytes: 42 * 1024 * 1024,
}

/** Jeux de réglages : chacun peut faire apparaître des textes que les autres n'ont pas. */
const variants: Record<string, BuildOptions> = {
  'réglages de test': base,
  'autres valeurs': {
    baseUrl: 'https://autre.example.net',
    rateLimitPerMinute: 1234,
    quizMaxPerWorkspace: 9,
    mediaQuotaBytes: 3 * 1024 * 1024,
  },
  'sans plafond de quiz': { ...base, quizMaxPerWorkspace: null },
}

const documents = Object.entries(variants).map(([name, options]) => ({ name, document: buildOpenApiDocument(options) }))

/**
 * Segments de code (entre accents graves) d'un texte, sans doublon et triés. Un substituant entre
 * chevrons (`<jeton>`, `<adresse>`) est un mot pour le lecteur, pas du code : il se traduit, et il est
 * ramené à `<>` pour la comparaison.
 */
function codeSpans(text: string): string[] {
  return [...new Set([...text.matchAll(/`[^`]*`/g)].map((m) => m[0].replace(/<[^<>`\s]+>/g, '<>')))].sort()
}

function markers(text: string): string[] {
  return [...new Set([...text.matchAll(/\{\{(\w+)\}\}/g)].map((m) => m[1] as string))].sort()
}

describe('catalogues de la description OpenAPI', () => {
  it('traduisent chaque texte du document, quels que soient les réglages', () => {
    const missing: string[] = []
    for (const lang of LANGS) {
      for (const { name, document } of documents) {
        for (const text of collectTexts(document)) {
          if (translateOpenApiText(text, lang) === null) missing.push(`${lang} (${name}) : ${text.slice(0, 120)}`)
        }
      }
    }
    expect(missing).toEqual([])
  })

  it('ne gardent aucune clé que le document ne contient plus', () => {
    const stale: string[] = []
    for (const lang of LANGS) {
      const used = new Set<string>()
      for (const { document } of documents) {
        for (const text of collectTexts(document)) {
          const key = catalogKeyOf(text, lang)
          if (key !== null) used.add(key)
        }
      }
      for (const key of Object.keys(openApiCatalog[lang])) {
        if (!used.has(key)) stale.push(`${lang} : ${key.slice(0, 120)}`)
      }
    }
    expect(stale).toEqual([])
  })

  it('ont les mêmes clés en anglais et en espagnol', () => {
    expect(Object.keys(openApiCatalog.es).sort()).toEqual(Object.keys(openApiCatalog.en).sort())
  })

  it('gardent les marqueurs et les segments de code de la clé française', () => {
    const faulty: string[] = []
    for (const lang of LANGS) {
      for (const [key, value] of Object.entries(openApiCatalog[lang])) {
        if (markers(value).join(',') !== markers(key).join(','))
          faulty.push(`${lang}, marqueurs : ${key.slice(0, 100)}`)
        // Le code (noms de champs, en-têtes, valeurs, extraits JSON) ne se traduit pas.
        if (codeSpans(value).join('\n') !== codeSpans(key).join('\n'))
          faulty.push(`${lang}, code : ${key.slice(0, 100)}`)
      }
    }
    expect(faulty).toEqual([])
  })

  it('respectent la typographie : texte non vide, ni tiret long, ni gras, ni apostrophe courbe', () => {
    const faulty: string[] = []
    for (const lang of LANGS) {
      for (const [key, value] of Object.entries(openApiCatalog[lang])) {
        if (!value.trim() || /[—–·‘’“”]|\*\*|\]\(|^\s*[-*#]\s/m.test(value))
          faulty.push(`${lang} : ${key.slice(0, 100)}`)
        // Mêmes paragraphes que la clé : la page de documentation les affiche un par un.
        if (value.split('\n\n').length !== key.split('\n\n').length)
          faulty.push(`${lang}, paragraphes : ${key.slice(0, 100)}`)
      }
    }
    expect(faulty).toEqual([])
  })

  it("n'emploient pas d'accolades doubles hors des marqueurs, pas plus que le document français", () => {
    for (const { document } of documents) {
      for (const text of collectTexts(document)) expect(text).not.toContain('{{')
    }
  })
})

describe('localizeOpenApiDocument', () => {
  const document = buildOpenApiDocument(base)

  it('rend le document français tel quel', () => {
    expect(localizeOpenApiDocument(document, 'fr')).toBe(document)
  })

  it('ne change que les textes : structure, schémas et exemples identiques', () => {
    const blank = (value: unknown) => JSON.parse(JSON.stringify(mapTexts(value, () => '')))
    for (const lang of LANGS) {
      const localized = localizeOpenApiDocument(document, lang)
      expect(blank(localized)).toEqual(blank(document))
    }
  })

  it("reporte les réglages de l'instance dans la traduction", () => {
    for (const lang of LANGS) {
      const localized = JSON.stringify(localizeOpenApiDocument(document, lang))
      const other = JSON.stringify(
        localizeOpenApiDocument(buildOpenApiDocument(variants['autres valeurs'] as BuildOptions), lang),
      )
      expect(localized).toContain('77')
      expect(other).toContain('1234')
      expect(other).not.toContain('{{')
      expect(localized).not.toContain('{{')
    }
  })

  it('traduit le titre, les rubriques sur chaque opération et les libellés des permissions', () => {
    const en = localizeOpenApiDocument(document, 'en') as {
      info: { title: string }
      tags: { name: string }[]
      paths: Record<string, Record<string, { tags: string[]; summary: string }>>
      'x-pengou-scope-labels': Record<string, string>
    }
    expect(en.info.title).toBe('Pengou API')
    const declared = en.tags.map((tag) => tag.name)
    expect(declared).toContain('Quizzes')
    expect(declared).not.toContain('Bibliothèque')
    for (const item of Object.values(en.paths)) {
      for (const operation of Object.values(item)) expect(declared).toContain(operation.tags[0])
    }
    expect(en['x-pengou-scope-labels']['reports:read']).toBe('Read game reports')
    const es = localizeOpenApiDocument(document, 'es') as { 'x-pengou-scope-labels': Record<string, string> }
    expect(es['x-pengou-scope-labels']['reports:read']).toBe('Leer los informes de partida')
  })

  it("laisse les données d'exemple et les noms de propriété intacts", () => {
    const sample = {
      title: 'Titre à traduire',
      properties: { title: { type: 'string', description: 'Titre à traduire' }, description: { type: 'string' } },
      required: ['title'],
      example: { title: 'Titre à traduire', description: 'Titre à traduire' },
      examples: { cas: { summary: 'Titre à traduire', value: { summary: 'Titre à traduire' } } },
      enum: ['Titre à traduire'],
    }
    expect(mapTexts(sample, (text) => text.toUpperCase())).toEqual({
      title: 'TITRE À TRADUIRE',
      properties: { title: { type: 'string', description: 'TITRE À TRADUIRE' }, description: { type: 'string' } },
      required: ['title'],
      example: { title: 'Titre à traduire', description: 'Titre à traduire' },
      examples: { cas: { summary: 'TITRE À TRADUIRE', value: { summary: 'Titre à traduire' } } },
      enum: ['Titre à traduire'],
    })
  })
})
