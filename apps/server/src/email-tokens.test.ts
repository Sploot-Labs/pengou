import { createHash, createHmac } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { hashFeedbackToken, newFeedbackToken, unsubscribeToken, verifyUnsubscribeToken } from './email-tokens.js'

const SECRET = 'secret-de-test-assez-long-pour-hmac'
const USER_ID = 'Yx7kP2qLmN4rT8vW'

describe('jeton de désinscription', () => {
  it('aller-retour du jeton de désinscription ; signature ou identifiant modifiés : null', () => {
    const token = unsubscribeToken(SECRET, USER_ID)
    expect(verifyUnsubscribeToken(SECRET, token)).toBe(USER_ID)

    const [idPart, sigPart] = token.split('.') as [string, string]
    expect(idPart).toBe(Buffer.from(USER_ID, 'utf8').toString('base64url'))
    // Format exact : clé dérivée du secret, puis HMAC de l'identifiant.
    const key = createHmac('sha256', SECRET).update('pengou/emails-unsubscribe/v1').digest()
    expect(sigPart).toBe(createHmac('sha256', key).update(USER_ID).digest('base64url'))

    const flip = (s: string) => (s[0] === 'A' ? 'B' : 'A') + s.slice(1)
    expect(verifyUnsubscribeToken(SECRET, `${idPart}.${flip(sigPart)}`)).toBeNull()
    expect(verifyUnsubscribeToken(SECRET, `${Buffer.from('autre-compte').toString('base64url')}.${sigPart}`)).toBeNull()
    expect(verifyUnsubscribeToken(SECRET, `${idPart}.${sigPart.slice(0, -1)}`)).toBeNull()
    expect(verifyUnsubscribeToken(SECRET, `${idPart}.${sigPart}.x`)).toBeNull()
    expect(verifyUnsubscribeToken(SECRET, idPart)).toBeNull()
    expect(verifyUnsubscribeToken(SECRET, `.${sigPart}`)).toBeNull()
    expect(verifyUnsubscribeToken(SECRET, `${idPart}.`)).toBeNull()
    expect(verifyUnsubscribeToken(SECRET, '')).toBeNull()
    expect(verifyUnsubscribeToken(SECRET, `${idPart}=.${sigPart}`)).toBeNull()
  })

  it('un autre secret ne vérifie pas le jeton', () => {
    const token = unsubscribeToken(SECRET, USER_ID)
    expect(verifyUnsubscribeToken(`${SECRET}-autre`, token)).toBeNull()
  })
})

describe("jeton de l'e-mail d'avis", () => {
  it('newFeedbackToken : 43 caractères base64url, empreinte = hashFeedbackToken(token)', () => {
    const a = newFeedbackToken()
    const b = newFeedbackToken()
    expect(a.token).toMatch(/^[A-Za-z0-9_-]{43}$/)
    expect(Buffer.from(a.token, 'base64url')).toHaveLength(32)
    expect(a.tokenHash).toMatch(/^[0-9a-f]{64}$/)
    expect(a.tokenHash).toBe(hashFeedbackToken(a.token))
    expect(a.tokenHash).toBe(createHash('sha256').update(a.token).digest('hex'))
    expect(b.token).not.toBe(a.token)
  })
})
