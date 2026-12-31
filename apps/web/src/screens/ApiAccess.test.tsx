// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const MCP_URL = 'https://pengou.example/mcp'
const FEATURES = {
  mailEnabled: false,
  apiKeysEnabled: true,
  mcpEnabled: true,
  mcpUrl: MCP_URL,
  loading: false,
  failed: false,
}
let features = { ...FEATURES }
vi.mock('../api/features', () => ({ useAuthFeatures: () => features }))
let emailVerified = true
vi.mock('../api/auth', () => ({
  signOut: vi.fn(),
  useSessionOptional: () => null,
  useSession: () => ({ user: { id: 'u', emailVerified }, refresh: vi.fn() }),
}))
let role = 'owner'
let tenancyMode = 'multi'
let activeTenant: string | null = 't1'
const mockWorkspaceContext = () => ({
  tenancyMode,
  workspaces: [{ tenantId: 't1', slug: 'college', name: 'Collège', role }],
  active: activeTenant ? { tenantId: activeTenant, slug: 'college', name: 'Collège', role } : null,
  setActive: vi.fn(),
  refresh: vi.fn(),
  ready: true,
})
vi.mock('../api/workspace-context', () => ({
  useWorkspaces: () => mockWorkspaceContext(),
  useWorkspacesOptional: () => mockWorkspaceContext(),
}))
vi.mock('../api/access', () => ({
  fetchApiKeys: vi.fn(),
  createApiKey: vi.fn(),
  revokeApiKey: vi.fn(),
  fetchConnectedApps: vi.fn(),
  revokeConnectedApp: vi.fn(),
}))

import { ApiError } from '../api/client'
import * as access from '../api/access'
import { ApiAccess } from './ApiAccess'

const key = (over: Record<string, unknown> = {}) => ({
  id: 'k1',
  name: 'Mon script',
  start: 'pengou_a1b2',
  tenantId: 't1',
  scopes: ['reports:read'],
  createdAt: '2026-11-01T00:00:00Z',
  expiresAt: '2027-02-01T00:00:00Z',
  lastUsedAt: null,
  ...over,
})

function renderScreen() {
  return render(
    <MemoryRouter>
      <ApiAccess />
    </MemoryRouter>,
  )
}

function mockClipboard(writeText: (text: string) => Promise<void>) {
  Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
}

