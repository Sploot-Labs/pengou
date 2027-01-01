/** Moment du jeu ou type de page : il donne sa teinte au ciel. */
export type Ambiance = 'home' | 'work' | 'entry' | 'lobby' | 'question' | 'reveal' | 'podium'

/**
 * Teintes des deux voiles de l'aurore et force, c'est-à-dire opacité maximale du ciel. Les forces
 * sont au plus haut de ce que permettent les contrastes : voir `ambiances.test.ts` avant d'y toucher.
 */
export const AMBIANCES: Record<Ambiance, { colors: [string, string]; strength: number }> = {
  home: { colors: ['#3fe0b0', '#8a7bff'], strength: 0.3 },
  work: { colors: ['#3fe0b0', '#8a7bff'], strength: 0.3 },
  entry: { colors: ['#3fe0b0', '#8a7bff'], strength: 0.5 },
  lobby: { colors: ['#3fe0b0', '#35cbec'], strength: 0.46 },
  question: { colors: ['#8a7bff', '#4f8dff'], strength: 0.38 },
  reveal: { colors: ['#3fe0b0', '#a5f07a'], strength: 0.42 },
  podium: { colors: ['#ff7fb4', '#ffc46b'], strength: 0.42 },
}
