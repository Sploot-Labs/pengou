import { useLayoutEffect, useState } from 'react'

export type IceLevel = 'low' | 'high'

/**
 * Hauteur de la banquise au salon du grand écran : haute tant que les joueurs tiennent au-dessus,
 * basse sinon. Le niveau est posé sur l'élément (`data-ice`), dont dépend la place réservée en bas.
 * La mesure se fait toujours au niveau haut : mesurer au niveau courant ferait osciller la banquise.
 */
export function useLobbyIce(key: unknown): { ref: (el: HTMLElement | null) => void; level: IceLevel } {
  // Ref de rappel gardée dans l'état : le salon peut être monté après le changement de `key`.
  const [el, setEl] = useState<HTMLElement | null>(null)
  const [level, setLevel] = useState<IceLevel>('high')

  // biome-ignore lint/correctness/useExhaustiveDependencies: `key` signale une liste à remesurer.
  useLayoutEffect(() => {
    if (!el) return
    let active = true
    const measure = () => {
      if (!active) return
      el.dataset.ice = 'high'
      const next = document.documentElement.scrollHeight > window.innerHeight + 1 ? 'low' : 'high'
      el.dataset.ice = next
      setLevel(next)
    }
    measure()
    window.addEventListener('resize', measure)
    document.fonts?.ready.then(measure).catch(() => {})
    return () => {
      active = false
      window.removeEventListener('resize', measure)
    }
  }, [el, key])

  return { ref: setEl, level }
}
