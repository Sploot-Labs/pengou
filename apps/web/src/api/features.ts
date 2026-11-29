import { useEffect, useState } from 'react'
import { apiGet } from './client'

/** Fonctionnalités serveur publiques (`GET /api/auth-features`). */
export interface AuthFeatures {
  mailEnabled: boolean
  /** Partie de démonstration sans compte (`/demo`) proposée par l'instance. */
  demoEnabled: boolean
  /** Nombre de joueurs d'une démonstration, annoncé sur l'écran `/demo`. */
  demoMaxPlayers: number
  /** Clés API proposées par l'instance. */
  apiKeysEnabled: boolean
  /** Serveur MCP proposé par l'instance. */
  mcpEnabled: boolean
  /** Adresse canonique du serveur MCP (`<BETTER_AUTH_URL>/mcp`), `null` quand il est coupé. */
  mcpUrl: string | null
}

/** Repli tant que le serveur n'a pas répondu, ou s'il est injoignable. */
const FALLBACK: AuthFeatures = {
  mailEnabled: false,
  demoEnabled: false,
  demoMaxPlayers: 30,
  apiKeysEnabled: false,
  mcpEnabled: false,
  mcpUrl: null,
}

type Loaded = AuthFeatures & { failed: boolean }

/**
 * État rendu aux écrans. `loading` : le serveur n'a pas encore répondu. `failed` : il n'a pas pu être
 * joint, les fonctionnalités valent alors le repli. Un écran qui affirme qu'une fonctionnalité est
 * désactivée doit écarter ces deux cas, sinon il le dirait à tort.
 */
export type AuthFeaturesState = AuthFeatures & { loading: boolean; failed: boolean }

// Un seul fetch pour la durée de vie de la page, partagé par tous les composants.
let cached: Promise<Loaded> | null = null

function loadFeatures(): Promise<Loaded> {
  if (!cached) {
    cached = apiGet<AuthFeatures>('/api/auth-features')
      .then((features) => ({ ...features, failed: false }))
      .catch(() => {
        // Échec réseau ou serveur : on se replie sur « sans e-mail, sans démonstration » et on permet
        // un nouvel essai.
        cached = null
        return { ...FALLBACK, failed: true }
      })
  }
  return cached
}

export function useAuthFeatures(): AuthFeaturesState {
  const [state, setState] = useState<AuthFeaturesState>({ ...FALLBACK, loading: true, failed: false })

  useEffect(() => {
    let active = true
    void loadFeatures().then((features) => {
      if (!active) return
      setState({
        mailEnabled: features.mailEnabled === true,
        demoEnabled: features.demoEnabled === true,
        demoMaxPlayers: typeof features.demoMaxPlayers === 'number' ? features.demoMaxPlayers : FALLBACK.demoMaxPlayers,
        apiKeysEnabled: features.apiKeysEnabled === true,
        mcpEnabled: features.mcpEnabled === true,
        mcpUrl: typeof features.mcpUrl === 'string' ? features.mcpUrl : null,
        loading: false,
        failed: features.failed,
      })
    })
    return () => {
      active = false
    }
  }, [])

  return state
}
