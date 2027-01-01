import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { composite, contrast, parseHex } from '../../theme/contrast.js'
import { AMBIANCES, type Ambiance } from './ambiances.js'

const STAGE = parseHex('#121a48')
const names = Object.keys(AMBIANCES) as Ambiance[]
/** Les deux points les plus clairs possibles du ciel : chaque teinte posée à pleine force sur le fond. */
const brightest = (name: Ambiance) =>
  AMBIANCES[name].colors.map((color) => composite(parseHex(color), STAGE, AMBIANCES[name].strength))

describe('ambiances', () => {
  it('reprennent les teintes et les forces de la conception', () => {
    expect(AMBIANCES).toEqual({
      home: { colors: ['#3fe0b0', '#8a7bff'], strength: 0.3 },
      work: { colors: ['#3fe0b0', '#8a7bff'], strength: 0.3 },
      entry: { colors: ['#3fe0b0', '#8a7bff'], strength: 0.5 },
      lobby: { colors: ['#3fe0b0', '#35cbec'], strength: 0.46 },
      question: { colors: ['#8a7bff', '#4f8dff'], strength: 0.38 },
      reveal: { colors: ['#3fe0b0', '#a5f07a'], strength: 0.42 },
      podium: { colors: ['#ff7fb4', '#ffc46b'], strength: 0.42 },
    })
  })

  it.each(names)('%s : le blanc reste lisible au point le plus clair', (name) => {
    for (const sky of brightest(name)) expect(contrast([255, 255, 255], sky)).toBeGreaterThanOrEqual(4.5)
  })

  it.each(['home', 'work', 'question'] as const)('%s : le texte secondaire reste lisible', (name) => {
    for (const sky of brightest(name)) expect(contrast(parseHex('#c5cff7'), sky)).toBeGreaterThanOrEqual(4.5)
  })

  it('les mots peu cités du nuage restent lisibles sur le ciel des questions', () => {
    const css = readFileSync(fileURLToPath(new URL('../../prototype.css', import.meta.url)), 'utf-8')
    const words = [...css.matchAll(/--wc-text: (#\w{6});/g)].map((m) => parseHex(m[1] ?? ''))
    expect(words).toHaveLength(7)
    for (const sky of brightest('question'))
      for (const word of words) expect(contrast(composite(word, sky, 0.85), sky)).toBeGreaterThanOrEqual(3)
  })
})
