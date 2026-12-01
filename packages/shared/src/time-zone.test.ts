import { describe, it, expect } from 'vitest'
import { isTimeZone } from './time-zone'

describe('isTimeZone', () => {
  it('accepte un identifiant IANA', () => {
    expect(isTimeZone('Europe/Paris')).toBe(true)
    expect(isTimeZone('America/Los_Angeles')).toBe(true)
    expect(isTimeZone('UTC')).toBe(true)
  })
  it('refuse le reste', () => {
    for (const v of ['', 'Mars/Olympus', 'x'.repeat(65), 42, null, undefined]) expect(isTimeZone(v)).toBe(false)
  })
})
