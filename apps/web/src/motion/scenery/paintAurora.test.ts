import { describe, expect, it } from 'vitest'
import { AMBIANCES, type Ambiance } from './ambiances.js'
import { auroraPixels } from './paintAurora.js'

const alphas = (pixels: Uint8ClampedArray) => pixels.filter((_, i) => i % 4 === 3)

describe('auroraPixels', () => {
  it.each(Object.keys(AMBIANCES) as Ambiance[])('%s : les voiles ne se cumulent jamais au-delà de la force', (name) => {
    const pixels = auroraPixels(name, 360, 180)
    expect(pixels).toHaveLength(360 * 180 * 4)
    const max = alphas(pixels).reduce((a, b) => Math.max(a, b), 0)
    expect(max).toBeLessThanOrEqual(Math.ceil(AMBIANCES[name].strength * 255))
    expect(max).toBeGreaterThan(AMBIANCES[name].strength * 255 * 0.8)
  })

  it('reste transparent sur le bord bas, pour se fondre sans couture', () => {
    const pixels = auroraPixels('lobby', 360, 180)
    expect(alphas(pixels.slice(-360 * 4)).every((alpha) => alpha === 0)).toBe(true)
  })
})
