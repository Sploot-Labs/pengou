import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { eq } from 'drizzle-orm'
import { startTestDb, runMigrations, schema } from '../index.js'
import { tenantScope } from '../tenant.js'
import { createQuiz } from './quiz.js'
import {
  createGameSession,
  addSessionPlayer,
  recordAnswer,
  setSessionStatus,
  setPlayerScore,
  setWordcloudRemoved,
} from './session.js'
import { saveQnaResult } from './qna.js'
import { listSessions, getSessionReport } from './reports.js'

let ctx: Awaited<ReturnType<typeof startTestDb>>
let tenantA: string, tenantB: string, ownerA: string
let quizA: string, quizB: string
let q1: string, q2: string, qB: string
let sessionOld: string, sessionRecent: string, sessionB: string
let alice: string, bob: string, carol: string

beforeAll(async () => {
  ctx = await startTestDb()
  await runMigrations(ctx.db)

  const [tA] = await ctx.db.insert(schema.tenant).values({ name: 'A' }).returning()
  const [tB] = await ctx.db.insert(schema.tenant).values({ name: 'B' }).returning()
  const [uA] = await ctx.db
    .insert(schema.user)
    .values({ id: crypto.randomUUID(), email: 'host@a.fr', name: 'Host A', emailVerified: false })
    .returning()
  tenantA = tA.id
  tenantB = tB.id
  ownerA = uA.id

  const quiz = await createQuiz(tenantScope(ctx.db, tenantA), { ownerId: ownerA, title: 'Quiz A' })
  quizA = quiz.id
  const quizBRow = await createQuiz(tenantScope(ctx.db, tenantB), { ownerId: ownerA, title: 'Quiz B' })
  quizB = quizBRow.id

  const [question1] = await ctx.db
    .insert(schema.question)
    .values({
      quizId: quizA,
      tenantId: tenantA,
      type: 'mcq',
      prompt: 'Question 1',
      timeLimit: 20,
      orderIndex: 0,
      payload: {
        options: [
          { label: 'A', correct: true },
          { label: 'B', correct: false },
        ],
      },
    })
    .returning()
  q1 = question1.id
  const [question2] = await ctx.db
    .insert(schema.question)
    .values({
      quizId: quizA,
      tenantId: tenantA,
      type: 'mcq',
      prompt: 'Question 2',
      timeLimit: 20,
      orderIndex: 1,
      payload: {
        options: [
          { label: 'A', correct: true },
          { label: 'B', correct: false },
        ],
      },
    })
    .returning()
  q2 = question2.id
  const [questionB] = await ctx.db
    .insert(schema.question)
    .values({
      quizId: quizB,
      tenantId: tenantB,
      type: 'mcq',
      prompt: 'Question B',
      timeLimit: 20,
      orderIndex: 0,
      payload: { options: [{ label: 'A', correct: true }] },
    })
    .returning()
  qB = questionB.id

  // Session ancienne, vide (tenant A) -- teste playerCount = 0 et avgTimeMs = null sans réponses.
  const old = await createGameSession(tenantScope(ctx.db, tenantA), { quizId: quizA, hostId: ownerA, pin: '100001' })
  sessionOld = old!.id
  await setSessionStatus(ctx.db, sessionOld, 'ended')
  await ctx.db
    .update(schema.gameSession)
    .set({ createdAt: new Date('2020-01-01T00:00:00Z') })
    .where(eq(schema.gameSession.id, sessionOld))

  // Session récente, peuplée (tenant A).
  const recent = await createGameSession(tenantScope(ctx.db, tenantA), { quizId: quizA, hostId: ownerA, pin: '100002' })
  sessionRecent = recent!.id
  await ctx.db
    .update(schema.gameSession)
    .set({ createdAt: new Date('2024-01-01T00:00:00Z') })
    .where(eq(schema.gameSession.id, sessionRecent))

  const alicePlayer = await addSessionPlayer(ctx.db, sessionRecent, { nickname: 'Alice', joinToken: 'tok-alice' })
  const bobPlayer = await addSessionPlayer(ctx.db, sessionRecent, { nickname: 'Bob', joinToken: 'tok-bob' })
  const carolPlayer = await addSessionPlayer(ctx.db, sessionRecent, { nickname: 'Carol', joinToken: 'tok-carol' })
  alice = alicePlayer.id
  bob = bobPlayer.id
  carol = carolPlayer.id

  // Q1 : 3 réponses, 2 correctes -- temps 3000/5000/8000 -> avg 16000/3 = 5333.33...
  await recordAnswer(ctx.db, {
    sessionId: sessionRecent,
    questionId: q1,
    playerId: alice,
    answer: { choice: 0 },
    timeMs: 3000,
    isCorrect: true,
    points: 850,
  })
  await recordAnswer(ctx.db, {
    sessionId: sessionRecent,
    questionId: q1,
    playerId: bob,
    answer: { choice: 0 },
    timeMs: 5000,
    isCorrect: true,
    points: 700,
  })
  await recordAnswer(ctx.db, {
    sessionId: sessionRecent,
    questionId: q1,
    playerId: carol,
    answer: { choice: 1 },
    timeMs: 8000,
    isCorrect: false,
    points: 0,
  })

  // Q2 : 2 réponses, 1 correcte -- Carol ne répond pas -> avg (2000+6000)/2 = 4000.
  await recordAnswer(ctx.db, {
    sessionId: sessionRecent,
    questionId: q2,
    playerId: alice,
    answer: { choice: 0 },
    timeMs: 2000,
    isCorrect: true,
    points: 900,
  })
  await recordAnswer(ctx.db, {
    sessionId: sessionRecent,
    questionId: q2,
    playerId: bob,
    answer: { choice: 1 },
    timeMs: 6000,
    isCorrect: false,
    points: 0,
  })

  await setPlayerScore(ctx.db, alice, 1750)
  await setPlayerScore(ctx.db, bob, 700)
  await setPlayerScore(ctx.db, carol, 0)
  await setSessionStatus(ctx.db, sessionRecent, 'ended')

  // Tenant B : sa propre session peuplée, doit rester invisible au scope A.
  const bSession = await createGameSession(tenantScope(ctx.db, tenantB), {
    quizId: quizB,
    hostId: ownerA,
    pin: '200001',
  })
  sessionB = bSession!.id
  const bobB = await addSessionPlayer(ctx.db, sessionB, { nickname: 'BobB', joinToken: 'tok-bobb' })
  await recordAnswer(ctx.db, {
    sessionId: sessionB,
    questionId: qB,
    playerId: bobB.id,
    answer: { choice: 0 },
    timeMs: 1000,
    isCorrect: true,
    points: 1000,
  })
  await setPlayerScore(ctx.db, bobB.id, 1000)
  await setSessionStatus(ctx.db, sessionB, 'ended')
}, 120_000)

