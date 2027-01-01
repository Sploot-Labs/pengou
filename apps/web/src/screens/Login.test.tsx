// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Login } from './Login'

let mailEnabled = false
const mockNavigate = vi.fn()
vi.mock('react-router-dom', async () => {
  const actual = await vi.importActual<typeof import('react-router-dom')>('react-router-dom')
  return { ...actual, useNavigate: () => mockNavigate }
})

vi.mock('../api/features', () => ({
  useAuthFeatures: () => ({ mailEnabled, loading: false }),
}))
let sessionUser: { id: string } | null = null
vi.mock('../api/auth', () => ({
  signIn: vi.fn(() => Promise.resolve({})),
  useSession: () => ({ refresh: vi.fn(), user: sessionUser, loading: false }),
}))

const OAUTH_SEARCH = '?client_id=https%3A%2F%2Fclaude.example%2Fc.json&response_type=code&sig=abc'
const mockAssign = vi.fn()
const realLocation = window.location

function loginTree(state?: unknown, search = '') {
  return (
    <MemoryRouter initialEntries={[{ pathname: '/login', search, state }]}>
      <Login />
    </MemoryRouter>
  )
}

function renderLogin(state?: unknown, search = '') {
  return render(loginTree(state, search))
}

describe('Login', () => {
  beforeEach(() => {
    sessionUser = null
    mockNavigate.mockClear()
    mockAssign.mockClear()
    Object.defineProperty(window, 'location', { configurable: true, value: { ...realLocation, assign: mockAssign } })
  })
  afterEach(() => {
    cleanup()
    Object.defineProperty(window, 'location', { configurable: true, value: realLocation })
  })

  it('pose la mascotte au-dessus de la carte, hors du formulaire', async () => {
    renderLogin()
    const mascots = document.querySelectorAll('.ab-mascot')
    expect(mascots).toHaveLength(1)
    expect(mascots[0]?.closest('form')).toBeNull()
    expect(mascots[0]).toHaveAttribute('aria-hidden', 'true')
  })

  it("affiche « Mot de passe oublié ? » quand l'envoi d'e-mail est activé", () => {
    mailEnabled = true
    renderLogin()
    expect(screen.getByRole('link', { name: 'Mot de passe oublié ?' })).toHaveAttribute('href', '/forgot-password')
  })

  it("masque le lien quand l'envoi d'e-mail est désactivé", () => {
    mailEnabled = false
    renderLogin()
    expect(screen.queryByRole('link', { name: 'Mot de passe oublié ?' })).not.toBeInTheDocument()
  })

  it('confirme le changement de mot de passe après une réinitialisation', () => {
    mailEnabled = false
    renderLogin({ passwordReset: true })
    expect(screen.getByRole('status')).toHaveTextContent('Mot de passe modifié. Vous pouvez vous connecter.')
  })

  it('confirme la suppression du compte avec ?compte-supprime=1', () => {
    renderLogin(undefined, '?compte-supprime=1')
    expect(screen.getByRole('status')).toHaveTextContent('Votre compte a été supprimé.')
    // « Vos parties vous attendent » serait faux ici.
    expect(screen.queryByText(/vos parties vous attendent/)).not.toBeInTheDocument()
  })

  it('ne parle pas de suppression sans ce paramètre', () => {
    renderLogin()
    expect(screen.queryByText('Votre compte a été supprimé.')).not.toBeInTheDocument()
  })

  function connecter() {
    fireEvent.change(screen.getByLabelText('E-mail'), { target: { value: 'camille@example.com' } })
    fireEvent.change(screen.getByLabelText('Mot de passe'), { target: { value: 'motdepasse1' } })
    fireEvent.click(screen.getByRole('button', { name: 'Se connecter' }))
  }

  it('revient sur la destination ?next= après la connexion', async () => {
    renderLogin(undefined, '?next=%2Finvitations%2Fabc%3Fv%3Dxyz')
    expect(screen.getByRole('link', { name: 'Créer un compte' })).toHaveAttribute(
      'href',
      '/signup?next=%2Finvitations%2Fabc%3Fv%3Dxyz',
    )
    connecter()
    await waitFor(() => expect(mockNavigate).toHaveBeenCalledWith('/invitations/abc?v=xyz', { replace: true }))
  })

  it('garde la provenance ?from= sur le lien « Créer un compte »', () => {
    renderLogin(undefined, '?next=%2Fjoin&from=accueil')
    expect(screen.getByRole('link', { name: 'Créer un compte' })).toHaveAttribute(
      'href',
      '/signup?next=%2Fjoin&from=accueil',
    )
  })

  it('ignore une destination externe', async () => {
    mockNavigate.mockClear()
    renderLogin(undefined, '?next=https%3A%2F%2Fevil.example')
    connecter()
    await waitFor(() => expect(mockNavigate).toHaveBeenCalledWith('/', { replace: true }))
  })

  it("reprend l'autorisation OAuth après la connexion", async () => {
    renderLogin(undefined, OAUTH_SEARCH)
    connecter()
    await waitFor(() => expect(mockAssign).toHaveBeenCalledWith(`/api/auth/oauth2/authorize${OAUTH_SEARCH}`))
    expect(mockNavigate).not.toHaveBeenCalled()
  })

  it("reprend l'autorisation OAuth quand une session existe déjà", async () => {
    sessionUser = { id: 'u1' }
    renderLogin(undefined, OAUTH_SEARCH)
    await waitFor(() => expect(mockAssign).toHaveBeenCalledWith(`/api/auth/oauth2/authorize${OAUTH_SEARCH}`))
  })

  it("ne navigue qu'une fois quand la session apparaît après la connexion", async () => {
    const view = renderLogin(undefined, OAUTH_SEARCH)
    connecter()
    await waitFor(() => expect(mockAssign).toHaveBeenCalledTimes(1))
    // Le contexte de session reçoit l'utilisateur : l'effet de reprise ne doit pas naviguer de nouveau.
    sessionUser = { id: 'u1' }
    view.rerender(loginTree(undefined, OAUTH_SEARCH))
    await Promise.resolve()
    expect(mockAssign).toHaveBeenCalledTimes(1)
  })

  it('garde la requête OAuth sur le lien « Créer un compte »', () => {
    renderLogin(undefined, OAUTH_SEARCH)
    expect(screen.getByRole('link', { name: 'Créer un compte' })).toHaveAttribute('href', `/signup${OAUTH_SEARCH}`)
  })

  it('ne reprend rien sans requête OAuth, même avec une session', async () => {
    sessionUser = { id: 'u1' }
    renderLogin(undefined, '?next=%2Fjoin')
    connecter()
    await waitFor(() => expect(mockNavigate).toHaveBeenCalledWith('/join', { replace: true }))
    expect(mockAssign).not.toHaveBeenCalled()
  })
})
