import { useRef } from 'react'
import { useT } from '../../i18n/useT'

const STARS = [1, 2, 3, 4, 5]

/**
 * Note de 1 à 5 : un groupe de boutons radio natifs (`role="radiogroup"` nommé par sa légende), rendus en étoiles.
 * Chaque bouton se nomme « N sur 5 » (jamais la couleur seule). Les flèches déplacent la note,
 * un seul bouton est dans l'ordre de tabulation (celui coché, à défaut le premier).
 */
export function StarRating({
  name,
  legend,
  value,
  onChange,
}: {
  name: string
  legend: string
  value: number | null
  onChange: (rating: number) => void
}) {
  const { t } = useT()
  const groupRef = useRef<HTMLDivElement>(null)

  function move(delta: number, from: number) {
    const next = Math.min(5, Math.max(1, from + delta))
    onChange(next)
    groupRef.current?.querySelector<HTMLInputElement>(`input[value="${next}"]`)?.focus()
  }

  return (
    <div className="star-rating" role="radiogroup" aria-labelledby={`${name}-legend`} ref={groupRef}>
      <span className="star-rating__legend" id={`${name}-legend`}>
        {legend}
      </span>
      <div className="star-rating__stars">
        {STARS.map((n) => {
          const checked = value === n
          const filled = value !== null && n <= value
          return (
            <label key={n} className={`star-rating__star${filled ? ' star-rating__star--on' : ''}`}>
              <input
                type="radio"
                className="star-rating__input"
                name={name}
                value={n}
                checked={checked}
                tabIndex={checked || (value === null && n === 1) ? 0 : -1}
                onChange={() => onChange(n)}
                onKeyDown={(e) => {
                  const delta =
                    e.key === 'ArrowRight' || e.key === 'ArrowDown'
                      ? 1
                      : e.key === 'ArrowLeft' || e.key === 'ArrowUp'
                        ? -1
                        : 0
                  if (delta === 0) return
                  e.preventDefault()
                  move(delta, n)
                }}
              />
              <span className="star-rating__glyph" aria-hidden="true">
                {filled ? '★' : '☆'}
              </span>
              <span className="visually-hidden">{t('{n} sur 5', { n })}</span>
            </label>
          )
        })}
      </div>
    </div>
  )
}