afterAll(async () => {
  await ctx?.stop()
})

describe('listSessions', () => {
  it('ne renvoie que les sessions du tenant du scope, plus recentes d’abord', async () => {
    const rows = await listSessions(tenantScope(ctx.db, tenantA))
    expect(rows.map((r) => r.id)).toEqual([sessionRecent, sessionOld])
    expect(rows.some((r) => r.id === sessionB)).toBe(false)
  })

  it('renvoie quizTitle et playerCount corrects', async () => {
    const rows = await listSessions(tenantScope(ctx.db, tenantA))
    const recent = rows.find((r) => r.id === sessionRecent)!
    const old = rows.find((r) => r.id === sessionOld)!
    expect(recent.quizTitle).toBe('Quiz A')
    expect(recent.playerCount).toBe(3)
    expect(recent.quizId).toBe(quizA)
    expect(old.quizTitle).toBe('Quiz A')
    expect(old.playerCount).toBe(0)
  })

  it('scope tenant B ne voit que sa propre session (isolation)', async () => {
    const rows = await listSessions(tenantScope(ctx.db, tenantB))
    expect(rows.map((r) => r.id)).toEqual([sessionB])
  })

  it('respecte opts.limit', async () => {
    const rows = await listSessions(tenantScope(ctx.db, tenantA), { limit: 1 })
    expect(rows).toHaveLength(1)
    expect(rows[0].id).toBe(sessionRecent)
  })

  it('listSessions filtre par statut quand `status` est fourni', async () => {
    const ended = await listSessions(tenantScope(ctx.db, tenantA), { status: ['ended', 'abandoned'] })
    expect(ended.every((s) => s.status === 'ended' || s.status === 'abandoned')).toBe(true)
    expect(ended.some((s) => s.id === sessionOld)).toBe(true)

    const live = await listSessions(tenantScope(ctx.db, tenantA), { status: ['lobby', 'active'] })
    expect(live.some((s) => s.id === sessionOld)).toBe(false)
  })

  it('listSessions sans `status` renvoie tous les statuts (rétro-compat)', async () => {
    const all = await listSessions(tenantScope(ctx.db, tenantA))
    expect(all.some((s) => s.id === sessionOld)).toBe(true)
  })
})

