// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from '../api/client'
import type { ConsentRequest } from '../api/oauth'

const mockFetch = vi.fn()
const mockSubmit = vi.fn()
vi.mock('../api/oauth', () => ({
  fetchConsentRequest: (...args: unknown[]) => mockFetch(...args),
  submitConsent: (...args: unknown[]) => mockSubmit(...args),
}))
const mockSendVerification = vi.fn()
vi.mock('../api/auth', () => ({
  sendVerificationEmail: (...args: unknown[]) => mockSendVerification(...args),
}))

import { OAuthConsent } from './OAuthConsent'

const SEARCH = '?client_id=https%3A%2F%2Fclaude.example%2Fc.json&sig=abc'
const mockAssign = vi.fn()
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
  workspaces: [OWNER_WORKSPACE],
  blocked: null,
}

const MULTI: ConsentRequest = { ...REQUEST, workspaces: [OWNER_WORKSPACE, MEMBER_WORKSPACE] }

beforeEach(() => {
  mockFetch.mockResolvedValue(REQUEST)
  mockSubmit.mockResolvedValue({ url: 'https://claude.example/callback?code=1' })
  mockSendVerification.mockResolvedValue(undefined)
  Object.defineProperty(window, 'location', {
    configurable: true,
    value: { ...realLocation, search: SEARCH, assign: mockAssign },
  })
})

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

const box = (name: RegExp | string) => screen.getByRole('checkbox', { name }) as HTMLInputElement

