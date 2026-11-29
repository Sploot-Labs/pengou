import { describe, it, expect, afterAll, afterEach, beforeAll, vi } from 'vitest'
import type { FastifyInstance } from 'fastify'
import { io as ioClient, type Socket as ClientSocket } from 'socket.io-client'
import { DrizzleQueryError, eq } from 'drizzle-orm'
import {
  startTestDb,
  runMigrations,
  schema,
  loadEngineState,
  listQnaResults,
  saveEngineState,
  type Db,
} from '@splootlabs/db'
import { createAuth } from '@splootlabs/auth'
import { loadConfig } from '@splootlabs/shared'
import {
  createEngine,
  generatePin,
  type GameSession,
  type QnaHostView,
  type QnaPlayerMe,
  type QnaScreenView,
  type QnaStepView,
  type QnaSubmitResult,
  type QnaVoteResult,
} from '@splootlabs/game'
import { buildServer } from './app.js'
import { registerAuth } from './auth-plugin.js'
import { registerEditor } from './editor.js'
import { attachRealtime } from './realtime.js'
import { registerGameGateway } from './game-gateway.js'
import { PersistentSessionStore } from './persistent-store.js'

// e2e des questions de la salle : séparation des trois publics (animateur, grand écran, téléphones),
// cadence, anonymat, minuteurs d'étape et reprise après redémarrage. Toujours sur le store persistant :
// sans lui, `engine_state` resterait vide et les assertions d'anonymat seraient vraies sans rien prouver.

let ctx: Awaited<ReturnType<typeof startTestDb>>
const cleanups: Array<() => Promise<void>> = []
let emailSeq = 0

beforeAll(async () => {
  ctx = await startTestDb()
  await runMigrations(ctx.db)
}, 120_000)

afterEach(async () => {
  for (const cleanup of cleanups.splice(0)) await cleanup()
})

afterAll(async () => {
  await ctx?.stop()
})

type Entry = { event: string; payload: unknown; at: number }

type Recorder = {
  socket: ClientSocket
  entries: Entry[]
  of: <T>(event: string) => T[]
  dump: () => string
  waitFor: <T>(event: string, predicate?: (payload: T) => boolean, timeoutMs?: number) => Promise<T>
}

type Player = Recorder & { nickname: string; playerId: string; joinToken: string }

type QuestionSpec = { type: string; prompt: string; timeLimit: number; readingTime: number; payload: unknown }

type GameOptions = {
  moderation?: 'direct' | 'validated'
  anonymous?: boolean
  nicknames?: string[]
  timeLimit?: number
  voteTimeLimit?: number
  /** Écrit directement en base : sous le plancher de 10 s imposé par l'API, pour raccourcir les tests. */
  forceVoteSeconds?: number
  readingTime?: number
  /** Questions jouées avant l'étape : celle-ci n'est alors plus la première du quiz. */
  leadingQuestions?: QuestionSpec[]
  extraQuestions?: QuestionSpec[]
  appDb?: Db
  store?: PersistentSessionStore
  start?: boolean
}

type Game = {
  app: FastifyInstance
  url: string
  store: PersistentSessionStore
  cookie: string
  questionIds: string[]
  sessionId: string
  pin: string
  host: Recorder
  screen: Recorder
  players: Player[]
  disconnectAll: () => void
}

type Ok = { ok?: boolean; error?: string }

type DbTransaction = (fn: (tx: unknown) => Promise<unknown>) => Promise<unknown>

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

async function buildApp(store: PersistentSessionStore, appDb: Db = ctx.appDb) {
  const config = loadConfig({ NODE_ENV: 'test', TENANCY_MODE: 'single' })
  const auth = createAuth(ctx.db, {
    secret: 'test-secret-at-least-32-chars-long!!',
    baseURL: 'http://localhost:3000',
    tenancyMode: config.tenancyMode,
  })
  const app = await buildServer(config, { dbStatus: () => 'up' })
  await registerAuth(app, auth)
  registerEditor(app, { systemDb: ctx.db, appDb: ctx.appDb, auth, config })
  const io = attachRealtime(app, config)
  const engine = createEngine({
    store,
    now: () => Date.now(),
    genPin: generatePin,
    genId: () => crypto.randomUUID(),
  })
  await registerGameGateway(io, { engine, systemDb: ctx.db, appDb, auth, config, store })
  await app.listen({ port: 0, host: '127.0.0.1' })
  const address = app.server.address()
  if (!address || typeof address === 'string') throw new Error("pas d'adresse")
  return { app, url: `http://127.0.0.1:${address.port}` }
}

async function signUp(app: FastifyInstance): Promise<string> {
  emailSeq += 1
  const res = await app.inject({
    method: 'POST',
    url: '/api/auth/sign-up/email',
    payload: { email: `qna-${emailSeq}-${Date.now()}@example.com`, password: 'motdepasse-123456', name: 'Animateur' },
    headers: { 'content-type': 'application/json' },
  })
  expect(res.statusCode).toBe(200)
  const raw = res.headers['set-cookie']
  return Array.isArray(raw) ? raw.map((c) => c.split(';')[0]).join('; ') : String(raw).split(';')[0]
}

async function connect(
  url: string,
  extraHeaders?: Record<string, string>,
  auth?: Record<string, string>,
): Promise<Recorder> {
  const socket = ioClient(url, { reconnection: false, extraHeaders, auth })
  const entries: Entry[] = []
  socket.onAny((event: string, payload: unknown) => {
    entries.push({ event, payload, at: Date.now() })
  })
  await new Promise<void>((resolve, reject) => {
    const timeout = setTimeout(() => reject(new Error('Connection timeout')), 5000)
    socket.once('connect', () => {
      clearTimeout(timeout)
      resolve()
    })
    socket.once('connect_error', (err) => {
      clearTimeout(timeout)
      reject(err)
    })
  })
  return {
    socket,
    entries,
    of: <T>(event: string) => entries.filter((e) => e.event === event).map((e) => e.payload as T),
    dump: () => JSON.stringify(entries),
    waitFor: <T>(event: string, predicate: (payload: T) => boolean = () => true, timeoutMs = 5000) =>
      new Promise<T>((resolve, reject) => {
        const deadline = Date.now() + timeoutMs
        const tick = () => {
          const found = entries.find((e) => e.event === event && predicate(e.payload as T))
          if (found) {
            resolve(found.payload as T)
            return
          }
          if (Date.now() > deadline) {
            reject(new Error(`${event} attendu non reçu`))
            return
          }
          setTimeout(tick, 10)
        }
        tick()
      }),
  }
}

function ack<T = Ok>(client: Recorder, event: string, payload: unknown = {}): Promise<T> {
  return new Promise((resolve) => {
    client.socket.emit(event, payload, (response: T) => resolve(response))
  })
}

async function hostOk(game: Game, event: string, payload: unknown = {}): Promise<void> {
  expect(await ack(game.host, event, payload)).toEqual({ ok: true })
}

function submit(player: Recorder, text: string): Promise<QnaSubmitResult> {
  return ack<QnaSubmitResult>(player, 'player:qnaSubmit', { text })
}

function vote(player: Recorder, itemIds: string[]): Promise<QnaVoteResult> {
  return ack<QnaVoteResult>(player, 'player:qnaVote', { itemIds })
}

async function addPlayer(url: string, pin: string, nickname: string): Promise<Player> {
  const recorder = await connect(url)
  const joined = await ack<{ playerId: string; joinToken: string; error?: string }>(recorder, 'player:join', {
    pin,
    nickname,
  })
  expect(joined.error).toBeUndefined()
  return { ...recorder, nickname, playerId: joined.playerId, joinToken: joined.joinToken }
}