describe('getSessionReport', () => {
  it('agrege correctement questions et joueurs, joueurs tries par score desc', async () => {
    const report = await getSessionReport(tenantScope(ctx.db, tenantA), sessionRecent)
    expect(report).not.toBeNull()
    expect(report!.session).toMatchObject({
      id: sessionRecent,
      pin: '100002',
      status: 'ended',
      quizId: quizA,
      quizTitle: 'Quiz A',
    })

    const byId = (id: string) => report!.questions.find((q) => q.questionId === id)!
    const rq1 = byId(q1)
    expect(rq1.answerCount).toBe(3)
    expect(rq1.correctCount).toBe(2)
    expect(rq1.avgTimeMs).toBeCloseTo((3000 + 5000 + 8000) / 3, 1)
    expect(rq1.orderIndex).toBe(0)

    const rq2 = byId(q2)
    expect(rq2.answerCount).toBe(2)
    expect(rq2.correctCount).toBe(1)
    expect(rq2.avgTimeMs).toBeCloseTo((2000 + 6000) / 2, 1)
    expect(rq2.orderIndex).toBe(1)

    expect(report!.players.map((p) => p.nickname)).toEqual(['Alice', 'Bob', 'Carol'])
    const [pAlice, pBob, pCarol] = report!.players
    expect(pAlice).toMatchObject({ nickname: 'Alice', totalScore: 1750, correctCount: 2, answerCount: 2 })
    expect(pBob).toMatchObject({ nickname: 'Bob', totalScore: 700, correctCount: 1, answerCount: 2 })
    expect(pCarol).toMatchObject({ nickname: 'Carol', totalScore: 0, correctCount: 0, answerCount: 1 })
  })

  it('avgTimeMs est null (pas 0) quand une question n’a recu aucune reponse', async () => {
    const report = await getSessionReport(tenantScope(ctx.db, tenantA), sessionOld)
    expect(report).not.toBeNull()
    expect(report!.questions).toHaveLength(2)
    for (const q of report!.questions) {
      expect(q.answerCount).toBe(0)
      expect(q.correctCount).toBe(0)
      expect(q.avgTimeMs).toBeNull()
    }
    expect(report!.players).toEqual([])
  })

  it('renvoie null pour une session d’un autre tenant (pas de fuite, pas d’oracle)', async () => {
    const report = await getSessionReport(tenantScope(ctx.db, tenantA), sessionB)
    expect(report).toBeNull()
  })

  it('renvoie null pour un id de session inexistant', async () => {
    const report = await getSessionReport(tenantScope(ctx.db, tenantA), crypto.randomUUID())
    expect(report).toBeNull()
  })
})

