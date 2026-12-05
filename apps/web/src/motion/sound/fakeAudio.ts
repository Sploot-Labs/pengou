/**
 * Faux `AudioContext` pour les tests du son : implémente la surface Web Audio réellement utilisée
 * par `synth.ts`, `sample.ts` et `SoundManager.ts`, et garde une trace des nœuds créés pour que
 * les tests vérifient ce qui a été joué. Utilisé uniquement par les tests.
 */

function fakeParam() {
  const p = {
    value: 0,
    setValueAtTime: (v: number) => {
      p.value = v
      return p
    },
    linearRampToValueAtTime: () => p,
    exponentialRampToValueAtTime: () => p,
    setTargetAtTime: () => p,
    cancelScheduledValues: () => p,
  }
  return p
}

export interface FakeNode {
  kind: 'gain' | 'oscillator' | 'filter' | 'source'
  gain: ReturnType<typeof fakeParam>
  frequency: ReturnType<typeof fakeParam>
  detune: ReturnType<typeof fakeParam>
  type: string
  buffer: unknown
  loop: boolean
  loopStart: number
  loopEnd: number
  started: boolean
  stopped: boolean
  onended: (() => void) | null
  connect: (next: unknown) => unknown
  disconnect: () => void
  start: () => void
  stop: () => void
}

function fakeNode(kind: FakeNode['kind']): FakeNode {
  const n: FakeNode = {
    kind,
    gain: fakeParam(),
    frequency: fakeParam(),
    detune: fakeParam(),
    type: 'sine',
    buffer: null,
    loop: false,
    loopStart: 0,
    loopEnd: 0,
    started: false,
    stopped: false,
    onended: null,
    connect: (next) => next,
    disconnect: () => {},
    start: () => {
      n.started = true
    },
    stop: () => {
      n.stopped = true
    },
  }
  return n
}

/** Tampon audio factice : `channels` donne les échantillons de chaque canal. */
export function fakeBuffer(channels: number[][], sampleRate = 1000): AudioBuffer {
  const data = channels.map((c) => Float32Array.from(c))
  const length = data[0]?.length ?? 0
  return {
    sampleRate,
    length,
    duration: length / sampleRate,
    numberOfChannels: data.length,
    getChannelData: (i: number) => data[i] as Float32Array,
  } as unknown as AudioBuffer
}

export interface FakeContext {
  ctx: AudioContext
  nodes: FakeNode[]
  /** Sources de tampon démarrées (sons joués depuis un fichier). */
  playedBuffers: () => unknown[]
  /** Oscillateurs démarrés (sons synthétisés). */
  oscillators: () => FakeNode[]
}

/** `decode` remplace `decodeAudioData` (par défaut : un tampon d'une seconde de signal constant). */
export function fakeContext(decode?: (data: ArrayBuffer) => Promise<AudioBuffer>): FakeContext {
  const nodes: FakeNode[] = []
  const make = (kind: FakeNode['kind']) => {
    const n = fakeNode(kind)
    nodes.push(n)
    return n
  }
  const ctx = {
    currentTime: 0,
    sampleRate: 44100,
    state: 'running',
    destination: fakeNode('gain'),
    resume: () => Promise.resolve(),
    createGain: () => make('gain'),
    createOscillator: () => make('oscillator'),
    createBiquadFilter: () => make('filter'),
    createBufferSource: () => make('source'),
    createBuffer: (_ch: number, frames: number) => ({ getChannelData: () => new Float32Array(frames) }),
    decodeAudioData: decode ?? (() => Promise.resolve(fakeBuffer([new Array(1000).fill(0.5)]))),
  } as unknown as AudioContext
  return {
    ctx,
    nodes,
    playedBuffers: () => nodes.filter((n) => n.kind === 'source' && n.started && n.buffer).map((n) => n.buffer),
    oscillators: () => nodes.filter((n) => n.kind === 'oscillator' && n.started),
  }
}
