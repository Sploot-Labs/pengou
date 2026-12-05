import { playSample } from './sample.js'
import { SAMPLES, type Sample } from './samples.js'
import { type SoundId, sounds } from './sounds.js'
import { SOUND_RECIPES, type SoundHandle } from './synth.js'

const MUTE_STORAGE_KEY = 'pingou.sound.muted'

interface SoundManagerOptions {
  /** Injection pour les tests : remplace la vraie lecture (synthèse comme fichiers). */
  playFn?: (id: SoundId, opts?: { loop?: boolean }) => void
  /** Injection pour les tests : fabrique du contexte audio (défaut : celui du navigateur). */
  createContext?: () => AudioContext
  /** Injection pour les tests : téléchargement d'un fichier son (défaut : fetch). */
  fetchSample?: (url: string) => Promise<ArrayBuffer>
  /** Injection pour les tests : sons enregistrés (défaut : `SAMPLES`). */
  samples?: Partial<Record<SoundId, Sample>>
}

/**
 * Gestion du son opt-in. Chaque clé du catalogue est jouée depuis un fichier enregistré quand
 * `samples.ts` en déclare un, sinon synthétisée en Web Audio (voir `synth.ts`) ; la synthèse sert
 * aussi de repli quand un fichier ne se charge pas. L'autoplay policy interdit le son avant
 * interaction : rien n'est émis avant `unlock()` (appelé au 1er geste utilisateur, cf.
 * MotionProvider). L'`AudioContext` est créé paresseusement à `unlock()` (donc sur un geste) et
 * repris s'il était suspendu. Muet persistant via localStorage.
 *
 * Les sons courts enregistrés sont téléchargés dès `unlock()`, pour être prêts au premier usage ;
 * les boucles (ambiance du lobby, le plus gros fichier) seulement sur `preload()` ou quand on les
 * demande, car seul le grand écran s'en sert.
 */
export class SoundManager {
  private unlocked = false
  private _muted: boolean
  private readonly playFn?: (id: SoundId, opts?: { loop?: boolean }) => void
  private readonly createContext: () => AudioContext | null
  private readonly fetchSample: (url: string) => Promise<ArrayBuffer>
  private readonly samples: Partial<Record<SoundId, Sample>>
  private ctx: AudioContext | null = null
  private master: GainNode | null = null
  /** Boucles en cours (ex. ambiance lobby), pour pouvoir les arrêter. */
  private readonly loops = new Map<SoundId, SoundHandle>()
  /** Boucles demandées dont le fichier est encore en chargement : `stop()` les annule. */
  private readonly pendingLoops = new Set<SoundId>()
  /** Fichiers décodés, ou `null` si le chargement a échoué (on garde alors la synthèse). */
  private readonly buffers = new Map<SoundId, AudioBuffer | null>()
  private readonly loading = new Map<SoundId, Promise<AudioBuffer | null>>()
  /** Fichiers téléchargés par `preload()`, en attente du contexte audio pour être décodés. */
  private readonly downloads = new Map<SoundId, Promise<ArrayBuffer>>()

  constructor(opts: SoundManagerOptions = {}) {
    this._muted = readStoredMuted()
    this.playFn = opts.playFn
    this.createContext = opts.createContext ?? browserContext
    this.fetchSample = opts.fetchSample ?? fetchArrayBuffer
    this.samples = opts.samples ?? SAMPLES
  }

  get muted(): boolean {
    return this._muted
  }

  /** Marque le son comme déverrouillé et amorce le contexte audio (geste requis). */
  unlock(): void {
    this.unlocked = true
    if (this.playFn) return
    this.ensureContext()
    for (const id of Object.keys(this.samples) as SoundId[]) {
      if (!isLoop(id)) void this.load(id)
    }
  }

  /**
   * Télécharge dès maintenant le fichier d'un son, sans attendre le geste qui déverrouille l'audio
   * (le décodage, lui, attend le contexte audio). Le grand écran s'en sert pour l'ambiance du
   * lobby, qui doit partir dès le premier clic.
   */
  preload(id: SoundId): void {
    const sample = this.samples[id]
    if (this.playFn || !sample || this.downloads.has(id) || this.loading.has(id)) return
    const download = this.fetchSample(sample.url)
    download.catch(() => {}) // l'échec est traité au décodage, par repli sur la synthèse
    this.downloads.set(id, download)
  }

