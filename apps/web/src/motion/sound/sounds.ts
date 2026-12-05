/**
 * Catalogue de sons « banquise ». Les cues (registry.ts) référencent une CLÉ,
 * jamais une recette directement. Chaque clé a une recette synthétisée en Web
 * Audio (`synth.ts`) ; certaines sont jouées depuis un fichier enregistré
 * (`samples.ts`), la synthèse servant alors de repli. Ce fichier ne garde que
 * les métadonnées (libellé lisible, boucle ou non) partagées par le moteur.
 */
export const sounds = {
  lobby: { label: 'Ambiance lobby', loop: true },
  question: { label: 'Nouvelle question' },
  reading: { label: 'Lecture (préparez-vous)' },
  reveal: { label: 'Révélation' },
  scoreboard: { label: 'Classement' },
  podium: { label: 'Podium (fanfare)' },
  correct: { label: 'Bonne réponse' },
  incorrect: { label: 'Mauvaise réponse' },
  tick: { label: 'Tic du chrono' },
  tap: { label: 'Validation' },
  join: { label: 'Arrivée joueur' },
} as const

export type SoundId = keyof typeof sounds
