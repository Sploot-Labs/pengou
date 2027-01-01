import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const read = (file: string) => readFileSync(fileURLToPath(new URL(file, import.meta.url)), 'utf-8').replace(/\s+/g, ' ')

describe('scenery.css', () => {
  const css = read('./scenery.css')

  it("suit le thème choisi dans l'application, puis le système", () => {
    expect(css).toContain('[data-theme="app"] .scenery { display: none; }')
    expect(css).toContain('html[data-scheme="dark"] .scenery { display: block; }')
    expect(css).toContain(
      '@media (prefers-color-scheme: dark) { html:not([data-scheme="light"]) .scenery { display: block; } }',
    )
    expect(css).toMatch(/html \[data-theme="scene"\] \.scenery \{ display: block;/)
  })

  it('sur les pages de jeu qui défilent, la glace claire reste en bas de page, jamais sous le texte', () => {
    expect(css).toContain('html [data-theme="scene"] .scenery { display: block; position: absolute; }')
    // Grand écran en fenêtre basse ou étroite : la page défile, le décor la suit.
    expect(css).toContain(
      '@media (min-width: 900px) and (min-height: 640px) { html .big-screen > .scenery { position: fixed; } }',
    )
    expect(css.match(/position: fixed;/g)).toHaveLength(2)
  })

  it("s'arrête au bas visible du téléphone, barre d'adresse comprise", () => {
    for (const file of ['../../tokens.css', '../../theme/themes.css'])
      expect(read(file)).toContain('min-height: 100vh; min-height: 100dvh;')
  })

  it('un titre long ne pousse pas le salon sur la glace', () => {
    expect(read('../../prototype.css')).toMatch(/\.big-lobby \.ab-hero-title \{[^}]*-webkit-line-clamp: 2;/)
  })

  it('ne coûte rien au repos : ni filtre, ni animation en mouvement réduit', () => {
    expect(css).not.toMatch(/filter:|blur\(/)
    const outside = css.slice(0, css.indexOf('@media (prefers-reduced-motion: no-preference)'))
    expect(outside).not.toMatch(/animation:|transition:/)
  })
})
