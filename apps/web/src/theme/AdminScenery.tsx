import { matchPath, useLocation } from 'react-router-dom'
import { Scenery } from '../motion/index.js'

type AdminAmbiance = 'home' | 'work' | 'entry'

const ROUTES: Record<AdminAmbiance, string[]> = {
  home: ['/'],
  entry: [
    '/login',
    '/signup',
    '/forgot-password',
    '/reset-password',
    '/demo',
    '/oauth/consent',
    '/invitations/:token',
    '/avis/:token',
    '/desinscription/:token',
  ],
  work: [
    '/quizzes/:quizId',
    '/library',
    '/sessions/:sessionId',
    '/workspace',
    '/account',
    '/access',
    '/credits',
    '/docs/api',
  ],
}

/** Ambiance d'une page d'administration ; `null` sur les écrans de jeu, qui posent leur propre décor. */
export function adminAmbiance(pathname: string): AdminAmbiance | null {
  for (const ambiance of ['home', 'entry', 'work'] as const) {
    if (ROUTES[ambiance].some((path) => matchPath(path, pathname))) return ambiance
  }
  return null
}

/** Décor de l'administration, monté une seule fois dans la coquille : il reste en place d'une page à l'autre. */
export function AdminScenery() {
  const ambiance = adminAmbiance(useLocation().pathname)
  if (!ambiance) return null
  return <Scenery ambiance={ambiance} ice={ambiance === 'work' ? 'none' : 'dark'} />
}
