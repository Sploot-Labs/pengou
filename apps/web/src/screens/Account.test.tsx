// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'

const user = { id: 'u', name: 'Julien Zed', email: 'julien@example.org' }
vi.mock('../api/auth', () => ({
  signOut: vi.fn(),
  useSession: () => ({ user, refresh: vi.fn() }),
  useSessionOptional: () => ({ user, refresh: vi.fn() }),
}))

vi.mock('../api/account', async () => ({
  ...(await vi.importActual<typeof import('../api/account')>('../api/account')),
  fetchDeletionPlan: () => new Promise(() => {}),
}))

import { Account } from './Account'

function renderAccount() {
  render(
    <MemoryRouter>
      <Account />
    </MemoryRouter>,
  )
}

describe('Account', () => {
  afterEach(cleanup)

  it("affiche le titre, le nom et l'adresse", () => {
    renderAccount()
    expect(screen.getByRole('heading', { level: 1, name: 'Mon compte' })).toBeInTheDocument()
    expect(screen.getByText('Julien Zed')).toBeInTheDocument()
    expect(screen.getByText('julien@example.org')).toBeInTheDocument()
  })

  it("propose le téléchargement des données dans la langue de l'interface", () => {
    renderAccount()
    expect(screen.getByRole('heading', { name: 'Vos données' })).toBeInTheDocument()
    const link = screen.getByRole('link', { name: 'Télécharger mes données' })
    expect(link).toHaveAttribute('href', '/api/account/export?lang=fr')
    expect(link).toHaveAttribute('download')
    expect(
      screen.getByText(/Le contenu laissé dans des espaces que vous avez quittés n'y figure pas\.$/),
    ).toBeInTheDocument()
    expect(screen.getByText('Cinq téléchargements par heure au maximum.')).toBeInTheDocument()
  })

  it('propose la suppression du compte après les données', () => {
    renderAccount()
    const titles = screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent)
    expect(titles).toEqual(['Vos données', 'Supprimer mon compte'])
  })
})
