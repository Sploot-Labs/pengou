// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MotionProvider } from '../motion/index.js'
import { savePlayerSession, clearPlayerSession } from '../realtime/playerSession'
import { PlayerLive } from './PlayerLive'

/** Même stratégie de mock de socket que `PlayerLive.wordcloud.test.tsx`. */

type Handler = (payload: unknown) => void
const handlers = new Map<string, Handler[]>()

type Ack = { accepted: boolean; reason?: string; mine?: string[] }
let acks: Ack[] = []

const mockEmitAck = vi.fn(async (event: string): Promise<unknown> => {
  if (event === 'player:reconnect') return { playerId: 'p1', phase: 'lobby', score: 0 }
  if (event === 'player:qnaSubmit' || event === 'player:qnaVote') {
    return acks.shift() ?? { accepted: false, reason: 'refusé' }
  }
  return {}
})

function emitServerEvent(event: string, payload: unknown) {
  act(() => {
    for (const handler of handlers.get(event) ?? []) handler(payload)
  })
}

vi.mock('../realtime/useGameSocket', () => ({
  useGameSocket: () => ({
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

function renderPlayerLive() {
  return render(
    <MotionProvider>
      <MemoryRouter initialEntries={['/play']}>
        <Routes>
          <Route path="/play" element={<PlayerLive />} />
          <Route path="/join" element={<p>Rejoindre</p>} />
        </Routes>
      </MemoryRouter>
    </MotionProvider>,
  )
}

function show(anonymous: boolean) {
  emitServerEvent('question:show', {
    id: 'q1',
    type: 'qna',
    prompt: 'Vos idées pour le comex',
    timeLimit: 60,
    payload: { anonymous },
  })
}

function step(name: string, items: { id: string; text: string }[] = []) {
  emitServerEvent('qna:step', { questionId: 'q1', step: name, items, maxVotes: 3 })
}

function timer() {
  emitServerEvent('timer', { timeLimit: 60, startedAt: Date.now() })
}

describe('PlayerLive propositions de la salle', () => {
  beforeEach(() => {
    handlers.clear()
    mockEmitAck.mockClear()
    acks = []
    savePlayerSession({ pin: '1234', playerId: 'p1', joinToken: 'tok1', nickname: 'Ana' })
  })
  afterEach(() => {
    cleanup()
    clearPlayerSession()
  })

  async function start(anonymous = true) {
    renderPlayerLive()
    await waitFor(() => expect(mockEmitAck).toHaveBeenCalledWith('player:reconnect', expect.anything()))
    show(anonymous)
  }

  it("annonce l'anonymat dès l'ouverture", async () => {
    await start(true)
    expect(await screen.findByText('Ta proposition est anonyme')).toBeInTheDocument()
    expect(screen.queryByText(/pseudo sera affiché/)).toBeNull()
  })

  it("annonce l'affichage du pseudo", async () => {
    await start(false)
    expect(await screen.findByText('Ton pseudo sera affiché avec ta proposition')).toBeInTheDocument()
    expect(screen.queryByText('Ta proposition est anonyme')).toBeNull()
  })

  it('envoie, vide le champ et montre « Tes propositions envoyées »', async () => {
    await start()
    const field = await screen.findByLabelText('Ta proposition')
    expect(field).toHaveAttribute('maxlength', '200')
    fireEvent.change(field, { target: { value: 'Salaires ?' } })
    acks.push({ accepted: true, mine: ['Salaires ?'] })
    fireEvent.click(screen.getByRole('button', { name: 'Envoyer' }))
    await screen.findByText('Tes propositions envoyées')
    expect(mockEmitAck).toHaveBeenCalledWith('player:qnaSubmit', { text: 'Salaires ?' })
    expect(screen.getByText('Salaires ?')).toBeInTheDocument()
    expect(field).toHaveValue('')
  })

  it('affiche la raison d\'un refus dans un role="alert" et garde le texte', async () => {
    await start()
    const field = await screen.findByLabelText('Ta proposition')
    fireEvent.change(field, { target: { value: 'Doublon' } })
    acks.push({ accepted: false, reason: 'proposition déjà envoyée' })
    fireEvent.click(screen.getByRole('button', { name: 'Envoyer' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('proposition déjà envoyée')
    expect(field).toHaveValue('Doublon')
  })

  it("un second clic pendant l'attente de l'ack n'envoie pas deux fois", async () => {
    await start()
    const field = await screen.findByLabelText('Ta proposition')
    fireEvent.change(field, { target: { value: 'Une' } })
    let release: (ack: Ack) => void = () => {}
    mockEmitAck.mockImplementationOnce(
      () =>
        new Promise<unknown>((resolve) => {
          release = resolve
        }),
    )
    const button = screen.getByRole('button', { name: 'Envoyer' })
    fireEvent.click(button)
    fireEvent.click(button)
    expect(mockEmitAck.mock.calls.filter(([event]) => event === 'player:qnaSubmit')).toHaveLength(1)
    await act(async () => release({ accepted: true, mine: ['Une'] }))
    await screen.findByText('Tes propositions envoyées')
  })

  it('au plafond, le champ et le bouton ne sont plus proposés', async () => {
    await start()
    emitServerEvent('qna:me', { questionId: 'q1', mine: ['a', 'b', 'c'], voted: false })
    expect(await screen.findByText('Tu as envoyé tes 3 propositions.')).toBeInTheDocument()
    expect(screen.queryByLabelText('Ta proposition')).toBeNull()
    expect(screen.queryByRole('button', { name: 'Envoyer' })).toBeNull()
    // Arrivée au plafond sans envoi (reconnexion) : le focus n'est pas déplacé.
    expect(document.activeElement).not.toBe(screen.getByText('Tu as envoyé tes 3 propositions.'))
  })

  it('au plafond après un envoi, le focus va sur le message', async () => {
    await start()
    emitServerEvent('qna:me', { questionId: 'q1', mine: ['a', 'b'], voted: false })
    const field = await screen.findByLabelText('Ta proposition')
    fireEvent.change(field, { target: { value: 'c' } })
    acks.push({ accepted: true, mine: ['a', 'b', 'c'] })
    fireEvent.click(screen.getByRole('button', { name: 'Envoyer' }))
    const message = await screen.findByText('Tu as envoyé tes 3 propositions.')
    await waitFor(() => expect(document.activeElement).toBe(message))
  })

  it('un texte contenant du HTML reste du texte', async () => {
    await start()
    step('vote', [{ id: 'i1', text: '<b>Salaires</b> ?' }])
    expect(await screen.findByText('<b>Salaires</b> ?')).toBeInTheDocument()
    expect(document.querySelector('main b')).toBeNull()
  })

  it("bloque le quatrième choix et valide jusqu'à 3 choix", async () => {
    await start()
    step(
      'vote',
      ['a', 'b', 'c', 'd'].map((id) => ({ id, text: `Texte ${id}` })),
    )
    await screen.findByText("Choisis jusqu'à 3 propositions")
    const boxes = screen.getAllByRole('checkbox')
    for (const box of boxes.slice(0, 3)) fireEvent.click(box)
    expect(boxes[3]).toBeDisabled()
    fireEvent.click(boxes[3])
    expect(boxes[3]).not.toBeChecked()
    acks.push({ accepted: true })
    fireEvent.click(screen.getByRole('button', { name: 'Valider' }))
    await screen.findByText('Vote enregistré')
    expect(mockEmitAck).toHaveBeenCalledWith('player:qnaVote', { itemIds: ['a', 'b', 'c'] })
  })

  it('un refus de vote est annoncé et garde la sélection', async () => {
    await start()
    step('vote', [{ id: 'a', text: 'A' }])
    fireEvent.click(await screen.findByRole('checkbox'))
    acks.push({ accepted: false, reason: 'vote clos' })
    fireEvent.click(screen.getByRole('button', { name: 'Valider' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('vote clos')
    expect(screen.getByRole('checkbox')).toBeChecked()
  })

  it('après validation : « Vote enregistré », et rien à revoter à la reconnexion (voted: true)', async () => {
    await start()
    step('vote', [{ id: 'a', text: 'A' }])
    emitServerEvent('qna:me', { questionId: 'q1', mine: [], voted: true })
    expect(await screen.findByText('Vote enregistré')).toBeInTheDocument()
    expect(screen.queryByRole('checkbox')).toBeNull()
    expect(screen.queryByRole('button', { name: 'Valider' })).toBeNull()
  })

  it('prepare : « Merci ! » et « Le vote va commencer, garde ton téléphone en main. »', async () => {
    await start()
    step('prepare')
    expect(await screen.findByText('Merci !')).toBeInTheDocument()
    expect(screen.getByText('Le vote va commencer, garde ton téléphone en main.')).toBeInTheDocument()
    expect(screen.queryByLabelText('Ta proposition')).toBeNull()
  })

  it("ranking : « Regarde l'écran pour la suite. », sans liste ni vote", async () => {
    await start()
    step('ranking')
    expect(await screen.findByText("Regarde l'écran pour la suite.")).toBeInTheDocument()
    expect(screen.queryByRole('checkbox')).toBeNull()
    expect(screen.queryByRole('button', { name: 'Valider' })).toBeNull()
  })

  it("le compte à rebours n'est rendu qu'en collect et en vote", async () => {
    await start()
    timer()
    const hasCountdown = () => document.querySelector('.player-qbar') !== null
    await waitFor(() => expect(hasCountdown()).toBe(true))
    step('prepare')
    expect(hasCountdown()).toBe(false)
    step('vote', [{ id: 'a', text: 'A' }])
    expect(hasCountdown()).toBe(false)
    timer()
    await waitFor(() => expect(hasCountdown()).toBe(true))
    step('ranking')
    expect(hasCountdown()).toBe(false)
  })

  it('le téléphone ne dit jamais « question » dans ses étapes', async () => {
    await start()
    const main = document.querySelector('main') as HTMLElement
    for (const name of ['collect', 'prepare', 'vote', 'ranking']) {
      step(name, [{ id: 'a', text: 'A' }])
      expect(main.textContent ?? '').not.toMatch(/question/i)
    }
  })
})
