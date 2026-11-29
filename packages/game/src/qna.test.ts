import { describe, it, expect, beforeEach } from 'vitest'
import { QNA_MAX_TOTAL, QNA_MAX_VOTE_ITEMS, QNA_MAX_VOTES_PER_PLAYER, type QnaPayload } from '@splootlabs/quiz'
import { createEngine, type Engine } from './engine.js'
import { MemorySessionStore } from './store.js'
import type { EngineQuestion, QnaStep } from './state.js'

function makeClock(start = 0) {
  let t = start
  return {
    now: () => t,
    set: (ms: number) => {
      t = ms
    },
  }
}

// Largeur fixe : un identifiant n'est jamais la sous-chaîne d'un autre (assertions `not.toContain`).
function makeIdGen() {
  let n = 0
  return () => `id-${String(++n).padStart(6, '0')}`
}

function qnaQuestion(payload: Partial<QnaPayload> = {}, overrides: Partial<EngineQuestion> = {}): EngineQuestion {
  return {
    id: 'qna-1',
    type: 'qna',
    prompt: 'Vos questions pour le comex',
    timeLimit: 30,
    readingTime: 0,
    basePoints: 0,
    payload: { moderation: 'validated', anonymous: true, voteTimeLimit: 60, ...payload },
    ...overrides,
  }
}

const mcqQuestion: EngineQuestion = {
  id: 'mcq-1',
  type: 'mcq',
  prompt: '2+2 ?',
  timeLimit: 10,
  readingTime: 0,
  basePoints: 1000,
  payload: {
    options: [
      { label: '3', correct: false },
      { label: '4', correct: true },
    ],
  },
}