async function openGame(options: GameOptions = {}): Promise<Game> {
  const {
    moderation = 'validated',
    anonymous = true,
    nicknames = ['Alice', 'Bob'],
    timeLimit = 120,
    voteTimeLimit = 120,
    forceVoteSeconds,
    readingTime = 0,
    leadingQuestions = [],
    extraQuestions = [],
    appDb,
    store = new PersistentSessionStore(ctx.db),
    start = true,
  } = options
  const { app, url } = await buildApp(store, appDb)
  const clients: Recorder[] = []
  cleanups.push(async () => {
    for (const c of clients) c.socket.disconnect()
    await app.close()
  })

  const cookie = await signUp(app)
  const quizRes = await app.inject({
    method: 'POST',
    url: '/api/quizzes',
    payload: { title: 'Réunion' },
    headers: { 'content-type': 'application/json', cookie },
  })
  expect(quizRes.statusCode).toBe(201)
  const quiz = quizRes.json() as { id: string }

  const specs: QuestionSpec[] = [
    ...leadingQuestions,
    {
      type: 'qna',
      prompt: 'Vos questions pour le comex',
      timeLimit,
      readingTime,
      payload: { moderation, anonymous, voteTimeLimit },
    },
    ...extraQuestions,
  ]
  const questionIds: string[] = []
  for (const spec of specs) {
    const res = await app.inject({
      method: 'POST',
      url: `/api/quizzes/${quiz.id}/questions`,
      payload: spec,
      headers: { 'content-type': 'application/json', cookie },
    })
    expect(res.statusCode).toBe(201)
    questionIds.push((res.json() as { id: string }).id)
  }
  if (forceVoteSeconds !== undefined) {
    await ctx.db
      .update(schema.question)
      .set({ payload: { moderation, anonymous, voteTimeLimit: forceVoteSeconds } })
      .where(eq(schema.question.id, questionIds[0]))
  }

  const host = await connect(url, { cookie })
  clients.push(host)
  const created = await ack<{ sessionId: string; pin: string; error?: string }>(host, 'host:create', {
    quizId: quiz.id,
  })
  expect(created.error).toBeUndefined()
  const { displayToken } = await ack<{ displayToken: string }>(host, 'host:createScreenToken')
  const screen = await connect(url)
  clients.push(screen)
  expect(await ack(screen, 'screen:join', { displayToken })).toEqual({ ok: true })

  const players: Player[] = []
  for (const nickname of nicknames) {
    const player = await addPlayer(url, created.pin, nickname)
    clients.push(player)
    players.push(player)
  }

  const game: Game = {
    app,
    url,
    store,
    cookie,
    questionIds,
    sessionId: created.sessionId,
    pin: created.pin,
    host,
    screen,
    players,
    disconnectAll: () => {
      for (const c of clients) c.socket.disconnect()
    },
  }
  if (start) {
    const startAck = await ack<{ error?: string }>(host, 'host:start')
    expect(startAck.error).toBeUndefined()
    if (readingTime === 0 && leadingQuestions.length === 0) await players[0].waitFor('qna:step')
  }
  return game
}

/** Arrête l'application, attend les écritures coalescées, puis repart sur un store neuf et la même
 * base. Les minuteurs de l'instance arrêtée (durées longues dans ces tests) n'expirent pas ici. */
async function restart(game: Game, chrono: { timeLimit?: number; voteTimeLimit?: number } = {}): Promise<Game> {
  game.disconnectAll()
  await game.app.close()
  await sleep(60)
  await game.store.flushAll()

  const state = (await loadEngineState(ctx.db, game.sessionId)) as GameSession
  if (chrono.timeLimit !== undefined) state.questions[0].timeLimit = chrono.timeLimit
  if (chrono.voteTimeLimit !== undefined) {
    ;(state.questions[0].payload as { voteTimeLimit: number }).voteTimeLimit = chrono.voteTimeLimit
  }
  await saveEngineState(ctx.db, game.sessionId, state)

  const store = new PersistentSessionStore(ctx.db)
  const { app, url } = await buildApp(store)
  const clients: Recorder[] = []
  cleanups.push(async () => {
    for (const c of clients) c.socket.disconnect()
    await app.close()
  })

  const host = await connect(url, { cookie: game.cookie })
  clients.push(host)
  const reconnected = await ack<{ error?: string; phase?: string }>(host, 'host:reconnect', {
    sessionId: game.sessionId,
  })
  expect(reconnected.error).toBeUndefined()
  // Le jeton d'affichage vit en mémoire : après un redémarrage, l'animateur en émet un nouveau.
  const { displayToken } = await ack<{ displayToken: string }>(host, 'host:createScreenToken')
  const screen = await connect(url)
  clients.push(screen)
  expect(await ack(screen, 'screen:join', { displayToken })).toEqual({ ok: true })

  const players: Player[] = []
  for (const previous of game.players) {
    const recorder = await connect(url)
    clients.push(recorder)
    const back = await ack<{ error?: string }>(recorder, 'player:reconnect', {
      pin: game.pin,
      joinToken: previous.joinToken,
    })
    expect(back.error).toBeUndefined()
    players.push({
      ...recorder,
      nickname: previous.nickname,
      playerId: previous.playerId,
      joinToken: previous.joinToken,
    })
  }

  return {
    ...game,
    app,
    url,
    store,
    host,
    screen,
    players,
    disconnectAll: () => {
      for (const c of clients) c.socket.disconnect()
    },
  }
}

async function closeCollect(game: Game): Promise<void> {
  await hostOk(game, 'host:qnaCloseCollect')
  await game.players[0].waitFor<QnaStepView>('qna:step', (v) => v.step === 'prepare')
}

async function openVote(game: Game): Promise<QnaStepView> {
  await hostOk(game, 'host:qnaOpenVote')
  return game.players[0].waitFor<QnaStepView>('qna:step', (v) => v.step === 'vote')
}

async function closeVote(game: Game): Promise<void> {
  await hostOk(game, 'host:qnaCloseVote')
  await game.players[0].waitFor<QnaStepView>('qna:step', (v) => v.step === 'ranking')
}

function hostItems(game: Game, received: number): Promise<QnaHostView> {
  return game.host.waitFor<QnaHostView>('qna:host', (v) => v.items.length === received)
}

function itemId(view: QnaHostView, text: string): string {
  const id = view.items.find((item) => item.text === text)?.id
  if (!id) throw new Error(`proposition absente : ${text}`)
  return id
}

function lastOf<T>(items: T[]): T {
  return items[items.length - 1]
}

async function countAnswerRecords(sessionId: string): Promise<number> {
  const rows = await ctx.db.select().from(schema.answerRecord).where(eq(schema.answerRecord.sessionId, sessionId))
  return rows.length
}

function expectNoPlayerRanking(game: Game): void {
  for (const client of [game.host, game.screen, ...game.players]) {
    expect(client.of('question:reveal')).toHaveLength(0)
    expect(client.of('scoreboard')).toHaveLength(0)
  }
}

/** Base applicative dont les transactions peuvent être suspendues ou mises en échec à la demande. */
function controllableAppDb() {
  const control: { hold: Promise<void> | null; failWith: Error | null } = { hold: null, failWith: null }
  const db = new Proxy(ctx.appDb, {
    get(target, prop) {
      if (prop === 'transaction') {
        return async (fn: Parameters<DbTransaction>[0]) => {
          if (control.failWith) throw control.failWith
          const hold = control.hold
          control.hold = null
          if (hold) await hold
          return (target.transaction as unknown as DbTransaction)(fn)
        }
      }
      const value = Reflect.get(target, prop, target)
      return typeof value === 'function' ? value.bind(target) : value
    },
  })
  return { db, control }
}