describe('ApiAccess, clés API', () => {
  beforeEach(() => {
    features = { ...FEATURES }
    emailVerified = true
    role = 'owner'
    tenancyMode = 'multi'
    activeTenant = 't1'
    vi.mocked(access.fetchApiKeys).mockResolvedValue({ keys: [key()] } as never)
    vi.mocked(access.fetchConnectedApps).mockResolvedValue({ apps: [] })
  })
  afterEach(() => {
    cleanup()
    vi.clearAllMocks()
    vi.useRealTimers()
  })

  it('liste les clés avec leurs permissions en clair', async () => {
    renderScreen()
    expect(await screen.findByText('Mon script')).toBeInTheDocument()
    expect(screen.getByText('Collège', { selector: 'strong' }).parentElement).toHaveTextContent('Espace : Collège')
    expect(screen.getByText(/Lire les rapports de partie/)).toBeInTheDocument()
    expect(screen.getByText(/pengou_a1b2…/)).toBeInTheDocument()
    expect(screen.getByText('Jamais utilisée')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: "Lire la documentation de l'API" })).toHaveAttribute('href', '/docs/api')
  })

  it("donne l'échéance en date, puis en jours restants quand elle approche", async () => {
    vi.useFakeTimers({ now: new Date('2026-11-15T10:00:00Z'), toFake: ['Date'] })
    vi.mocked(access.fetchApiKeys).mockResolvedValue({
      keys: [
        key({ id: 'k1', name: 'Lointaine', expiresAt: '2027-02-01T00:00:00Z' }),
        key({ id: 'k2', name: 'Proche', expiresAt: '2026-11-20T09:00:00Z' }),
        key({ id: 'k3', name: 'Demain', expiresAt: '2026-11-16T09:00:00Z' }),
        // Ce soir : moins de 24 heures, mais le même jour. Un décompte en tranches de 24 heures dirait « demain ».
        key({ id: 'k5', name: 'Ce soir', expiresAt: '2026-11-15T17:00:00Z' }),
        key({ id: 'k4', name: 'Utilisée', lastUsedAt: '2026-11-14T08:00:00Z' }),
      ],
    } as never)
    renderScreen()
    const row = async (name: string) => (await screen.findByText(name)).closest('li') as HTMLElement
    expect(within(await row('Lointaine')).getByText(/^Expire le \d{2}\/\d{2}\/2027$/)).toBeInTheDocument()
    expect(within(await row('Proche')).getByText('Expire dans 5 jours')).toBeInTheDocument()
    expect(within(await row('Demain')).getByText('Expire demain')).toBeInTheDocument()
    expect(within(await row('Ce soir')).getByText("Expire aujourd'hui")).toBeInTheDocument()
    expect(within(await row('Utilisée')).getByText(/^Dernière utilisation le /)).toBeInTheDocument()
  })

  it("crée une clé et montre le secret une seule fois, avec une commande pour l'essayer", async () => {
    vi.mocked(access.createApiKey).mockResolvedValue({ key: key({ id: 'k2' }), secret: 'pengou_SECRET123' } as never)
    renderScreen()
    await screen.findByText('Mon script')
    fireEvent.click(screen.getByRole('button', { name: 'Créer une clé' }))
    fireEvent.change(screen.getByLabelText('Nom de la clé'), { target: { value: 'Nouvelle' } })
    fireEvent.click(screen.getByRole('checkbox', { name: 'Lire les rapports de partie' }))
    fireEvent.click(screen.getByRole('button', { name: 'Créer la clé' }))
    expect(await screen.findByText('pengou_SECRET123')).toBeInTheDocument()
    expect(screen.getByText('Cette clé ne sera plus affichée. Copiez-la maintenant.')).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Clé « Nouvelle » créée' })).toBeInTheDocument()
    // La clé n'apparaît qu'une fois, jamais dans la commande : lancée, elle resterait dans l'historique.
    expect(
      screen.getByText(`curl ${window.location.origin}/api/whoami -H "Authorization: Bearer $PENGOU_KEY"`),
    ).toBeInTheDocument()
    expect(screen.getAllByText(/pengou_SECRET123/)).toHaveLength(1)
    expect(screen.getByRole('button', { name: "Copier la commande d'essai" })).toBeInTheDocument()
    // Le lien s'ouvre à côté : le suivre ici fermerait le cadre et ferait perdre la clé.
    expect(screen.getByRole('link', { name: "documentation de l'API (nouvel onglet)" })).toHaveAttribute(
      'target',
      '_blank',
    )
    expect(access.createApiKey).toHaveBeenCalledWith({ name: 'Nouvelle', scopes: ['reports:read'], durationDays: 90 })
    fireEvent.click(screen.getByRole('button', { name: "J'ai copié la clé" }))
    expect(screen.queryByText('pengou_SECRET123')).not.toBeInTheDocument()
  })

  it('copie la clé et annonce le résultat', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined)
    mockClipboard(writeText)
    vi.mocked(access.createApiKey).mockResolvedValue({ key: key({ id: 'k2' }), secret: 'pengou_SECRET789' } as never)
    renderScreen()
    await screen.findByText('Mon script')
    fireEvent.click(screen.getByRole('button', { name: 'Créer une clé' }))
    fireEvent.change(screen.getByLabelText('Nom de la clé'), { target: { value: 'Copie' } })
    fireEvent.click(screen.getByRole('checkbox', { name: 'Lire les rapports de partie' }))
    fireEvent.click(screen.getByRole('button', { name: 'Créer la clé' }))
    await screen.findByText('pengou_SECRET789')
    fireEvent.click(screen.getByRole('button', { name: 'Copier la clé' }))
    await waitFor(() => expect(writeText).toHaveBeenCalledWith('pengou_SECRET789'))
    expect(await screen.findByText('Clé copiée')).toHaveAttribute('role', 'status')
  })

  it("place le focus sur le nom à l'ouverture du formulaire, sur l'avertissement du secret, puis de nouveau sur le bouton de création", async () => {
    vi.mocked(access.createApiKey).mockResolvedValue({ key: key({ id: 'k3' }), secret: 'pengou_SECRET456' } as never)
    renderScreen()
    await screen.findByText('Mon script')
    fireEvent.click(screen.getByRole('button', { name: 'Créer une clé' }))
    expect(document.activeElement).toBe(screen.getByLabelText('Nom de la clé'))
    fireEvent.change(screen.getByLabelText('Nom de la clé'), { target: { value: 'Focus' } })
    fireEvent.click(screen.getByRole('checkbox', { name: 'Lire les rapports de partie' }))
    fireEvent.click(screen.getByRole('button', { name: 'Créer la clé' }))
    await screen.findByText('pengou_SECRET456')
    const warning = screen.getByRole('alert')
    expect(warning).toHaveTextContent('Cette clé ne sera plus affichée. Copiez-la maintenant.')
    await waitFor(() => expect(document.activeElement).toBe(warning))
    fireEvent.click(screen.getByRole('button', { name: "J'ai copié la clé" }))
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Créer une clé' })))
  })

  it('rend le focus au bouton de création quand le formulaire est annulé', async () => {
    renderScreen()
    await screen.findByText('Mon script')
    fireEvent.click(screen.getByRole('button', { name: 'Créer une clé' }))
    fireEvent.click(screen.getByRole('button', { name: 'Annuler' }))
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Créer une clé' })))
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument()
  })

  it("ne propose pas workspace:manage à un membre et ne le coche jamais d'avance", async () => {
    role = 'member'
    renderScreen()
    await screen.findByText('Mon script')
    fireEvent.click(screen.getByRole('button', { name: 'Créer une clé' }))
    expect(screen.queryByRole('checkbox', { name: /sensible/ })).not.toBeInTheDocument()
    for (const box of screen.getAllByRole('checkbox')) expect(box).not.toBeChecked()
    cleanup()
    role = 'owner'
    renderScreen()
    await screen.findByText('Mon script')
    fireEvent.click(screen.getByRole('button', { name: 'Créer une clé' }))
    const sensitive = screen.getByRole('checkbox', { name: 'Gérer les membres et les invitations (sensible)' })
    expect(sensitive).not.toBeChecked()
    // La précision décrit la case sans allonger son nom.
    expect(sensitive).toHaveAccessibleDescription(/À réserver à un outil de confiance\./)
    for (const box of screen.getAllByRole('checkbox')) expect(box).not.toBeChecked()
  })

  it("nomme l'oubli et y place le focus au lieu de créer la clé", async () => {
    vi.mocked(access.createApiKey).mockResolvedValue({ key: key({ id: 'k2' }), secret: 'pengou_S' } as never)
    renderScreen()
    await screen.findByText('Mon script')
    fireEvent.click(screen.getByRole('button', { name: 'Créer une clé' }))
    const submit = screen.getByRole('button', { name: 'Créer la clé' })
    expect(submit).toBeEnabled()
    // Rien n'est reproché à un formulaire qui vient de s'ouvrir.
    expect(screen.queryByText('Donnez un nom à la clé.')).not.toBeInTheDocument()
    fireEvent.click(submit)
    const name = screen.getByLabelText('Nom de la clé')
    expect(screen.getByText('Donnez un nom à la clé.')).toBeInTheDocument()
    expect(name).toHaveAttribute('aria-invalid', 'true')
    expect(name).toHaveAccessibleDescription('Donnez un nom à la clé.')
    expect(document.activeElement).toBe(name)
    fireEvent.change(name, { target: { value: 'Nouvelle' } })
    expect(screen.queryByText('Donnez un nom à la clé.')).not.toBeInTheDocument()
    fireEvent.click(submit)
    expect(screen.getByText('Cochez au moins une permission.')).toBeInTheDocument()
    expect(document.activeElement).toBe(screen.getAllByRole('checkbox')[0])
    expect(screen.getAllByRole('checkbox')[0]).toHaveAccessibleDescription('Cochez au moins une permission.')
    expect(access.createApiKey).not.toHaveBeenCalled()
    fireEvent.click(screen.getAllByRole('checkbox')[0])
    fireEvent.click(submit)
    await waitFor(() => expect(access.createApiKey).toHaveBeenCalledTimes(1))
  })

  it('coche une sélection rapide, dans la limite du rôle, et la remplace par une autre', async () => {
    renderScreen()
    await screen.findByText('Mon script')
    fireEvent.click(screen.getByRole('button', { name: 'Créer une clé' }))
    const checked = () =>
      screen
        .getAllByRole('checkbox')
        .filter((box) => (box as HTMLInputElement).checked)
        .map((box) => document.getElementById(box.getAttribute('aria-labelledby') as string)?.textContent)
    const readOnly = screen.getByRole('button', { name: 'Lecture seule' })
    // Une action, pas une bascule : pas d'état « enfoncé » à annoncer.
    expect(readOnly).not.toHaveAttribute('aria-pressed')
    fireEvent.click(readOnly)
    expect(checked()).toEqual([
      'Lire vos quiz et leurs questions',
      'Consulter la bibliothèque de questions',
      'Lire les rapports de partie',
    ])
    fireEvent.click(screen.getByRole('button', { name: 'Création de quiz' }))
    expect(checked()).toEqual([
      'Lire vos quiz et leurs questions',
      'Créer, modifier et supprimer des quiz',
      'Consulter la bibliothèque de questions',
      'Envoyer des images',
    ])
  })

  it('envoie la durée choisie', async () => {
    vi.mocked(access.createApiKey).mockResolvedValue({ key: key({ id: 'k2' }), secret: 'pengou_S' } as never)
    renderScreen()
    await screen.findByText('Mon script')
    fireEvent.click(screen.getByRole('button', { name: 'Créer une clé' }))
    expect(screen.getByRole('radio', { name: '90 jours' })).toBeChecked()
    expect(screen.getByRole('group', { name: 'Durée de validité' })).toHaveAccessibleDescription(
      /^La clé expirera le \d{2}\/\d{2}\/\d{4}\.$/,
    )
    fireEvent.click(screen.getByRole('radio', { name: '1 an' }))
    fireEvent.change(screen.getByLabelText('Nom de la clé'), { target: { value: 'Longue' } })
    fireEvent.click(screen.getByRole('button', { name: 'Lecture seule' }))
    fireEvent.click(screen.getByRole('button', { name: 'Créer la clé' }))
    await waitFor(() =>
      expect(access.createApiKey).toHaveBeenCalledWith({
        name: 'Longue',
        scopes: ['quizzes:read', 'library:read', 'reports:read'],
        durationDays: 365,
      }),
    )
  })

  it('demande une confirmation avant de révoquer', async () => {
    vi.mocked(access.revokeApiKey).mockResolvedValue(undefined)
    renderScreen()
    await screen.findByText('Mon script')
    fireEvent.click(screen.getByRole('button', { name: 'Révoquer la clé Mon script' }))
    const dialog = await screen.findByRole('dialog')
    expect(access.revokeApiKey).not.toHaveBeenCalled()
    fireEvent.click(within(dialog).getByRole('button', { name: 'Révoquer' }))
    await waitFor(() => expect(access.revokeApiKey).toHaveBeenCalledWith('k1'))
    // La ligne et son bouton disparaissent : le focus va au titre de la liste, pas à la page.
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(document.activeElement).toBe(screen.getByRole('heading', { name: 'Vos clés' }))
  })

  it("remplace la création par l'invitation à confirmer l'adresse", async () => {
    features = { ...features, mailEnabled: true }
    emailVerified = false
    renderScreen()
    await screen.findByText('Mon script')
    expect(screen.getByText('Confirmez votre adresse e-mail pour créer une clé API.')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Créer une clé' })).not.toBeInTheDocument()
  })

  it('masque la section quand les clés sont désactivées', async () => {
    features = { ...features, apiKeysEnabled: false }
    renderScreen()
    expect(await screen.findByRole('heading', { name: 'Accès API et IA' })).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Clés API' })).not.toBeInTheDocument()
    expect(access.fetchApiKeys).not.toHaveBeenCalled()
  })

  it('montre le message du serveur quand la limite de dix clés est atteinte', async () => {
    vi.mocked(access.createApiKey).mockRejectedValue(
      new ApiError(409, 'Vous avez atteint la limite de dix clés actives.', 'API_KEY_LIMIT'),
    )
    renderScreen()
    await screen.findByText('Mon script')
    fireEvent.click(screen.getByRole('button', { name: 'Créer une clé' }))
    fireEvent.change(screen.getByLabelText('Nom de la clé'), { target: { value: 'Onzième' } })
    fireEvent.click(screen.getAllByRole('checkbox')[0])
    fireEvent.click(screen.getByRole('button', { name: 'Créer la clé' }))
    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent('Vous avez atteint la limite de dix clés actives.')
  })

  it('ne propose plus de créer une clé quand dix sont actives, et dit pourquoi', async () => {
    vi.mocked(access.fetchApiKeys).mockResolvedValue({
      keys: Array.from({ length: 10 }, (_, i) => key({ id: `k${i}`, name: `Clé ${i}` })),
    } as never)
    renderScreen()
    await screen.findByText('Clé 9')
    expect(screen.queryByRole('button', { name: 'Créer une clé' })).not.toBeInTheDocument()
    expect(screen.getByText(/Vous avez 10 clés actives dans cet espace, le maximum\./)).toBeInTheDocument()
  })

  it("place le focus sur le titre de la liste quand la dixième clé vient d'être créée", async () => {
    const nine = Array.from({ length: 9 }, (_, i) => key({ id: `k${i}`, name: `Clé ${i}` }))
    vi.mocked(access.fetchApiKeys).mockResolvedValue({ keys: nine } as never)
    vi.mocked(access.createApiKey).mockResolvedValue({ key: key({ id: 'k9' }), secret: 'pengou_DIX' } as never)
    renderScreen()
    await screen.findByText('Clé 8')
    fireEvent.click(screen.getByRole('button', { name: 'Créer une clé' }))
    fireEvent.change(screen.getByLabelText('Nom de la clé'), { target: { value: 'Dixième' } })
    fireEvent.click(screen.getAllByRole('checkbox')[0])
    vi.mocked(access.fetchApiKeys).mockResolvedValue({
      keys: [...nine, key({ id: 'k9', name: 'Dixième' })],
    } as never)
    fireEvent.click(screen.getByRole('button', { name: 'Créer la clé' }))
    await screen.findByText('pengou_DIX')
    await screen.findByRole('button', { name: 'Révoquer la clé Dixième' })
    fireEvent.click(screen.getByRole('button', { name: "J'ai copié la clé" }))
    // Le bouton de création n'est plus proposé : le focus ne retombe pas sur la page.
    expect(screen.queryByRole('button', { name: 'Créer une clé' })).not.toBeInTheDocument()
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('heading', { name: 'Vos clés' })))
  })

  it("invite à créer une première clé quand il n'y en a aucune", async () => {
    vi.mocked(access.fetchApiKeys).mockResolvedValue({ keys: [] } as never)
    renderScreen()
    expect(await screen.findByText(/Aucune clé API pour le moment\./)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Créer une clé' })).toBeInTheDocument()
  })

  it("recharge les clés et réinitialise le formulaire quand l'espace actif change", async () => {
    const view = renderScreen()
    await screen.findByText('Mon script')
    fireEvent.click(screen.getByRole('button', { name: 'Créer une clé' }))
    fireEvent.click(screen.getAllByRole('checkbox')[0])
    expect(screen.getAllByRole('checkbox')[0]).toBeChecked()
    vi.mocked(access.fetchApiKeys).mockResolvedValue({ keys: [key({ id: 'k9', name: 'Clé de B' })] } as never)
    activeTenant = 't2'
    view.rerender(
      <MemoryRouter>
        <ApiAccess />
      </MemoryRouter>,
    )
    expect(await screen.findByText('Clé de B')).toBeInTheDocument()
    expect(screen.queryByText('Mon script')).not.toBeInTheDocument()
    expect(access.fetchApiKeys).toHaveBeenCalledTimes(2)
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument()
  })

  it("n'offre pas la permission sensible en multi sans espace actif", async () => {
    activeTenant = null
    renderScreen()
    await screen.findByText('Mon script')
    fireEvent.click(screen.getByRole('button', { name: 'Créer une clé' }))
    expect(screen.queryByRole('checkbox', { name: /sensible/ })).not.toBeInTheDocument()
  })
})

