import { describe, expect, it } from 'vitest'
import { errorChain, hasPgErrorCode, PG_FOREIGN_KEY_VIOLATION, PG_UNIQUE_VIOLATION } from './errors.js'

function postgresError(code: string): Error {
  return Object.assign(new Error('violation'), { code })
}

describe('hasPgErrorCode', () => {
  it("reconnaît le code porté par l'erreur elle-même", () => {
    expect(hasPgErrorCode(postgresError('23503'), PG_FOREIGN_KEY_VIOLATION)).toBe(true)
    expect(hasPgErrorCode(postgresError('23505'), PG_UNIQUE_VIOLATION)).toBe(true)
  })

  it("descend la chaîne des causes : erreur Drizzle qui enveloppe l'erreur du pilote", () => {
    const wrapped = new Error('Failed query: delete from "quiz"', { cause: postgresError('23503') })
    expect(hasPgErrorCode(wrapped, PG_FOREIGN_KEY_VIOLATION)).toBe(true)
    expect(hasPgErrorCode(wrapped, PG_UNIQUE_VIOLATION)).toBe(false)
  })

  it('rend faux pour une erreur sans code, une valeur qui n est pas un objet ou une chaîne circulaire', () => {
    expect(hasPgErrorCode(new Error('panne'), PG_FOREIGN_KEY_VIOLATION)).toBe(false)
    expect(hasPgErrorCode('23503', PG_FOREIGN_KEY_VIOLATION)).toBe(false)
    expect(hasPgErrorCode(null, PG_FOREIGN_KEY_VIOLATION)).toBe(false)
    const loop = new Error('boucle')
    ;(loop as { cause?: unknown }).cause = loop
    expect(hasPgErrorCode(loop, PG_FOREIGN_KEY_VIOLATION)).toBe(false)
  })
})

describe('errorChain', () => {
  it("rend l'erreur puis au plus cinq causes, sans repasser par une cause déjà vue", () => {
    let error: Error = new Error('fond')
    for (let i = 0; i < 6; i++) error = new Error(`niveau ${i}`, { cause: error })
    expect([...errorChain(error)].map((link) => (link as Error).message)).toEqual([
      'niveau 5',
      'niveau 4',
      'niveau 3',
      'niveau 2',
      'niveau 1',
      'niveau 0',
    ])
    const loop = new Error('boucle')
    ;(loop as { cause?: unknown }).cause = loop
    expect([...errorChain(loop)]).toEqual([loop])
    expect([...errorChain('texte')]).toEqual([])
  })
})
