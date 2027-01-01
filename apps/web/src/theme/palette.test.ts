import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { composite, contrast, parseHex } from './contrast'

const read = (path: string) => readFileSync(fileURLToPath(new URL(path, import.meta.url)), 'utf-8')
const primitivesCss = read('./pengou-primitives.css')
const themesCss = read('./themes.css')
const prototypeCss = read('../prototype.css')

/** Déclarations `--nom: valeur` du bloc qui suit `selector` (à partir de `from`). */
function block(css: string, selector: string, from = 0): Record<string, string> {
  const start = css.indexOf(`${selector} {`, from)
  expect(start, `bloc ${selector} introuvable`).toBeGreaterThanOrEqual(0)
  const body = css.slice(start, css.indexOf('}', start))
  return Object.fromEntries([...body.matchAll(/(--[\w-]+):\s*([^;]+);/g)].map((m) => [m[1], m[2]?.trim() ?? '']))
}

const DARK_BLOCKS = {
  système: block(primitivesCss, ':root', primitivesCss.indexOf('@media (prefers-color-scheme: dark)')),
  racine: block(primitivesCss, ':root[data-theme="dark"]'),
  choix: block(themesCss, '[data-scheme="dark"]'),
}
const dark = DARK_BLOCKS.choix
const scene = block(themesCss, '[data-theme="scene"]')
const ratio = (a: string | undefined, b: string | undefined) => contrast(parseHex(a ?? ''), parseHex(b ?? ''))

describe('contrast.ts', () => {
  it('calcule le contraste WCAG', () => {
    expect(contrast(parseHex('#ffffff'), parseHex('#000000'))).toBeCloseTo(21)
    expect(contrast(parseHex('#000000'), parseHex('#ffffff'))).toBeCloseTo(21)
  })
  it('compose une couleur translucide sur un fond', () => {
    expect(composite([255, 255, 255], [0, 0, 0], 0.5)).toEqual([127.5, 127.5, 127.5])
  })
})

describe('palette sombre indigo', () => {
  it.each(Object.entries(DARK_BLOCKS))('bloc %s : valeurs de la conception', (_name, values) => {
    expect(values).toMatchObject({
      '--pengou-bg': '#121a48',
      '--pengou-deep': '#0c1236',
      '--pengou-surface': '#232e6d',
      '--pengou-surface-2': '#1b2559',
      '--pengou-line': '#4555a6',
      '--pengou-text': '#ffffff',
      '--pengou-muted': '#c5cff7',
      '--pengou-ink': '#ffffff',
    })
    expect(values).toEqual(dark)
  })

  it('la scène reprend les mêmes valeurs', () => {
    expect(scene).toMatchObject({
      '--stage': '#121a48',
      '--stage-2': '#0c1236',
      '--surface': '#232e6d',
      '--surface-2': '#1b2559',
      '--line': '#4555a6',
      '--ink-dim': '#c5cff7',
      '--brand': '#35cbec',
      '--brand-2': '#9a8bff',
      '--accent': '#ff8a52',
      '--danger': dark['--pengou-bad'],
      '--ghost-line': dark['--pengou-ghost-line'],
      '--ghost-ink': dark['--pengou-ghost-ink'],
    })
    const start = themesCss.indexOf('[data-theme="scene"] {')
    expect(themesCss.slice(start, themesCss.indexOf('}', start))).toContain('background: var(--stage);')
  })

  it('garde des textes et des contours lisibles sur le fond et les surfaces', () => {
    for (const surface of [scene['--stage'], scene['--surface']]) {
      for (const role of ['--ink-dim', '--brand', '--ghost-ink']) {
        expect(ratio(scene[role], surface), `${role} sur ${surface}`).toBeGreaterThanOrEqual(4.5)
      }
      expect(ratio(scene['--ghost-line'], surface), `contour sur ${surface}`).toBeGreaterThanOrEqual(3)
    }
    expect(ratio(scene['--danger'], scene['--surface'])).toBeGreaterThanOrEqual(4.5)
    expect(ratio(scene['--stage'], scene['--brand'])).toBeGreaterThanOrEqual(4.5)
  })

  it('le bouton de lancement reste lisible dans les trois palettes', () => {
    const app = block(themesCss, '[data-theme="app"]')
    const light = block(themesCss, '[data-scheme="light"]')
    expect(app['--play-ink']).toBe('#0b2545')
    expect(scene['--play-ink']).toBe('#0b2545')
    for (const coral of [light['--pengou-coral'], dark['--pengou-coral'], scene['--accent']]) {
      expect(ratio('#0b2545', coral)).toBeGreaterThanOrEqual(4.5)
    }
  })

  it('le thème clair garde son creux actuel', () => {
    expect(block(themesCss, '[data-scheme="light"]')['--pengou-deep']).toBe('#f0f7fc')
    expect(block(themesCss, '[data-theme="app"]')['--stage-2']).toBe('var(--pengou-deep)')
  })

  it("les libellés des écrans d'entrée sont en casse de phrase", () => {
    const start = prototypeCss.indexOf('.join-field > label {')
    expect(start).toBeGreaterThanOrEqual(0)
    expect(prototypeCss.slice(start, prototypeCss.indexOf('}', start))).not.toMatch(/text-transform|letter-spacing/)
  })

  it('prototype.css ne pose plus de fond bleu nuit en dur (hors nuage de mots)', () => {
    const withoutCloud = prototypeCss.replace(/\.bigcloud[^{]*\{[^}]*\}/g, '')
    for (const hex of ['#0b2545', '#12305a', '#0e2a4f']) {
      expect(withoutCloud).not.toContain(`background: ${hex}`)
    }
  })
})

/** Corps de la première règle dont la ligne de sélecteur est exactement `selector {`. */
function rule(selector: string): string {
  const start = prototypeCss.indexOf(`\n${selector} {`)
  expect(start, `règle ${selector} introuvable`).toBeGreaterThanOrEqual(0)
  return prototypeCss.slice(start, prototypeCss.indexOf('}', start))
}

describe('verdict « juste » du joueur, sur aplat clair', () => {
  it("le titre et le compte à rebours prennent l'encre du verdict, pas celle du thème sombre", () => {
    expect(rule('.player-verdict__title')).toContain('color: inherit;')
    expect(rule('.player-verdict--juste .player-auto-countdown')).toContain('color: #12305a;')
    expect(contrast(parseHex('#0b2545'), parseHex('#ddf3fa'))).toBeGreaterThanOrEqual(4.5)
    expect(contrast(parseHex('#12305a'), parseHex('#ddf3fa'))).toBeGreaterThanOrEqual(4.5)
  })

  it('le pseudo ne passe pas sous le bouton du son', () => {
    expect(prototypeCss).toMatch(/\.player-qhead,\s+\.player-verdict__meta \{\s+padding-right: 52px;/)
  })

  it('« raté » et « temps écoulé » laissent voir le ciel, « juste » reste une glace claire', () => {
    expect(rule('.player-verdict--rate,\n.player-verdict--timeout')).not.toContain('background')
    expect(rule('.player-verdict--juste')).toContain('background: #ddf3fa;')
  })

  it("couvre tout l'écran du téléphone", () => {
    expect(rule('.player-screen')).toContain('min-height: 100dvh;')
  })
})

describe('cartes de quiz', () => {
  it('une carte sans bandeau (bibliothèque) garde sa marge haute', () => {
    expect(rule('.library-card')).toContain('padding-top: var(--space-4);')
  })
})
