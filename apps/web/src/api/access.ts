import type { Scope } from '@splootlabs/shared/access'
import { apiDelete, apiGet, apiPost } from './client'

/** Clé API telle que la liste la renvoie : jamais le secret, seulement son début (`start`). */
export interface ApiKey {
  id: string
  name: string
  start: string
  scopes: Scope[]
  createdAt: string
  expiresAt: string
  lastUsedAt: string | null
}

export function fetchApiKeys(): Promise<{ keys: ApiKey[] }> {
  return apiGet<{ keys: ApiKey[] }>('/api/api-keys')
}

/** Le secret n'est renvoyé que par cette réponse : l'appelant doit le montrer tout de suite. */
export function createApiKey(input: {
  name: string
  scopes: Scope[]
  durationDays: 30 | 90 | 365
}): Promise<{ key: ApiKey; secret: string }> {
  return apiPost<{ key: ApiKey; secret: string }>('/api/api-keys', input)
}

export function revokeApiKey(id: string): Promise<void> {
  return apiDelete<void>(`/api/api-keys/${encodeURIComponent(id)}`)
}

/**
 * Application autorisée par l'hôte (OAuth) pour l'espace actif. `clientHost` est l'hôte de l'identifiant
 * du client, que Pengou a vérifié en y lisant son document de métadonnées ; `null` pour un client
 * enregistré dynamiquement, qui n'a pas d'hôte vérifié.
 */
export interface ConnectedApp {
  id: string
  clientName: string
  clientHost: string | null
  scopes: Scope[]
  createdAt: string
}

export function fetchConnectedApps(): Promise<{ apps: ConnectedApp[] }> {
  return apiGet<{ apps: ConnectedApp[] }>('/api/connected-apps')
}

export function revokeConnectedApp(id: string): Promise<void> {
  return apiDelete<void>(`/api/connected-apps/${encodeURIComponent(id)}`)
}
