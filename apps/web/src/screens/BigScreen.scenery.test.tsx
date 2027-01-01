// @vitest-environment jsdom
import { act, cleanup, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MotionProvider } from '../motion/index.js'
import { BigScreen } from './BigScreen.js'

type Handler = (payload: unknown) => void
const handlers = new Map<string, Handler[]>()
const mockEmitAck = vi.fn(async () => ({}))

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

function renderBigScreen() {
  return render(
    <MotionProvider>
      <MemoryRouter initialEntries={['/screen/s1?token=tok-abc&pin=1234']}>
        <Routes>
          <Route path="/screen/:sessionId" element={<BigScreen />} />
        </Routes>
      </MemoryRouter>
    </MotionProvider>,
  )
}

const player = (i: number) => ({ playerId: `p${i}`, id: `p${i}`, nickname: `Joueur ${i}`, connected: true })
const mcq = {
  id: 'q1',
  type: 'mcq',
  prompt: 'Quel est le plus grand manchot ?',
  timeLimit: 20,
  payload: { options: [{ label: 'Empereur' }, { label: 'Royal' }] },
}
const cloud = { id: 'q2', type: 'wordcloud', prompt: 'Un mot sur la banquise ?', timeLimit: 20, payload: {} }

describe('BigScreen, décor', () => {
  beforeEach(() => {
    handlers.clear()
    mockEmitAck.mockClear()
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
  })
  afterEach(() => {
    cleanup()
    vi.restoreAllMocks()
    Reflect.deleteProperty(document.documentElement, 'scrollHeight')
  })

  async function joined() {
    const { container } = renderBigScreen()
    await waitFor(() => expect(container.querySelector('.scenery')).not.toBeNull())
    const scenery = container.querySelector<HTMLElement>('.scenery')
    if (!scenery) throw new Error('décor absent')
    return { container, scenery }
  }

  it('reste le même nœud, hors de la couche de transition, du salon à la révélation', async () => {
    const { container, scenery } = await joined()
    expect(scenery.dataset.ambiance).toBe('lobby')
    expect(scenery.closest('.big-phase-layer')).toBeNull()
    expect(scenery.querySelectorAll('.scenery__penguin')).toHaveLength(3)

    emitServerEvent('question:show', mcq)
    await screen.findByText(mcq.prompt)
    expect(scenery.dataset.ambiance).toBe('question')
    expect(scenery.querySelector('.scenery__ice')).toHaveAttribute('data-level', 'low')
    expect(scenery.querySelector('.scenery__penguin')).toBeNull()

    emitServerEvent('question:reveal', {
      correct: {
        options: [
          { label: 'Empereur', correct: true },
          { label: 'Royal', correct: false },
        ],
      },
      distribution: { 0: 1 },
    })
    expect(scenery.dataset.ambiance).toBe('reveal')
    expect(container.querySelectorAll('.scenery')).toHaveLength(1)
    expect(container.querySelector('.scenery')).toBe(scenery)
  })

  it('un nuage garde le ciel des questions à la révélation', async () => {
    const { scenery } = await joined()
    emitServerEvent('question:show', cloud)
    await screen.findByText(cloud.prompt)
    emitServerEvent('question:reveal', { correct: null, distribution: {} })
    expect(scenery.dataset.ambiance).toBe('question')
  })

  it('un salon qui déborde abaisse la banquise et renvoie les manchots', async () => {
    Object.defineProperty(document.documentElement, 'scrollHeight', { configurable: true, get: () => 5000 })
    const { scenery } = await joined()
    emitServerEvent('lobby:update', { players: Array.from({ length: 60 }, (_, i) => player(i)) })
    expect(scenery.querySelector('.scenery__ice')).toHaveAttribute('data-level', 'low')
    expect(scenery.querySelector('.scenery__penguin')).toBeNull()
  })
})