describe('getSessionReport avec un nuage de mots', () => {
  let tenantW: string, scopeW: ReturnType<typeof tenantScope>
  let sessionW: string, sessionEmpty: string
  let qMcq: string, qCloud: string
  let pa: string, pb: string

  beforeAll(async () => {
    const [t] = await ctx.db.insert(schema.tenant).values({ name: 'W' }).returning()
    const [u] = await ctx.db
      .insert(schema.user)
      .values({ id: crypto.randomUUID(), email: 'host@w.fr', name: 'Host W', emailVerified: false })
      .returning()
    tenantW = t.id
    scopeW = tenantScope(ctx.db, tenantW)
    const quiz = await createQuiz(scopeW, { ownerId: u.id, title: 'Quiz W' })
    const [m] = await ctx.db
      .insert(schema.question)
      .values({
        quizId: quiz.id,
        tenantId: tenantW,
        type: 'mcq',
        prompt: 'QCM',
        timeLimit: 20,
        orderIndex: 0,
        payload: {
          options: [
            { label: 'A', correct: true },
            { label: 'B', correct: false },
          ],
        },
      })
      .returning()
    qMcq = m.id
    const [c] = await ctx.db
      .insert(schema.question)
      .values({
        quizId: quiz.id,
        tenantId: tenantW,
        type: 'wordcloud',
        prompt: 'Un mot sur le matin',
        timeLimit: 20,
        orderIndex: 1,
        payload: {},
      })
      .returning()
    qCloud = c.id

    const s = await createGameSession(scopeW, { quizId: quiz.id, hostId: u.id, pin: '300001' })
    sessionW = s!.id
    pa = (await addSessionPlayer(ctx.db, sessionW, { nickname: 'A', joinToken: 'tok-wa' })).id
    pb = (await addSessionPlayer(ctx.db, sessionW, { nickname: 'B', joinToken: 'tok-wb' })).id
    await recordAnswer(ctx.db, {
      sessionId: sessionW,
      questionId: qMcq,
      playerId: pa,
      answer: { choice: 0 },
      timeMs: 2000,
      isCorrect: true,
      points: 900,
    })
    await recordAnswer(ctx.db, {
      sessionId: sessionW,
      questionId: qCloud,
      playerId: pa,
      answer: { words: ['café', 'rush'] },
      timeMs: 1000,
      isCorrect: false,
      points: 0,
    })
    await recordAnswer(ctx.db, {
      sessionId: sessionW,
      questionId: qCloud,
      playerId: pb,
      answer: { words: ['Café'] },
      timeMs: 1500,
      isCorrect: false,
      points: 0,
    })
    await setSessionStatus(ctx.db, sessionW, 'ended')

    const e = await createGameSession(scopeW, { quizId: quiz.id, hostId: u.id, pin: '300002' })
    sessionEmpty = e!.id
  }, 60_000)

  it('exclut le nuage des compteurs joueurs et agrège les mots', async () => {
    const report = await getSessionReport(scopeW, sessionW)
    const a = report!.players.find((p) => p.nickname === 'A')!
    expect(a).toMatchObject({ answerCount: 1, correctCount: 1 })
    const b = report!.players.find((p) => p.nickname === 'B')!
    expect(b).toMatchObject({ answerCount: 0, correctCount: 0 })

    const mcq = report!.questions.find((q) => q.questionId === qMcq)!
    expect(mcq.wordcloud).toBeNull()
    expect(mcq.correctCount).toBe(1)

    const cloud = report!.questions.find((q) => q.questionId === qCloud)!
    expect(cloud.correctCount).toBeNull()
    expect(cloud.avgTimeMs).toBeNull()
    expect(cloud.wordcloud!.participants).toBe(2)
    expect(cloud.wordcloud!.words[0]).toEqual({ text: 'café', count: 2 })
  })

  it('retire les mots masqués par l’hôte', async () => {
    await setWordcloudRemoved(ctx.db, sessionW, qCloud, ['rush'])
    const report = await getSessionReport(scopeW, sessionW)
    const cloud = report!.questions.find((q) => q.questionId === qCloud)!
    expect(cloud.wordcloud!.words.map((w) => w.text)).toEqual(['café'])
  })

  it('un nuage sans réponse donne un agrégat vide', async () => {
    const report = await getSessionReport(scopeW, sessionEmpty)
    const cloud = report!.questions.find((q) => q.questionId === qCloud)!
    expect(cloud.wordcloud).toEqual({ participants: 0, totalWords: 0, words: [] })
  })
})