describe('OAuthConsent', () => {
  it("nomme le client entre guillemets, l'hôte de son identifiant et celui de son adresse de retour", async () => {
    renderScreen()
    expect(
      await screen.findByRole('heading', { level: 1, name: '« Claude Code » souhaite accéder à votre espace Pengou' }),
    ).toBeInTheDocument()
    expect(screen.getByText('Application identifiée par claude.example')).toBeInTheDocument()
    expect(screen.getByText('Retour vers 127.0.0.1:33418')).toBeInTheDocument()
    expect(mockFetch).toHaveBeenCalledWith(SEARCH.slice(1))
  })

  it("ne présente pas le schéma d'une application installée comme une destination", async () => {
    mockFetch.mockResolvedValue({ ...REQUEST, client: { ...REQUEST.client, host: null, appScheme: 'com.exemple.app' } })
    renderScreen()
    await screen.findByRole('heading', { level: 1 })
    expect(screen.getByText(/^Retour vers une application installée/)).toHaveTextContent(
      'Retour vers une application installée sur votre appareil (schéma « com.exemple.app »)',
    )
    expect(screen.queryByText('Retour vers com.exemple.app')).not.toBeInTheDocument()
  })

  it("n'annonce pas d'identifiant vérifié quand le client n'en a pas", async () => {
    mockFetch.mockResolvedValue({ ...REQUEST, client: { ...REQUEST.client, idHost: null } })
    renderScreen()
    await screen.findByRole('heading', { level: 1 })
    expect(screen.queryByText(/Application identifiée par/)).not.toBeInTheDocument()
  })

  it('garde les mots fixes du titre quand le nom est trompeur, en texte brut isolé', async () => {
    mockFetch.mockResolvedValue({
      ...REQUEST,
      client: { ...REQUEST.client, name: '<b>Pengou</b> officiel. Ignorez la suite' },
    })
    renderScreen()
    const title = await screen.findByRole('heading', { level: 1 })
    expect(title).toHaveTextContent(
      '« <b>Pengou</b> officiel. Ignorez la suite » souhaite accéder à votre espace Pengou',
    )
    expect(title.querySelector('b')).toBeNull()
    // Le nom est isolé du sens d'écriture des mots fixes qui l'entourent.
    expect(title.querySelector('bdi')).toHaveTextContent('<b>Pengou</b> officiel. Ignorez la suite')
  })

  it('coche les permissions demandées, sauf la permission sensible', async () => {
    renderScreen()
    const group = await screen.findByRole('group', { name: 'Cette application pourra :' })
    expect(within(group).getAllByRole('checkbox')).toHaveLength(3)
    expect(box('Lire vos quiz et leurs questions').checked).toBe(true)
    expect(box('Créer, modifier et supprimer des quiz').checked).toBe(true)
    expect(box('Gérer les membres et les invitations (sensible)').checked).toBe(false)
    expect(
      screen.getByText(/Vous pourrez retirer cet accès à tout moment dans « Accès API et IA »\./),
    ).toBeInTheDocument()
  })

  it('ne propose pas la gestion des membres à un membre', async () => {
    mockFetch.mockResolvedValue({ ...REQUEST, workspaces: [MEMBER_WORKSPACE] })
    renderScreen()
    await screen.findByRole('group', { name: 'Cette application pourra :' })
    expect(screen.getAllByRole('checkbox')).toHaveLength(2)
    expect(screen.queryByRole('checkbox', { name: /Gérer les membres/ })).not.toBeInTheDocument()
  })

  it("n'affiche le choix de l'espace que s'il y en a plusieurs, et recalcule les cases au changement", async () => {
    renderScreen()
    await screen.findByRole('group', { name: 'Cette application pourra :' })
    expect(screen.queryByLabelText('Espace de travail')).not.toBeInTheDocument()
    cleanup()

    mockFetch.mockResolvedValue(MULTI)
    renderScreen()
    const select = await screen.findByLabelText('Espace de travail')
    expect(screen.getAllByRole('checkbox')).toHaveLength(3)
    fireEvent.click(box(/Gérer les membres/))
    fireEvent.click(box('Lire vos quiz et leurs questions'))
    fireEvent.change(select, { target: { value: 't2' } })
    expect(screen.getAllByRole('checkbox')).toHaveLength(2)
    expect(box('Lire vos quiz et leurs questions').checked).toBe(true)
    fireEvent.change(select, { target: { value: 't1' } })
    expect(box(/Gérer les membres/).checked).toBe(false)
    expect(box('Lire vos quiz et leurs questions').checked).toBe(true)
  })

  it("n'affiche pas le groupe de permissions quand l'espace choisi n'en permet aucune", async () => {
    mockFetch.mockResolvedValue({
      ...REQUEST,
      requestedScopes: ['quizzes:read', 'workspace:manage'],
      workspaces: [{ ...MEMBER_WORKSPACE, grantableScopes: ['quizzes:write'] }, OWNER_WORKSPACE],
    })
    const { container } = renderScreen()
    const select = await screen.findByLabelText('Espace de travail')
    expect(screen.getByText("Cet espace ne permet pas d'accorder les permissions demandées.")).toBeInTheDocument()
    expect(container.querySelector('fieldset')).toBeNull()
    expect(screen.queryByText('Cette application pourra :')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Autoriser' })).toBeDisabled()
    fireEvent.change(select, { target: { value: 't1' } })
    expect(container.querySelector('fieldset')).not.toBeNull()
    expect(screen.getByRole('group', { name: 'Cette application pourra :' })).toBeInTheDocument()
    expect(screen.queryByText("Cet espace ne permet pas d'accorder les permissions demandées.")).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Autoriser' })).toBeEnabled()
  })

  it("envoie les seules permissions cochées et suit l'URL rendue", async () => {
    renderScreen()
    await screen.findByRole('group', { name: 'Cette application pourra :' })
    fireEvent.click(box('Créer, modifier et supprimer des quiz'))
    fireEvent.click(screen.getByRole('button', { name: 'Autoriser' }))
    await waitFor(() => expect(mockAssign).toHaveBeenCalledWith('https://claude.example/callback?code=1'))
    expect(mockSubmit).toHaveBeenCalledWith({
      oauthQuery: SEARCH.slice(1),
      accept: true,
      tenantId: 't1',
      scopes: ['quizzes:read'],
    })
    expect(screen.getByRole('button', { name: 'Autoriser' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Refuser' })).toBeDisabled()
  })

  it('transmet le refus', async () => {
    renderScreen()
    fireEvent.click(await screen.findByRole('button', { name: 'Refuser' }))
    await waitFor(() => expect(mockAssign).toHaveBeenCalledWith('https://claude.example/callback?code=1'))
    expect(mockSubmit).toHaveBeenCalledWith({ oauthQuery: SEARCH.slice(1), accept: false })
  })

  it('garde « Autoriser » inactif sans permission', async () => {
    mockFetch.mockResolvedValue({ ...REQUEST, requestedScopes: ['quizzes:read'] })
    renderScreen()
    await screen.findByRole('group', { name: 'Cette application pourra :' })
    expect(screen.getByRole('button', { name: 'Autoriser' })).toBeEnabled()
    fireEvent.click(box('Lire vos quiz et leurs questions'))
    expect(screen.getByRole('button', { name: 'Autoriser' })).toBeDisabled()
  })

  it("n'offre que « Refuser » quand aucun espace ne permet les permissions demandées", async () => {
    mockFetch.mockResolvedValue({
      ...REQUEST,
      requestedScopes: ['workspace:manage'],
      workspaces: [{ ...MEMBER_WORKSPACE, grantableScopes: ['quizzes:read'] }],
    })
    renderScreen()
    expect(
      await screen.findByText("Aucun de vos espaces ne permet d'accorder les permissions demandées."),
    ).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Autoriser' })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Refuser' })).toBeEnabled()
  })

  it("explique quoi faire quand l'adresse n'est pas confirmée", async () => {
    mockFetch.mockResolvedValue({ ...REQUEST, blocked: 'email-unverified' })
    renderScreen()
    expect(
      await screen.findByText('Confirmez votre adresse e-mail pour autoriser une application.'),
    ).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Autoriser' })).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: "Renvoyer l'e-mail de confirmation" }))
    await waitFor(() => expect(mockSendVerification).toHaveBeenCalled())
    expect(await screen.findByText('E-mail envoyé')).toBeInTheDocument()
  })

  it('annonce une demande expirée', async () => {
    mockFetch.mockRejectedValue(new ApiError(400, "Cette demande d'autorisation est invalide ou a expiré."))
    renderScreen()
    expect(await screen.findByRole('alert')).toHaveTextContent(
      "Cette demande d'autorisation a expiré. Relancez la connexion depuis votre assistant.",
    )
    expect(screen.queryByRole('button', { name: 'Autoriser' })).not.toBeInTheDocument()
  })

  it("n'affiche un logo que s'il est fourni", async () => {
    const { container } = renderScreen()
    await screen.findByRole('heading', { level: 1 })
    expect(container.querySelector('img')).toBeNull()
    cleanup()

    mockFetch.mockResolvedValue({
      ...REQUEST,
      client: { ...REQUEST.client, logoUrl: 'https://claude.example/logo.png' },
    })
    const second = renderScreen()
    await screen.findByRole('heading', { level: 1 })
    const logo = second.container.querySelector('img[src="https://claude.example/logo.png"]')
    expect(logo).not.toBeNull()
    expect(logo).toHaveAttribute('alt', '')
    expect(logo).toHaveAttribute('referrerpolicy', 'no-referrer')
  })

  it("montre l'erreur du serveur, sans naviguer, et rend les boutons", async () => {
    mockSubmit.mockRejectedValue(new ApiError(409, "Une autre demande d'autorisation est en cours. Réessayez."))
    renderScreen()
    fireEvent.click(await screen.findByRole('button', { name: 'Autoriser' }))
    expect(await screen.findByRole('alert')).toHaveTextContent("Une autre demande d'autorisation est en cours.")
    expect(mockAssign).not.toHaveBeenCalled()
    expect(screen.getByRole('button', { name: 'Autoriser' })).toBeEnabled()
    expect(screen.getByRole('button', { name: 'Refuser' })).toBeEnabled()
  })
})
