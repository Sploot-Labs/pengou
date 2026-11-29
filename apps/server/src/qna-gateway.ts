import type { Server, Socket } from 'socket.io'
import { saveQnaResult, withTenantTx, type Db } from '@splootlabs/db'
import type { Engine, GameSession } from '@splootlabs/game'
import type { QnaPayload } from '@splootlabs/quiz'
import type { SessionMeta, SocketData } from './game-gateway.js'

/** Cadence des questions de la salle : au plus une diffusion `qna:host`/`qna:screen` par session et
 * par fenêtre, et seulement après un changement. */
const QNA_BROADCAST_INTERVAL_MS = 500

const RESULT_NOT_SAVED_MESSAGE = "le résultat n'a pas pu être enregistré, réessayez"

type Ack = (res: unknown) => void

export type QnaGatewayDeps = {
  io: Server
  engine: Engine
  appDb: Db
  requireLiveHost: (socket: Socket) => Promise<{ sessionId: string; meta: SessionMeta }>
  doAdvance: (sessionId: string, meta: SessionMeta) => Promise<GameSession>
  clearQuestionTimeout: (meta: SessionMeta) => void
  emitTimer: (sessionId: string, session: GameSession) => void
  getMeta: (sessionId: string) => SessionMeta | undefined
  /** Acquittement d'échec dans la langue de la socket, avec le code machine du refus s'il en a un. */
  errorAck: (socket: Socket, err: unknown) => { error: string; code?: string }
  /** Texte d'un refus du moteur dans la langue de la socket. */
  localize: (socket: Socket, message: string) => string
  roomName: (sessionId: string) => string
  hostsRoomName: (sessionId: string) => string
  screensRoomName: (sessionId: string) => string
}

export type QnaGateway = {
  registerSocket: (socket: Socket) => void
  /** La question vient d'entrer en phase `question` : annonce la saisie et arme son minuteur. */
  onOpened: (sessionId: string, meta: SessionMeta, session: GameSession) => Promise<void>
  scheduleStepTimeout: (sessionId: string, meta: SessionMeta, session: GameSession) => void
  /** À ce seul socket, selon son rôle : jamais la vue animateur à un grand écran. */
  replayToViewer: (socket: Socket, session: GameSession) => void
  replayToPlayer: (socket: Socket, session: GameSession, playerId: string) => void
  /** Reprise au démarrage : réécrit le résultat d'un classement, au cas où un arrêt l'aurait perdu. */
  rehydrate: (sessionId: string, meta: SessionMeta, session: GameSession) => Promise<void>
  /** Dernière chance d'écrire le résultat : à appeler avant `engine.reveal`, qui efface le classement. */
  saveResultBeforeLeaving: (sessionId: string, meta: SessionMeta, session: GameSession) => Promise<void>
  clearBroadcast: (meta: SessionMeta) => void
}