describe('étape questions de la salle', () => {
  let clock: ReturnType<typeof makeClock>
  let store: MemorySessionStore
  let e: Engine
  let id: string
  let a: string
  let b: string
  let c: string
  let tokenA: string

  async function setup(questions: EngineQuestion[] = [qnaQuestion()]) {
    const session = await e.createSession({ quizId: 'quiz', tenantId: 'tenant', hostId: 'host', questions })
    id = session.id
    const alice = await e.addPlayer(id, 'Alice')
    const bob = await e.addPlayer(id, 'Bob')
    const carol = await e.addPlayer(id, 'Carol')
    a = alice.player.id
    b = bob.player.id
    c = carol.player.id
    tokenA = alice.player.joinToken
    await e.startQuestion(id)
  }

  /** Porte le nombre de propositions à `count`, en ajoutant les joueurs nécessaires. */
  async function fill(count: number) {
    let playerId = ''
    for (let n = 0; n < count; n++) {
      if (n % 3 === 0) playerId = (await e.addPlayer(id, `Joueur ${n}`)).player.id
      expect((await e.qnaSubmit(id, playerId, `Proposition ${n}`)).accepted).toBe(true)
    }
  }

  const session = () => e.getSession(id)
  const host = async () => e.qnaHostView(await session())!
  const screen = async () => e.qnaScreenView(await session())!
  const itemId = async (text: string) => (await host()).items.find((item) => item.text === text)!.id

  /** Trois propositions gardées puis vote ouvert : renvoie leurs identifiants. */
  async function openVoteOn(texts: string[]) {
    for (const [n, text] of texts.entries()) await e.qnaSubmit(id, [a, b, c][n % 3]!, text)
    await e.qnaKeepAll(id)
    await e.qnaCloseCollect(id)
    expect((await e.qnaOpenVote(id)).opened).toBe(true)
    return Promise.all(texts.map(itemId))
  }

  async function goToStep(step: QnaStep) {
    if (step === 'collect') return
    await e.qnaSubmit(id, a, 'Une proposition')
    await e.qnaKeepAll(id)
    await e.qnaCloseCollect(id)
    if (step === 'prepare') return
    await e.qnaOpenVote(id)
    if (step === 'vote') return
    await e.qnaCloseVote(id)
  }

  beforeEach(() => {
    clock = makeClock(1000)
    store = new MemorySessionStore()
    e = createEngine({ store, now: clock.now, genPin: makeIdGen(), genId: makeIdGen() })
  })

  it("saisie : refuse un doublon du même joueur, accepte le même texte d'un autre", async () => {
    await setup()
    expect((await e.qnaSubmit(id, a, 'Salaires ?')).mine).toEqual(['Salaires ?'])
    expect((await e.qnaSubmit(id, a, 'salaires ?')).accepted).toBe(false)
    expect((await e.qnaSubmit(id, b, 'Salaires ?')).accepted).toBe(true)
    expect((await host()).received).toBe(2)
  })

  it('saisie : refuse un texte vide ou non textuel, avec une raison', async () => {
    await setup()
    for (const raw of ['   ', '́', 42, null, 'x'.repeat(201)]) {
      const result = await e.qnaSubmit(id, a, raw)
      expect(result.accepted).toBe(false)
      expect(result.reason).toBeTruthy()
    }
    expect((await host()).received).toBe(0)
  })

  it('saisie : 3 propositions au plus par joueur et 500 au total', async () => {
    await setup()
    for (const text of ['Un', 'Deux', 'Trois']) expect((await e.qnaSubmit(id, a, text)).accepted).toBe(true)
    const fourth = await e.qnaSubmit(id, a, 'Quatre')
    expect(fourth.accepted).toBe(false)
    expect(fourth.reason).toBeTruthy()

    await fill(QNA_MAX_TOTAL - 3)
    expect((await host()).received).toBe(QNA_MAX_TOTAL)
    const overflow = await e.qnaSubmit(id, b, 'Une de trop')
    expect(overflow.accepted).toBe(false)
    expect(overflow.reason).toBeTruthy()
    expect((await host()).received).toBe(QNA_MAX_TOTAL)
  })

  it('saisie : des envois simultanés ne contournent ni le doublon ni le plafond', async () => {
    await setup()
    const twins = await Promise.all([e.qnaSubmit(id, a, 'Pareil'), e.qnaSubmit(id, a, 'pareil')])
    expect(twins.map((r) => r.accepted)).toEqual([true, false])
    const burst = await Promise.all(['B1', 'B2', 'B3'].map((text) => e.qnaSubmit(id, a, text)))
    expect(burst.map((r) => r.accepted)).toEqual([true, true, false])
    expect(burst[1]!.mine).toEqual(['Pareil', 'B1', 'B2'])
  })

  it('saisie refusée hors de la phase de collecte', async () => {
    await setup()
    await e.qnaCloseCollect(id)
    expect((await e.qnaSubmit(id, a, 'Trop tard')).accepted).toBe(false)
    expect((await host()).received).toBe(0)
  })

  it('un joueur exclu ne peut plus envoyer ni voter, ses propositions restent', async () => {
    await setup()
    await e.qnaSubmit(id, a, 'De Alice')
    await e.qnaSubmit(id, c, 'De Carol')
    await e.kickPlayer(id, a)
    expect((await e.qnaSubmit(id, a, 'Encore')).accepted).toBe(false)
    expect((await host()).items.map((item) => item.text)).toEqual(['De Alice', 'De Carol'])
    expect((await session()).qna!.authors[a]).toBeUndefined()
    expect((await host()).total).toBe(2)

    await e.qnaKeepAll(id)
    await e.qnaCloseCollect(id)
    await e.qnaOpenVote(id)
    const target = await itemId('De Alice')
    await e.kickPlayer(id, c)
    expect((await e.qnaVote(id, c, [target])).accepted).toBe(false)
    expect((await host()).voters).toBe(0)
  })

  it('mode validé : le grand écran ne reçoit aucun texte avant le vote', async () => {
    await setup()
    await e.qnaSubmit(id, a, 'Secret')
    expect(JSON.stringify(await screen())).not.toContain('Secret')
    await e.qnaDecide(id, await itemId('Secret'), 'kept')
    expect((await screen()).items).toEqual([])
    await e.qnaCloseCollect(id)
    expect((await screen()).items).toEqual([])
    expect(JSON.stringify(await screen())).not.toContain('Secret')
    expect((await screen()).received).toBe(1)
    await e.qnaOpenVote(id)
    expect((await screen()).items.map((item) => item.text)).toEqual(['Secret'])
  })

  it('mode direct : apparaît aussitôt, disparaît au retrait', async () => {
    await setup([qnaQuestion({ moderation: 'direct' })])
    await e.qnaSubmit(id, a, 'Visible')
    expect((await screen()).items).toHaveLength(1)
    await e.qnaDecide(id, await itemId('Visible'), 'removed')
    expect((await screen()).items).toHaveLength(0)
  })

  it("mode direct : le grand écran n'affiche pas de liste pendant la préparation", async () => {
    await setup([qnaQuestion({ moderation: 'direct' })])
    await e.qnaSubmit(id, a, 'Visible')
    await e.qnaCloseCollect(id)
    expect((await screen()).items).toEqual([])
  })

  it('pseudo : null si anonyme, présent sinon', async () => {
    await setup([qnaQuestion({ moderation: 'direct', anonymous: true })])
    await e.qnaSubmit(id, a, 'Anonyme')
    expect((await host()).items[0]!.nickname).toBeNull()
    expect((await screen()).items[0]!.nickname).toBeNull()
    expect(JSON.stringify((await session()).qna!.items)).not.toContain('Alice')

    await setup([qnaQuestion({ moderation: 'direct', anonymous: false })])
    await e.qnaSubmit(id, a, 'Signé')
    expect((await host()).items[0]!.nickname).toBe('Alice')
    expect((await screen()).items[0]!.nickname).toBe('Alice')
  })

  it('décision modifiable en collect et prepare, refusée dès le vote', async () => {
    await setup()
    await e.qnaSubmit(id, a, 'Texte')
    const item = await itemId('Texte')
    await e.qnaDecide(id, item, 'removed')
    expect((await host()).items[0]!.decision).toBe('removed')
    await e.qnaCloseCollect(id)
    await e.qnaDecide(id, item, 'kept')
    expect((await host()).items[0]!.decision).toBe('kept')
    await e.qnaOpenVote(id)
    await expect(e.qnaDecide(id, item, 'removed')).rejects.toThrow()
    await expect(e.qnaKeepAll(id)).rejects.toThrow()
    await expect(e.qnaKeepFirst(id)).rejects.toThrow()
    expect((await host()).items[0]!.decision).toBe('kept')
  })

  it('décision refusée pour une proposition inconnue', async () => {
    await setup()
    await expect(e.qnaDecide(id, 'inconnue', 'kept')).rejects.toThrow()
  })

  it("validé : une proposition sans décision n'est pas retenue, Tout garder la retient", async () => {
    await setup()
    await e.qnaSubmit(id, a, 'Un')
    await e.qnaSubmit(id, a, 'Deux')
    await e.qnaSubmit(id, a, 'Retirée')
    expect((await host()).keptCount).toBe(0)
    await e.qnaDecide(id, await itemId('Retirée'), 'removed')
    await e.qnaKeepAll(id)
    expect((await host()).keptCount).toBe(2)
    expect((await host()).items.find((item) => item.text === 'Retirée')!.decision).toBe('removed')
  })

  it('mode direct : une proposition naît retenue', async () => {
    await setup([qnaQuestion({ moderation: 'direct' })])
    await e.qnaSubmit(id, a, 'Un')
    expect((await host()).keptCount).toBe(1)
    expect((await host()).items[0]!.decision).toBe('kept')
  })

  it('ouverture : refuse plus de 40 retenues, qnaKeepFirst garde les 40 premières', async () => {
    await setup()
    await fill(QNA_MAX_VOTE_ITEMS + 1)
    await e.qnaKeepAll(id)
    await e.qnaCloseCollect(id)
    await expect(e.qnaOpenVote(id)).rejects.toThrow()
    expect((await host()).step).toBe('prepare')

    await e.qnaKeepFirst(id)
    expect((await host()).keptCount).toBe(QNA_MAX_VOTE_ITEMS)
    expect((await host()).items.at(-1)!.decision).toBe('removed')
    expect((await e.qnaOpenVote(id)).opened).toBe(true)
    const state = (await session()).qna!
    expect(state.voteItemIds).toHaveLength(QNA_MAX_VOTE_ITEMS)
    expect(state.voteItemIds).not.toContain(state.items.at(-1)!.id)
  })

  it('ouverture sans retenue : opened false et étape inchangée', async () => {
    await setup()
    await e.qnaSubmit(id, a, 'Non décidée')
    await e.qnaCloseCollect(id)
    const { opened, session: after } = await e.qnaOpenVote(id)
    expect(opened).toBe(false)
    expect(after.qna!.step).toBe('prepare')
    expect((await session()).qna!.step).toBe('prepare')
  })

  it("ouverture : refusée hors préparation, un double clic n'est pas pris pour un vote sans retenue", async () => {
    await setup()
    await expect(e.qnaOpenVote(id)).rejects.toThrow()
    await e.qnaSubmit(id, a, 'Un')
    await e.qnaKeepAll(id)
    await e.qnaCloseCollect(id)
    expect((await e.qnaOpenVote(id)).opened).toBe(true)
    await expect(e.qnaOpenVote(id)).rejects.toThrow()
    expect((await session()).qna!.step).toBe('vote')
  })

  it("clôture de la saisie et du vote : sans effet si l'étape a changé", async () => {
    await setup()
    await e.qnaCloseCollect(id)
    const startedAt = (await session()).qna!.stepStartedAt
    clock.set(5000)
    expect((await e.qnaCloseCollect(id)).qna!.stepStartedAt).toBe(startedAt)
    expect((await e.qnaCloseVote(id)).qna!.step).toBe('prepare')
  })

  it('vote : un seul vote par joueur, même après reconnexion', async () => {
    await setup()
    const [i1, i2] = await openVoteOn(['Un', 'Deux'])
    expect((await e.qnaVote(id, a, [i1!])).accepted).toBe(true)
    await e.setPlayerConnected(id, a, false)
    await e.reconnect(id, tokenA)
    expect((await e.qnaVote(id, a, [i2!])).accepted).toBe(false)
    expect((await host()).voters).toBe(1)
  })

  it("vote : des votes simultanés du même joueur ne comptent qu'une fois", async () => {
    await setup()
    const [i1, i2] = await openVoteOn(['Un', 'Deux'])
    const results = await Promise.all([e.qnaVote(id, a, [i1!]), e.qnaVote(id, a, [i2!])])
    expect(results.map((r) => r.accepted)).toEqual([true, false])
    expect((await session()).qna!.voterCount).toBe(1)
  })

  it('vote : refuse une proposition hors de la liste', async () => {
    await setup()
    await e.qnaSubmit(id, a, 'Retenue')
    await e.qnaSubmit(id, a, 'Écartée')
    await e.qnaDecide(id, await itemId('Retenue'), 'kept')
    await e.qnaDecide(id, await itemId('Écartée'), 'removed')
    await e.qnaCloseCollect(id)
    await e.qnaOpenVote(id)

    const refused = await e.qnaVote(id, b, [await itemId('Écartée')])
    expect(refused.accepted).toBe(false)
    expect(refused.reason).toBeTruthy()
    expect((await e.qnaVote(id, b, ['inconnue'])).accepted).toBe(false)
    expect((await e.qnaVote(id, b, [await itemId('Retenue'), 'inconnue'])).accepted).toBe(false)
    const state = (await session()).qna!
    expect(state.voterCount).toBe(0)
    expect(state.items.every((item) => item.votes === 0)).toBe(true)
  })

  it('vote : refuse plus de choix que le plafond et un vote hors du temps de vote', async () => {
    await setup()
    await e.qnaSubmit(id, b, 'Avant')
    expect((await e.qnaVote(id, a, [await itemId('Avant')])).accepted).toBe(false)
    await e.qnaKeepAll(id)
    await e.qnaCloseCollect(id)
    await e.qnaOpenVote(id)
    const tooMany = Array.from({ length: QNA_MAX_VOTES_PER_PLAYER + 1 }, (_, n) => `choix-${n}`)
    expect((await e.qnaVote(id, a, tooMany)).accepted).toBe(false)
    await e.qnaCloseVote(id)
    expect((await e.qnaVote(id, a, [(await session()).qna!.items[0]!.id])).accepted).toBe(false)
  })

  it("clôture : classe par votes puis ordre d'arrivée et purge tout lien", async () => {
    await setup()
    await e.qnaSubmit(id, a, 'A')
    await e.qnaSubmit(id, b, 'B')
    await e.qnaSubmit(id, c, 'C')
    await e.qnaSubmit(id, c, 'D')
    await e.qnaKeepAll(id)
    await e.qnaDecide(id, await itemId('D'), 'removed')
    await e.qnaCloseCollect(id)
    await e.qnaOpenVote(id)
    const [ia, ib, ic] = await Promise.all(['A', 'B', 'C'].map(itemId))
    await e.qnaVote(id, a, [ib!, ia!])
    await e.qnaVote(id, b, [ib!, ic!])

    await e.qnaCloseVote(id)
    const s = await session()
    expect(s.qna!.step).toBe('ranking')
    expect(s.qna!.items.map((i) => i.text)).toEqual(['B', 'A', 'C'])
    expect(s.qna!.items.map((i) => i.votes)).toEqual([2, 1, 1])
    expect(s.qna!.authors).toEqual({})
    expect(s.qna!.voters).toEqual({})
    expect(s.qna!.voterCount).toBe(2)
    for (const playerId of [a, b, c]) expect(JSON.stringify(s.qna)).not.toContain(playerId)
    for (const nickname of ['Alice', 'Bob', 'Carol']) expect(JSON.stringify(s.qna)).not.toContain(nickname)
  })

  it('aucun answer_record potentiel : session.answers reste vide', async () => {
    await setup()
    const [i1] = await openVoteOn(['Un'])
    await e.qnaVote(id, a, [i1!])
    await e.qnaCloseVote(id)
    expect((await session()).answers).toEqual({})
    await e.reveal(id)
    expect((await session()).answers).toEqual({})
  })

  it('submitAnswer refuse le type qna et questionResult ne révèle rien', async () => {
    await setup()
    const refused = await e.submitAnswer(id, a, { text: 'Par la mauvaise porte' })
    expect(refused.accepted).toBe(false)
    expect((await session()).answers).toEqual({})
    expect(e.questionResult(await session())).toEqual({ correct: null, distribution: {} })
  })

  it('qnaNext ne dépasse pas la dernière proposition', async () => {
    await setup()
    await openVoteOn(['Un', 'Deux'])
    await e.qnaNext(id)
    expect((await host()).cursor).toBe(0)
    await e.qnaCloseVote(id)
    await e.qnaNext(id)
    expect((await host()).cursor).toBe(1)
    await e.qnaNext(id)
    expect((await host()).cursor).toBe(1)
  })

  it.each<QnaStep>(['collect', 'prepare', 'vote', 'ranking'])(
    'reveal efface session.qna, y compris pendant la saisie (étape %s)',
    async (step) => {
      await setup()
      await goToStep(step)
      await e.reveal(id)
      const s = await session()
      expect(s.qna).toBeUndefined()
      expect(s.phase).toBe('reveal')
      expect(s.answers).toEqual({})
      expect(Object.values(s.players).map((player) => player.score)).toEqual([0, 0, 0])
      expect(e.qnaHostView(s)).toBeNull()
      expect(e.qnaScreenView(s)).toBeNull()
      expect(e.qnaStepView(s)).toBeNull()
      expect(e.qnaPlayerMe(s, a)).toBeNull()
      expect(e.qnaDeadlineSeconds(s)).toBeNull()
    },
  )

  it("allConnectedAnswered reste faux pendant toute l'étape", async () => {
    await setup()
    expect(e.allConnectedAnswered(await session())).toBe(false)
    for (const player of [a, b, c]) await e.qnaSubmit(id, player, `De ${player}`)
    expect(e.allConnectedAnswered(await session())).toBe(false)
    await e.qnaKeepAll(id)
    await e.qnaCloseCollect(id)
    expect(e.allConnectedAnswered(await session())).toBe(false)
    await e.qnaOpenVote(id)
    const target = (await session()).qna!.voteItemIds[0]!
    for (const player of [a, b, c]) await e.qnaVote(id, player, [target])
    expect(e.allConnectedAnswered(await session())).toBe(false)
    await e.qnaCloseVote(id)
    expect(e.allConnectedAnswered(await session())).toBe(false)
  })

  it('reanchorTimer ré-ancre stepStartedAt en collect et en vote', async () => {
    await setup()
    clock.set(2000)
    await e.reanchorTimer(id)
    expect((await session()).qna!.stepStartedAt).toBe(2000)

    await e.qnaSubmit(id, a, 'Un')
    await e.qnaKeepAll(id)
    clock.set(3000)
    await e.qnaCloseCollect(id)
    clock.set(4000)
    await e.reanchorTimer(id)
    expect((await session()).qna!.stepStartedAt).toBe(3000)

    clock.set(5000)
    await e.qnaOpenVote(id)
    clock.set(6000)
    await e.reanchorTimer(id)
    expect((await session()).qna!.stepStartedAt).toBe(6000)

    clock.set(7000)
    await e.qnaCloseVote(id)
    clock.set(8000)
    await e.reanchorTimer(id)
    expect((await session()).qna!.stepStartedAt).toBe(7000)
  })

  it('startQuestion avec lecture : qna absent en reading, présent après revealAnswers', async () => {
    await setup([qnaQuestion({}, { readingTime: 6 })])
    expect((await session()).phase).toBe('reading')
    expect((await session()).qna).toBeUndefined()
    clock.set(4000)
    await e.revealAnswers(id)
    const s = await session()
    expect(s.qna).toMatchObject({ questionId: 'qna-1', step: 'collect', stepStartedAt: 4000, received: 0 })
  })

  it('startQuestion retire le qna précédent et ne crée rien pour un autre type', async () => {
    await setup([qnaQuestion(), mcqQuestion])
    expect((await session()).qna).toBeDefined()
    await e.startQuestion(id)
    expect((await session()).qna).toBeUndefined()
    expect(e.qnaHostView(await session())).toBeNull()
  })

  it("projections : qnaStepView ne porte de texte qu'en vote ; les votes ne figurent qu'en ranking", async () => {
    await setup([qnaQuestion({ moderation: 'direct', anonymous: false })])
    await e.qnaSubmit(id, a, 'Un')
    const collect = e.qnaStepView(await session())!
    expect(collect).toEqual({ questionId: 'qna-1', step: 'collect', items: [], maxVotes: QNA_MAX_VOTES_PER_PLAYER })
    expect((await host()).items[0]).not.toHaveProperty('votes')
    expect((await screen()).items[0]).not.toHaveProperty('votes')

    await e.qnaCloseCollect(id)
    expect(e.qnaStepView(await session())!.items).toEqual([])

    await e.qnaOpenVote(id)
    const target = await itemId('Un')
    await e.qnaVote(id, a, [target])
    const vote = e.qnaStepView(await session())!
    expect(vote.step).toBe('vote')
    expect(vote.items).toEqual([{ id: target, text: 'Un' }])
    expect((await host()).items[0]).not.toHaveProperty('votes')
    expect((await screen()).items[0]).not.toHaveProperty('votes')
    expect((await screen()).voters).toBe(1)
    expect((await screen()).total).toBe(3)

    await e.qnaCloseVote(id)
    expect(e.qnaStepView(await session())!.items).toEqual([])
    expect((await host()).items[0]!.votes).toBe(1)
    expect((await screen()).items[0]).toEqual({ id: target, text: 'Un', nickname: 'Alice', votes: 1 })
  })

  it("qnaPlayerMe rejoue les envois et le vote, jusqu'à la clôture", async () => {
    await setup()
    await e.qnaSubmit(id, a, 'Un')
    await e.qnaSubmit(id, a, 'Deux')
    await e.qnaSubmit(id, b, 'Autre')
    expect(e.qnaPlayerMe(await session(), a)).toEqual({ questionId: 'qna-1', mine: ['Un', 'Deux'], voted: false })
    await e.qnaKeepAll(id)
    await e.qnaCloseCollect(id)
    await e.qnaOpenVote(id)
    await e.qnaVote(id, a, [await itemId('Un')])
    expect(e.qnaPlayerMe(await session(), a)!.voted).toBe(true)
    expect(e.qnaPlayerMe(await session(), b)!.voted).toBe(false)
    await e.qnaCloseVote(id)
    expect(e.qnaPlayerMe(await session(), a)).toEqual({ questionId: 'qna-1', mine: [], voted: false })
  })

  it('qnaDeadlineSeconds : timeLimit en collect, voteTimeLimit en vote, null sinon', async () => {
    await setup([qnaQuestion({ voteTimeLimit: 45 })])
    expect(e.qnaDeadlineSeconds(await session())).toBe(30)
    await e.qnaSubmit(id, a, 'Un')
    await e.qnaKeepAll(id)
    await e.qnaCloseCollect(id)
    expect(e.qnaDeadlineSeconds(await session())).toBeNull()
    await e.qnaOpenVote(id)
    expect(e.qnaDeadlineSeconds(await session())).toBe(45)
    await e.qnaCloseVote(id)
    expect(e.qnaDeadlineSeconds(await session())).toBeNull()
  })

  it("la vue animateur reprend le mode, l'anonymat et les compteurs", async () => {
    await setup([qnaQuestion({ moderation: 'direct', anonymous: false })])
    await e.qnaSubmit(id, a, 'Un')
    expect(await host()).toMatchObject({
      questionId: 'qna-1',
      step: 'collect',
      moderation: 'direct',
      anonymous: false,
      received: 1,
      voters: 0,
      total: 3,
      keptCount: 1,
      cursor: 0,
    })
  })

  it("mutateQna rejette si la session n'est pas en cache ou n'a pas d'étape", async () => {
    await expect(store.mutateQna('absente', () => {})).rejects.toThrow()
    await setup([mcqQuestion])
    await expect(store.mutateQna(id, () => {})).rejects.toThrow()
  })
})
