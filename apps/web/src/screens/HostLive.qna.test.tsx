// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { PAGE_LOAD_ID } from '../realtime/pageLoad'
import { HostLive } from './HostLive'

type Handler = (payload: unknown) => void
const handlers = new Map<string, Handler[]>()
const mockEmitAck = vi.fn(async (_event?: string, _payload?: unknown): Promise<Record<string, unknown>> => ({}))

function emitServerEvent(event: string, payload: unknown) {
  act(() => {
    for (const handler of handlers.get(event) ?? []) handler(payload)
  })
}

vi.mock('../realtime/GameSocketProvider', () => ({
  useSharedGameSocket: () => ({
    socket: { connected: true },
    connected: true,
    emitAck: mockEmitAck,
    on: (event: string, callback: Handler) => {
      const list = handlers.get(event) ?? []
      list.push(callback)
      handlers.set(event, list)
      return () => {
        const idx = list.indexOf(callback)
        if (idx >= 0) list.splice(idx, 1)
      }
    },
  }),
}))

function renderHostLive() {
  return render(
    <MemoryRouter
      initialEntries={[{ pathname: '/host/s1', state: { pin: '1234', quizTitle: 'Quiz Test', launch: PAGE_LOAD_ID } }]}
    >
      <Routes>
        <Route path="/host/:sessionId" element={<HostLive />} />
      </Routes>
    </MemoryRouter>,
  )
}

const qnaQuestion = { id: 'q1', type: 'qna', prompt: 'Vos questions ?', timeLimit: 60, payload: {} }

type View = {
  questionId: string
  step: 'collect' | 'prepare' | 'vote' | 'ranking'
  moderation: 'direct' | 'validated'
  anonymous: boolean
  received: number
  voters: number
  total: number
  keptCount: number
  cursor: number
  items: {
    id: string
    text: string
    nickname: string | null
    decision: 'pending' | 'kept' | 'removed'
    votes?: number
  }[]
}

function view(over: Partial<View> = {}): View {
  return {
    questionId: 'q1',
    step: 'collect',
    moderation: 'validated',
    anonymous: true,
    received: 14,
    voters: 0,
    total: 120,
    keptCount: 0,
    cursor: 0,
    items: [
      { id: 'a', text: 'Pourquoi le ciel est bleu ?', nickname: null, decision: 'pending' },
      { id: 'b', text: '<b>Gras</b>', nickname: 'Zoé', decision: 'kept' },
    ],
    ...over,
  }
}

function show(v: View | null) {
  const utils = renderHostLive()
  emitServerEvent('question:show', qnaQuestion)
  if (v) emitServerEvent('qna:host', v)
  return utils
}