describe('getSessionReport avec un sondage', () => {
  let scopeP: ReturnType<typeof tenantScope>
  let sessionP: string
  let qMcq: string, qPoll: string, qEmpty: string

  beforeAll(async () => {
    const [t] = await ctx.db.insert(schema.tenant).values({ name: 'P' }).returning()
    const [u] = await ctx.db
      .insert(schema.user)
      .values({ id: crypto.randomUUID(), email: 'host@p.fr', name: 'Host P', emailVerified: false })
      .returning()
    scopeP = tenantScope(ctx.db, t.id)
    const quiz = await createQuiz(scopeP, { ownerId: u.id, title: 'Quiz P' })
    const [m] = await ctx.db
      .insert(schema.question)
      .values({
        quizId: quiz.id,
        tenantId: t.id,
        type: 'mcq',
        prompt: 'QCM',
        timeLimit: 20,
        orderIndex: 0,
        payload: {
          options: [
            { label: 'A', correct: true },
            { label: 'B', correct: false },
          ],
        },
      })
      .returning()
    qMcq = m.id
    const [p] = await ctx.db
      .insert(schema.question)
      .values({
        quizId: quiz.id,
        tenantId: t.id,
        type: 'poll',
        prompt: 'Votre humeur',
        timeLimit: 20,
        orderIndex: 1,
        payload: { options: [{ label: 'Oui' }, { label: 'Non' }, { label: 'Peut-être' }], multiple: true },
      })
      .returning()
    qPoll = p.id
    const [e] = await ctx.db
      .insert(schema.question)
      .values({
        quizId: quiz.id,
        tenantId: t.id,
        type: 'poll',
        prompt: 'Sondage vide',
        timeLimit: 20,
        orderIndex: 2,
        payload: { options: [{ label: 'X' }, { label: 'Y' }], multiple: false },
      })
      .returning()
    qEmpty = e.id

    const s = await createGameSession(scopeP, { quizId: quiz.id, hostId: u.id, pin: '400001' })
    sessionP = s!.id
    const pa = (await addSessionPlayer(ctx.db, sessionP, { nickname: 'A', joinToken: 'tok-pa' })).id
    const pb = (await addSessionPlayer(ctx.db, sessionP, { nickname: 'B', joinToken: 'tok-pb' })).id
    await recordAnswer(ctx.db, {
      sessionId: sessionP,
      questionId: qMcq,
      playerId: pa,
      answer: { choice: 0 },
      timeMs: 2000,
      isCorrect: true,
      points: 900,
    })
    await recordAnswer(ctx.db, {
      sessionId: sessionP,
      questionId: qPoll,
      playerId: pa,
      answer: { optionIndexes: [0, 1] },
      timeMs: 1000,
      isCorrect: false,
      points: 0,
    })
    await recordAnswer(ctx.db, {
      sessionId: sessionP,
      questionId: qPoll,
      playerId: pb,
      answer: { optionIndexes: [0] },
      timeMs: 1500,
      isCorrect: false,
      points: 0,
    })
    await setSessionStatus(ctx.db, sessionP, 'ended')
  }, 60_000)

  it('exclut le sondage des compteurs joueurs', async () => {
    const report = await getSessionReport(scopeP, sessionP)
    expect(report!.players.find((p) => p.nickname === 'A')).toMatchObject({ answerCount: 1, correctCount: 1 })
    expect(report!.players.find((p) => p.nickname === 'B')).toMatchObject({ answerCount: 0, correctCount: 0 })
  })

  it('répartit les votes du sondage', async () => {
    const report = await getSessionReport(scopeP, sessionP)
    const poll = report!.questions.find((q) => q.questionId === qPoll)!
    expect(poll).toMatchObject({ correctCount: null, avgTimeMs: null, answerCount: 2, wordcloud: null })
    expect(poll.poll).toEqual({
      voters: 2,
      multiple: true,
      options: [
        { label: 'Oui', votes: 2 },
        { label: 'Non', votes: 1 },
        { label: 'Peut-être', votes: 0 },
      ],
    })
    expect(report!.questions.find((q) => q.questionId === qMcq)!.poll).toBeNull()
  })

  it('un sondage sans vote a zéro votant et toutes les options à 0', async () => {
    const report = await getSessionReport(scopeP, sessionP)
    const empty = report!.questions.find((q) => q.questionId === qEmpty)!
    expect(empty.poll).toEqual({
      voters: 0,
      multiple: false,
      options: [
        { label: 'X', votes: 0 },
        { label: 'Y', votes: 0 },
      ],
    })
    expect(empty.answerCount).toBe(0)
  })
})

