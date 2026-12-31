// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MotionProvider } from '../motion/index.js'

vi.mock('../api/quizzes', () => ({
  listQuizzes: vi.fn(() =>
    Promise.resolve([
      { id: 'q1', title: 'Culture G', description: null, updatedAt: '2026-07-20T15:30:00Z', questionCount: 5 },
    ]),
  ),
  createQuiz: vi.fn(),
  createExampleQuiz: vi.fn(),
  archiveQuiz: vi.fn(),
  restoreQuiz: vi.fn(),
}))
vi.mock('../api/sessions', () => ({ listSessions: vi.fn(() => Promise.resolve([])) }))
vi.mock('../api/features', () => ({ useAuthFeatures: () => ({ apiKeysEnabled: false, mcpEnabled: false }) }))
let mockUser: Record<string, unknown> = { email: 'camille@example.com', emailVerified: true }
vi.mock('../api/auth', () => ({
  signOut: vi.fn(),
  useSessionOptional: () => null,
  useSession: () => ({ refresh: vi.fn(), user: mockUser }),
  sendVerificationEmail: vi.fn(),
}))
vi.mock('../realtime/GameSocketProvider', () => ({
  useSharedGameSocket: () => ({ emitAck: vi.fn(), connected: true, socket: {}, on: vi.fn() }),
}))
const mockStatus = vi.fn()
const mockDismiss = vi.fn()
const mockSend = vi.fn()
vi.mock('../api/feedback', () => ({
  fetchFeedbackStatus: () => mockStatus(),
  dismissFeedbackPrompt: () => mockDismiss(),
  sendFeedback: (input: unknown) => mockSend(input),
}))

import { Home } from './Home'

function renderHome() {
  return render(
    <MotionProvider>
      <MemoryRouter>
        <Home />
      </MemoryRouter>
    </MotionProvider>,
  )
}

beforeEach(() => {
  mockUser = { email: 'camille@example.com', emailVerified: true }
  mockStatus.mockResolvedValue({ prompt: false })
  mockDismiss.mockResolvedValue(undefined)
  mockSend.mockResolvedValue(undefined)
})
afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

