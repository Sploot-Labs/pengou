import { parseHex } from '../../theme/contrast.js'
import { AMBIANCES, type Ambiance } from './ambiances.js'

/** Dimensions de dessin des voiles ; l'image est ensuite étirée à l'écran. */
const WIDTH = 360
const HEIGHT = 180

/** Opacité du voile `n` (0 ou 1, sur 1) au point (x, y) : bord bas ondulé, fondu vers le haut. */
function veil(n: number, x: number, y: number): number {
  const base = HEIGHT * (n ? 0.5 : 0.68) + Math.sin(x / 38 + n * 2) * 20 + Math.sin(x / 17 + n) * 7
  const height = 70 + Math.sin(x / 9 + n * 3) * 16 + Math.sin(x / 3.7) * 8
  const at = (y - (base - height)) / (height + 14)
  if (at <= 0 || at >= 1) return 0
  const glow = 0.72 + 0.28 * Math.sin(x / 23 + n * 4)
  return glow * (at < 0.8 ? at / 0.8 : (1 - at) / 0.2)
}

/**
 * Pixels RGBA de l'aurore. Là où les deux voiles se croisent, l'opacité est celle du plus fort et la
 * teinte leur moyenne pondérée : la force de l'ambiance est un plafond, dont dépendent les contrastes.
 */
export function auroraPixels(ambiance: Ambiance, width: number, height: number): Uint8ClampedArray {
  const { colors, strength } = AMBIANCES[ambiance]
  const [first, second] = [parseHex(colors[0]), parseHex(colors[1])]
  const pixels = new Uint8ClampedArray(width * height * 4)
  for (let row = 0; row < height; row++) {
    for (let col = 0; col < width; col++) {
      const x = (col / width) * WIDTH
      const y = (row / height) * HEIGHT
      const a1 = veil(0, x, y)
      const a2 = veil(1, x, y)
      if (a1 + a2 === 0) continue
      const share = a1 / (a1 + a2)
      const i = (row * width + col) * 4
      pixels[i] = first[0] * share + second[0] * (1 - share)
      pixels[i + 1] = first[1] * share + second[1] * (1 - share)
      pixels[i + 2] = first[2] * share + second[2] * (1 - share)
      pixels[i + 3] = Math.max(a1, a2) * strength * 255
    }
  }
  return pixels
}
