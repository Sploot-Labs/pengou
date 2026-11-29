import type { Scope } from '@splootlabs/shared/access'
import { apiGet, apiPost } from './client'

/** Réponse de `GET /api/oauth/consent-request` : ce que l'application demande et ce que l'utilisateur peut accorder. */
export interface ConsentRequest {
  /**
   * `name` : nom déclaré par le client, filtré et borné par le serveur. `idHost` : hôte de son
   * identifiant, la seule donnée vérifiée (`null` pour un client sans document de métadonnées). Adresse
   * de retour : `host`, son hôte quand elle est en http(s) ; sinon `appScheme`, le schéma privé d'une
   * application installée (nettoyé et borné par le serveur). Exactement l'un des deux est renseigné.
   */
  client: {
    name: string
    idHost: string | null
    host: string | null
    appScheme: string | null
    uri: string | null
    logoUrl: string | null
  }
  requestedScopes: Scope[]
  workspaces: { tenantId: string; name: string; role: string; grantableScopes: Scope[] }[]
  /** Non nul quand l'autorisation est refusée d'avance (adresse e-mail non confirmée). */
  blocked: null | 'email-unverified'
}

/** `signedQuery` est la requête signée de la page, sans le `?` initial, transmise telle quelle. */
export function fetchConsentRequest(signedQuery: string): Promise<ConsentRequest> {
  return apiGet<ConsentRequest>(`/api/oauth/consent-request?${signedQuery}`)
}

export function submitConsent(input: {
  oauthQuery: string
  accept: boolean
  tenantId?: string
  scopes?: Scope[]
}): Promise<{ url: string }> {
  return apiPost<{ url: string }>('/api/oauth/consent', {
    oauth_query: input.oauthQuery,
    accept: input.accept,
    ...(input.tenantId ? { tenantId: input.tenantId } : {}),
    ...(input.scopes ? { scopes: input.scopes } : {}),
  })
}

/** Vrai si la recherche de l'URL porte une demande OAuth signée (`client_id` et `sig`). */
export function hasOAuthQuery(search: string): boolean {
  const params = new URLSearchParams(search)
  return Boolean(params.get('client_id')) && Boolean(params.get('sig'))
}

/**
 * Adresse qui reprend l'autorisation après connexion : le fournisseur accepte la requête signée
 * reçue par /login telle quelle (essai R1). C'est une navigation complète, pas une route du routeur.
 */
export function oauthResumeUrl(search: string): string {
  return `/api/auth/oauth2/authorize${search.startsWith('?') || search === '' ? search : `?${search}`}`
}