describe('HostLive, questions de la salle', () => {
  beforeEach(() => {
    handlers.clear()
    mockEmitAck.mockReset()
    mockEmitAck.mockImplementation(async () => ({ ok: true }))
    vi.spyOn(window, 'confirm').mockReturnValue(true)
  })
  afterEach(() => {
    cleanup()
    vi.restoreAllMocks()
  })

  it('collect : garder, retirer, clore la saisie, compteur pluriel, singulier et zéro', async () => {
    show(view())
    expect(screen.getByText('14 propositions reçues')).toBeInTheDocument()
    expect(screen.getAllByRole('button', { name: 'Garder' })).toHaveLength(2)
    fireEvent.click(screen.getAllByRole('button', { name: 'Retirer' })[0] as HTMLElement)
    await waitFor(() =>
      expect(mockEmitAck).toHaveBeenCalledWith('host:qnaDecide', { itemId: 'a', decision: 'removed' }),
    )
    fireEvent.click(screen.getByRole('button', { name: 'Clore la saisie' }))
    await waitFor(() => expect(mockEmitAck).toHaveBeenCalledWith('host:qnaCloseCollect', {}))
    emitServerEvent('qna:host', view({ received: 1 }))
    expect(screen.getByText('1 proposition reçue')).toBeInTheDocument()
    emitServerEvent('qna:host', view({ received: 0, items: [] }))
    expect(screen.getByText('0 proposition reçue')).toBeInTheDocument()
  })

  it('rend le texte des participants en texte brut', () => {
    const { container } = show(view())
    expect(screen.getByText('<b>Gras</b>')).toBeInTheDocument()
    expect(container.querySelector('b')).toBeNull()
  })

  it('ne rend ni compteur générique, ni « Révéler la réponse »', () => {
    const { container } = show(view())
    expect(screen.queryByText('Révéler la réponse')).toBeNull()
    expect(screen.queryByText(/répondu/)).toBeNull()
    expect(container.querySelector('.hostlive-progress[aria-hidden="true"]')).toBeNull()
  })

  it("n'annonce pas non plus « a répondu » aux lecteurs d'écran", async () => {
    show(view())
    emitServerEvent('lobby:update', { players: [{ id: 'p1', nickname: 'Ana', connected: true }] })
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 900))
    })
    expect(screen.queryByText(/répondu/)).toBeNull()
  })

  it('prepare : retenues, tout garder, ouvrir le vote', async () => {
    show(view({ step: 'prepare', keptCount: 12 }))
    expect(screen.getByText('12 retenues sur 14')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Ne garder que les 40 premières' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Tout garder' }))
    await waitFor(() => expect(mockEmitAck).toHaveBeenCalledWith('host:qnaKeepAll', {}))
    const open = screen.getByRole('button', { name: 'Ouvrir le vote' })
    // « Tout garder » désactive les boutons jusqu'à l'accusé de réception : attendre qu'ils reviennent.
    await waitFor(() => expect(open).toBeEnabled())
    fireEvent.click(open)
    await waitFor(() => expect(mockEmitAck).toHaveBeenCalledWith('host:qnaOpenVote', {}))
  })

  it('prepare : au-delà de 40, le vote est bloqué et on peut ne garder que les 40 premières', async () => {
    show(view({ step: 'prepare', keptCount: 41, received: 50 }))
    expect(screen.getByRole('button', { name: 'Ouvrir le vote' })).toBeDisabled()
    fireEvent.click(screen.getByRole('button', { name: 'Ne garder que les 40 premières' }))
    await waitFor(() => expect(mockEmitAck).toHaveBeenCalledWith('host:qnaKeepFirst', {}))
  })

  const NOTHING_KEPT = "Aucune proposition n'est retenue : le vote sera sauté et la saisie perdue. Continuer ?"

  it('prepare : avec 0 retenue, un refus de la confirmation ne lance rien', () => {
    show(view({ step: 'prepare', keptCount: 0, received: 14 }))
    vi.mocked(window.confirm).mockReturnValueOnce(false)
    fireEvent.click(screen.getByRole('button', { name: 'Ouvrir le vote' }))
    expect(window.confirm).toHaveBeenCalledWith(NOTHING_KEPT)
    expect(mockEmitAck).not.toHaveBeenCalledWith('host:qnaOpenVote', expect.anything())
  })

  it('prepare : avec 0 retenue, accepter la confirmation ouvre le vote', async () => {
    show(view({ step: 'prepare', keptCount: 0, received: 14 }))
    fireEvent.click(screen.getByRole('button', { name: 'Ouvrir le vote' }))
    expect(window.confirm).toHaveBeenCalledWith(NOTHING_KEPT)
    await waitFor(() => expect(mockEmitAck).toHaveBeenCalledWith('host:qnaOpenVote', {}))
  })

  it('prepare : sans proposition reçue, ou avec des retenues, aucune confirmation', async () => {
    show(view({ step: 'prepare', keptCount: 0, received: 0, items: [] }))
    fireEvent.click(screen.getByRole('button', { name: 'Ouvrir le vote' }))
    await waitFor(() => expect(mockEmitAck).toHaveBeenCalledWith('host:qnaOpenVote', {}))
    expect(window.confirm).not.toHaveBeenCalled()
  })

  it('vote : compteur de votants, clore le vote, aucune décision ni vote affichés', async () => {
    show(view({ step: 'vote', voters: 87, keptCount: 1 }))
    expect(screen.getByText('87 votants sur 120')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Garder' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Retirer' })).toBeNull()
    expect(screen.queryByText(/\d+ votes?$/)).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Clore le vote' }))
    await waitFor(() => expect(mockEmitAck).toHaveBeenCalledWith('host:qnaCloseVote', {}))
  })

  it('vote : 0 votant sur 0 reste correct', () => {
    show(view({ step: 'vote', voters: 0, total: 0 }))
    expect(screen.getByText('0 votant sur 0')).toBeInTheDocument()
  })

  it('ranking : position, suivante, passer à la suite du quiz émet host:next', async () => {
    const items = Array.from({ length: 12 }, (_, i) => ({
      id: `i${i}`,
      text: `P${i}`,
      nickname: null,
      decision: 'kept' as const,
      votes: 12 - i,
    }))
    show(view({ step: 'ranking', cursor: 1, items, keptCount: 12 }))
    expect(screen.getByText('Proposition 2 sur 12')).toBeInTheDocument()
    expect(screen.getByText('P1')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Passer' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Suivante' }))
    await waitFor(() => expect(mockEmitAck).toHaveBeenCalledWith('host:qnaNext', {}))
    fireEvent.click(screen.getByRole('button', { name: 'Passer à la suite du quiz' }))
    await waitFor(() => expect(mockEmitAck).toHaveBeenCalledWith('host:next', {}))
    expect(screen.queryByText('Révéler la réponse')).toBeNull()
  })

  const rankedItems = [0, 1, 2].map((i) => ({
    id: `i${i}`,
    text: `P${i}`,
    nickname: null,
    decision: 'kept' as const,
    votes: 3 - i,
  }))
  const LEAVE_RANKING = 'Passer à la suite du quiz sans traiter les propositions restantes ?'

  it('ranking : quitter avant la dernière proposition demande confirmation, un refus ne fait rien', async () => {
    show(view({ step: 'ranking', cursor: 0, items: rankedItems, keptCount: 3 }))
    vi.mocked(window.confirm).mockReturnValueOnce(false)
    fireEvent.click(screen.getByRole('button', { name: 'Passer à la suite du quiz' }))
    expect(window.confirm).toHaveBeenCalledWith(LEAVE_RANKING)
    expect(mockEmitAck).not.toHaveBeenCalledWith('host:next', expect.anything())
    fireEvent.click(screen.getByRole('button', { name: 'Passer à la suite du quiz' }))
    await waitFor(() => expect(mockEmitAck).toHaveBeenCalledWith('host:next', {}))
  })

  it('ranking : sur la dernière proposition, on passe à la suite sans confirmation', async () => {
    show(view({ step: 'ranking', cursor: 2, items: rankedItems, keptCount: 3 }))
    fireEvent.click(screen.getByRole('button', { name: 'Passer à la suite du quiz' }))
    await waitFor(() => expect(mockEmitAck).toHaveBeenCalledWith('host:next', {}))
    expect(window.confirm).not.toHaveBeenCalled()
  })

  it('Passer demande confirmation puis émet host:skip, sauf si on refuse', async () => {
    show(view())
    vi.mocked(window.confirm).mockReturnValueOnce(false)
    fireEvent.click(screen.getByRole('button', { name: 'Passer' }))
    expect(mockEmitAck).not.toHaveBeenCalledWith('host:skip', expect.anything())
    fireEvent.click(screen.getByRole('button', { name: 'Passer' }))
    expect(window.confirm).toHaveBeenLastCalledWith('Passer directement à la suite, sans afficher les résultats ?')
    await waitFor(() => expect(mockEmitAck).toHaveBeenCalledWith('host:skip', {}))
  })

  it('avant la première vue, Passer reste disponible et rien ne révèle', () => {
    show(null)
    expect(screen.getByRole('button', { name: 'Passer' })).toBeInTheDocument()
    expect(screen.queryByText('Révéler la réponse')).toBeNull()
  })

  it("en lecture, aucun bouton n'émet host:reveal", () => {
    renderHostLive()
    emitServerEvent('question:reading', { id: 'q1', type: 'qna', prompt: 'Vos questions ?', readingTime: 5 })
    expect(screen.queryByRole('button', { name: /Révéler|Clore/ })).toBeNull()
  })

  it("affiche l'erreur du serveur et l'écran continue de fonctionner", async () => {
    mockEmitAck.mockImplementation(async (event?: string) => {
      if (event === 'host:qnaCloseVote') throw new Error('Résultat non enregistré.')
      return { ok: true }
    })
    show(view({ step: 'vote', voters: 3 }))
    fireEvent.click(screen.getByRole('button', { name: 'Clore le vote' }))
    expect(await screen.findByText('Résultat non enregistré.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Clore le vote' })).toBeInTheDocument()
  })

  it("le chrono n'apparaît qu'en saisie et en vote, jamais périmé ensuite", () => {
    const { container } = renderHostLive()
    emitServerEvent('question:show', qnaQuestion)
    const step = (s: string) => emitServerEvent('qna:step', { questionId: 'q1', step: s, items: [], maxVotes: 3 })
    const ring = () => container.querySelector('.hostlive-phase__header svg')
    step('collect')
    emitServerEvent('timer', { timeLimit: 60, startedAt: Date.now() })
    emitServerEvent('qna:host', view())
    expect(ring()).not.toBeNull()
    step('prepare')
    emitServerEvent('qna:host', view({ step: 'prepare' }))
    expect(ring()).toBeNull()
    step('vote')
    emitServerEvent('timer', { timeLimit: 30, startedAt: Date.now() })
    emitServerEvent('qna:host', view({ step: 'vote' }))
    expect(ring()).not.toBeNull()
    step('ranking')
    emitServerEvent('qna:host', view({ step: 'ranking' }))
    expect(ring()).toBeNull()
  })
})