const app = (over: Record<string, unknown> = {}) => ({
  id: 'a1',
  clientName: 'Assistant de Léa',
  clientHost: 'assistant.example',
  scopes: ['quizzes:read', 'reports:read'],
  createdAt: '2026-11-10T00:00:00Z',
  ...over,
})

describe('ApiAccess, assistants IA', () => {
  beforeEach(() => {
    features = { ...FEATURES }
    emailVerified = true
    role = 'owner'
    tenancyMode = 'multi'
    activeTenant = 't1'
    vi.mocked(access.fetchApiKeys).mockResolvedValue({ keys: [] } as never)
    vi.mocked(access.fetchConnectedApps).mockResolvedValue({ apps: [app()] } as never)
  })
  afterEach(() => {
    cleanup()
    vi.clearAllMocks()
  })

  it("montre l'adresse canonique du serveur MCP, annoncée par le serveur, et la copie", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined)
    mockClipboard(writeText)
    renderScreen()
    // Jamais l'origine de la page : l'instance peut être ouverte par une autre adresse.
    const address = MCP_URL
    expect(window.location.origin).not.toBe('https://pengou.example')
    expect(await screen.findByRole('heading', { name: 'Connecter un assistant IA' })).toBeInTheDocument()
    expect(screen.getByText(address)).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: "Copier l'adresse" }))
    await waitFor(() => expect(writeText).toHaveBeenCalledWith(address))
    expect(await screen.findByText('Adresse copiée')).toHaveAttribute('role', 'status')
    // Une adresse publique n'a pas besoin de l'avertissement réservé aux adresses locales.
    expect(screen.queryByText(/Cette adresse est locale/)).not.toBeInTheDocument()
  })

  it("dit quand la copie échoue, pour que l'adresse soit copiée à la main", async () => {
    mockClipboard(vi.fn().mockRejectedValue(new Error('refusé')))
    renderScreen()
    fireEvent.click(await screen.findByRole('button', { name: "Copier l'adresse" }))
    expect(
      await screen.findByText("Copie impossible, sélectionnez et copiez l'adresse manuellement."),
    ).toBeInTheDocument()
  })

  it("prévient qu'une adresse locale n'est joignable que depuis cet ordinateur", async () => {
    features = { ...features, mcpUrl: 'http://localhost:3000/mcp' }
    renderScreen()
    expect(await screen.findByText(/Cette adresse est locale/)).toBeInTheDocument()
  })

  it('donne les étapes de connexion par assistant, avec la commande prête pour Claude Code', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined)
    mockClipboard(writeText)
    renderScreen()
    const tabs = within(await screen.findByRole('tablist', { name: "Comment l'ajouter" }))
    expect(tabs.getAllByRole('tab').map((t) => t.textContent)).toEqual(['Claude', 'Claude Code', 'Autre assistant'])
    expect(tabs.getByRole('tab', { name: 'Claude' })).toHaveAttribute('aria-selected', 'true')
    const panel = screen.getByRole('tabpanel')
    expect(within(panel).getAllByRole('listitem')).toHaveLength(3)
    expect(panel).toHaveTextContent('ajoutez un connecteur personnalisé')

    fireEvent.click(tabs.getByRole('tab', { name: 'Claude Code' }))
    const command = `claude mcp add --transport http --scope user pengou ${MCP_URL}`
    expect(within(panel).getByText(command)).toBeInTheDocument()
    fireEvent.click(within(panel).getByRole('button', { name: 'Copier la commande' }))
    await waitFor(() => expect(writeText).toHaveBeenCalledWith(command))
    expect(await within(panel).findByText('Commande copiée')).toBeInTheDocument()

    fireEvent.click(tabs.getByRole('tab', { name: 'Autre assistant' }))
    expect(panel).toHaveTextContent('ajoutez un serveur distant')
    // L'accord se donne dans Pengou, où l'espace se choisit : l'écran ne promet pas l'espace affiché.
    expect(panel).toHaveTextContent("Pengou s'ouvre dans votre navigateur")
    expect(panel).toHaveTextContent("et l'espace de travail si vous en avez plusieurs")
    expect(panel).toHaveTextContent('enregistrement dynamique des clients')
    // Sans élément focalisable dans ces étapes, le panneau reçoit lui-même le focus.
    expect(panel).toHaveAttribute('tabindex', '0')
  })

  it('parcourt les onglets au clavier : flèches, Début et Fin', async () => {
    renderScreen()
    const tabs = within(await screen.findByRole('tablist', { name: "Comment l'ajouter" }))
    const tab = (name: string) => tabs.getByRole('tab', { name })
    expect(tab('Claude')).toHaveAttribute('tabindex', '0')
    expect(tab('Claude Code')).toHaveAttribute('tabindex', '-1')
    fireEvent.keyDown(tab('Claude'), { key: 'ArrowRight' })
    expect(tab('Claude Code')).toHaveAttribute('aria-selected', 'true')
    expect(document.activeElement).toBe(tab('Claude Code'))
    fireEvent.keyDown(tab('Claude Code'), { key: 'End' })
    expect(tab('Autre assistant')).toHaveAttribute('aria-selected', 'true')
    fireEvent.keyDown(tab('Autre assistant'), { key: 'ArrowRight' })
    expect(tab('Claude')).toHaveAttribute('aria-selected', 'true')
    fireEvent.keyDown(tab('Claude'), { key: 'ArrowLeft' })
    expect(tab('Autre assistant')).toHaveAttribute('aria-selected', 'true')
    fireEvent.keyDown(tab('Autre assistant'), { key: 'Home' })
    expect(tab('Claude')).toHaveAttribute('aria-selected', 'true')
    expect(screen.getByRole('tabpanel')).toHaveAccessibleName('Claude')
  })

  it('liste les applications connectées avec leurs permissions en clair', async () => {
    renderScreen()
    expect(await screen.findByRole('heading', { name: 'Applications connectées' })).toBeInTheDocument()
    expect(await screen.findByText('Assistant de Léa')).toBeInTheDocument()
    // Le nom choisi par le client est séparé des mots fixes et isolé de leur sens d'écriture.
    expect(screen.getByText('Assistant de Léa').tagName).toBe('BDI')
    expect(screen.getByText('Assistant de Léa').parentElement).toHaveTextContent(/^« Assistant de Léa »$/)
    expect(screen.getByText('assistant.example')).toBeInTheDocument()
    expect(screen.getByText(/Lire les rapports de partie/)).toBeInTheDocument()
    expect(screen.getByText(/Autorisée le /)).toBeInTheDocument()
  })

  it("annonce l'absence d'application et dit comment elle apparaîtra", async () => {
    vi.mocked(access.fetchConnectedApps).mockResolvedValue({ apps: [] })
    renderScreen()
    expect(await screen.findByText(/^Aucune application connectée à cet espace\./)).toHaveTextContent(
      'votre assistant apparaîtra ici',
    )
  })

  it('demande une confirmation avant de révoquer une application', async () => {
    vi.mocked(access.revokeConnectedApp).mockResolvedValue(undefined)
    renderScreen()
    await screen.findByText('Assistant de Léa')
    fireEvent.click(screen.getByRole('button', { name: "Révoquer l'application « Assistant de Léa »" }))
    const dialog = await screen.findByRole('dialog')
    expect(access.revokeConnectedApp).not.toHaveBeenCalled()
    fireEvent.click(within(dialog).getByRole('button', { name: 'Révoquer' }))
    await waitFor(() => expect(access.revokeConnectedApp).toHaveBeenCalledWith('a1'))
    await waitFor(() => expect(access.fetchConnectedApps).toHaveBeenCalledTimes(2))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(document.activeElement).toBe(screen.getByRole('heading', { name: 'Applications connectées' }))
  })

  it("recharge les applications quand l'espace actif change", async () => {
    const view = renderScreen()
    await screen.findByText('Assistant de Léa')
    vi.mocked(access.fetchConnectedApps).mockResolvedValue({
      apps: [app({ id: 'a2', clientName: 'Autre outil' })],
    } as never)
    activeTenant = 't2'
    view.rerender(
      <MemoryRouter>
        <ApiAccess />
      </MemoryRouter>,
    )
    expect(await screen.findByText('Autre outil')).toBeInTheDocument()
    expect(screen.queryByText('Assistant de Léa')).not.toBeInTheDocument()
  })

  it('masque les sections sans MCP', async () => {
    features = { ...features, mcpEnabled: false, mcpUrl: null as unknown as string }
    renderScreen()
    expect(await screen.findByRole('heading', { name: 'Accès API et IA' })).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Connecter un assistant IA' })).not.toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Applications connectées' })).not.toBeInTheDocument()
    expect(access.fetchConnectedApps).not.toHaveBeenCalled()
  })

  it("garde la liste des applications quand le serveur n'annonce pas d'adresse", async () => {
    features = { ...features, mcpUrl: null as unknown as string }
    renderScreen()
    expect(await screen.findByText('Assistant de Léa')).toBeInTheDocument()
    expect(screen.queryByText('Adresse du connecteur')).not.toBeInTheDocument()
    expect(screen.queryByRole('tablist')).not.toBeInTheDocument()
  })

  it("n'affirme rien tant que le serveur n'a pas dit ce qu'il propose", async () => {
    features = {
      ...FEATURES,
      apiKeysEnabled: false,
      mcpEnabled: false,
      mcpUrl: null as unknown as string,
      loading: true,
    }
    renderScreen()
    expect(await screen.findByRole('heading', { name: 'Accès API et IA' })).toBeInTheDocument()
    expect(screen.getByRole('status')).toHaveTextContent('Chargement…')
    expect(screen.queryByText(/n'est pas activé sur cette instance/)).not.toBeInTheDocument()
  })

  it('dit que le serveur est injoignable, et non que tout est désactivé', async () => {
    features = {
      ...FEATURES,
      apiKeysEnabled: false,
      mcpEnabled: false,
      mcpUrl: null as unknown as string,
      failed: true,
    }
    renderScreen()
    expect(await screen.findByRole('alert')).toHaveTextContent("Le serveur n'a pas pu être joint.")
    expect(screen.getByRole('button', { name: 'Réessayer' })).toBeInTheDocument()
    expect(screen.queryByText(/n'est pas activé sur cette instance/)).not.toBeInTheDocument()
    expect(access.fetchApiKeys).not.toHaveBeenCalled()
  })

  it("dit que l'accès n'est pas activé quand les deux fonctions sont coupées", async () => {
    features = { ...features, apiKeysEnabled: false, mcpEnabled: false, mcpUrl: null as unknown as string }
    renderScreen()
    expect(await screen.findByText(/n'est pas activé sur cette instance/)).toBeInTheDocument()
    expect(access.fetchApiKeys).not.toHaveBeenCalled()
    expect(access.fetchConnectedApps).not.toHaveBeenCalled()
  })
})