// Les commandes du moteur rendent une `GameSession` complète (auteurs et textes) : seules les
// projections partent sur le réseau, et aucun journal ne porte de texte ni de lien avec un joueur.
export function createQnaGateway(deps: QnaGatewayDeps): QnaGateway {
  const {
    io,
    engine,
    appDb,
    requireLiveHost,
    doAdvance,
    clearQuestionTimeout,
    emitTimer,
    getMeta,
    errorAck,
    localize,
    roomName,
    hostsRoomName,
    screensRoomName,
  } = deps

  function clearBroadcast(meta: SessionMeta): void {
    if (meta.qnaBroadcastTimeout) {
      clearTimeout(meta.qnaBroadcastTimeout)
      meta.qnaBroadcastTimeout = null
    }
  }

  /** Relit la session au moment de partir, pour que la dernière diffusion d'une rafale soit complète. */
  async function broadcast(sessionId: string, meta: SessionMeta): Promise<void> {
    meta.lastQnaBroadcastAt = Date.now()
    try {
      if (getMeta(sessionId) !== meta) return
      const session = await engine.peekSession(sessionId)
      const host = engine.qnaHostView(session)
      if (host) io.to(hostsRoomName(sessionId)).emit('qna:host', host)
      const screen = engine.qnaScreenView(session)
      if (screen) io.to(screensRoomName(sessionId)).emit('qna:screen', screen)
    } catch {
      // Session évincée entre-temps : plus personne à prévenir.
    }
  }

  function scheduleBroadcast(sessionId: string): void {
    const meta = getMeta(sessionId)
    if (!meta || meta.qnaBroadcastTimeout) return
    const delay = meta.lastQnaBroadcastAt + QNA_BROADCAST_INTERVAL_MS - Date.now()
    if (delay <= 0) {
      void broadcast(sessionId, meta)
      return
    }
    const timer = setTimeout(() => {
      meta.qnaBroadcastTimeout = null
      void broadcast(sessionId, meta)
    }, delay)
    timer.unref()
    meta.qnaBroadcastTimeout = timer
  }

  async function flushBroadcast(sessionId: string, meta: SessionMeta): Promise<void> {
    clearBroadcast(meta)
    await broadcast(sessionId, meta)
  }

  function stepKey(session: Readonly<GameSession>): string | null {
    return session.qna ? `${session.qna.questionId}/${session.qna.step}` : null
  }

  /** Annonce une étape, une seule fois : `qna:step`, puis le chrono, puis le minuteur et les vues. Sans
   * effet si la session a déjà quitté cette étape (animateur passé à la suite pendant une écriture). */
  async function enterStep(sessionId: string, meta: SessionMeta, session: GameSession): Promise<void> {
    const view = engine.qnaStepView(session)
    if (!view || meta.qnaAnnouncedStep === stepKey(session)) return
    const live = await engine.peekSession(sessionId)
    if (live.qna?.questionId !== view.questionId || live.qna.step !== view.step) return
    meta.qnaAnnouncedStep = stepKey(session)
    io.to(roomName(sessionId)).emit('qna:step', view)
    emitTimer(sessionId, session)
    scheduleStepTimeout(sessionId, meta, session)
    await flushBroadcast(sessionId, meta)
  }

  // `store.save` change le cache avant d'écrire en base : après un échec, l'étape a déjà avancé sans
  // avoir été annoncée. Une nouvelle passe saute alors le moteur et termine depuis le cache, ce qui
  // garde les deux clôtures rejouables par l'animateur et par le minuteur.
  async function closeCollect(sessionId: string, meta: SessionMeta): Promise<void> {
    const step = (await engine.peekSession(sessionId)).qna?.step
    if (step !== 'collect' && step !== 'prepare') return
    const session = step === 'collect' ? await engine.qnaCloseCollect(sessionId) : await engine.getSession(sessionId)
    await enterStep(sessionId, meta, session)
  }

  /** L'étape est annoncée même si le résultat n'a pas pu être écrit : la salle ne reste jamais bloquée.
   * L'animateur est prévenu, et le résultat est retenté à sa relance puis à la sortie du classement. */
  async function closeVote(sessionId: string, meta: SessionMeta): Promise<void> {
    const step = (await engine.peekSession(sessionId)).qna?.step
    if (step !== 'vote' && step !== 'ranking') return
    const session = step === 'vote' ? await engine.qnaCloseVote(sessionId) : await engine.getSession(sessionId)
    const saved = await persistResult(meta, session)
    await enterStep(sessionId, meta, session)
    if (!saved) throw new Error(RESULT_NOT_SAVED_MESSAGE)
  }

  /** Lu dans `session.qna`, que `engine.reveal` efface. Idempotent : `saveQnaResult` ignore une ligne
   * déjà présente. L'erreur n'est pas journalisée : celle d'une requête recopie ses paramètres. */
  async function persistResult(meta: SessionMeta, session: GameSession): Promise<boolean> {
    const qna = session.qna
    const question = session.questions[session.currentIndex]
    if (!qna || !question) return false
    const { anonymous } = question.payload as QnaPayload
    const items = qna.items.map((item, index) => ({
      rank: index + 1,
      text: item.text,
      votes: item.votes,
      nickname: item.nickname,
    }))
    try {
      await withTenantTx(appDb, { tenantId: meta.tenantId }, (scope) =>
        saveQnaResult(scope.db, {
          sessionId: meta.dbSessionId,
          tenantId: meta.tenantId,
          questionId: qna.questionId,
          received: qna.received,
          voters: qna.voterCount,
          anonymous,
          items,
        }),
      )
      return true
    } catch {
      return false
    }
  }

  function logResultNotSaved(sessionId: string): void {
    console.error(`questions de la salle : écriture du résultat échouée pour la session ${sessionId}`)
  }

  async function saveResultBeforeLeaving(sessionId: string, meta: SessionMeta, session: GameSession): Promise<void> {
    if (session.qna?.step !== 'ranking') return
    if (!(await persistResult(meta, session))) logResultNotSaved(sessionId)
  }

  /** Personne ne relance un minuteur : après un échec, une seconde passe termine depuis le cache. */
  async function closeOnDeadline(
    close: (sessionId: string, meta: SessionMeta) => Promise<void>,
    sessionId: string,
    meta: SessionMeta,
  ): Promise<void> {
    try {
      await close(sessionId, meta)
    } catch {
      await close(sessionId, meta).catch(() => {
        console.error(`questions de la salle : clôture à l'expiration incomplète pour la session ${sessionId}`)
      })
    }
  }

  /** Occupe le créneau `questionTimeout`, couvert par les nettoyages existants. Une étape sans durée
   * (préparation, classement) ne laisse aucun minuteur, donc aucune expiration ne quitte le classement. */
  function scheduleStepTimeout(sessionId: string, meta: SessionMeta, session: GameSession): void {
    clearQuestionTimeout(meta)
    const seconds = engine.qnaDeadlineSeconds(session)
    if (seconds === null) return
    const close = session.qna?.step === 'collect' ? closeCollect : closeVote
    const timer = setTimeout(() => {
      void closeOnDeadline(close, sessionId, meta)
    }, seconds * 1000)
    timer.unref()
    meta.questionTimeout = timer
  }

  async function openVote(sessionId: string, meta: SessionMeta): Promise<void> {
    const { session, opened } = await engine.qnaOpenVote(sessionId)
    if (opened) {
      await enterStep(sessionId, meta, session)
      return
    }
    // Aucune proposition retenue : on quitte l'étape tout de suite, ce qui efface le lien auteur.
    await doAdvance(sessionId, meta)
  }

  async function next(sessionId: string, meta: SessionMeta): Promise<void> {
    const before = (await engine.peekSession(sessionId)).qna?.cursor
    const session = await engine.qnaNext(sessionId)
    if (session.qna?.cursor !== before) await flushBroadcast(sessionId, meta)
  }

  function requirePlayer(socket: Socket): { sessionId: string; playerId: string } {
    const data = socket.data as SocketData
    if (data.role !== 'player' || !data.sessionId || !data.playerId) {
      throw new Error('joueur non rattaché à une session')
    }
    return { sessionId: data.sessionId, playerId: data.playerId }
  }

  function registerSocket(socket: Socket): void {
    /** Le client peut omettre la charge utile : l'ack est alors le premier argument. */
    function onHost(
      event: string,
      run: (sessionId: string, meta: SessionMeta, payload: unknown) => Promise<void>,
    ): void {
      socket.on(event, async (...args: unknown[]) => {
        const last = args[args.length - 1]
        const reply: Ack = typeof last === 'function' ? (last as Ack) : () => {}
        try {
          const { sessionId, meta } = await requireLiveHost(socket)
          await run(sessionId, meta, args[0])
          reply({ ok: true })
        } catch (e) {
          reply(errorAck(socket, e))
        }
      })
    }

    socket.on('player:qnaSubmit', async (payload: { text?: unknown } | undefined, ack?: Ack) => {
      const reply: Ack = typeof ack === 'function' ? ack : () => {}
      try {
        const { sessionId, playerId } = requirePlayer(socket)
        const result = await engine.qnaSubmit(sessionId, playerId, payload?.text)
        if (result.accepted) scheduleBroadcast(sessionId)
        reply(result.reason === undefined ? result : { ...result, reason: localize(socket, result.reason) })
      } catch (e) {
        reply({ accepted: false, reason: errorAck(socket, e).error })
      }
    })

    socket.on('player:qnaVote', async (payload: { itemIds?: unknown } | undefined, ack?: Ack) => {
      const reply: Ack = typeof ack === 'function' ? ack : () => {}
      try {
        const { sessionId, playerId } = requirePlayer(socket)
        const result = await engine.qnaVote(sessionId, playerId, payload?.itemIds)
        if (result.accepted) scheduleBroadcast(sessionId)
        reply(result.reason === undefined ? result : { ...result, reason: localize(socket, result.reason) })
      } catch (e) {
        reply({ accepted: false, reason: errorAck(socket, e).error })
      }
    })

    onHost('host:qnaDecide', async (sessionId, meta, payload) => {
      const { itemId, decision } = (payload ?? {}) as { itemId?: unknown; decision?: unknown }
      if (typeof itemId !== 'string' || !itemId) throw new Error('proposition requise')
      if (decision !== 'kept' && decision !== 'removed') throw new Error('décision invalide')
      await engine.qnaDecide(sessionId, itemId, decision)
      await flushBroadcast(sessionId, meta)
    })
    onHost('host:qnaKeepAll', async (sessionId, meta) => {
      await engine.qnaKeepAll(sessionId)
      await flushBroadcast(sessionId, meta)
    })
    onHost('host:qnaKeepFirst', async (sessionId, meta) => {
      await engine.qnaKeepFirst(sessionId)
      await flushBroadcast(sessionId, meta)
    })
    onHost('host:qnaCloseCollect', closeCollect)
    onHost('host:qnaOpenVote', openVote)
    onHost('host:qnaCloseVote', closeVote)
    onHost('host:qnaNext', next)
  }

  function replayToViewer(socket: Socket, session: GameSession): void {
    const { role } = socket.data as SocketData
    if (role === 'host') {
      const view = engine.qnaHostView(session)
      if (view) socket.emit('qna:host', view)
    } else if (role === 'screen') {
      const view = engine.qnaScreenView(session)
      if (view) socket.emit('qna:screen', view)
    }
  }

  function replayToPlayer(socket: Socket, session: GameSession, playerId: string): void {
    const step = engine.qnaStepView(session)
    if (step) socket.emit('qna:step', step)
    const me = engine.qnaPlayerMe(session, playerId)
    if (me) socket.emit('qna:me', me)
  }

  async function rehydrate(sessionId: string, meta: SessionMeta, session: GameSession): Promise<void> {
    meta.qnaAnnouncedStep = stepKey(session)
    await saveResultBeforeLeaving(sessionId, meta, session)
  }

  return {
    registerSocket,
    onOpened: enterStep,
    scheduleStepTimeout,
    replayToViewer,
    replayToPlayer,
    rehydrate,
    saveResultBeforeLeaving,
    clearBroadcast,
  }
}