describe('getSessionReport avec des questions de la salle', () => {
  let scopeQ: ReturnType<typeof tenantScope>
  let sessionQ: string
  let qMcq: string, qQna: string, qQnaEmpty: string

  beforeAll(async () => {
    const [t] = await ctx.db.insert(schema.tenant).values({ name: 'Q' }).returning()
    const [u] = await ctx.db
      .insert(schema.user)
      .values({ id: crypto.randomUUID(), email: 'host@q.fr', name: 'Host Q', emailVerified: false })
      .returning()
    scopeQ = tenantScope(ctx.db, t.id)
    const quiz = await createQuiz(scopeQ, { ownerId: u.id, title: 'Quiz Q' })
    const insert = async (orderIndex: number, type: 'mcq' | 'qna', prompt: string, payload: unknown) => {
      const [row] = await ctx.db
        .insert(schema.question)
        .values({ quizId: quiz.id, tenantId: t.id, type, prompt, timeLimit: 20, orderIndex, payload })
        .returning()
      return row.id
    }
    qMcq = await insert(0, 'mcq', 'QCM', {
      options: [
        { label: 'A', correct: true },
        { label: 'B', correct: false },
      ],
    })
    qQna = await insert(1, 'qna', 'Vos questions ?', { moderation: 'direct', anonymous: false, voteTimeLimit: 60 })
    qQnaEmpty = await insert(2, 'qna', 'Étape passée', { moderation: 'direct', anonymous: false, voteTimeLimit: 60 })

    const s = await createGameSession(scopeQ, { quizId: quiz.id, hostId: u.id, pin: '500001' })
    sessionQ = s!.id
    const pa = (await addSessionPlayer(ctx.db, sessionQ, { nickname: 'A', joinToken: 'tok-qa' })).id
    await recordAnswer(ctx.db, {
      sessionId: sessionQ,
      questionId: qMcq,
      playerId: pa,
      answer: { choice: 0 },
      timeMs: 2000,
      isCorrect: true,
      points: 900,
    })
    await saveQnaResult(ctx.db, {
      sessionId: sessionQ,
      tenantId: t.id,
      questionId: qQna,
      received: 3,
      voters: 2,
      anonymous: false,
      items: [
        { rank: 1, text: 'Pourquoi ?', votes: 2, nickname: 'A' },
        { rank: 2, text: 'Quand ?', votes: 1, nickname: null },
      ],
    })
    await setSessionStatus(ctx.db, sessionQ, 'ended')
  }, 60_000)

  it("renvoie le classement et sort l'étape des statistiques", async () => {
    const report = await getSessionReport(scopeQ, sessionQ)
    const q = report!.questions.find((x) => x.questionId === qQna)!
    expect(q).toMatchObject({ correctCount: null, avgTimeMs: null, wordcloud: null, poll: null })
    expect(q.qna).toEqual({
      received: 3,
      voters: 2,
      anonymous: false,
      items: [
        { rank: 1, text: 'Pourquoi ?', votes: 2, nickname: 'A' },
        { rank: 2, text: 'Quand ?', votes: 1, nickname: null },
      ],
    })
    expect(report!.questions.find((x) => x.questionId === qMcq)!.qna).toBeNull()
    expect(report!.players[0]).toMatchObject({ answerCount: 1, correctCount: 1 })
  })

  it('une étape sans résultat est vide et lit anonymous dans le payload', async () => {
    const report = await getSessionReport(scopeQ, sessionQ)
    const q = report!.questions.find((x) => x.questionId === qQnaEmpty)!
    expect(q.qna).toEqual({ received: 0, voters: 0, anonymous: false, items: [] })
  })
})
