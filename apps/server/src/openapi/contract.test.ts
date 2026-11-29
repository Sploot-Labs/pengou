import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { API_VERSION, buildOpenApiDocument } from './document.js'
import { mapTexts } from './i18n/localize.js'

// Version du contrat d'API. `contract.json` enregistre la version (`API_VERSION`) et une empreinte de
// ce que la description promet à un script : routes, paramètres, schémas, statuts, permissions. Les
// textes, les exemples et l'adresse de l'instance n'y entrent pas. Toute modification du contrat fait
// échouer ce test : il faut alors décider de la version (règles dans docs/api.md, « Version du
// contrat »), puis enregistrer la nouvelle empreinte. À la mise en production, la comparaison de ce
// fichier avec celui de la version précédente dit si le contrat a changé sans changer de version.

const CONTRACT_FILE = fileURLToPath(new URL('./contract.json', import.meta.url))
const UPDATE_COMMAND = 'UPDATE_API_CONTRACT=1 npx vitest run apps/server/src/openapi/contract.test.ts'

/** Réglages fixes : l'empreinte ne dépend pas de l'instance. */
const document = buildOpenApiDocument({
  baseUrl: 'https://pengou.example',
  rateLimitPerMinute: 120,
  quizMaxPerWorkspace: 1000,
  mediaQuotaBytes: 50 * 1024 * 1024,
})

const TEXT = Symbol('texte')
/** Hors contrat : données d'exemple. */
const IGNORED_KEYS = new Set(['example', 'examples'])

/** Le document sans ses textes ni ses exemples, clés triées : deux descriptions du même contrat donnent la même forme. */
function contractShape(node: unknown): unknown {
  if (Array.isArray(node)) return node.filter((item) => item !== TEXT).map(contractShape)
  if (node === null || typeof node !== 'object') return node
  const out: Record<string, unknown> = {}
  for (const key of Object.keys(node).sort()) {
    const value = (node as Record<string, unknown>)[key]
    if (value === TEXT || IGNORED_KEYS.has(key)) continue
    out[key] = contractShape(value)
  }
  return out
}

function fingerprint(): string {
  const {
    info: _info,
    servers: _servers,
    ...contract
  } = mapTexts(document, () => TEXT as unknown as string) as Record<string, unknown>
  return createHash('sha256')
    .update(JSON.stringify(contractShape(contract)))
    .digest('hex')
}

describe("version du contrat d'API", () => {
  it('garde contract.json en accord avec la description et avec API_VERSION', () => {
    const actual = { version: API_VERSION, sha256: fingerprint() }
    if (process.env.UPDATE_API_CONTRACT === '1') {
      writeFileSync(CONTRACT_FILE, `${JSON.stringify(actual, null, 2)}\n`)
      return
    }
    const recorded: unknown = JSON.parse(readFileSync(CONTRACT_FILE, 'utf8'))
    expect(
      actual,
      `Le contrat d'API a changé, ou API_VERSION. Décidez de la version d'après docs/api.md (« Version du contrat »), modifiez API_VERSION s'il le faut, ajoutez la ligne d'historique, puis enregistrez l'empreinte : ${UPDATE_COMMAND}`,
    ).toEqual(recorded)
  })

  it('suit le format majeure.mineure.correctif', () => {
    expect(API_VERSION).toMatch(/^\d+\.\d+\.\d+$/)
  })

  it("ne dépend ni des textes, ni des exemples, ni de l'instance", () => {
    const other = buildOpenApiDocument({
      baseUrl: 'https://autre.example.net',
      rateLimitPerMinute: 120,
      quizMaxPerWorkspace: 1000,
      mediaQuotaBytes: 50 * 1024 * 1024,
    })
    const shape = (doc: unknown) => {
      const {
        info: _info,
        servers: _servers,
        ...contract
      } = mapTexts(doc, () => TEXT as unknown as string) as Record<string, unknown>
      return contractShape(contract)
    }
    expect(shape(other)).toEqual(shape(document))
    const serialized = JSON.stringify(shape(document))
    // `description` et `title` restent des noms de champs des quiz ; leurs textes, eux, sont partis.
    expect(JSON.stringify(document)).toContain('Identifiant du quiz.')
    expect(serialized).not.toContain('Identifiant du quiz.')
    expect(JSON.stringify(document)).toContain('Culture générale')
    expect(serialized).not.toContain('Culture générale')
    expect(serialized).not.toContain('"example"')
    expect(serialized).not.toContain('pengou.example')
    // Ce qu'un script utilise y figure : chemins, permissions exigées, champs obligatoires.
    expect(serialized).toContain('/api/quizzes')
    expect(serialized).toContain('x-pengou-scopes')
    expect(serialized).toContain('"required"')
  })
})
