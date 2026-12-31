// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const { mocks } = vi.hoisted(() => ({
  mocks: {
    signOut: vi.fn(() => Promise.resolve()),
    refresh: vi.fn(() => Promise.resolve()),
    user: { id: 'u', name: 'Julien Zed', email: 'julien@example.org' } as { id: string; name?: string; email: string },
    features: { apiKeysEnabled: false, mcpEnabled: false },
    tenancyMode: 'multi' as 'single' | 'multi',
  },
}))

vi.mock('../api/auth', () => ({
  signOut: mocks.signOut,
  useSessionOptional: () => ({ user: mocks.user, refresh: mocks.refresh }),
}))
vi.mock('../api/features', () => ({ useAuthFeatures: () => mocks.features }))
vi.mock('../api/workspace-context', () => ({ useWorkspacesOptional: () => ({ tenancyMode: mocks.tenancyMode }) }))

import { signOut } from '../api/auth'
import { AccountMenu } from './AccountMenu'

function renderMenu({
  tenancyMode = 'multi',
  apiKeysEnabled = false,
  mcpEnabled = false,
  beforeLeave,
}: {
  tenancyMode?: 'single' | 'multi'
  apiKeysEnabled?: boolean
  mcpEnabled?: boolean
  beforeLeave?: () => Promise<void>
}) {
  mocks.tenancyMode = tenancyMode
  mocks.features = { apiKeysEnabled, mcpEnabled }
  return render(
    <MemoryRouter>
      <Routes>
        <Route path="/" element={<AccountMenu beforeLeave={beforeLeave} />} />
        <Route path="/login" element={<p>Page de connexion</p>} />
        <Route path="/account" element={<p>Page du compte</p>} />
      </Routes>
    </MemoryRouter>,
  )
}

const open = () => fireEvent.click(screen.getByRole('button', { name: 'Menu du compte' }))

describe('AccountMenu', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.user = { id: 'u', name: 'Julien Zed', email: 'julien@example.org' }
  })
  afterEach(cleanup)

  it("ouvre un panneau avec le nom, l'adresse et les entrées", () => {
    renderMenu({ tenancyMode: 'multi', apiKeysEnabled: true })
    expect(screen.queryByRole('link', { name: 'Mon compte' })).not.toBeInTheDocument()
    open()
    expect(screen.getByRole('button', { name: 'Menu du compte' })).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getByText('Julien Zed')).toBeInTheDocument()
    expect(screen.getByText('julien@example.org')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Mon compte' })).toHaveAttribute('href', '/account')
    expect(screen.getByRole('link', { name: 'Gérer les espaces' })).toHaveAttribute('href', '/workspace')
    expect(screen.getByRole('link', { name: 'Accès API et IA' })).toHaveAttribute('href', '/access')
    expect(screen.getByRole('combobox', { name: "Langue de l'interface" })).toBeInTheDocument()
    expect(screen.getByRole('combobox', { name: "Thème de l'interface" })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Se déconnecter' })).toBeInTheDocument()
  })

  it('propose « Accès API et IA » quand seul le serveur MCP est actif', () => {
    renderMenu({ mcpEnabled: true })
    open()
    expect(screen.getByRole('link', { name: 'Accès API et IA' })).toHaveAttribute('href', '/access')
  })

  it('masque les entrées sans objet', () => {
    renderMenu({ tenancyMode: 'single', apiKeysEnabled: false, mcpEnabled: false })
    open()
    expect(screen.queryByRole('link', { name: 'Gérer les espaces' })).not.toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Accès API et IA' })).not.toBeInTheDocument()
  })

  it("affiche les initiales des deux premiers mots du nom, sinon la première lettre de l'adresse", () => {
    mocks.user = { id: 'u', name: 'marie claire dupont', email: 'julien@example.org' }
    renderMenu({})
    expect(screen.getByRole('button', { name: 'Menu du compte' })).toHaveTextContent(/^MC$/)
    cleanup()
    mocks.user = { id: 'u', name: '  ', email: 'julien@example.org' }
    renderMenu({})
    expect(screen.getByRole('button', { name: 'Menu du compte' })).toHaveTextContent(/^J$/)
  })

  it('Échap ferme et rend le focus au bouton, un clic dehors ferme', () => {
    renderMenu({})
    open()
    fireEvent.keyDown(screen.getByRole('link', { name: 'Mon compte' }), { key: 'Escape' })
    expect(screen.queryByRole('link', { name: 'Mon compte' })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Menu du compte' })).toHaveFocus()
    open()
    fireEvent.pointerDown(document.body)
    expect(screen.queryByRole('link', { name: 'Mon compte' })).not.toBeInTheDocument()
  })

  it("un lien lance beforeLeave sans l'attendre, même s'il échoue", () => {
    const beforeLeave = vi.fn(() => Promise.reject(new Error('réseau')))
    renderMenu({ beforeLeave })
    open()
    fireEvent.click(screen.getByRole('link', { name: 'Mon compte' }))
    expect(beforeLeave).toHaveBeenCalledOnce()
    expect(screen.getByText('Page du compte')).toBeInTheDocument()
  })

  it("attend beforeLeave avant de déconnecter, même s'il échoue", async () => {
    const beforeLeave = vi.fn(() => Promise.reject(new Error('réseau')))
    renderMenu({ beforeLeave })
    open()
    fireEvent.click(screen.getByRole('button', { name: 'Se déconnecter' }))
    await waitFor(() => expect(signOut).toHaveBeenCalledOnce())
    expect(beforeLeave.mock.invocationCallOrder[0]).toBeLessThan(vi.mocked(signOut).mock.invocationCallOrder[0])
    expect(await screen.findByText('Page de connexion')).toBeInTheDocument()
    expect(mocks.refresh).toHaveBeenCalledOnce()
  })
})
