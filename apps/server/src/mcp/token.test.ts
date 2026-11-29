import { randomUUID } from 'node:crypto'
import { beforeAll, describe, expect, it } from 'vitest'
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT, type CryptoKey, type JWTVerifyGetKey } from 'jose'
import { verifyAccessToken } from './token.js'

// Vérification pure d'un jeton d'accès OAuth : clés EdDSA générées pour le test, horloge fixe.

const ISSUER = 'http://localhost:3000/api/auth'
const AUDIENCE = 'http://localhost:3000/mcp'
const CLIENT_ID = 'https://client.example/oauth/client.json'
const NOW = new Date('2026-11-13T10:00:00Z')
const NOW_S = Math.floor(NOW.getTime() / 1000)

let privateKey: CryptoKey
let otherPrivateKey: CryptoKey
let keys: JWTVerifyGetKey
const tenantId = randomUUID()

beforeAll(async () => {
  const pair = await generateKeyPair('EdDSA', { crv: 'Ed25519' })
  privateKey = pair.privateKey
  otherPrivateKey = (await generateKeyPair('EdDSA', { crv: 'Ed25519' })).privateKey
  keys = createLocalJWKSet({ keys: [{ ...(await exportJWK(pair.publicKey)), kid: 'k1', alg: 'EdDSA' }] })
})

type Claims = Record<string, unknown>

function baseClaims(overrides: Claims = {}): Claims {
  const claims: Claims = {
    sub: 'user-1',
    client_id: CLIENT_ID,
    azp: CLIENT_ID,
    pengou_tenant: tenantId,
    scope: 'quizzes:read quizzes:write',
    iss: ISSUER,
    aud: AUDIENCE,
    iat: NOW_S - 10,
    exp: NOW_S + 590,
    jti: randomUUID(),
    ...overrides,
  }
  for (const [name, value] of Object.entries(claims)) if (value === undefined) delete claims[name]
  return claims
}

function sign(claims: Claims, opts: { key?: CryptoKey; typ?: string } = {}): Promise<string> {
  return new SignJWT(claims)
    .setProtectedHeader({ alg: 'EdDSA', kid: 'k1', typ: opts.typ ?? 'at+jwt' })
    .sign(opts.key ?? privateKey)
}

function unsigned(claims: Claims): string {
  const part = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url')
  return `${part({ alg: 'none', typ: 'at+jwt' })}.${part(claims)}.`
}

function verify(token: string) {
  return verifyAccessToken(token, { keys, issuer: ISSUER, audience: AUDIENCE, now: NOW })
}

describe('verifyAccessToken', () => {
  it('accepte un jeton bien formé et rend ses revendications', async () => {
    const result = await verify(await sign(baseClaims()))
    expect(result).toEqual({
      userId: 'user-1',
      clientId: CLIENT_ID,
      tenantId,
      scopes: ['quizzes:read', 'quizzes:write'],
      expiresAt: new Date((NOW_S + 590) * 1000),
    })
  })

  const cases: Array<[string, string, () => Promise<string> | string]> = [
    ['signé par une autre clé', 'signature', () => sign(baseClaims(), { key: otherPrivateKey })],
    ["d'un autre émetteur", 'issuer', () => sign(baseClaims({ iss: 'https://autre.example/api/auth' }))],
    ['destiné à une autre ressource', 'audience', () => sign(baseClaims({ aud: 'http://localhost:3000/api' }))],
    ['expiré depuis une seconde', 'expired', () => sign(baseClaims({ exp: NOW_S - 1 }))],
    ['sans espace', 'claims', () => sign(baseClaims({ pengou_tenant: undefined }))],
    ['sans client_id', 'claims', () => sign(baseClaims({ client_id: undefined }))],
    ['non signé (alg none)', 'malformed', () => unsigned(baseClaims())],
    ['de typ JWT', 'malformed', () => sign(baseClaims(), { typ: 'JWT' })],
    ["qui n'est pas un JWT", 'malformed', () => 'pas-un-jwt'],
  ]
  it.each(cases)('refuse un jeton %s', async (_label, refusal, build) => {
    expect(await verify(await build())).toEqual({ refusal })
  })

  it('refuse un jeton signé par un algorithme symétrique', async () => {
    const token = await new SignJWT(baseClaims())
      .setProtectedHeader({ alg: 'HS256', typ: 'at+jwt' })
      .sign(new TextEncoder().encode('un-secret-partage-de-trente-deux-octets'))
    expect(await verify(token)).toEqual({ refusal: 'malformed' })
  })

  it("refuse un jeton sans sujet, sans expiration, ou dont l'espace n'est pas un identifiant", async () => {
    expect(await verify(await sign(baseClaims({ sub: undefined })))).toEqual({ refusal: 'claims' })
    expect(await verify(await sign(baseClaims({ exp: undefined })))).toEqual({ refusal: 'claims' })
    expect(await verify(await sign(baseClaims({ pengou_tenant: 'pas-un-uuid' })))).toEqual({ refusal: 'claims' })
  })

  it('ignore offline_access et les permissions inconnues', async () => {
    const result = await verify(await sign(baseClaims({ scope: 'quizzes:read offline_access admin' })))
    expect(result).toMatchObject({ scopes: ['quizzes:read'] })
  })
})
