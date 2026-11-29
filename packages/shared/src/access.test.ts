import { describe, expect, it } from 'vitest'
import { effectiveScopes, parseScopes, SCOPE_LABELS, SCOPES } from './access.js'

describe('catalogue des permissions', () => {
  it('un membre ne peut pas exercer workspace:manage', () => {
    expect(effectiveScopes(['quizzes:read', 'workspace:manage'], 'member')).toEqual(new Set(['quizzes:read']))
  })
  it('un administrateur et un propriétaire le peuvent', () => {
    expect(effectiveScopes(['workspace:manage'], 'admin').has('workspace:manage')).toBe(true)
    expect(effectiveScopes(['workspace:manage'], 'owner').has('workspace:manage')).toBe(true)
  })
  it('parseScopes refuse une permission inconnue et dédoublonne', () => {
    expect(parseScopes(['quizzes:read', 'quizzes:read'])).toEqual(['quizzes:read'])
    expect(parseScopes(['quizzes:read', 'admin'])).toBeNull()
    expect(parseScopes('quizzes:read')).toBeNull()
  })
  it('chaque permission a un libellé', () => {
    for (const scope of SCOPES) expect(SCOPE_LABELS[scope].length).toBeGreaterThan(0)
  })
})
