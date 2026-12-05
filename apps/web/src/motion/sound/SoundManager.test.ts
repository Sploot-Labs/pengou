import { describe, expect, it, vi } from 'vitest'
import { fakeContext } from './fakeAudio.js'
import { SAMPLES } from './samples.js'
import { SoundManager } from './SoundManager.js'
import { sounds } from './sounds.js'

/** Promesse résolue à la demande, pour contrôler la fin d'un téléchargement. */
function deferred<T>() {
  let resolve!: (v: T) => void
  let reject!: (e: unknown) => void
  const promise = new Promise<T>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

const flush = () => new Promise((r) => setTimeout(r, 0))

const TEST_SAMPLES = {
  tap: { url: '/tap.mp3', gain: 0.2 },
  lobby: { url: '/lobby.mp3', gain: 0.3 },
}

function setup(fetchSample: (url: string) => Promise<ArrayBuffer>) {
  const audio = fakeContext()
  const sm = new SoundManager({ createContext: () => audio.ctx, fetchSample, samples: TEST_SAMPLES })
  // Le muet est persistant (localStorage) : un test précédent a pu le laisser activé.
  sm.setMuted(false)
  return { audio, sm }
}

describe('SoundManager avec des sons enregistrés', () => {
  it('précharge les sons courts au déverrouillage, mais pas les boucles', () => {
    const fetchSample = vi.fn(() => Promise.resolve(new ArrayBuffer(8)))
    const { sm } = setup(fetchSample)
    sm.unlock()
    expect(fetchSample).toHaveBeenCalledWith('/tap.mp3')
    expect(fetchSample).not.toHaveBeenCalledWith('/lobby.mp3')
  })

  it('joue le fichier une fois chargé, sans passer par la synthèse', async () => {
    const { audio, sm } = setup(() => Promise.resolve(new ArrayBuffer(8)))
    sm.unlock()
    await flush()
    sm.play('tap')
    expect(audio.playedBuffers()).toHaveLength(1)
    expect(audio.oscillators()).toHaveLength(0)
  })

  it('retombe sur la synthèse si le fichier ne se charge pas', async () => {
    const { audio, sm } = setup(() => Promise.reject(new Error('hors ligne')))
    sm.unlock()
    await flush()
    sm.play('tap')
    expect(audio.playedBuffers()).toHaveLength(0)
    expect(audio.oscillators().length).toBeGreaterThan(0)
  })

  it('garde la synthèse pour les sons sans fichier', async () => {
    const { audio, sm } = setup(() => Promise.resolve(new ArrayBuffer(8)))
    sm.unlock()
    await flush()
    sm.play('correct')
    expect(audio.playedBuffers()).toHaveLength(0)
    expect(audio.oscillators().length).toBeGreaterThan(0)
  })

  it('attend le fichier de la boucle avant de la lancer, sans jouer la synthèse entre-temps', async () => {
    const load = deferred<ArrayBuffer>()
    const { audio, sm } = setup((url) => (url === '/lobby.mp3' ? load.promise : Promise.resolve(new ArrayBuffer(8))))
    sm.unlock()
    sm.loop('lobby')
    await flush()
    expect(audio.oscillators()).toHaveLength(0)
    expect(audio.playedBuffers()).toHaveLength(0)
    load.resolve(new ArrayBuffer(8))
    await flush()
    const loops = audio.nodes.filter((n) => n.kind === 'source' && n.started && n.loop)
    expect(loops).toHaveLength(1)
  })

  it('ne lance pas une boucle arrêtée pendant son chargement', async () => {
    const load = deferred<ArrayBuffer>()
    const { audio, sm } = setup((url) => (url === '/lobby.mp3' ? load.promise : Promise.resolve(new ArrayBuffer(8))))
    sm.unlock()
    sm.loop('lobby')
    sm.stop('lobby')
    load.resolve(new ArrayBuffer(8))
    await flush()
    expect(audio.nodes.some((n) => n.kind === 'source' && n.started && n.loop)).toBe(false)
  })

  it('ne lance pas une boucle si le son est coupé pendant son chargement', async () => {
    const load = deferred<ArrayBuffer>()
    const { audio, sm } = setup((url) => (url === '/lobby.mp3' ? load.promise : Promise.resolve(new ArrayBuffer(8))))
    sm.unlock()
    sm.loop('lobby')
    sm.setMuted(true)
    load.resolve(new ArrayBuffer(8))
    await flush()
    expect(audio.nodes.some((n) => n.kind === 'source' && n.started)).toBe(false)
    sm.setMuted(false)
  })

  it('lance la synthèse de la boucle si son fichier ne se charge pas', async () => {
    const load = deferred<ArrayBuffer>()
    const { audio, sm } = setup((url) => (url === '/lobby.mp3' ? load.promise : Promise.resolve(new ArrayBuffer(8))))
    sm.unlock()
    sm.loop('lobby')
    load.reject(new Error('404'))
    await flush()
    expect(audio.oscillators().length).toBeGreaterThan(0)
  })

  it('preload() télécharge un fichier avant le déverrouillage, sans le retélécharger ensuite', async () => {
    const fetchSample = vi.fn((_url: string) => Promise.resolve(new ArrayBuffer(8)))
    const { audio, sm } = setup(fetchSample)
    sm.preload('lobby')
    expect(fetchSample).toHaveBeenCalledWith('/lobby.mp3')
    sm.unlock()
    sm.loop('lobby')
    await flush()
    expect(fetchSample.mock.calls.filter(([url]) => url === '/lobby.mp3')).toHaveLength(1)
    expect(audio.nodes.filter((n) => n.kind === 'source' && n.started && n.loop)).toHaveLength(1)
  })

  it('arrête la boucle enregistrée sur stop()', async () => {
    const { audio, sm } = setup(() => Promise.resolve(new ArrayBuffer(8)))
    sm.unlock()
    sm.loop('lobby')
    await flush()
    sm.stop('lobby')
    const loop = audio.nodes.find((n) => n.kind === 'source' && n.loop)
    expect(loop?.stopped).toBe(true)
  })
})

describe('table des sons enregistrés', () => {
  it('remplace exactement l’ambiance, la mauvaise réponse, la validation et l’arrivée d’un joueur', () => {
    expect(Object.keys(SAMPLES).sort()).toEqual(['incorrect', 'join', 'lobby', 'tap'])
  })

  it('pointe chaque son vers un fichier avec un gain raisonnable', () => {
    for (const [id, s] of Object.entries(SAMPLES)) {
      // En test, Vite garde le suffixe `?no-inline` dans l'URL ; il disparaît au build.
      expect(s.url, id).toMatch(/\.mp3(\?no-inline)?$/)
      expect(s.gain, id).toBeGreaterThan(0)
      expect(s.gain, id).toBeLessThanOrEqual(1)
    }
  })
})

describe('SoundManager', () => {
  it('ne joue rien avant unlock()', () => {
    const play = vi.fn()
    const sm = new SoundManager({ playFn: play })
    sm.play('correct')
    expect(play).not.toHaveBeenCalled()
  })

  it('joue après unlock()', () => {
    const play = vi.fn()
    const sm = new SoundManager({ playFn: play })
    sm.unlock()
    sm.play('correct')
    expect(play).toHaveBeenCalledWith('correct')
  })

  it('loop() passe l’option loop au playFn', () => {
    const play = vi.fn()
    const sm = new SoundManager({ playFn: play })
    sm.unlock()
    sm.loop('lobby')
    expect(play).toHaveBeenCalledWith('lobby', { loop: true })
  })

  it('muted coupe la lecture même après unlock', () => {
    const play = vi.fn()
    const sm = new SoundManager({ playFn: play })
    sm.unlock()
    sm.setMuted(true)
    sm.play('correct')
    expect(play).not.toHaveBeenCalled()
    expect(sm.muted).toBe(true)
  })

  it('le catalogue expose les clés de sons attendues', () => {
    expect(sounds.correct).toBeDefined()
    expect(sounds.question).toBeDefined()
    expect(Object.keys(sounds)).toContain('podium')
  })
})
