// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { SchemeSelect } from './SchemeSelect'
import { getSchemePreference, SCHEME_STORAGE_KEY, setSchemePreference } from './scheme'

type SchemeModule = typeof import('./scheme')

/** Charge une copie neuve du module pour rejouer la lecture du stockage. */
async function freshScheme(): Promise<SchemeModule> {
  vi.resetModules()
  return import('./scheme')
}

beforeEach(() => {
  window.localStorage.clear()
  setSchemePreference('system')
})
afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  window.localStorage.clear()
  document.documentElement.removeAttribute('data-scheme')
})

describe('préférence de schéma de couleur', () => {
  it('suit le système par défaut, sans attribut sur <html>', async () => {
    const { getSchemePreference: get } = await freshScheme()
    expect(get()).toBe('system')
    expect(document.documentElement.hasAttribute('data-scheme')).toBe(false)
  })

  it('relit le choix enregistré et le pose sur <html> dès le chargement', async () => {
    window.localStorage.setItem(SCHEME_STORAGE_KEY, 'dark')
    document.documentElement.removeAttribute('data-scheme')
    await freshScheme()
    expect(document.documentElement.getAttribute('data-scheme')).toBe('dark')
  })

  it('ignore une valeur enregistrée inconnue', async () => {
    window.localStorage.setItem(SCHEME_STORAGE_KEY, 'sepia')
    const { getSchemePreference: get } = await freshScheme()
    expect(get()).toBe('system')
  })

  it('enregistre un schéma forcé et oublie le choix au retour au système', () => {
    setSchemePreference('light')
    expect(window.localStorage.getItem(SCHEME_STORAGE_KEY)).toBe('light')
    expect(document.documentElement.getAttribute('data-scheme')).toBe('light')
    setSchemePreference('system')
    expect(window.localStorage.getItem(SCHEME_STORAGE_KEY)).toBeNull()
    expect(document.documentElement.hasAttribute('data-scheme')).toBe(false)
  })

  it('applique le choix même quand le stockage lève', () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('quota')
    })
    setSchemePreference('dark')
    expect(getSchemePreference()).toBe('dark')
    expect(document.documentElement.getAttribute('data-scheme')).toBe('dark')
  })
})

describe('SchemeSelect', () => {
  it('propose système, clair et sombre, et applique le choix', () => {
    render(<SchemeSelect />)
    const select = screen.getByRole('combobox', { name: "Thème de l'interface" })
    expect(screen.getAllByRole('option').map((option) => option.textContent)).toEqual([
      'Thème du système',
      'Thème clair',
      'Thème sombre',
    ])
    expect(select).toHaveValue('system')
    fireEvent.change(select, { target: { value: 'dark' } })
    expect(select).toHaveValue('dark')
    expect(document.documentElement.getAttribute('data-scheme')).toBe('dark')
  })
})
