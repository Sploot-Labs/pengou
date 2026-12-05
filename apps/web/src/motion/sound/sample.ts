/**
 * Lecture d'un son enregistré (fichier MP3 déjà décodé en `AudioBuffer`). Même contrat que les
 * recettes de `synth.ts` : on joue vers un nœud de destination et on rend un handle `{ stop }`.
 */
import type { SoundHandle } from './synth.js'

/** Sous ce niveau, un échantillon compte comme silence. */
const SILENCE = 1e-3

/** Durée du fondu d'entrée d'une boucle, en secondes. */
const FADE_IN = 0.25

/**
 * Partie audible d'un tampon, en secondes. Un MP3 décodé commence et finit par quelques
 * millisecondes de silence ajoutées par l'encodeur : boucler sur le fichier entier ferait entendre
 * un trou à chaque tour. Un tampon entièrement silencieux est rendu tel quel.
 */
export function audibleRange(buffer: AudioBuffer): { start: number; end: number } {
  let first = buffer.length
  let last = -1
  for (let c = 0; c < buffer.numberOfChannels; c++) {
    const data = buffer.getChannelData(c)
    for (let i = 0; i < first; i++) {
      if (Math.abs(data[i] ?? 0) > SILENCE) {
        first = i
        break
      }
    }
    for (let i = data.length - 1; i > last; i--) {
      if (Math.abs(data[i] ?? 0) > SILENCE) {
        last = i
        break
      }
    }
  }
  if (last < first) return { start: 0, end: buffer.length / buffer.sampleRate }
  return { start: first / buffer.sampleRate, end: (last + 1) / buffer.sampleRate }
}

/**
 * Joue `buffer` au gain `gain`. Un son court part tel quel et se libère à la fin. Une boucle
 * (ambiance) tourne sur sa partie audible, entre par un fondu court et s'arrête par un fondu.
 */
export function playSample(
  ctx: AudioContext,
  destination: AudioNode,
  buffer: AudioBuffer,
  { loop, gain }: { loop: boolean; gain: number },
): SoundHandle {
  const source = ctx.createBufferSource()
  source.buffer = buffer
  const out = ctx.createGain()
  const t = ctx.currentTime
  if (loop) {
    const { start, end } = audibleRange(buffer)
    source.loop = true
    source.loopStart = start
    source.loopEnd = end
    // Fondu linéaire et court : une rampe exponentielle depuis un gain quasi nul reste inaudible
    // pendant la majeure partie de sa durée, et l'ambiance semblait démarrer en retard.
    out.gain.setValueAtTime(0, t)
    out.gain.linearRampToValueAtTime(gain, t + FADE_IN)
  } else {
    out.gain.setValueAtTime(gain, t)
  }
  source.connect(out).connect(destination)
  const release = () => {
    try {
      out.disconnect()
    } catch {
      /* déjà déconnecté */
    }
  }
  source.onended = release
  source.start(t, loop ? source.loopStart : 0)

  return {
    stop() {
      const now = ctx.currentTime
      const fade = loop ? 0.4 : 0.03
      try {
        out.gain.cancelScheduledValues(now)
        out.gain.setTargetAtTime(0.0001, now, fade)
        source.stop(now + fade * 3)
      } catch {
        /* déjà arrêté ou contexte fermé */
      }
    },
  }
}
