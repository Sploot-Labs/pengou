import { describe, expect, it } from 'vitest'
import { FEEDBACK_DEFAULT_TIME_ZONE, FEEDBACK_TOKEN_TTL_MS, isMorningAfter } from './feedback-morning.js'

// Toutes les dates sont en UTC (suffixe Z) et chaque appel nomme son fuseau : le résultat ne dépend
// jamais du fuseau de la machine qui lance les tests.
const at = (iso: string) => new Date(iso)

describe('isMorningAfter', () => {
  it('valeurs fixées : repli Europe/Paris, jeton valable 30 jours', () => {
    expect(FEEDBACK_DEFAULT_TIME_ZONE).toBe('Europe/Paris')
    expect(FEEDBACK_TOKEN_TTL_MS).toBe(30 * 86_400_000)
  })

  it('Paris : fin la veille à 22 h, maintenant 9 h 30 → vrai', () => {
    expect(isMorningAfter(at('2026-12-01T21:00:00Z'), at('2026-12-02T08:30:00Z'), 'Europe/Paris')).toBe(true)
  })

  it('8 h 59 et 12 h 00 locales → faux ; 9 h 00 et 11 h 59 → vrai', () => {
    const end = at('2026-12-01T21:00:00Z')
    expect(isMorningAfter(end, at('2026-12-02T07:59:00Z'), 'Europe/Paris')).toBe(false)
    expect(isMorningAfter(end, at('2026-12-02T08:00:00Z'), 'Europe/Paris')).toBe(true)
    expect(isMorningAfter(end, at('2026-12-02T10:59:00Z'), 'Europe/Paris')).toBe(true)
    expect(isMorningAfter(end, at('2026-12-02T11:00:00Z'), 'Europe/Paris')).toBe(false)
  })

  it("fin le jour même ou l'avant-veille → faux", () => {
    const now = at('2026-12-02T08:30:00Z')
    // 7 h à Paris le 2 décembre : même jour.
    expect(isMorningAfter(at('2026-12-02T06:00:00Z'), now, 'Europe/Paris')).toBe(false)
    // 0 h 30 à Paris le 2 décembre, encore le 1er en UTC : c'est la date locale qui compte.
    expect(isMorningAfter(at('2026-12-01T23:30:00Z'), now, 'Europe/Paris')).toBe(false)
    // 23 h 30 à Paris le 1er décembre : la veille.
    expect(isMorningAfter(at('2026-12-01T22:30:00Z'), now, 'Europe/Paris')).toBe(true)
    // 22 h à Paris le 30 novembre : l'avant-veille.
    expect(isMorningAfter(at('2026-11-30T21:00:00Z'), now, 'Europe/Paris')).toBe(false)
  })

  it("changement de mois et d'année : le 31 décembre est la veille du 1er janvier", () => {
    expect(isMorningAfter(at('2026-12-31T20:00:00Z'), at('2027-01-01T09:00:00Z'), 'Europe/Paris')).toBe(true)
  })

  it('Tokyo et Los Angeles : la veille et le matin sont ceux du fuseau, pas de Paris', () => {
    // Tokyo (UTC+9) : fin à 23 h le 1er, maintenant 9 h 30 le 2 (1 h 30 à Paris).
    const tokyoEnd = at('2026-12-01T14:00:00Z')
    const tokyoNow = at('2026-12-02T00:30:00Z')
    expect(isMorningAfter(tokyoEnd, tokyoNow, 'Asia/Tokyo')).toBe(true)
    expect(isMorningAfter(tokyoEnd, tokyoNow, 'Europe/Paris')).toBe(false)
    // 9 h 30 à Paris, 17 h 30 à Tokyo : trop tard pour Tokyo.
    expect(isMorningAfter(tokyoEnd, at('2026-12-02T08:30:00Z'), 'Asia/Tokyo')).toBe(false)

    // Los Angeles (UTC-8 en décembre) : fin à 21 h le 1er, maintenant 9 h 30 le 2 (18 h 30 à Paris).
    const laEnd = at('2026-12-02T05:00:00Z')
    const laNow = at('2026-12-02T17:30:00Z')
    expect(isMorningAfter(laEnd, laNow, 'America/Los_Angeles')).toBe(true)
    expect(isMorningAfter(laEnd, laNow, 'Europe/Paris')).toBe(false)
    // 9 h 30 à Paris, 0 h 30 à Los Angeles : jamais la nuit.
    expect(isMorningAfter(laEnd, at('2026-12-02T08:30:00Z'), 'America/Los_Angeles')).toBe(false)
  })

  it("jour de changement d'heure (America/New_York, 2026-11-01) : fenêtre de 9 h à 12 h locale respectée", () => {
    // Retour à l'heure d'hiver à 2 h : le matin du 1er novembre est à UTC-5.
    const end = at('2026-10-31T23:00:00Z') // 19 h (UTC-4) le 31 octobre
    const tz = 'America/New_York'
    expect(isMorningAfter(end, at('2026-11-01T13:00:00Z'), tz)).toBe(false) // 8 h, et non 9 h
    expect(isMorningAfter(end, at('2026-11-01T13:59:00Z'), tz)).toBe(false) // 8 h 59
    expect(isMorningAfter(end, at('2026-11-01T14:00:00Z'), tz)).toBe(true) // 9 h
    expect(isMorningAfter(end, at('2026-11-01T16:59:00Z'), tz)).toBe(true) // 11 h 59
    expect(isMorningAfter(end, at('2026-11-01T17:00:00Z'), tz)).toBe(false) // 12 h
  })

  it("fuseau invalide : calcul à l'heure de Paris", () => {
    const end = at('2026-12-01T21:00:00Z')
    for (const tz of ['Mars/Olympus', '', 'pas un fuseau']) {
      expect(isMorningAfter(end, at('2026-12-02T08:30:00Z'), tz), tz).toBe(true)
      expect(isMorningAfter(end, at('2026-12-02T07:30:00Z'), tz), tz).toBe(false)
      expect(isMorningAfter(at('2026-12-01T14:00:00Z'), at('2026-12-02T00:30:00Z'), tz), tz).toBe(false)
    }
  })
})
