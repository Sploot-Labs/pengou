// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const FEATURES = {
  mailEnabled: false,
  apiKeysEnabled: true,
  mcpEnabled: true,
  mcpUrl: 'https://pengou.example/mcp',
  loading: false,
  failed: false,
}
vi.mock('../api/features', () => ({ useAuthFeatures: () => FEATURES }))
vi.mock('../api/auth', () => ({
  signOut: vi.fn(),
  useSessionOptional: () => null,
  useSession: () => ({ user: { id: 'u', emailVerified: true }, refresh: vi.fn() }),
}))
const mockWorkspaceContext = () => ({
  tenancyMode: 'multi',
  workspaces: [{ tenantId: 't1', slug: 'college', name: 'Collège', role: 'owner' }],
  active: { tenantId: 't1', slug: 'college', name: 'Collège', role: 'owner' },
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

import * as access from '../api/access'
import { setLang } from '../i18n/lang'
import { ApiAccess } from './ApiAccess'

/** Midi, heure locale : le jour affiché ne dépend pas du fuseau de la machine qui lance les tests. */
function localNoon(year: number, month: number, day: number): string {
  return new Date(year, month - 1, day, 12).toISOString()
}

const KEY = {
  id: 'k1',
  name: 'Mon script',
  start: 'pengou_a1b2',
  tenantId: 't1',
  scopes: ['reports:read'],
  createdAt: localNoon(2026, 11, 1),
  expiresAt: localNoon(2027, 2, 1),
  lastUsedAt: null,
}

const APP = {
  id: 'a1',
  clientName: 'Assistant de Léa',
  clientHost: 'assistant.example',
  scopes: ['quizzes:read'],
  createdAt: localNoon(2026, 11, 10),
}

function renderScreen() {
  return render(
    <MemoryRouter>
      <ApiAccess />
    </MemoryRouter>,
  )
}

async function keyRow(): Promise<HTMLElement> {
  return (await screen.findByText('Mon script')).closest('li') as HTMLElement
}

describe('ApiAccess traduit', () => {
  beforeEach(() => {
    // L'échéance se compte depuis aujourd'hui : la date est figée, loin des 14 jours d'alerte.
    vi.useFakeTimers({ now: new Date(2026, 10, 15, 10), toFake: ['Date'] })
    vi.mocked(access.fetchApiKeys).mockResolvedValue({ keys: [KEY] } as never)
    vi.mocked(access.fetchConnectedApps).mockResolvedValue({ apps: [APP] } as never)
  })
  // Sans `globals`, React Testing Library ne démonte pas seul : un écran resté monté en en/es se
  // réaffiche hors act quand la langue est remise à zéro.
  afterEach(() => {
    cleanup()
    vi.clearAllMocks()
    vi.useRealTimers()
  })

  it('affiche les deux volets en anglais, avec les permissions et les dates dans la langue', async () => {
    act(() => setLang('en'))
    renderScreen()
    expect(screen.getByRole('heading', { level: 1, name: 'API and AI access' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Connect an AI assistant' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'API keys' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Read the API documentation' })).toHaveAttribute('href', '/docs/api')
    // Les noms propres restent tels quels, le troisième onglet se traduit.
    expect(screen.getAllByRole('tab').map((tab) => tab.textContent)).toEqual([
      'Claude',
      'Claude Code',
      'Other assistant',
    ])
    expect(screen.getByRole('button', { name: 'Copy the address' })).toBeInTheDocument()

    const row = await keyRow()
    expect(within(row).getByText('Read game reports')).toBeInTheDocument()
    expect(within(row).getByText('Expires on 2/1/2027')).toBeInTheDocument()
    expect(within(row).getByText('Created on 11/1/2026')).toBeInTheDocument()
    expect(within(row).getByText('Never used')).toBeInTheDocument()
    expect(within(row).getByRole('button', { name: 'Revoke the key Mon script' })).toBeInTheDocument()

    // Le nom de l'application garde son isolement ; les guillemets suivent la langue.
    expect(await screen.findByRole('button', { name: 'Revoke the app "Assistant de Léa"' })).toBeInTheDocument()
    expect(screen.getByText('Assistant de Léa').parentElement).toHaveTextContent(/^"Assistant de Léa"$/)
    expect(screen.getByText('Authorized on 11/10/2026')).toBeInTheDocument()
  })

  it('affiche les deux volets en espagnol, avec les permissions et les dates dans la langue', async () => {
    act(() => setLang('es'))
    renderScreen()
    expect(screen.getByRole('heading', { level: 1, name: 'Acceso por API e IA' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Conectar un asistente de IA' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Claves de API' })).toBeInTheDocument()
    expect(screen.getByRole('tab', { name: 'Otro asistente' })).toBeInTheDocument()

    const row = await keyRow()
    expect(within(row).getByText('Leer los informes de partida')).toBeInTheDocument()
    expect(within(row).getByText('Caduca el 1/2/2027')).toBeInTheDocument()
    expect(within(row).getByText('Nunca utilizada')).toBeInTheDocument()
    expect(within(row).getByRole('button', { name: 'Revocar la clave Mon script' })).toBeInTheDocument()

    expect(await screen.findByRole('button', { name: 'Revocar la aplicación «Assistant de Léa»' })).toBeInTheDocument()
    expect(screen.getByText('Assistant de Léa').parentElement).toHaveTextContent(/^«Assistant de Léa»$/)
  })

  it("donne l'échéance proche en jours, dans la langue", async () => {
    vi.mocked(access.fetchApiKeys).mockResolvedValue({
      keys: [
        { ...KEY, id: 'k2', name: 'Proche', expiresAt: localNoon(2026, 11, 20) },
        { ...KEY, id: 'k3', name: 'Demain', expiresAt: localNoon(2026, 11, 16) },
      ],
    } as never)
    act(() => setLang('en'))
    renderScreen()
    const row = async (name: string) => (await screen.findByText(name)).closest('li') as HTMLElement
    expect(within(await row('Proche')).getByText('Expires in 5 days')).toBeInTheDocument()
    expect(within(await row('Demain')).getByText('Expires tomorrow')).toBeInTheDocument()
    act(() => setLang('es'))
    expect(within(await row('Proche')).getByText('Caduca en 5 días')).toBeInTheDocument()
    expect(within(await row('Demain')).getByText('Caduca mañana')).toBeInTheDocument()
  })

  it('traduit le formulaire de création : permission sensible, précision, durées et oublis', async () => {
    act(() => setLang('en'))
    renderScreen()
    await keyRow()
    fireEvent.click(screen.getByRole('button', { name: 'Create a key' }))
    expect(screen.getByLabelText('Key name')).toHaveAttribute('placeholder', 'E.g. Reports script')
    const sensitive = screen.getByRole('checkbox', { name: 'Manage members and invitations (sensitive)' })
    expect(sensitive).toHaveAccessibleDescription(/Only for a tool you trust\./)
    expect(screen.getByRole('button', { name: 'Read-only' })).toBeInTheDocument()
    expect(screen.getByRole('radio', { name: '90 days' })).toBeChecked()
    expect(screen.getByRole('group', { name: 'Validity period' })).toHaveAccessibleDescription(
      /^The key will expire on \d{1,2}\/\d{1,2}\/\d{4}\.$/,
    )
    fireEvent.click(screen.getByRole('button', { name: 'Create the key' }))
    expect(screen.getByLabelText('Key name')).toHaveAccessibleDescription('Give the key a name.')

    // Le formulaire ouvert se retraduit sans perdre son état.
    act(() => setLang('es'))
    expect(screen.getByLabelText('Nombre de la clave')).toHaveAccessibleDescription('Ponle un nombre a la clave.')
    expect(
      screen.getByRole('checkbox', { name: 'Gestionar los miembros y las invitaciones (sensible)' }),
    ).toBeInTheDocument()
    expect(screen.getByRole('radio', { name: '1 año' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Solo lectura' })).toBeInTheDocument()
  })

  it('se retraduit au changement de langue, sans démontage ni nouvel appel au serveur', async () => {
    renderScreen()
    const row = await keyRow()
    expect(within(row).getByText(/^Expire le 01\/02\/2027$/)).toBeInTheDocument()
    act(() => setLang('es'))
    expect(screen.getByRole('heading', { name: 'Claves de API' })).toBeInTheDocument()
    expect(within(row).getByText('Caduca el 1/2/2027')).toBeInTheDocument()
    expect(within(row).getByText('Leer los informes de partida')).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Aplicaciones conectadas' })).toBeInTheDocument()
    expect(access.fetchApiKeys).toHaveBeenCalledTimes(1)
  })
})