/** Store réel dont les écritures en base peuvent échouer : comme en production, le cache change d'abord. */
function failingStore() {
  const control: { failWith: Error | null } = { failWith: null }
  const db = new Proxy(ctx.db, {
    get(target, prop) {
      if (prop === 'update' && control.failWith) {
        const error = control.failWith
        return () => {
          throw error
        }
      }
      const value = Reflect.get(target, prop, target)
      return typeof value === 'function' ? value.bind(target) : value
    },
  })
  return { store: new PersistentSessionStore(db), control }
}

function spyOnConsole() {
  const spies = (['log', 'info', 'warn', 'error', 'debug'] as const).map((method) =>
    vi.spyOn(console, method).mockImplementation(() => {}),
  )
  return {
    written: () => JSON.stringify(spies.flatMap((spy) => spy.mock.calls)),
    restore: () => {
      for (const spy of spies) spy.mockRestore()
    },
  }
}

function rankingSteps(player: Recorder): QnaStepView[] {
  return player.of<QnaStepView>('qna:step').filter((v) => v.step === 'ranking')
}

/** Partie arrivée au vote ouvert, avec un vote exprimé par le premier joueur. */
async function gameWithVote(options: GameOptions, text: string): Promise<Game> {
  const game = await openGame({ moderation: 'direct', ...options })
  const [alice] = game.players
  await submit(alice, text)
  await hostItems(game, 1)
  await closeCollect(game)
  const step = await openVote(game)
  await vote(alice, [step.items[0].id])
  await game.host.waitFor<QnaHostView>('qna:host', (v) => v.voters === 1)
  return game
}

function queryError(...params: unknown[]): DrizzleQueryError {
  return new DrizzleQueryError('requête', params, new Error('boom'))
}

const QNA_SECOND: QuestionSpec = {
  type: 'qna',
  prompt: 'Et ensuite ?',
  timeLimit: 120,
  readingTime: 0,
  payload: { moderation: 'direct', anonymous: true, voteTimeLimit: 120 },
}

const MCQ_NEXT: QuestionSpec = {
  type: 'mcq',
  prompt: 'Capitale de la France ?',
  timeLimit: 120,
  readingTime: 0,
  payload: {
    options: [
      { label: 'Paris', correct: true },
      { label: 'Lyon', correct: false },
    ],
  },
}