describe('HostLive, questions de la salle : double envoi', () => {
  beforeEach(() => {
    handlers.clear()
    mockEmitAck.mockReset()
  })
  afterEach(cleanup)

  it('un second clic sur « Suivante » pendant la commande ne renvoie rien', async () => {
    mockEmitAck.mockImplementation(() => new Promise(() => {}))
    const items = [0, 1, 2].map((i) => ({
      id: `i${i}`,
      text: `P${i}`,
      nickname: null,
      decision: 'kept' as const,
      votes: 3 - i,
    }))
    show(view({ step: 'ranking', items, keptCount: 3 }))
    const next = screen.getByRole('button', { name: 'Suivante' })
    fireEvent.click(next)
    fireEvent.click(next)
    await waitFor(() => expect(screen.getByRole('button', { name: 'Suivante' })).toBeDisabled())
    expect(mockEmitAck.mock.calls.filter(([event]) => event === 'host:qnaNext')).toHaveLength(1)
  })

  it('« Clore le vote » est inerte tant que la commande est en cours', async () => {
    mockEmitAck.mockImplementation(() => new Promise(() => {}))
    show(view({ step: 'vote', voters: 3 }))
    const close = screen.getByRole('button', { name: 'Clore le vote' })
    fireEvent.click(close)
    fireEvent.click(close)
    expect(mockEmitAck.mock.calls.filter(([event]) => event === 'host:qnaCloseVote')).toHaveLength(1)
  })
})
