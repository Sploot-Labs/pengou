// @vitest-environment jsdom
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MotionProvider } from '../motion/index.js'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { pageForCursor } from '../ui/qna/pagination'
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

const qnaQuestion = {
  id: 'q1',
  type: 'qna',
  prompt: 'Que voulez-vous demander ?',
  timeLimit: 60,
  payload: { anonymous: false },
}

type Item = { id: string; text: string; nickname: string | null; votes?: number }

function items(n: number, over: Partial<Item> = {}): Item[] {
  return Array.from({ length: n }, (_, i) => ({ id: `i${i}`, text: `Proposition ${i + 1}`, nickname: null, ...over }))
}

function qnaView(over: Record<string, unknown> = {}) {
  return {
    questionId: 'q1',
    step: 'collect',
    received: 0,
    voters: 0,
    total: 0,
    cursor: 0,
    items: [],
    ...over,
  }
}

describe('BigScreen, questions de la salle', () => {
  beforeEach(() => {
    handlers.clear()
    mockEmitAck.mockClear()
  })
  afterEach(() => {
    cleanup()
    vi.useRealTimers()
  })

  async function start() {
    renderBigScreen()
    await waitFor(() => expect(mockEmitAck).toHaveBeenCalledWith('screen:join', { displayToken: 'tok-abc' }))
    emitServerEvent('question:show', qnaQuestion)
    await screen.findByText(qnaQuestion.prompt)
  }

  it('affiche en saisie directe les textes, le pseudo présent et le compteur', async () => {
    await start()
    emitServerEvent(
      'qna:screen',
      qnaView({
        received: 2,
        items: [
          { id: 'a', text: 'Pourquoi le ciel est bleu ?', nickname: 'Manchot' },
          { id: 'b', text: 'Et la mer ?', nickname: null },
        ],
      }),
    )
    expect(await screen.findByText('Pourquoi le ciel est bleu ?')).toBeTruthy()
    expect(screen.getByText('Et la mer ?')).toBeTruthy()
    expect(screen.getByText('Manchot')).toBeTruthy()
    expect(screen.getByText(/2 propositions reçues/)).toBeTruthy()
  })

  it("affiche seulement le grand nombre sans liste quand aucune proposition n'est visible", async () => {
    await start()
    emitServerEvent('qna:screen', qnaView({ received: 14 }))
    expect(await screen.findByText('14')).toBeTruthy()
    expect(screen.getByText('propositions reçues')).toBeTruthy()
    expect(screen.queryByRole('list')).toBeNull()
  })

  it('met « proposition reçue » au singulier à 0 et à 1, au pluriel à partir de 2', async () => {
    await start()
    emitServerEvent('qna:screen', qnaView({ received: 1 }))
    expect(await screen.findByText('proposition reçue')).toBeTruthy()
    expect(screen.queryByText('propositions reçues')).toBeNull()
    emitServerEvent('qna:screen', qnaView({ received: 0 }))
    expect(await screen.findByText('proposition reçue')).toBeTruthy()
    expect(screen.queryByText('propositions reçues')).toBeNull()
    emitServerEvent('qna:screen', qnaView({ received: 2 }))
    expect(await screen.findByText('propositions reçues')).toBeTruthy()
    expect(screen.queryByText('proposition reçue')).toBeNull()
  })

  it('en saisie directe, garde les dernières arrivées et compte discrètement les autres', async () => {
    await start()
    emitServerEvent('qna:screen', qnaView({ received: 17, items: items(17) }))
    expect(await screen.findByText('et 12 autres')).toBeTruthy()
    const rows = screen.getAllByRole('listitem').map((r) => r.textContent)
    expect(rows).toEqual(['Proposition 13', 'Proposition 14', 'Proposition 15', 'Proposition 16', 'Proposition 17'])
    emitServerEvent('qna:screen', qnaView({ received: 6, items: items(6) }))
    expect(await screen.findByText('et 1 autre')).toBeTruthy()
    emitServerEvent('qna:screen', qnaView({ received: 5, items: items(5) }))
    expect(screen.queryByText(/^et \d+ autres?$/)).toBeNull()
  })

  it('en préparation, annonce la fin de la saisie sans liste', async () => {
    await start()
    emitServerEvent('qna:screen', qnaView({ step: 'prepare', received: 3, items: items(3) }))
    expect(await screen.findByText('La saisie est terminée')).toBeTruthy()
    expect(screen.getByText('Le vote va bientôt commencer')).toBeTruthy()
    expect(screen.queryByRole('list')).toBeNull()
  })

  it('en vote, numérote les propositions, pagine et affiche les votants sans nombre de votes', async () => {
    await start()
    emitServerEvent('qna:screen', qnaView({ step: 'vote', voters: 87, total: 120, items: items(20) }))
    expect(await screen.findByText('Page 1 sur 4')).toBeTruthy()
    expect(screen.getByText('87 votants sur 120')).toBeTruthy()
    const rows = screen.getAllByRole('listitem')
    expect(rows).toHaveLength(5)
    expect(rows[0].textContent).toContain('1')
    expect(rows[0].textContent).toContain('Proposition 1')
    expect(screen.queryByText(/\bvotes?\b/)).toBeNull()
  })

  it('en vote, passe à la page 2 après 8 s', async () => {
    await start()
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] })
    emitServerEvent('qna:screen', qnaView({ step: 'vote', voters: 1, total: 5, items: items(20) }))
    expect(screen.getByText('Page 1 sur 4')).toBeTruthy()
    act(() => {
      vi.advanceTimersByTime(8000)
    })
    expect(screen.getByText('Page 2 sur 4')).toBeTruthy()
    expect(screen.getByText('Proposition 6')).toBeTruthy()
    expect(screen.getAllByRole('listitem')[0].textContent).toContain('6')
  })

  it('en vote, reste valide quand la liste se réduit et ne tourne pas sur une page unique', async () => {
    await start()
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] })
    emitServerEvent('qna:screen', qnaView({ step: 'vote', items: items(20) }))
    act(() => {
      vi.advanceTimersByTime(16000)
    })
    expect(screen.getByText('Page 3 sur 4')).toBeTruthy()
    emitServerEvent('qna:screen', qnaView({ step: 'vote', items: items(10) }))
    expect(screen.queryByText(/Page 3/)).toBeNull()
    expect(screen.getByText(/^Page [12] sur 2$/)).toBeTruthy()
    emitServerEvent('qna:screen', qnaView({ step: 'vote', items: items(3) }))
    expect(screen.queryByText(/Page \d sur/)).toBeNull()
    act(() => {
      vi.advanceTimersByTime(30000)
    })
    expect(screen.getAllByRole('listitem')).toHaveLength(3)
  })

  it("en classement, garde l'ordre reçu, marque la ligne en cours et grise les précédentes", async () => {
    await start()
    emitServerEvent(
      'qna:screen',
      qnaView({
        step: 'ranking',
        cursor: 1,
        items: [
          { id: 'a', text: 'Première', nickname: null, votes: 51 },
          { id: 'b', text: 'Deuxième', nickname: null, votes: 1 },
          { id: 'c', text: 'Troisième', nickname: null, votes: 0 },
        ],
      }),
    )
    const rows = await screen.findAllByRole('listitem')
    expect(rows.map((r) => r.textContent)).toEqual([
      expect.stringContaining('Première'),
      expect.stringContaining('Deuxième'),
      expect.stringContaining('Troisième'),
    ])
    expect(within(rows[0]).getByText('51 votes')).toBeTruthy()
    expect(within(rows[1]).getByText('1 vote')).toBeTruthy()
    expect(rows[0].classList.contains('is-done')).toBe(true)
    expect(rows[1].getAttribute('aria-current')).toBe('true')
    expect(rows[1].classList.contains('is-done')).toBe(false)
    expect(rows[2].getAttribute('aria-current')).toBeNull()
  })

  it('en classement, suit le curseur sans rotation automatique', async () => {
    await start()
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] })
    expect(pageForCursor(9)).toBe(1)
    const ranked = items(20).map((it) => ({ ...it, votes: 1 }))
    emitServerEvent('qna:screen', qnaView({ step: 'ranking', cursor: 9, items: ranked }))
    expect(screen.getByText('Page 2 sur 4')).toBeTruthy()
    act(() => {
      vi.advanceTimersByTime(30000)
    })
    expect(screen.getByText('Page 2 sur 4')).toBeTruthy()
    emitServerEvent('qna:screen', qnaView({ step: 'ranking', cursor: 16, items: ranked }))
    expect(screen.getByText('Page 4 sur 4')).toBeTruthy()
  })

  it('en classement vide, affiche une phrase neutre', async () => {
    await start()
    emitServerEvent('qna:screen', qnaView({ step: 'ranking', items: [] }))
    expect(await screen.findByText('Aucune proposition à classer.')).toBeTruthy()
    expect(screen.queryByText(/Page/)).toBeNull()
  })

  it('rend les textes en texte brut, avec une règle qui coupe les textes sans espace', async () => {
    await start()
    const long = 'a'.repeat(200)
    emitServerEvent(
      'qna:screen',
      qnaView({
        received: 2,
        items: [
          { id: 'a', text: long, nickname: null },
          { id: 'b', text: '<b>gras</b>', nickname: null },
        ],
      }),
    )
    const node = await screen.findByText(long)
    expect(node.classList.contains('big-qna__text')).toBe(true)
    expect(screen.getByText('<b>gras</b>')).toBeTruthy()
    const cssPath = ['apps/web/src/prototype.css', 'src/prototype.css']
      .map((p) => join(process.cwd(), p))
      .find(existsSync)
    const css = cssPath ? readFileSync(cssPath, 'utf8') : ''
    const rule = /\.big-qna__text\s*\{[^}]*\}/.exec(css)?.[0] ?? ''
    expect(rule).toContain('overflow-wrap: anywhere')
  })

  it('affiche le chrono en saisie et en vote seulement, et efface le précédent', async () => {
    await start()
    emitServerEvent('qna:step', { questionId: 'q1', step: 'collect', items: [], maxVotes: 3 })
    emitServerEvent('timer', { timeLimit: 60, startedAt: Date.now() })
    emitServerEvent('qna:screen', qnaView({ received: 1 }))
    expect(await screen.findByText(/Temps restant/)).toBeTruthy()

    emitServerEvent('qna:step', { questionId: 'q1', step: 'prepare', items: [], maxVotes: 3 })
    emitServerEvent('qna:screen', qnaView({ step: 'prepare' }))
    expect(screen.queryByText(/Temps restant/)).toBeNull()

    emitServerEvent('qna:step', { questionId: 'q1', step: 'vote', items: [], maxVotes: 3 })
    expect(screen.queryByText(/Temps restant/)).toBeNull()
    emitServerEvent('timer', { timeLimit: 30, startedAt: Date.now() })
    emitServerEvent('qna:screen', qnaView({ step: 'vote', items: items(2) }))
    expect(await screen.findByText(/Temps restant/)).toBeTruthy()

    emitServerEvent('qna:step', { questionId: 'q1', step: 'ranking', items: [], maxVotes: 3 })
    emitServerEvent('qna:screen', qnaView({ step: 'ranking', items: items(2) }))
    expect(screen.queryByText(/Temps restant/)).toBeNull()
  })

  it("garde l'adresse en saisie et le rappel d'adhésion aux autres étapes", async () => {
    await start()
    emitServerEvent('qna:screen', qnaView({ received: 1 }))
    expect(await screen.findByText(`Rendez-vous sur ${window.location.host}, code 1234`)).toBeTruthy()
    expect(document.querySelector('.big-join-reminder')).toBeNull()
    for (const step of ['prepare', 'vote', 'ranking']) {
      emitServerEvent('qna:screen', qnaView({ step, items: items(2) }))
      expect(document.querySelector('.big-join-reminder')?.textContent).toContain(window.location.host)
      expect(screen.queryByText(/Rendez-vous sur/)).toBeNull()
    }
  })

  it("donne à l'énoncé le palier de taille de sa longueur", async () => {
    renderBigScreen()
    await waitFor(() => expect(mockEmitAck).toHaveBeenCalledWith('screen:join', { displayToken: 'tok-abc' }))
    const prompt = 'Vos questions pour le comité de direction '.repeat(7).trim()
    emitServerEvent('question:show', { ...qnaQuestion, prompt })
    const heading = await screen.findByText(prompt)
    expect(heading.classList.contains('big-live__prompt--xxl')).toBe(true)
  })

  describe('quand la page ne tient pas en hauteur', () => {
    /** Hauteur du contenu à taille normale ; elle suit le facteur posé sur la vue des questions. */
    let contentAtFullSize = 0

    beforeEach(() => {
      Object.defineProperty(window, 'innerHeight', { configurable: true, value: 720 })
      contentAtFullSize = 0
      Object.defineProperty(document.documentElement, 'scrollHeight', {
        configurable: true,
        get: () => {
          const view = document.querySelector<HTMLElement>('.big-qna')
          const fit = view ? Number(view.style.getPropertyValue('--prompt-fit') || 1) : 1
          return Math.round(contentAtFullSize * fit)
        },
      })
    })

    afterEach(() => {
      Reflect.deleteProperty(document.documentElement, 'scrollHeight')
    })

    function fit(): number {
      const view = document.querySelector<HTMLElement>('.big-qna')
      return Number(view?.style.getPropertyValue('--prompt-fit'))
    }

    it('resserre la vue du vote, puis la remesure quand ce qui est affiché change', async () => {
      await start()
      contentAtFullSize = 900
      emitServerEvent('qna:screen', qnaView({ step: 'vote', items: items(8), total: 8 }))
      await screen.findByText('Page 1 sur 2')
      // 720 / 900 = 0,8 : le plus grand pas qui tient.
      expect(fit()).toBe(0.8)

      contentAtFullSize = 700
      emitServerEvent('qna:screen', qnaView({ step: 'ranking', items: items(8, { votes: 1 }), total: 8, cursor: 6 }))
      await screen.findByText('Proposition 7')
      expect(fit()).toBe(1)
    })

    it('garde le facteur à 1 quand tout tient', async () => {
      await start()
      contentAtFullSize = 600
      emitServerEvent('qna:screen', qnaView({ step: 'ranking', items: items(3, { votes: 1 }), total: 3 }))
      await screen.findByText('Proposition 1')
      expect(fit()).toBe(1)
    })
  })

  it("ignore une vue d'une autre question", async () => {
    await start()
    emitServerEvent('qna:screen', qnaView({ questionId: 'autre', received: 99 }))
    expect(screen.queryByText('99')).toBeNull()
  })
})