describe('e2e : questions de la salle', () => {
  it('saisie : les téléphones ne reçoivent ni qna:host, ni qna:screen, ni texte', async () => {
    const game = await openGame({ moderation: 'direct' })
    const [alice, bob] = game.players
    const text = 'Quelle est la stratégie salariale ?'

    expect(await submit(alice, text)).toEqual({ accepted: true, mine: [text] })
    await game.host.waitFor<QnaHostView>('qna:host', (v) => v.received === 1)
    await game.screen.waitFor<QnaScreenView>('qna:screen', (v) => v.received === 1)
    await sleep(600)

    for (const phone of [alice, bob]) {
      expect(phone.of('qna:host')).toHaveLength(0)
      expect(phone.of('qna:screen')).toHaveLength(0)
      expect(phone.dump()).not.toContain(text)
      expect(phone.of<QnaStepView>('qna:step')).toEqual([
        { questionId: game.questionIds[0], step: 'collect', items: [], maxVotes: 3 },
      ])
    }
    expect(game.host.dump()).toContain(text)
  })

  it('mode validé : le grand écran, connecté avant ou après une décision, ne reçoit aucun texte', async () => {
    const game = await openGame({ moderation: 'validated' })
    const [alice] = game.players
    const text = 'Un texte qui attend sa validation'

    await submit(alice, text)
    const view = await hostItems(game, 1)
    await game.screen.waitFor<QnaScreenView>('qna:screen', (v) => v.received === 1)
    await hostOk(game, 'host:qnaDecide', { itemId: itemId(view, text), decision: 'kept' })
    await game.host.waitFor<QnaHostView>('qna:host', (v) => v.keptCount === 1)

    const { displayToken } = await ack<{ displayToken: string }>(game.host, 'host:createScreenToken')
    const lateScreen = await connect(game.url)
    cleanups.unshift(async () => {
      lateScreen.socket.disconnect()
    })
    expect(await ack(lateScreen, 'screen:join', { displayToken })).toEqual({ ok: true })
    const replayed = await lateScreen.waitFor<QnaScreenView>('qna:screen')
    expect(replayed).toMatchObject({ step: 'collect', received: 1, items: [] })

    await closeCollect(game)
    await lateScreen.waitFor<QnaScreenView>('qna:screen', (v) => v.step === 'prepare')
    for (const screen of [game.screen, lateScreen]) {
      expect(screen.dump()).not.toContain(text)
      expect(screen.of('qna:host')).toHaveLength(0)
    }

    await openVote(game)
    const opened = await game.screen.waitFor<QnaScreenView>('qna:screen', (v) => v.step === 'vote')
    expect(opened.items.map((i) => i.text)).toEqual([text])
  })

  it('rafale de 50 envois : au plus 3 émissions qna:screen par tranche de 1 s', async () => {
    const nicknames = Array.from({ length: 17 }, (_, i) => `Joueur ${i}`)
    const game = await openGame({ moderation: 'direct', nicknames })
    const before = game.screen.of('qna:screen').length

    await Promise.all(
      game.players.flatMap((player, p) =>
        Array.from({ length: p === 16 ? 2 : 3 }, (_, i) => submit(player, `Proposition ${p} ${i}`)),
      ),
    )
    await game.screen.waitFor<QnaScreenView>('qna:screen', (v) => v.received === 50)
    await game.host.waitFor<QnaHostView>('qna:host', (v) => v.received === 50)
    await sleep(700)

    const times = game.screen.entries
      .filter((e) => e.event === 'qna:screen')
      .slice(before)
      .map((e) => e.at)
    expect(times.length).toBeGreaterThanOrEqual(1)
    for (const start of times) {
      expect(times.filter((t) => t >= start && t < start + 1000).length).toBeLessThanOrEqual(3)
    }

    // Sans nouveau changement, plus aucune émission.
    const settled = game.screen.of('qna:screen').length
    await sleep(600)
    expect(game.screen.of('qna:screen').length).toBe(settled)
  })

  it('ouverture du vote : qna:step part une fois avec la liste, et plus aucune donnée ne suit vers les téléphones', async () => {
    const game = await openGame({ moderation: 'direct' })
    const [alice, bob] = game.players
    await submit(alice, 'Première')
    await submit(bob, 'Seconde')
    await hostItems(game, 2)
    await closeCollect(game)
    const beforeOpen = { alice: alice.entries.length, bob: bob.entries.length }

    const step = await openVote(game)
    expect(step.items.map((i) => i.text).sort()).toEqual(['Première', 'Seconde'])
    expect(step.maxVotes).toBe(3)
    await bob.waitFor('timer', () => bob.of('timer').length === 2)

    await vote(alice, [step.items[0].id])
    await vote(bob, [step.items[0].id, step.items[1].id])
    await game.host.waitFor<QnaHostView>('qna:host', (v) => v.voters === 2)
    await sleep(700)

    for (const [phone, from] of [
      [alice, beforeOpen.alice],
      [bob, beforeOpen.bob],
    ] as const) {
      const after = phone.entries.slice(from)
      expect(after.map((e) => e.event)).toEqual(['qna:step', 'timer'])
      expect(phone.of<QnaStepView>('qna:step').filter((v) => v.step === 'vote')).toHaveLength(1)
    }
  })

  it('joueur arrivant pendant le vote : reçoit la liste à lui seul', async () => {
    const game = await openGame({ moderation: 'direct' })
    const [alice, bob] = game.players
    await submit(alice, 'Une proposition')
    await hostItems(game, 1)
    await closeCollect(game)
    await openVote(game)
    const stepsBefore = { alice: alice.of('qna:step').length, bob: bob.of('qna:step').length }

    const carol = await addPlayer(game.url, game.pin, 'Carol')
    cleanups.unshift(async () => {
      carol.socket.disconnect()
    })
    const list = await carol.waitFor<QnaStepView>('qna:step')
    expect(list.step).toBe('vote')
    expect(list.items.map((i) => i.text)).toEqual(['Une proposition'])
    const me = await carol.waitFor<QnaPlayerMe>('qna:me')
    expect(me).toEqual({ questionId: game.questionIds[0], mine: [], voted: false })
    await sleep(200)

    expect(alice.of('qna:step')).toHaveLength(stepsBefore.alice)
    expect(bob.of('qna:step')).toHaveLength(stepsBefore.bob)
    expect(alice.of('qna:me')).toHaveLength(0)
    expect(bob.of('qna:me')).toHaveLength(0)
  })

  it("reconnexion : retrouve mine, voted, et n'a pas de second vote", async () => {
    const game = await openGame({ moderation: 'direct' })
    const [alice] = game.players
    await submit(alice, 'Mon texte')
    await hostItems(game, 1)

    alice.socket.disconnect()
    const back = await connect(game.url)
    cleanups.unshift(async () => {
      back.socket.disconnect()
    })
    expect(
      (await ack<{ error?: string }>(back, 'player:reconnect', { pin: game.pin, joinToken: alice.joinToken })).error,
    ).toBeUndefined()
    const collectMe = await back.waitFor<QnaPlayerMe>('qna:me')
    expect(collectMe).toEqual({ questionId: game.questionIds[0], mine: ['Mon texte'], voted: false })
    expect(await back.waitFor<QnaStepView>('qna:step')).toMatchObject({ step: 'collect', items: [] })

    await closeCollect({ ...game, players: [{ ...alice, ...back }, game.players[1]] })
    await hostOk(game, 'host:qnaOpenVote')
    const step = await back.waitFor<QnaStepView>('qna:step', (v) => v.step === 'vote')
    expect(await vote(back, [step.items[0].id])).toEqual({ accepted: true })

    back.socket.disconnect()
    const again = await connect(game.url)
    cleanups.unshift(async () => {
      again.socket.disconnect()
    })
    expect(
      (await ack<{ error?: string }>(again, 'player:reconnect', { pin: game.pin, joinToken: alice.joinToken })).error,
    ).toBeUndefined()
    const votedMe = await again.waitFor<QnaPlayerMe>('qna:me')
    expect(votedMe).toEqual({ questionId: game.questionIds[0], mine: ['Mon texte'], voted: true })
    expect(await again.waitFor<QnaStepView>('qna:step')).toMatchObject({ step: 'vote' })

    const secondVote = await vote(again, [step.items[0].id])
    expect(secondVote.accepted).toBe(false)
    await game.host.waitFor<QnaHostView>('qna:host', (v) => v.voters === 1)
    await sleep(600)
    expect(lastOf(game.host.of<QnaHostView>('qna:host')).voters).toBe(1)
  })

  it('anonyme : après la clôture, ni engine_state, ni qna_result, ni answer_record ne relient un joueur', async () => {
    const game = await openGame({ moderation: 'direct', anonymous: true })
    const [alice] = game.players
    const pseudo = alice.nickname
    const { playerId } = alice
    const id = game.sessionId

    await submit(alice, 'Une critique franche')
    await hostItems(game, 1)
    await closeCollect(game)
    const step = await openVote(game)
    await vote(alice, [step.items[0].id])
    await game.host.waitFor<QnaHostView>('qna:host', (v) => v.voters === 1)
    await closeVote(game)
    // Laisse passer toute écriture coalescée d'avant la clôture.
    await sleep(350)
    await game.store.flushAll()

    const state = (await loadEngineState(ctx.db, id)) as GameSession
    expect(state.qna?.authors).toEqual({})
    expect(state.qna?.voters).toEqual({})
    // `players` liste légitimement les inscrits ; le lien interdit est celui des propositions et des votes.
    const dump = JSON.stringify({ qna: state.qna, answers: state.answers, results: await listQnaResults(ctx.db, id) })
    expect(dump).toContain('Une critique franche')
    expect(dump).not.toContain(pseudo)
    expect(dump).not.toContain(playerId)
    expect(await countAnswerRecords(id)).toBe(0)

    const [row] = await listQnaResults(ctx.db, id)
    expect(row).toMatchObject({ anonymous: true, received: 1, voters: 1 })
    expect(row.items).toEqual([{ rank: 1, text: 'Une critique franche', votes: 1, nickname: null }])

    const views = JSON.stringify([game.host.of('qna:host'), game.screen.of('qna:screen')])
    expect(views).not.toContain(pseudo)
    expect(views).not.toContain(playerId)
  })

  it('non anonyme : le pseudo est dans qna:screen et dans qna_result', async () => {
    const game = await openGame({ moderation: 'direct', anonymous: false })
    const [alice] = game.players

    await submit(alice, 'Une question signée')
    const view = await game.screen.waitFor<QnaScreenView>('qna:screen', (v) => v.items.length === 1)
    expect(view.items[0]).toMatchObject({ text: 'Une question signée', nickname: 'Alice' })

    await closeCollect(game)
    const step = await openVote(game)
    await vote(alice, [step.items[0].id])
    await game.host.waitFor<QnaHostView>('qna:host', (v) => v.voters === 1)
    await closeVote(game)

    const [row] = await listQnaResults(ctx.db, game.sessionId)
    expect(row.anonymous).toBe(false)
    expect(row.items).toEqual([{ rank: 1, text: 'Une question signée', votes: 1, nickname: 'Alice' }])
  })

  it('propositions retirées : absentes du vote, du classement et de qna_result', async () => {
    const game = await openGame({ moderation: 'direct' })
    const [alice, bob] = game.players
    await submit(alice, 'À garder')
    await submit(bob, 'À retirer')
    await submit(bob, 'Deuxième à garder')
    const view = await hostItems(game, 3)
    await game.screen.waitFor<QnaScreenView>('qna:screen', (v) => v.items.length === 3)

    const beforeRemoval = game.screen.of('qna:screen').length
    await hostOk(game, 'host:qnaDecide', { itemId: itemId(view, 'À retirer'), decision: 'removed' })
    // La retirée disparaît aussitôt, sans attendre le cadencement.
    await game.screen.waitFor<QnaScreenView>('qna:screen', (v) => v.items.length === 2)
    const afterRemoval = game.screen.of<QnaScreenView>('qna:screen').slice(beforeRemoval)
    expect(afterRemoval.every((v) => !v.items.some((i) => i.text === 'À retirer'))).toBe(true)

    await closeCollect(game)
    const step = await openVote(game)
    expect(step.items.map((i) => i.text).sort()).toEqual(['Deuxième à garder', 'À garder'])
    const screenVote = await game.screen.waitFor<QnaScreenView>('qna:screen', (v) => v.step === 'vote')
    expect(screenVote.items.map((i) => i.text).sort()).toEqual(['Deuxième à garder', 'À garder'])
    expect(JSON.stringify(step)).not.toContain('À retirer')
    expect(JSON.stringify(screenVote)).not.toContain('À retirer')

    const second = step.items.find((i) => i.text === 'Deuxième à garder')!
    await vote(alice, [second.id])
    await game.host.waitFor<QnaHostView>('qna:host', (v) => v.voters === 1)
    await closeVote(game)

    const ranking = await game.screen.waitFor<QnaScreenView>('qna:screen', (v) => v.step === 'ranking')
    expect(ranking.items.map((i) => [i.text, i.votes])).toEqual([
      ['Deuxième à garder', 1],
      ['À garder', 0],
    ])
    const [row] = await listQnaResults(ctx.db, game.sessionId)
    expect(row.items.map((i) => i.text)).toEqual(['Deuxième à garder', 'À garder'])
    expect(JSON.stringify(row)).not.toContain('À retirer')
  })

  it('chrono : la saisie expire en prepare, le vote expire en ranking, sans avance automatique', async () => {
    const game = await openGame({ moderation: 'direct', timeLimit: 3, forceVoteSeconds: 1 })
    const [alice] = game.players
    await ack(game.host, 'host:setAuto', { enabled: true, delaySeconds: 1 })
    await submit(alice, 'Avant la fin du chrono')
    await hostItems(game, 1)

    await alice.waitFor<QnaStepView>('qna:step', (v) => v.step === 'prepare', 8000)
    await sleep(1300)
    expect(lastOf(alice.of<QnaStepView>('qna:step')).step).toBe('prepare')

    await openVote(game)
    await alice.waitFor<QnaStepView>('qna:step', (v) => v.step === 'ranking', 5000)
    await game.host.waitFor<QnaHostView>('qna:host', (v) => v.step === 'ranking')
    const rows = await listQnaResults(ctx.db, game.sessionId)
    expect(rows).toHaveLength(1)

    await sleep(1800)
    for (const client of [game.host, game.screen, alice]) {
      expect(client.of('auto:advance')).toHaveLength(0)
      expect(client.of('podium')).toHaveLength(0)
      expect(client.of('question:show')).toHaveLength(1)
    }
    expectNoPlayerRanking(game)
    expect(lastOf(game.host.of<QnaHostView>('qna:host')).step).toBe('ranking')
  })

  it("chrono : timer part une fois à l'entrée de collect et de vote, juste après qna:step, sans contenu", async () => {
    const game = await openGame({ moderation: 'direct', timeLimit: 90, voteTimeLimit: 45 })
    const [alice] = game.players
    await submit(alice, 'Proposition chronométrée')
    await hostItems(game, 1)
    expect(alice.of('timer')).toHaveLength(1)
    const before = alice.entries.length

    await closeCollect(game)
    await sleep(100)
    expect(alice.of('timer')).toHaveLength(1)

    await openVote(game)
    await alice.waitFor('timer', () => alice.of('timer').length === 2)
    const timers = alice.of<{ timeLimit: number; startedAt: number }>('timer')
    expect(timers[0]).toEqual({ timeLimit: 90, startedAt: expect.any(Number) })
    expect(timers[1]).toEqual({ timeLimit: 45, startedAt: expect.any(Number) })
    expect(timers[1].startedAt).toBeGreaterThan(timers[0].startedAt)

    const events = alice.entries.map((e) => e.event)
    expect(events.indexOf('timer')).toBe(events.indexOf('qna:step') + 1)
    expect(alice.entries.slice(before).map((e) => e.event)).toEqual(['qna:step', 'qna:step', 'timer'])
    expect(JSON.stringify(timers)).not.toContain('Proposition')
  })

  it('temps de lecture : la saisie démarre après la lecture, avec son qna:step et son timer', async () => {
    const game = await openGame({ moderation: 'direct', readingTime: 1, timeLimit: 60 })
    const [alice] = game.players
    await alice.waitFor('question:reading')
    expect(alice.of('qna:step')).toHaveLength(0)

    const step = await alice.waitFor<QnaStepView>('qna:step', () => true, 4000)
    expect(step).toMatchObject({ step: 'collect', items: [] })
    await alice.waitFor('timer')
    expect(alice.of('timer')).toHaveLength(1)
    expect(await submit(alice, 'Après la lecture')).toMatchObject({ accepted: true })
  })

  it("host:reveal refusé pendant l'étape ; une commande d'un non-hôte est refusée", async () => {
    const game = await openGame({ moderation: 'direct' })
    const [alice] = game.players
    await submit(alice, 'Pour le test des droits')
    const view = await hostItems(game, 1)

    const refused = await ack(game.host, 'host:reveal')
    expect(refused.error).toBeTruthy()
    expect(game.host.of('question:reveal')).toHaveLength(0)

    const id = itemId(view, 'Pour le test des droits')
    for (const client of [alice, game.screen]) {
      const decide = await ack(client, 'host:qnaDecide', { itemId: id, decision: 'removed' })
      expect(decide.error).toBeTruthy()
      for (const event of [
        'host:qnaKeepAll',
        'host:qnaKeepFirst',
        'host:qnaCloseCollect',
        'host:qnaOpenVote',
        'host:qnaCloseVote',
        'host:qnaNext',
      ]) {
        expect((await ack(client, event)).error).toBeTruthy()
      }
    }
    await sleep(100)
    const last = lastOf(game.host.of<QnaHostView>('qna:host'))
    expect(last.step).toBe('collect')
    expect(last.items[0].decision).toBe('kept')

    const stranger = await connect(game.url)
    cleanups.unshift(async () => {
      stranger.socket.disconnect()
    })
    const notJoined = await submit(stranger, 'Sans rejoindre')
    expect(notJoined.accepted).toBe(false)
  })

  it('un joueur exclu ne peut plus envoyer ni voter, ses propositions restent', async () => {
    const game = await openGame({ moderation: 'direct' })
    const [alice, bob] = game.players
    await submit(alice, 'Avant exclusion')
    await hostItems(game, 1)

    expect(await ack(game.host, 'host:kick', { playerId: alice.playerId })).toEqual({ ok: true })
    expect((await submit(alice, 'Après exclusion')).accepted).toBe(false)
    expect(lastOf(game.host.of<QnaHostView>('qna:host')).items.map((i) => i.text)).toEqual(['Avant exclusion'])

    // L'exclu ne reçoit plus les étapes : on suit le joueur restant.
    const remaining = { ...game, players: [bob] }
    await closeCollect(remaining)
    const step = await openVote(remaining)
    expect(step.items.map((i) => i.text)).toEqual(['Avant exclusion'])

    expect((await vote(alice, [step.items[0].id])).accepted).toBe(false)
    await sleep(100)
    expect(lastOf(game.host.of<QnaHostView>('qna:host')).voters).toBe(0)
    expect(await vote(bob, [step.items[0].id])).toEqual({ accepted: true })
    await game.host.waitFor<QnaHostView>('qna:host', (v) => v.voters === 1)
  })

  it('refus des envois et des votes dans la langue du joueur', async () => {
    const game = await openGame({ moderation: 'direct' })
    const [alice] = game.players
    const zoe = await connect(game.url, undefined, { lang: 'en' })
    cleanups.unshift(async () => {
      zoe.socket.disconnect()
    })
    const joined = await ack<{ error?: string }>(zoe, 'player:join', { pin: game.pin, nickname: 'Zoe' })
    expect(joined.error).toBeUndefined()

    expect(await submit(zoe, '   ')).toEqual({ accepted: false, reason: 'submission empty or too long' })
    expect((await submit(zoe, 'Une idée')).accepted).toBe(true)
    expect(await submit(zoe, 'une  IDÉE')).toEqual({ accepted: false, reason: 'submission already sent' })
    expect((await submit(zoe, 'Deux')).accepted).toBe(true)
    expect((await submit(zoe, 'Trois')).accepted).toBe(true)
    expect(await submit(zoe, 'Quatre')).toEqual({ accepted: false, reason: 'limit of 3 submissions reached' })
    expect(await vote(zoe, ['x'])).toEqual({ accepted: false, reason: 'voting is not open' })
    // Sans langue annoncée, la socket reste en français.
    expect(await vote(alice, ['x'])).toEqual({ accepted: false, reason: "le vote n'est pas ouvert" })
  })

  it("quiz noté, qna, noté : les scores survivent à l'étape et le podium est un vrai podium", async () => {
    const game = await openGame({
      moderation: 'direct',
      leadingQuestions: [MCQ_NEXT],
      extraQuestions: [{ ...MCQ_NEXT, prompt: 'Capitale de la France, encore ?' }],
    })
    const [alice, bob] = game.players
    type Scoreboard = { ranking: { playerId: string; score: number }[] }
    const scoreOf = (board: Scoreboard, player: Player) =>
      board.ranking.find((p) => p.playerId === player.playerId)?.score

    await alice.waitFor<{ index: number }>('question:show', (v) => v.index === 0)
    expect(await ack(alice, 'player:answer', { answer: { optionIndex: 0 } })).toMatchObject({ accepted: true })
    expect(await ack(bob, 'player:answer', { answer: { optionIndex: 1 } })).toMatchObject({ accepted: true })
    const first = await game.host.waitFor<Scoreboard>('scoreboard')
    const aliceAfterFirst = scoreOf(first, alice) ?? 0
    expect(aliceAfterFirst).toBeGreaterThan(0)
    expect(scoreOf(first, bob)).toBe(0)
    expect((await ack<{ error?: string }>(game.host, 'host:next')).error).toBeUndefined()

    await alice.waitFor<QnaStepView>('qna:step', (v) => v.step === 'collect')
    await submit(alice, 'Une proposition au milieu du quiz')
    await game.host.waitFor<QnaHostView>('qna:host', (v) => v.received === 1)
    await closeCollect(game)
    const step = await openVote(game)
    await vote(bob, [step.items[0].id])
    await game.host.waitFor<QnaHostView>('qna:host', (v) => v.voters === 1)
    await closeVote(game)
    const scoreboardsBefore = game.host.of('scoreboard').length
    await ack(game.host, 'host:next')

    await alice.waitFor<{ index: number }>('question:show', (v) => v.index === 2)
    expect(game.host.of('scoreboard')).toHaveLength(scoreboardsBefore)
    expect(await ack(alice, 'player:answer', { answer: { optionIndex: 1 } })).toMatchObject({ accepted: true })
    expect(await ack(bob, 'player:answer', { answer: { optionIndex: 0 } })).toMatchObject({ accepted: true })
    await game.host.waitFor('scoreboard', () => game.host.of('scoreboard').length === scoreboardsBefore + 1)
    const last = lastOf(game.host.of<Scoreboard>('scoreboard'))
    // Alice s'est trompée à la troisième : son score reste exactement celui d'avant l'étape.
    expect(scoreOf(last, alice)).toBe(aliceAfterFirst)
    expect(scoreOf(last, bob)).toBeGreaterThan(0)
    expect((await ack<{ error?: string }>(game.host, 'host:next')).error).toBeUndefined()

    const podium = await game.screen.waitFor<{
      hasScoredQuestions: boolean
      top: { playerId: string; score: number }[]
    }>('podium')
    expect(podium.hasScoredQuestions).toBe(true)
    expect(podium.top.find((p) => p.playerId === alice.playerId)?.score).toBe(aliceAfterFirst)
    expect(await countAnswerRecords(game.sessionId)).toBe(4)
  })

  it('un animateur révoqué ne reçoit plus qna:host', async () => {
    const game = await openGame({ moderation: 'direct' })
    const [alice] = game.players
    await submit(alice, 'Avant la révocation')
    await hostItems(game, 1)

    const signOut = await game.app.inject({
      method: 'POST',
      url: '/api/auth/sign-out',
      payload: {},
      headers: { 'content-type': 'application/json', cookie: game.cookie },
    })
    expect(signOut.statusCode).toBe(200)
    expect((await ack(game.host, 'host:qnaKeepAll')).error).toBeTruthy()
    const before = game.host.of('qna:host').length

    await submit(alice, 'Après la révocation')
    await game.screen.waitFor<QnaScreenView>('qna:screen', (v) => v.received === 2)
    await sleep(100)
    expect(game.host.of('qna:host')).toHaveLength(before)
    expect(game.host.dump()).not.toContain('Après la révocation')
  })

  it('sans retenue : host:qnaOpenVote enchaîne sur la suite, et sur podium avec hasScoredQuestions false si dernière', async () => {
    const mixed = await openGame({ moderation: 'validated', extraQuestions: [MCQ_NEXT] })
    await submit(mixed.players[0], 'Jamais validée')
    await hostItems(mixed, 1)
    await closeCollect(mixed)
    await hostOk(mixed, 'host:qnaOpenVote')
    const next = await mixed.screen.waitFor<{ type: string; index: number }>('question:show', (v) => v.index === 1)
    expect(next.type).toBe('mcq')
    const purged = (await loadEngineState(ctx.db, mixed.sessionId)) as GameSession
    expect(purged.qna).toBeUndefined()
    expectNoPlayerRanking(mixed)
    expect(mixed.players[0].of<QnaStepView>('qna:step').some((v) => v.step === 'vote')).toBe(false)

    const last = await openGame({ moderation: 'validated' })
    await closeCollect(last)
    await hostOk(last, 'host:qnaOpenVote')
    const podium = await last.screen.waitFor<{ hasScoredQuestions: boolean; top: unknown[] }>('podium')
    expect(podium).toMatchObject({ hasScoredQuestions: false, top: [] })
    expectNoPlayerRanking(last)
    expect(await listQnaResults(ctx.db, last.sessionId)).toHaveLength(0)
  })

  it('ni question:reveal ni scoreboard à travers host:next et host:skip, à chaque étape', async () => {
    const extra = Array.from({ length: 7 }, (_, i) => ({ ...QNA_SECOND, prompt: `Suite ${i}` }))
    const game = await openGame({ moderation: 'direct', extraQuestions: extra })
    const [alice] = game.players

    async function waitQuestion(index: number): Promise<void> {
      await alice.waitFor<{ index: number }>('question:show', (v) => v.index === index)
      await game.host.waitFor<QnaHostView>(
        'qna:host',
        (v) => v.step === 'collect' && v.questionId === game.questionIds[index],
      )
    }

    // Amène la question courante à l'étape voulue. `index` est la question courante.
    async function reach(step: 'collect' | 'prepare' | 'vote' | 'ranking', index: number): Promise<void> {
      if (step === 'collect') return
      await submit(alice, `Proposition ${index}`)
      await game.host.waitFor<QnaHostView>(
        'qna:host',
        (v) => v.questionId === game.questionIds[index] && v.received === 1,
      )
      await hostOk(game, 'host:qnaCloseCollect')
      await alice.waitFor<QnaStepView>(
        'qna:step',
        (v) => v.questionId === game.questionIds[index] && v.step === 'prepare',
      )
      if (step === 'prepare') return
      await hostOk(game, 'host:qnaOpenVote')
      await alice.waitFor<QnaStepView>('qna:step', (v) => v.questionId === game.questionIds[index] && v.step === 'vote')
      if (step === 'vote') return
      await hostOk(game, 'host:qnaCloseVote')
      await alice.waitFor<QnaStepView>(
        'qna:step',
        (v) => v.questionId === game.questionIds[index] && v.step === 'ranking',
      )
    }

    let index = 0
    for (const command of ['host:next', 'host:skip'] as const) {
      for (const step of ['collect', 'prepare', 'vote', 'ranking'] as const) {
        await reach(step, index)
        const answer = await ack<{ error?: string }>(game.host, command)
        expect(answer.error).toBeUndefined()
        index += 1
        if (index < game.questionIds.length) {
          await waitQuestion(index)
        }
      }
    }

    const podium = await alice.waitFor<{ hasScoredQuestions: boolean }>('podium')
    expect(podium.hasScoredQuestions).toBe(false)
    expectNoPlayerRanking(game)
    expect(await countAnswerRecords(game.sessionId)).toBe(0)
  })

  it('classement : host:qnaNext avance le curseur sans rediffuser une fois au bout', async () => {
    const game = await openGame({ moderation: 'direct' })
    const [alice, bob] = game.players
    await submit(alice, 'Un')
    await submit(bob, 'Deux')
    await hostItems(game, 2)
    await closeCollect(game)
    await openVote(game)
    await closeVote(game)
    await game.screen.waitFor<QnaScreenView>('qna:screen', (v) => v.step === 'ranking')

    await hostOk(game, 'host:qnaNext')
    await game.screen.waitFor<QnaScreenView>('qna:screen', (v) => v.cursor === 1)
    const settled = game.screen.of('qna:screen').length
    await hostOk(game, 'host:qnaNext')
    await sleep(100)
    expect(game.screen.of('qna:screen')).toHaveLength(settled)
  })

  it("commande sans argument : l'ack est aussi le premier paramètre", async () => {
    const game = await openGame({ moderation: 'direct' })
    const answer = await new Promise<Ok>((resolve) => {
      game.host.socket.emit('host:qnaKeepAll', (res: Ok) => resolve(res))
    })
    expect(answer).toEqual({ ok: true })
  })

  it("une erreur de requête n'atteint pas l'animateur avec les paramètres de l'état", async () => {
    const { store, control } = failingStore()
    const game = await openGame({ moderation: 'validated', store })
    const [alice] = game.players
    const text = 'Texte qui ne doit pas revenir'
    await submit(alice, text)
    const view = await hostItems(game, 1)

    control.failWith = queryError(text, alice.playerId)
    const answer = await ack(game.host, 'host:qnaDecide', { itemId: itemId(view, text), decision: 'kept' })
    control.failWith = null

    expect(answer.error).toBeTruthy()
    expect(JSON.stringify(answer)).not.toContain(text)
    expect(JSON.stringify(answer)).not.toContain(alice.playerId)
  })

  it("clôture : un échec d'écriture du résultat annonce l'étape, signale l'erreur, et la relance de l'animateur écrit le résultat", async () => {
    const { db, control } = controllableAppDb()
    const text = 'Un texte à ne jamais journaliser'
    const game = await gameWithVote({ appDb: db }, text)
    const [alice] = game.players

    const logs = spyOnConsole()
    try {
      control.failWith = queryError(text, alice.nickname)
      const failed = await ack(game.host, 'host:qnaCloseVote')
      control.failWith = null

      expect(failed.error).toBeTruthy()
      expect(JSON.stringify(failed)).not.toContain(text)
      await alice.waitFor<QnaStepView>('qna:step', (v) => v.step === 'ranking')
      expect(rankingSteps(alice)).toHaveLength(1)
      await game.screen.waitFor<QnaScreenView>('qna:screen', (v) => v.step === 'ranking')
      expect(await listQnaResults(ctx.db, game.sessionId)).toHaveLength(0)
      expect(logs.written()).not.toContain(text)
      expect(logs.written()).not.toContain(alice.nickname)
      expect(logs.written()).not.toContain(alice.playerId)
    } finally {
      logs.restore()
    }

    await hostOk(game, 'host:qnaCloseVote')
    const [row] = await listQnaResults(ctx.db, game.sessionId)
    expect(row.items).toEqual([{ rank: 1, text, votes: 1, nickname: null }])
    await sleep(100)
    expect(rankingSteps(alice)).toHaveLength(1)
  })

  it.each(['host:next', 'host:skip'])(
    "classement : le résultat non écrit à la clôture l'est en quittant l'étape par %s",
    async (command) => {
      const { db, control } = controllableAppDb()
      const game = await gameWithVote({ appDb: db }, 'Résultat à rattraper')

      control.failWith = queryError('Résultat à rattraper')
      expect((await ack(game.host, 'host:qnaCloseVote')).error).toBeTruthy()
      control.failWith = null
      expect(await listQnaResults(ctx.db, game.sessionId)).toHaveLength(0)

      expect((await ack<{ error?: string }>(game.host, command)).error).toBeUndefined()
      await game.screen.waitFor('podium')
      const [row] = await listQnaResults(ctx.db, game.sessionId)
      expect(row.items).toEqual([{ rank: 1, text: 'Résultat à rattraper', votes: 1, nickname: null }])
      expectNoPlayerRanking(game)
    },
  )

  it("classement : si l'écriture échoue encore à la sortie, l'animateur avance et seul l'identifiant de session est journalisé", async () => {
    const { db, control } = controllableAppDb()
    const text = 'Encore un texte à taire'
    const game = await gameWithVote({ appDb: db, extraQuestions: [MCQ_NEXT] }, text)
    const [alice] = game.players

    const logs = spyOnConsole()
    try {
      control.failWith = queryError(text, alice.nickname)
      expect((await ack(game.host, 'host:qnaCloseVote')).error).toBeTruthy()
      const answer = await ack<{ phase?: string; error?: string }>(game.host, 'host:next')
      control.failWith = null

      expect(answer).toEqual({ phase: 'question' })
      await game.screen.waitFor<{ index: number }>('question:show', (v) => v.index === 1)
      expect(logs.written()).toContain(game.sessionId)
      expect(logs.written()).not.toContain(text)
      expect(logs.written()).not.toContain(alice.nickname)
      expect(logs.written()).not.toContain(alice.playerId)
      expect(await listQnaResults(ctx.db, game.sessionId)).toHaveLength(0)
    } finally {
      logs.restore()
    }
  })

  it("clôture du vote : si la sauvegarde de l'état échoue, la relance annonce depuis le cache et écrit le résultat, une seule fois", async () => {
    const { store, control } = failingStore()
    const text = 'Vote à clore malgré la panne'
    const game = await gameWithVote({ store }, text)
    const [alice, bob] = game.players

    control.failWith = queryError(text)
    const failed = await ack(game.host, 'host:qnaCloseVote')
    expect(failed.error).toBeTruthy()
    expect(JSON.stringify(failed)).not.toContain(text)
    await sleep(100)
    expect(rankingSteps(alice)).toHaveLength(0)

    // La base reste en panne pour le store : la relance repart du cache, sans nouvelle sauvegarde.
    await hostOk(game, 'host:qnaCloseVote')
    control.failWith = null
    await alice.waitFor<QnaStepView>('qna:step', (v) => v.step === 'ranking')
    await bob.waitFor<QnaStepView>('qna:step', (v) => v.step === 'ranking')
    await game.screen.waitFor<QnaScreenView>('qna:screen', (v) => v.step === 'ranking')
    await game.host.waitFor<QnaHostView>('qna:host', (v) => v.step === 'ranking')
    const [row] = await listQnaResults(ctx.db, game.sessionId)
    expect(row.items).toEqual([{ rank: 1, text, votes: 1, nickname: null }])

    // Un clic de plus n'annonce rien de nouveau et ne duplique rien.
    await hostOk(game, 'host:qnaCloseVote')
    await sleep(100)
    expect(rankingSteps(alice)).toHaveLength(1)
    expect(await listQnaResults(ctx.db, game.sessionId)).toHaveLength(1)
  })

  it("clôture de la saisie : si la sauvegarde de l'état échoue, la relance annonce la préparation depuis le cache", async () => {
    const { store, control } = failingStore()
    const game = await openGame({ moderation: 'direct', store })
    const [alice] = game.players
    await submit(alice, 'Saisie à clore malgré la panne')
    await hostItems(game, 1)

    control.failWith = queryError('Saisie à clore malgré la panne')
    expect((await ack(game.host, 'host:qnaCloseCollect')).error).toBeTruthy()
    const prepareSteps = () => alice.of<QnaStepView>('qna:step').filter((v) => v.step === 'prepare')
    await sleep(100)
    expect(prepareSteps()).toHaveLength(0)

    await hostOk(game, 'host:qnaCloseCollect')
    control.failWith = null
    await alice.waitFor<QnaStepView>('qna:step', (v) => v.step === 'prepare')
    await game.screen.waitFor<QnaScreenView>('qna:screen', (v) => v.step === 'prepare')

    await hostOk(game, 'host:qnaCloseCollect')
    await sleep(100)
    expect(prepareSteps()).toHaveLength(1)
    expect(alice.of('timer')).toHaveLength(1)
  })

  it("chrono : une sauvegarde de l'état en échec à l'expiration n'empêche pas d'annoncer l'étape suivante", async () => {
    const collect = failingStore()
    const collectGame = await openGame({ moderation: 'direct', timeLimit: 3, store: collect.store })
    await submit(collectGame.players[0], 'Avant expiration')
    await hostItems(collectGame, 1)
    collect.control.failWith = queryError('Avant expiration')
    await collectGame.players[0].waitFor<QnaStepView>('qna:step', (v) => v.step === 'prepare', 8000)
    await collectGame.screen.waitFor<QnaScreenView>('qna:screen', (v) => v.step === 'prepare')
    collect.control.failWith = null

    const voting = failingStore()
    const voteGame = await gameWithVote({ forceVoteSeconds: 2, store: voting.store }, 'Vote qui expire')
    voting.control.failWith = queryError('Vote qui expire')
    await voteGame.players[1].waitFor<QnaStepView>('qna:step', (v) => v.step === 'ranking', 8000)
    await voteGame.screen.waitFor<QnaScreenView>('qna:screen', (v) => v.step === 'ranking')
    voting.control.failWith = null
    const [row] = await listQnaResults(ctx.db, voteGame.sessionId)
    expect(row.items).toEqual([{ rank: 1, text: 'Vote qui expire', votes: 1, nickname: null }])
  })

  it("clôture : un host:next pendant l'écriture du résultat ne fait pas réapparaître le classement", async () => {
    const { db, control } = controllableAppDb()
    const game = await openGame({ moderation: 'direct', appDb: db, extraQuestions: [MCQ_NEXT] })
    const [alice] = game.players
    await submit(alice, 'Une proposition')
    await hostItems(game, 1)
    await closeCollect(game)
    await openVote(game)

    let release = () => {}
    control.hold = new Promise<void>((resolve) => {
      release = resolve
    })
    const closing = ack(game.host, 'host:qnaCloseVote')
    await sleep(60)
    await ack(game.host, 'host:next')
    await game.screen.waitFor<{ index: number }>('question:show', (v) => v.index === 1)
    release()
    await closing
    await sleep(100)

    expect(alice.of<QnaStepView>('qna:step').some((v) => v.step === 'ranking')).toBe(false)
    expect(await listQnaResults(ctx.db, game.sessionId)).toHaveLength(1)
  })

  it('redémarrage : chaque étape reprend avec ses décisions, ses votes et son chrono ; ranking réécrit qna_result sans doublon', async () => {
    let game = await openGame({ moderation: 'validated' })
    const [alice, bob] = game.players
    await submit(alice, 'Gardée 1')
    await submit(bob, 'Retirée')
    await submit(bob, 'Gardée 2')
    const firstView = await hostItems(game, 3)
    await hostOk(game, 'host:qnaDecide', { itemId: itemId(firstView, 'Gardée 1'), decision: 'kept' })
    await hostOk(game, 'host:qnaDecide', { itemId: itemId(firstView, 'Retirée'), decision: 'removed' })
    await hostOk(game, 'host:qnaDecide', { itemId: itemId(firstView, 'Gardée 2'), decision: 'kept' })

    // Saisie : décisions conservées, envois retrouvés, chrono ré-ancré qui expire en prepare.
    game = await restart(game, { timeLimit: 3 })
    const collect = await game.host.waitFor<QnaHostView>('qna:host', (v) => v.step === 'collect')
    expect(collect.items.map((i) => i.decision)).toEqual(['kept', 'removed', 'kept'])
    expect(await game.players[0].waitFor<QnaPlayerMe>('qna:me')).toMatchObject({ mine: ['Gardée 1'] })
    expect(await game.players[0].waitFor<QnaStepView>('qna:step')).toMatchObject({ step: 'collect', items: [] })
    expect(await game.host.waitFor('timer')).toEqual({ timeLimit: 3, startedAt: expect.any(Number) })
    const collectScreen = await game.screen.waitFor<QnaScreenView>('qna:screen')
    expect(collectScreen).toMatchObject({ step: 'collect', received: 3, items: [] })
    await game.host.waitFor<QnaStepView>('qna:step', (v) => v.step === 'prepare', 8000)

    // Préparation : décisions conservées, sans chrono.
    game = await restart(game)
    const prepare = await game.host.waitFor<QnaHostView>('qna:host', (v) => v.step === 'prepare')
    expect(prepare.items.map((i) => i.decision)).toEqual(['kept', 'removed', 'kept'])
    expect(game.host.of('timer')).toHaveLength(0)
    await hostOk(game, 'host:qnaOpenVote')
    const voteStep = await game.players[0].waitFor<QnaStepView>('qna:step', (v) => v.step === 'vote')
    expect(voteStep.items.map((i) => i.text)).toEqual(['Gardée 1', 'Gardée 2'])
    const kept2 = voteStep.items.find((i) => i.text === 'Gardée 2')!
    expect(await vote(game.players[0], [kept2.id])).toEqual({ accepted: true })
    await game.host.waitFor<QnaHostView>('qna:host', (v) => v.voters === 1)

    // Vote : vote conservé, pas de second vote, liste rejouée, chrono qui expire en ranking.
    game = await restart(game, { voteTimeLimit: 3 })
    const voting = await game.host.waitFor<QnaHostView>('qna:host', (v) => v.step === 'vote')
    expect(voting.voters).toBe(1)
    expect(await game.players[0].waitFor<QnaPlayerMe>('qna:me')).toMatchObject({ voted: true })
    expect(await game.players[1].waitFor<QnaPlayerMe>('qna:me')).toMatchObject({ voted: false })
    const replayed = await game.players[1].waitFor<QnaStepView>('qna:step')
    expect(replayed.items.map((i) => i.text)).toEqual(['Gardée 1', 'Gardée 2'])
    expect((await vote(game.players[0], [kept2.id])).accepted).toBe(false)
    expect(await game.host.waitFor('timer')).toEqual({ timeLimit: 3, startedAt: expect.any(Number) })
    await game.players[1].waitFor<QnaStepView>('qna:step', (v) => v.step === 'ranking', 8000)
    const rankedOnce = await listQnaResults(ctx.db, game.sessionId)
    expect(rankedOnce).toHaveLength(1)
    expect(rankedOnce[0].items.map((i) => [i.text, i.votes])).toEqual([
      ['Gardée 2', 1],
      ['Gardée 1', 0],
    ])

    await hostOk(game, 'host:qnaNext')
    await game.host.waitFor<QnaHostView>('qna:host', (v) => v.cursor === 1)

    // Classement : curseur conservé, aucun doublon, ligne réécrite si elle manquait.
    game = await restart(game)
    const ranking = await game.host.waitFor<QnaHostView>('qna:host', (v) => v.step === 'ranking')
    expect(ranking.cursor).toBe(1)
    expect(ranking.items[0]).toMatchObject({ text: 'Gardée 2', votes: 1 })
    expect(await game.players[0].waitFor<QnaStepView>('qna:step')).toMatchObject({ step: 'ranking', items: [] })
    expect(game.host.of('timer')).toHaveLength(0)
    expect(await listQnaResults(ctx.db, game.sessionId)).toHaveLength(1)

    await ctx.db.delete(schema.qnaResult).where(eq(schema.qnaResult.sessionId, game.sessionId))
    game = await restart(game)
    await game.host.waitFor<QnaHostView>('qna:host', (v) => v.step === 'ranking')
    const rewritten = await listQnaResults(ctx.db, game.sessionId)
    expect(rewritten).toHaveLength(1)
    expect(rewritten[0].items.map((i) => i.text)).toEqual(['Gardée 2', 'Gardée 1'])
    expect(await countAnswerRecords(game.sessionId)).toBe(0)
  }, 60_000)
})
