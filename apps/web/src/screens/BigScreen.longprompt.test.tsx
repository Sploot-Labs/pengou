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

function mcq(id: string, prompt: string) {
  return {
    id,
    type: 'mcq',
    prompt,
    timeLimit: 20,
    payload: { options: [{ label: 'Lima' }, { label: 'Quito' }, { label: 'Bogota' }, { label: 'Santiago' }] },
  }
}

const LONG_PROMPT =
  "Parmi les villes suivantes, laquelle est la capitale d'un pays d'Amérique du Sud traversé par l'équateur, " +
  'dont la monnaie est le dollar américain depuis l’an 2000, et qui accueille l’un des centres historiques ' +
  'les mieux conservés du continent, inscrit au patrimoine mondial dès 1978 ?'

describe('BigScreen, énoncé long', () => {
  beforeEach(() => {
    handlers.clear()
    mockEmitAck.mockClear()
  })
  afterEach(() => cleanup())

  async function joined() {
    renderBigScreen()
    await waitFor(() => expect(mockEmitAck).toHaveBeenCalledWith('screen:join', { displayToken: 'tok-abc' }))
  }

  it('garde la grande taille pour une question courte', async () => {
    await joined()
    emitServerEvent('question:show', mcq('q1', 'Capitale du Pérou ?'))
    const heading = await screen.findByRole('heading', { name: 'Capitale du Pérou ?' })
    expect(heading.classList.contains('big-live__prompt--m')).toBe(true)
  })

  it('réduit la taille d’une question longue, sans rien retirer des réponses', async () => {
    await joined()
    expect(LONG_PROMPT.length).toBeGreaterThan(250)
    emitServerEvent('question:show', mcq('q2', LONG_PROMPT))
    const heading = await screen.findByRole('heading', { name: LONG_PROMPT })
    expect(heading.classList.contains('big-live__prompt--xxl')).toBe(true)
    for (const label of ['Lima', 'Quito', 'Bogota', 'Santiago']) {
      expect(screen.getByText(label)).toBeTruthy()
    }
    // Le facteur de réduction est posé sur le conteneur de la question.
    expect(heading.closest('.big-live')?.getAttribute('style') ?? '').toContain('--prompt-fit')
  })
})