  setMuted(m: boolean): void {
    this._muted = m
    if (typeof localStorage !== 'undefined') localStorage.setItem(MUTE_STORAGE_KEY, m ? '1' : '0')
    // Couper le son coupe aussi les boucles déjà lancées (ambiance lobby) :
    // sans ça, la nappe continuerait malgré le bouton « muet ».
    if (m) this.stopAll()
  }

  play(id: SoundId): void {
    if (!this.unlocked || this._muted) return
    if (this.playFn) {
      this.playFn(id)
      return
    }
    this.trigger(id, false)
  }

  loop(id: SoundId): void {
    if (!this.unlocked || this._muted) return
    if (this.playFn) {
      this.playFn(id, { loop: true })
      return
    }
    // Une seule instance d'une boucle donnée à la fois.
    this.stop(id)
    if (this.samples[id] && !this.buffers.has(id)) {
      // Fichier pas encore là : on attend son chargement plutôt que de lancer la synthèse, qu'il
      // faudrait couper aussitôt. Si le chargement échoue, `buffers` vaut null et `trigger`
      // retombe sur la synthèse.
      this.pendingLoops.add(id)
      void this.load(id).then(() => {
        if (!this.pendingLoops.delete(id) || this._muted) return
        this.trigger(id, true)
      })
      return
    }
    this.trigger(id, true)
  }

  stop(id: SoundId): void {
    this.pendingLoops.delete(id)
    const handle = this.loops.get(id)
    if (handle) {
      handle.stop()
      this.loops.delete(id)
    }
  }

  private stopAll(): void {
    this.pendingLoops.clear()
    for (const id of [...this.loops.keys()]) this.stop(id)
  }

  private ensureContext(): void {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') void this.ctx.resume().catch(() => {})
      return
    }
    try {
      this.ctx = this.createContext()
      if (!this.ctx) return // pas de Web Audio (jsdom, très vieux navigateur) : silence, jamais de crash
      this.master = this.ctx.createGain()
      this.master.gain.value = 0.9
      this.master.connect(this.ctx.destination)
    } catch {
      this.ctx = null
      this.master = null
    }
  }

  /** Télécharge et décode le fichier d'une clé, une seule fois ; `null` en cas d'échec. */
  private load(id: SoundId): Promise<AudioBuffer | null> {
    const pending = this.loading.get(id)
    if (pending) return pending
    const sample = this.samples[id]
    const ctx = this.ctx
    const promise =
      sample && ctx
        ? (this.downloads.get(id) ?? this.fetchSample(sample.url))
            .then((data) => ctx.decodeAudioData(data))
            .catch(() => null)
        : Promise.resolve(null)
    const tracked = promise.then((buffer) => {
      this.buffers.set(id, buffer)
      return buffer
    })
    this.loading.set(id, tracked)
    return tracked
  }

  private trigger(id: SoundId, loop: boolean): void {
    this.ensureContext()
    if (!this.ctx || !this.master) return
    try {
      const sample = this.samples[id]
      const buffer = this.buffers.get(id)
      let handle: SoundHandle | undefined
      if (sample && buffer) {
        handle = playSample(this.ctx, this.master, buffer, { loop, gain: sample.gain })
      } else {
        // Son sans fichier, fichier en échec, ou son court demandé avant la fin de son
        // téléchargement : la synthèse prend le relais.
        if (sample && !this.loading.has(id)) void this.load(id)
        const recipe = SOUND_RECIPES[id]
        if (recipe) handle = recipe(this.ctx, this.master, { loop })
      }
      if (loop && handle) this.loops.set(id, handle)
    } catch {
      /* un son qui échoue ne doit jamais casser le jeu */
    }
  }
}

function isLoop(id: SoundId): boolean {
  return 'loop' in sounds[id] && sounds[id].loop === true
}

function browserContext(): AudioContext | null {
  const Ctor =
    typeof window !== 'undefined'
      ? (window.AudioContext ?? (window as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext)
      : undefined
  return Ctor ? new Ctor() : null
}

async function fetchArrayBuffer(url: string): Promise<ArrayBuffer> {
  const res = await fetch(url)
  if (!res.ok) throw new Error(`son introuvable : ${url}`)
  return res.arrayBuffer()
}

function readStoredMuted(): boolean {
  if (typeof localStorage === 'undefined') return false
  return localStorage.getItem(MUTE_STORAGE_KEY) === '1'
}
