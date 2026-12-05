/**
 * Sons enregistrés qui remplacent la synthèse pour certaines clés du catalogue. Provenance et
 * licence de chaque fichier : `samples/SOURCES.md` (tous en CC0).
 *
 * `?no-inline` : Vite ne doit jamais insérer un petit fichier dans le code en URL `data:`, car la
 * politique de sécurité (connect-src 'self') bloquerait son téléchargement.
 *
 * `gain` ramène chaque fichier (normalisé à -1 dBFS en crête) au niveau du son synthétisé qu'il
 * remplace, pour qu'il ne détonne pas à côté des sons restés en synthèse.
 */
import incorrect from './samples/incorrect.mp3?no-inline'
import join from './samples/join.mp3?no-inline'
import lobby from './samples/lobby.mp3?no-inline'
import tap from './samples/tap.mp3?no-inline'
import type { SoundId } from './sounds.js'

export interface Sample {
  url: string
  gain: number
}

export const SAMPLES: Partial<Record<SoundId, Sample>> = {
  lobby: { url: lobby, gain: 0.07 },
  incorrect: { url: incorrect, gain: 0.38 },
  tap: { url: tap, gain: 0.23 },
  join: { url: join, gain: 0.18 },
}
