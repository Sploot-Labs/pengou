/** Calculs de contraste (WCAG 2), pour vérifier la palette et le décor. */
export type Rgb = [number, number, number]

/** Couleur `#rrggbb` en canaux de 0 à 255. */
export function parseHex(hex: string): Rgb {
  const channel = (start: number) => Number.parseInt(hex.slice(start, start + 2), 16)
  return [channel(1), channel(3), channel(5)]
}

/** Couleur obtenue en posant `top`, d'opacité `alpha`, sur `bottom`. */
export function composite(top: Rgb, bottom: Rgb, alpha: number): Rgb {
  const mix = (i: 0 | 1 | 2) => top[i] * alpha + bottom[i] * (1 - alpha)
  return [mix(0), mix(1), mix(2)]
}

function luminance(color: Rgb): number {
  const linear = (value: number) => {
    const c = value / 255
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  }
  return 0.2126 * linear(color[0]) + 0.7152 * linear(color[1]) + 0.0722 * linear(color[2])
}

/** Rapport de contraste entre deux couleurs opaques, de 1 à 21. */
export function contrast(a: Rgb, b: Rgb): number {
  const [la, lb] = [luminance(a), luminance(b)]
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05)
}
