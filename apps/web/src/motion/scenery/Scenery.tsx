import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useReducedMotion } from '../MotionProvider.js'
import type { Ambiance } from './ambiances.js'
import { auroraPixels } from './paintAurora.js'
import { WaddlePenguin } from './WaddlePenguin.js'
import './scenery.css'

/** Durée du fondu entre deux ciels, la même que la transition de `.scenery__aurora`. */
const FADE_MS = 1000
const WIDTH = 360
const HEIGHT = 180

/** Un ciel, peint une seule fois à son montage. Sans canvas disponible, il reste le fond uni. */
function Aurora({ ambiance, leaving }: { ambiance: Ambiance; leaving: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null)
  useLayoutEffect(() => {
    const ctx = ref.current?.getContext('2d')
    if (!ctx) return
    const image = ctx.createImageData(WIDTH, HEIGHT)
    image.data.set(auroraPixels(ambiance, WIDTH, HEIGHT))
    ctx.putImageData(image, 0, 0)
  }, [ambiance])
  return (
    <canvas
      ref={ref}
      className="scenery__aurora"
      width={WIDTH}
      height={HEIGHT}
      data-ambiance={ambiance}
      data-leaving={leaving || undefined}
    />
  )
}

export interface SceneryProps {
  ambiance: Ambiance
  ice: 'none' | 'dark' | 'light'
  iceLevel?: 'low' | 'high'
  penguins?: boolean
}

/**
 * Décor commun : étoiles, aurore et banquise, derrière le contenu. Purement décoratif, et visible en
 * sombre seulement (`scenery.css`). Le garder monté quand l'ambiance change : c'est ce qui permet au
 * ciel de passer d'une teinte à l'autre en fondu.
 */
export function Scenery({ ambiance, ice, iceLevel = 'high', penguins = false }: SceneryProps) {
  const reduced = useReducedMotion()
  const [skies, setSkies] = useState<{ id: number; ambiance: Ambiance }[]>([{ id: 0, ambiance }])
  const last = skies[skies.length - 1]
  if (last && last.ambiance !== ambiance) setSkies([...skies, { id: last.id + 1, ambiance }])

  useEffect(() => {
    if (skies.length < 2) return
    const timer = setTimeout(() => setSkies((all) => all.slice(-1)), FADE_MS)
    return () => clearTimeout(timer)
  }, [skies])

  return (
    <div className="scenery" aria-hidden="true" data-ambiance={ambiance}>
      <div className="scenery__stars" />
      <div className="scenery__sky">
        {(reduced ? skies.slice(-1) : skies).map((sky) => (
          <Aurora key={sky.id} ambiance={sky.ambiance} leaving={sky !== last} />
        ))}
      </div>
      {ice !== 'none' && (
        <div className="scenery__ice" data-ice={ice} data-level={iceLevel}>
          <i />
          <i />
          {penguins &&
            [64, 92, 52].map((width) => <WaddlePenguin key={width} className="scenery__penguin" width={width} />)}
        </div>
      )}
    </div>
  )
}
