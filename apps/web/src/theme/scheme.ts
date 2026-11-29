import { useSyncExternalStore } from 'react'

/**
 * Préférence de schéma de couleur de l'interface : celle du système (défaut) ou un schéma forcé.
 * Le choix est posé en `data-scheme` sur <html>, que themes.css relaie aux primitives Pengou ;
 * le grand écran et la scène gardent leur propre schéma, posé sur leur wrapper.
 */
export type SchemePreference = 'system' | 'light' | 'dark'

export const SCHEME_PREFERENCES: readonly SchemePreference[] = ['system', 'light', 'dark']
export const SCHEME_STORAGE_KEY = 'pengou.scheme'

export function isSchemePreference(value: unknown): value is SchemePreference {
  return typeof value === 'string' && (SCHEME_PREFERENCES as readonly string[]).includes(value)
}

let current: SchemePreference | null = null
const listeners = new Set<() => void>()

function readStorage(): string | null {
  try {
    return window.localStorage.getItem(SCHEME_STORAGE_KEY)
  } catch {
    return null
  }
}

function writeStorage(preference: SchemePreference): void {
  try {
    if (preference === 'system') window.localStorage.removeItem(SCHEME_STORAGE_KEY)
    else window.localStorage.setItem(SCHEME_STORAGE_KEY, preference)
  } catch {
    // Stockage inaccessible : le choix vaut pour la session seulement.
  }
}

function applyDocumentScheme(preference: SchemePreference): void {
  if (typeof document === 'undefined') return
  const root = document.documentElement
  if (preference === 'system') root.removeAttribute('data-scheme')
  else root.setAttribute('data-scheme', preference)
}

/** Préférence courante, lue dans le stockage à la première lecture. */
export function getSchemePreference(): SchemePreference {
  if (current === null) {
    const stored = typeof window === 'undefined' ? null : readStorage()
    current = isSchemePreference(stored) ? stored : 'system'
    applyDocumentScheme(current)
  }
  return current
}

export function setSchemePreference(preference: SchemePreference): void {
  current = preference
  if (typeof window !== 'undefined') writeStorage(preference)
  applyDocumentScheme(preference)
  for (const listener of [...listeners]) listener()
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export function useSchemePreference(): [SchemePreference, (preference: SchemePreference) => void] {
  const preference = useSyncExternalStore(subscribe, getSchemePreference, getSchemePreference)
  return [preference, setSchemePreference]
}

// Application dès l'évaluation du module, avant le premier rendu : pas d'éclair du mauvais schéma.
if (typeof window !== 'undefined') getSchemePreference()
