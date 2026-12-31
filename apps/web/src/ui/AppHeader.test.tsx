// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'

let session: { user: object; refresh: () => void } | null = null
vi.mock('../api/auth', () => ({ signOut: vi.fn(), useSessionOptional: () => session }))

import { AppHeader } from './AppHeader'

describe('AppHeader', () => {
  afterEach(() => {
    cleanup()
    session = null
  })

  // MemoryRouter : le logo est désormais un <Link to="/"> (retour à l'accueil),
  // qui exige un contexte routeur.
  it('rend le logo (lien vers l’accueil), la brandline et les actions', () => {
    render(
      <MemoryRouter>
        <AppHeader brandline="quiz en direct" actions={<button>Se déconnecter</button>} />
      </MemoryRouter>,
    )
    expect(screen.getByText('Pengou')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /retour à l.accueil/i })).toHaveAttribute('href', '/')
    expect(screen.getByText(/quiz en direct/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Se déconnecter' })).toBeInTheDocument()
  })

  it('propose le choix de la langue et du thème', () => {
    render(
      <MemoryRouter>
        <AppHeader />
      </MemoryRouter>,
    )
    expect(screen.getByRole('combobox', { name: "Langue de l'interface" })).toBeInTheDocument()
    expect(screen.getByRole('combobox', { name: "Thème de l'interface" })).toBeInTheDocument()
  })

  it('avec une session, remplace les deux listes par le menu du compte', () => {
    session = { user: { email: 'julien@example.org' }, refresh: vi.fn() }
    render(
      <MemoryRouter>
        <AppHeader actions={<button type="button">Lancer</button>} />
      </MemoryRouter>,
    )
    expect(screen.getByRole('button', { name: 'Menu du compte' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Lancer' })).toBeInTheDocument()
    expect(screen.queryByRole('combobox')).not.toBeInTheDocument()
  })

  it("laisse les deux listes à l'hôte invité de la démonstration", () => {
    session = { user: { email: '', isAnonymous: true }, refresh: vi.fn() }
    render(
      <MemoryRouter>
        <AppHeader />
      </MemoryRouter>,
    )
    expect(screen.queryByRole('button', { name: 'Menu du compte' })).not.toBeInTheDocument()
    expect(screen.getAllByRole('combobox')).toHaveLength(2)
  })
})
