import { beforeEach, describe, expect, it, vi } from 'vitest'

const mockGet = vi.fn()
const mockPost = vi.fn()
vi.mock('./client', () => ({
  apiGet: (...args: unknown[]) => mockGet(...args),
  apiPost: (...args: unknown[]) => mockPost(...args),
}))

import { fetchConsentRequest, hasOAuthQuery, oauthResumeUrl, submitConsent } from './oauth'

beforeEach(() => {
  mockGet.mockReset()
  mockPost.mockReset()
})

describe('hasOAuthQuery', () => {
  it('reconnaît une demande signée', () => {
    expect(hasOAuthQuery('?client_id=https%3A%2F%2Fa.example%2Fc.json&response_type=code&sig=abc')).toBe(true)
  })

  it('refuse une recherche sans client_id ou sans signature', () => {
    expect(hasOAuthQuery('')).toBe(false)
    expect(hasOAuthQuery('?next=%2Fjoin')).toBe(false)
    expect(hasOAuthQuery('?client_id=abc')).toBe(false)
    expect(hasOAuthQuery('?sig=abc')).toBe(false)
    expect(hasOAuthQuery('?client_id=&sig=')).toBe(false)
  })
})

describe('oauthResumeUrl', () => {
  it("reprend la requête telle qu'elle est reçue", () => {
    expect(oauthResumeUrl('?client_id=a%2Fb&sig=x%3D')).toBe('/api/auth/oauth2/authorize?client_id=a%2Fb&sig=x%3D')
  })

  it("tolère une recherche sans point d'interrogation", () => {
    expect(oauthResumeUrl('client_id=a&sig=x')).toBe('/api/auth/oauth2/authorize?client_id=a&sig=x')
  })
})

describe('fetchConsentRequest', () => {
  it('appelle la route de consentement avec la requête signée telle quelle', async () => {
    mockGet.mockResolvedValue({ ok: true })
    await fetchConsentRequest('client_id=a%2Fb&sig=x%3D')
    expect(mockGet).toHaveBeenCalledWith('/api/oauth/consent-request?client_id=a%2Fb&sig=x%3D')
  })
})

describe('submitConsent', () => {
  it("envoie la requête, le choix, l'espace et les permissions", async () => {
    mockPost.mockResolvedValue({ url: 'https://a.example/cb' })
    await submitConsent({ oauthQuery: 'client_id=a&sig=x', accept: true, tenantId: 't1', scopes: ['quizzes:read'] })
    expect(mockPost).toHaveBeenCalledWith('/api/oauth/consent', {
      oauth_query: 'client_id=a&sig=x',
      accept: true,
      tenantId: 't1',
      scopes: ['quizzes:read'],
    })
  })

  it("omet l'espace et les permissions quand ils sont absents", async () => {
    mockPost.mockResolvedValue({ url: 'https://a.example/cb' })
    await submitConsent({ oauthQuery: 'client_id=a&sig=x', accept: false })
    const body = mockPost.mock.calls[0]?.[1] as Record<string, unknown>
    expect(body).toEqual({ oauth_query: 'client_id=a&sig=x', accept: false })
    expect(Object.keys(body).sort()).toEqual(['accept', 'oauth_query'])
  })
})
