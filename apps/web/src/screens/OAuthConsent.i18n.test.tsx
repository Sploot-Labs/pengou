// @vitest-environment jsdom
import { act, cleanup, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from '../api/client'
import type { ConsentRequest } from '../api/oauth'
import { setLang } from '../i18n/lang'

const mockFetch = vi.fn()
const mockSubmit = vi.fn()
vi.mock('../api/oauth', () => ({
  fetchConsentRequest: (...args: unknown[]) => mockFetch(...args),
  submitConsent: (...args: unknown[]) => mockSubmit(...args),
}))
vi.mock('../api/auth', () => ({ sendVerificationEmail: vi.fn() }))

import { OAuthConsent } from './OAuthConsent'

const SEARCH = '?client_id=https%3A%2F%2Fclaude.example%2Fc.json&sig=abc'
const realLocation = window.location

const OWNER_WORKSPACE = {
  tenantId: 't1',
  name: 'Premier',
  role: 'owner',
  grantableScopes: ['quizzes:read', 'quizzes:write', 'workspace:manage'] as ConsentRequest['requestedScopes'],
}
const MEMBER_WORKSPACE = {
  tenantId: 't2',
  name: 'Second',
  role: 'member',
  grantableScopes: ['quizzes:read', 'quizzes:write'] as ConsentRequest['requestedScopes'],
}

const REQUEST: ConsentRequest = {
  client: {
    name: 'Claude Code',
    idHost: 'claude.example',
    host: '127.0.0.1:33418',
    appScheme: null,
    uri: null,
    logoUrl: null,
  },
  requestedScopes: ['quizzes:read', 'quizzes:write', 'workspace:manage'],
  workspaces: [OWNER_WORKSPACE, MEMBER_WORKSPACE],
  blocked: null,
}

beforeEach(() => {
  mockFetch.mockResolvedValue(REQUEST)
  Object.defineProperty(window, 'location', {
    configurable: true,
    value: { ...realLocation, search: SEARCH, assign: vi.fn() },
  })
})

// Sans `globals`, React Testing Library ne démonte pas seul : un écran resté monté en en/es se
// réaffiche hors act quand la langue est remise à zéro.
afterEach(() => {
  cleanup()
  vi.clearAllMocks()
  Object.defineProperty(window, 'location', { configurable: true, value: realLocation })
})

function renderScreen() {
  return render(
    <MemoryRouter>
      <OAuthConsent />
    </MemoryRouter>,
  )
}

const box = (name: string) => screen.getByRole('checkbox', { name }) as HTMLInputElement

describe('OAuthConsent traduit', () => {
  it('affiche la demande en anglais', async () => {
    act(() => setLang('en'))
    renderScreen()
    const title = await screen.findByRole('heading', {
      level: 1,
      name: '"Claude Code" wants to access your Pengou workspace',
    })
    // Le nom du client reste isolé du sens d'écriture des mots traduits.
    expect(title.querySelector('bdi')).toHaveTextContent('Claude Code')
    expect(screen.getByText('App identified by claude.example')).toBeInTheDocument()
    expect(screen.getByText('Returns to 127.0.0.1:33418')).toBeInTheDocument()
    expect(screen.getByLabelText('Workspace')).toBeInTheDocument()
    expect(screen.getByRole('group', { name: 'This app will be able to:' })).toBeInTheDocument()
    expect(box('Read your quizzes and their questions').checked).toBe(true)
    expect(box('Manage members and invitations (sensitive)').checked).toBe(false)
    expect(screen.getByText('You can remove this access at any time in "API and AI access".')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Authorize' })).toBeEnabled()
    expect(screen.getByRole('button', { name: 'Deny' })).toBeEnabled()
  })

  it('affiche la demande en espagnol', async () => {
    act(() => setLang('es'))
    renderScreen()
    expect(
      await screen.findByRole('heading', {
        level: 1,
        name: '«Claude Code» quiere acceder a tu espacio de trabajo de Pengou',
      }),
    ).toBeInTheDocument()
    expect(screen.getByText('Aplicación identificada por claude.example')).toBeInTheDocument()
    expect(screen.getByText('Regreso a 127.0.0.1:33418')).toBeInTheDocument()
    expect(screen.getByLabelText('Espacio de trabajo')).toBeInTheDocument()
    expect(screen.getByRole('group', { name: 'Esta aplicación podrá:' })).toBeInTheDocument()
    expect(box('Leer tus quiz y sus preguntas').checked).toBe(true)
    expect(box('Gestionar los miembros y las invitaciones (sensible)').checked).toBe(false)
    expect(
      screen.getByText('Podrás retirar este acceso en cualquier momento en «Acceso por API e IA».'),
    ).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Autorizar' })).toBeEnabled()
    expect(screen.getByRole('button', { name: 'Rechazar' })).toBeEnabled()
  })

  it("nomme le schéma d'une application installée entre les guillemets de la langue", async () => {
    mockFetch.mockResolvedValue({ ...REQUEST, client: { ...REQUEST.client, host: null, appScheme: 'com.exemple.app' } })
    act(() => setLang('en'))
    renderScreen()
    await screen.findByRole('heading', { level: 1 })
    expect(screen.getByText(/^Returns to an app installed/)).toHaveTextContent(
      'Returns to an app installed on your device (scheme "com.exemple.app")',
    )
    act(() => setLang('es'))
    expect(screen.getByText(/^Regreso a una aplicación instalada/)).toHaveTextContent(
      'Regreso a una aplicación instalada en tu dispositivo (esquema «com.exemple.app»)',
    )
  })

  it('annonce une demande expirée dans la langue, et se retraduit sans rechargement', async () => {
    mockFetch.mockRejectedValue(new ApiError(400, "Cette demande d'autorisation est invalide ou a expiré."))
    act(() => setLang('en'))
    renderScreen()
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'This authorization request has expired. Start the connection again from your assistant.',
    )
    expect(screen.getByRole('heading', { level: 1, name: 'Authorize an app' })).toBeInTheDocument()
    act(() => setLang('es'))
    expect(screen.getByRole('alert')).toHaveTextContent(
      'Esta solicitud de autorización ha caducado. Vuelve a iniciar la conexión desde tu asistente.',
    )
    expect(screen.getByRole('heading', { level: 1, name: 'Autorizar una aplicación' })).toBeInTheDocument()
    expect(mockFetch).toHaveBeenCalledTimes(1)
  })
})