describe('Home, avis des utilisateurs', () => {
  it("status prompt vrai : l'encart apparaît au-dessus de « Mes quiz », après la liste", async () => {
    mockStatus.mockResolvedValue({ prompt: true })
    renderHome()
    const prompt = await screen.findByRole('region', { name: /votre avis/i })
    const quizzes = screen.getByRole('heading', { name: 'Mes quiz' })
    expect(prompt.compareDocumentPosition(quizzes) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(mockStatus).toHaveBeenCalledTimes(1)
    expect(screen.getByText('Culture G')).toBeInTheDocument()
    // Rendu dans le conteneur d'apparition (hauteur animée, pas de saut de la liste).
    expect(screen.getByTestId('feedback-slot')).toContainElement(prompt)
  })

  it('status faux ou en erreur : aucun encart, aucune erreur affichée', async () => {
    renderHome()
    await waitFor(() => expect(mockStatus).toHaveBeenCalled())
    expect(screen.queryByRole('region', { name: /votre avis/i })).toBeNull()
    cleanup()
    mockStatus.mockRejectedValue(new Error('boom'))
    renderHome()
    await waitFor(() => expect(mockStatus).toHaveBeenCalledTimes(2))
    await screen.findByText('Culture G')
    expect(screen.queryByRole('region', { name: /votre avis/i })).toBeNull()
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it("« Plus tard » et la croix appellent dismissFeedbackPrompt et retirent l'encart", async () => {
    mockStatus.mockResolvedValue({ prompt: true })
    renderHome()
    fireEvent.click(await screen.findByRole('button', { name: 'Plus tard' }))
    await waitFor(() => expect(screen.queryByRole('region', { name: /votre avis/i })).toBeNull())
    expect(mockDismiss).toHaveBeenCalledTimes(1)
    cleanup()
    renderHome()
    const region = await screen.findByRole('region', { name: /votre avis/i })
    fireEvent.click(within(region).getByRole('button', { name: 'Fermer' }))
    await waitFor(() => expect(screen.queryByRole('region', { name: /votre avis/i })).toBeNull())
    expect(mockDismiss).toHaveBeenCalledTimes(2)
  })

  it("envoi depuis l'encart : source prompt", async () => {
    mockStatus.mockResolvedValue({ prompt: true })
    renderHome()
    const region = await screen.findByRole('region', { name: /votre avis/i })
    fireEvent.click(within(region).getByRole('radio', { name: '4 sur 5' }))
    fireEvent.change(within(region).getByLabelText(/commentaire/i), { target: { value: 'Top' } })
    fireEvent.click(within(region).getByRole('button', { name: 'Envoyer' }))
    await waitFor(() => expect(mockSend).toHaveBeenCalledWith({ rating: 4, comment: 'Top', source: 'prompt' }))
    expect(await within(region).findByRole('status')).toHaveTextContent(/merci/i)
    expect(mockDismiss).not.toHaveBeenCalled()
  })

  it('lien « Donner mon avis » toujours présent, ouvre la boîte de dialogue, source link, Échap ferme', async () => {
    renderHome()
    await screen.findByText('Culture G')
    const link = screen.getByRole('button', { name: 'Donner mon avis' })
    link.focus()
    fireEvent.click(link)
    const dialog = await screen.findByRole('dialog')
    fireEvent.click(within(dialog).getByRole('radio', { name: '5 sur 5' }))
    fireEvent.click(within(dialog).getByRole('button', { name: 'Envoyer' }))
    await waitFor(() => expect(mockSend).toHaveBeenCalledWith({ rating: 5, comment: '', source: 'link' }))
    fireEvent.keyDown(dialog, { key: 'Escape' })
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(link).toHaveFocus()
  })

  it("avis envoyé par le lien « Donner mon avis » : l'encart disparaît dans la même visite", async () => {
    mockStatus.mockResolvedValue({ prompt: true })
    renderHome()
    await screen.findByRole('region', { name: /votre avis/i })
    fireEvent.click(screen.getByRole('button', { name: 'Donner mon avis' }))
    const dialog = await screen.findByRole('dialog')
    fireEvent.click(within(dialog).getByRole('radio', { name: '5 sur 5' }))
    fireEvent.click(within(dialog).getByRole('button', { name: 'Envoyer' }))
    expect(await within(dialog).findByRole('status')).toHaveTextContent(/merci/i)
    // `hidden` : la boîte ouverte masque le reste de la page aux technologies d'assistance.
    await waitFor(() => expect(screen.queryByRole('region', { name: /votre avis/i, hidden: true })).toBeNull())
    // Aucun refus enregistré : l'avis suffit à éteindre l'encart côté serveur.
    expect(mockDismiss).not.toHaveBeenCalled()
  })

  it("échec de l'envoi par le lien : l'encart reste affiché", async () => {
    mockStatus.mockResolvedValue({ prompt: true })
    mockSend.mockRejectedValue(new Error('réseau'))
    renderHome()
    await screen.findByRole('region', { name: /votre avis/i })
    fireEvent.click(screen.getByRole('button', { name: 'Donner mon avis' }))
    const dialog = await screen.findByRole('dialog')
    fireEvent.click(within(dialog).getByRole('radio', { name: '5 sur 5' }))
    fireEvent.click(within(dialog).getByRole('button', { name: 'Envoyer' }))
    expect(await within(dialog).findByRole('alert')).toBeInTheDocument()
    expect(screen.getByRole('region', { name: /votre avis/i, hidden: true })).toBeInTheDocument()
  })

  it('compte anonyme : ni encart ni lien, aucun appel', async () => {
    mockUser = { isAnonymous: true }
    renderHome()
    await screen.findByText('Culture G')
    expect(mockStatus).not.toHaveBeenCalled()
    expect(screen.queryByRole('button', { name: 'Donner mon avis' })).toBeNull()
  })
})

describe('FeedbackDialog, accessibilité', () => {
  async function openDialog() {
    renderHome()
    await screen.findByText('Culture G')
    fireEvent.click(screen.getByRole('button', { name: 'Donner mon avis' }))
    return screen.findByRole('dialog')
  }

  it('le focus initial est sur le premier bouton radio', async () => {
    const dialog = await openDialog()
    expect(within(dialog).getByRole('radio', { name: '1 sur 5' })).toHaveFocus()
  })

  it('Tab et Maj+Tab bouclent aux deux bornes, sans passer par les radios non tabulables', async () => {
    const dialog = await openDialog()
    const first = within(dialog).getByRole('radio', { name: '1 sur 5' })
    const close = within(dialog).getByRole('button', { name: 'Fermer' })
    close.focus()
    fireEvent.keyDown(close, { key: 'Tab' })
    expect(first).toHaveFocus()
    fireEvent.keyDown(first, { key: 'Tab', shiftKey: true })
    expect(close).toHaveFocus()
    // Une note choisie : « Envoyer » s'active et devient la borne intermédiaire, le radio coché reste la première.
    fireEvent.click(within(dialog).getByRole('radio', { name: '3 sur 5' }))
    const checked = within(dialog).getByRole('radio', { name: '3 sur 5' })
    checked.focus()
    fireEvent.keyDown(checked, { key: 'Tab', shiftKey: true })
    expect(close).toHaveFocus()
    fireEvent.keyDown(close, { key: 'Tab' })
    expect(checked).toHaveFocus()
  })

  it('après le remerciement, « Fermer » prend le focus', async () => {
    const dialog = await openDialog()
    fireEvent.click(within(dialog).getByRole('radio', { name: '5 sur 5' }))
    fireEvent.click(within(dialog).getByRole('button', { name: 'Envoyer' }))
    await within(dialog).findByRole('status')
    await waitFor(() => expect(within(dialog).getByRole('button', { name: 'Fermer' })).toHaveFocus())
  })
})
