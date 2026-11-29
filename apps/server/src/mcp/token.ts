import { errors, jwtVerify, type JWTPayload, type JWTVerifyGetKey } from 'jose'
import { TENANT_CLAIM } from '@splootlabs/auth'
import { isScope, type Scope } from '@splootlabs/shared'

/** Revendications utiles d'un jeton d'accès OAuth vérifié. */
export type AccessTokenClaims = { userId: string; clientId: string; tenantId: string; scopes: Scope[]; expiresAt: Date }

/** Raison du refus d'un jeton, pour le journal (jamais renvoyée au client). */
export type TokenRefusal = 'malformed' | 'signature' | 'issuer' | 'audience' | 'expired' | 'claims'

/**
 * Algorithmes acceptés : seulement asymétriques. Un algorithme symétrique (HS256) permettrait de
 * signer avec une clé publique prise pour un secret, et `none` n'a pas de signature.
 */
const ASYMMETRIC_ALGORITHMS = [
  'EdDSA',
  'Ed25519',
  'ES256',
  'ES384',
  'ES512',
  'RS256',
  'RS384',
  'RS512',
  'PS256',
  'PS384',
  'PS512',
]

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

function nonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0
}

/** Permissions connues du jeton, sans doublon : `offline_access` et les valeurs inconnues sont ignorées. */
function knownScopes(scope: unknown): Scope[] {
  if (typeof scope !== 'string') return []
  return [...new Set(scope.split(' ').filter(isScope))]
}

function refusalOf(error: unknown): TokenRefusal {
  if (error instanceof errors.JWTExpired) return 'expired'
  if (error instanceof errors.JWTClaimValidationFailed) {
    if (error.claim === 'iss') return 'issuer'
    if (error.claim === 'aud') return 'audience'
    if (error.claim === 'typ') return 'malformed'
    return 'claims'
  }
  if (error instanceof errors.JWSSignatureVerificationFailed || error instanceof errors.JWKSNoMatchingKey) {
    return 'signature'
  }
  // JWSInvalid, JWTInvalid, JOSEAlgNotAllowed, JOSENotSupported... : ce n'est pas un jeton recevable.
  if (error instanceof errors.JOSEError) return 'malformed'
  throw error
}

/**
 * Vérifie un jeton d'accès OAuth destiné à /mcp (RFC 9068) : en-tête `typ` `at+jwt`, algorithme
 * asymétrique, signature, émetteur, audience, expiration selon l'horloge fournie, puis présence du
 * sujet, du client et de l'espace. Pur : la lecture des clés est confiée à `keys`. Une erreur
 * inattendue de `keys` (base indisponible) est relancée, jamais confondue avec un refus.
 */
export async function verifyAccessToken(
  token: string,
  opts: { keys: JWTVerifyGetKey; issuer: string; audience: string; now: Date },
): Promise<AccessTokenClaims | { refusal: TokenRefusal }> {
  let payload: JWTPayload
  try {
    const verified = await jwtVerify(token, opts.keys, {
      algorithms: ASYMMETRIC_ALGORITHMS,
      typ: 'at+jwt',
      issuer: opts.issuer,
      audience: opts.audience,
      currentDate: opts.now,
      requiredClaims: ['exp', 'sub'],
    })
    payload = verified.payload
  } catch (error) {
    return { refusal: refusalOf(error) }
  }
  const tenantId = payload[TENANT_CLAIM]
  const clientId = payload.client_id
  if (!nonEmptyString(payload.sub) || !nonEmptyString(clientId) || typeof payload.exp !== 'number') {
    return { refusal: 'claims' }
  }
  // L'espace sert de clé en base (colonne uuid) : une valeur d'une autre forme est refusée ici.
  if (typeof tenantId !== 'string' || !UUID.test(tenantId)) return { refusal: 'claims' }
  return {
    userId: payload.sub,
    clientId,
    tenantId,
    scopes: knownScopes(payload.scope),
    expiresAt: new Date(payload.exp * 1000),
  }
}
