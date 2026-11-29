import { useLayoutEffect, useState } from 'react'

/** Palier de taille de l'énoncé sur le grand écran, choisi d'après sa longueur. */
export type PromptSizeTier = 'm' | 'l' | 'xl' | 'xxl'

/** Bornes hautes (incluses) des paliers, en caractères. Au-delà du dernier : `xxl`. */
const TIER_LIMITS: ReadonlyArray<readonly [number, PromptSizeTier]> = [
  [60, 'm'],
  [120, 'l'],
  [250, 'xl'],
]

/** Classe de taille d'un énoncé : plus il est long, plus le texte est petit et la colonne large.
 * Les caractères sont comptés par point de code, pour qu'un émoji compte pour un. */
export function promptSizeTier(prompt: string): PromptSizeTier {
  const length = Array.from(prompt.trim()).length
  for (const [limit, tier] of TIER_LIMITS) {
    if (length <= limit) return tier
  }
  return 'xxl'
}

/** Pas et plancher du facteur de réduction appliqué quand les paliers ne suffisent pas. */
export const FIT_STEP = 0.1
export const FIT_MIN = 0.5

function overflows(): boolean {
  return document.documentElement.scrollHeight > window.innerHeight + 1
}

/** Pose sur `el` le plus grand facteur `--prompt-fit` (de 1 à FIT_MIN, par pas de FIT_STEP) pour
 * lequel la page ne défile pas. Chaque lecture de `scrollHeight` force une mise en page : au plus
 * six passes, une fois par question. */
export function fitToScreen(el: HTMLElement): void {
  let fit = 1
  el.style.setProperty('--prompt-fit', '1')
  while (overflows()) {
    const next = Math.round((fit - FIT_STEP) * 100) / 100
    if (next < FIT_MIN) break
    fit = next
    el.style.setProperty('--prompt-fit', String(fit))
  }
}

/** Filet de sécurité du grand écran : si l'énoncé, l'image et les réponses ne tiennent pas dans
 * la hauteur de l'écran malgré le palier de taille, réduit le texte et l'image jusqu'à ce que les
 * réponses restent visibles. Recalcule à chaque nouvelle `key` (question ou phase), au
 * redimensionnement de la fenêtre, au chargement d'une image et à celui des polices. */
export function useFitToScreen<T extends HTMLElement>(key: unknown): (el: T | null) => void {
  // Ref de rappel plutôt qu'objet : sur le grand écran, la phase suivante n'est montée qu'à la fin
  // de la transition (AnimatePresence en mode « wait »), donc après le changement de `key`. Garder
  // l'élément dans l'état relance la mesure au montage effectif.
  const [el, setEl] = useState<T | null>(null)

  // biome-ignore lint/correctness/useExhaustiveDependencies: `key` signale un nouveau contenu à mesurer.
  useLayoutEffect(() => {
    if (!el) return
    let frame = 0
    let active = true
    const run = () => {
      if (active) fitToScreen(el)
    }
    const schedule = () => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(run)
    }
    run()
    window.addEventListener('resize', schedule)
    // `load` ne remonte pas : on l'écoute en phase de capture pour les images de la question.
    el.addEventListener('load', schedule, true)
    document.fonts?.ready.then(schedule).catch(() => {})
    return () => {
      active = false
      cancelAnimationFrame(frame)
      window.removeEventListener('resize', schedule)
      el.removeEventListener('load', schedule, true)
    }
  }, [el, key])

  return setEl
}
