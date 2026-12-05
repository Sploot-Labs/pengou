import { describe, expect, it } from 'vitest'
import { fakeBuffer, fakeContext } from './fakeAudio.js'
import { audibleRange, playSample } from './sample.js'

describe('audibleRange', () => {
  it('écarte le silence ajouté au début et à la fin par l’encodeur MP3', () => {
    // 1 000 échantillons/s : 3 de silence, 4 de signal, 2 de silence.
    const buffer = fakeBuffer([[0, 0, 0, 0.4, -0.3, 0.2, 0.5, 0, 0]])
    expect(audibleRange(buffer)).toEqual({ start: 0.003, end: 0.007 })
  })

  it('tient compte de tous les canaux', () => {
    const buffer = fakeBuffer([
      [0, 0, 0.4, 0, 0],
      [0, 0.2, 0, 0.1, 0],
    ])
    expect(audibleRange(buffer)).toEqual({ start: 0.001, end: 0.004 })
  })

  it('rend tout le tampon quand il est entièrement silencieux', () => {
    const buffer = fakeBuffer([[0, 0, 0, 0]])
    expect(audibleRange(buffer)).toEqual({ start: 0, end: 0.004 })
  })
})

describe('playSample', () => {
  it('joue un son court une seule fois, au gain demandé', () => {
    const { ctx, nodes } = fakeContext()
    const buffer = fakeBuffer([[0.5, 0.5]])
    const handle = playSample(ctx, ctx.createGain(), buffer, { loop: false, gain: 0.3 })
    const source = nodes.find((n) => n.kind === 'source')
    expect(source?.buffer).toBe(buffer)
    expect(source?.loop).toBe(false)
    expect(source?.started).toBe(true)
    expect(nodes.some((n) => n.kind === 'gain' && n.gain.value === 0.3)).toBe(true)
    expect(() => handle.stop()).not.toThrow()
  })

  it('fait entrer une boucle en moins d’un tiers de seconde', () => {
    const { ctx, nodes } = fakeContext()
    const ramps: number[] = []
    const realCreateGain = ctx.createGain.bind(ctx)
    ctx.createGain = () => {
      const g = realCreateGain()
      g.gain.linearRampToValueAtTime = (_v: number, at: number) => {
        ramps.push(at)
        return g.gain
      }
      return g
    }
    playSample(ctx, ctx.createGain(), fakeBuffer([[0.5, 0.5]]), { loop: true, gain: 0.3 })
    expect(nodes.length).toBeGreaterThan(0)
    expect(ramps).toHaveLength(1)
    expect(ramps[0]).toBeLessThanOrEqual(0.3)
  })

  it('boucle sur la seule partie audible du fichier', () => {
    const { ctx, nodes } = fakeContext()
    const buffer = fakeBuffer([[0, 0.5, 0.5, 0.5, 0]])
    const handle = playSample(ctx, ctx.createGain(), buffer, { loop: true, gain: 0.3 })
    const source = nodes.find((n) => n.kind === 'source')
    expect(source?.loop).toBe(true)
    expect(source?.loopStart).toBe(0.001)
    expect(source?.loopEnd).toBe(0.004)
    handle.stop()
    expect(source?.stopped).toBe(true)
  })
})
