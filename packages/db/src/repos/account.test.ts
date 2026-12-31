import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { and, eq, or, sql } from 'drizzle-orm'
import { createWorkspace, joinDefaultTenant, runMigrations, schema, startTestDb, type Db } from '../index.js'
import { deleteAccount, getDeletionPlan } from './account.js'

let ctx: Awaited<ReturnType<typeof startTestDb>>
let db: Db
let seq = 0

const DAY = 24 * 3_600_000
const ago = (ms: number) => new Date(Date.now() - ms)

const multi = { tenancyMode: 'multi', signupClosed: false } as const
const single = { tenancyMode: 'single', signupClosed: false } as const

/** Espaces que la personne a vus annoncés comme effacés. */
const wipes = (...confirmedWipes: string[]) => ({ successors: {}, confirmedWipes })
/** Espace que la personne confie à un membre. */
const handing = (tenantId: string, successor: string, ...confirmedWipes: string[]) => ({
  successors: { [tenantId]: successor },
  confirmedWipes,
})

const NOTHING_LEFT = { kept: { quizzes: 0, sessions: 0 }, deleted: { quizzes: 0, sessions: 0 } }

type Owner = { id: string; tenantId: string }
type Role = 'owner' | 'admin' | 'member'
type Status = 'lobby' | 'active' | 'ended' | 'abandoned'
type Tx = Parameters<Parameters<Db['transaction']>[0]>[0]

/** Compte avec son espace personnel, comme le fait le hook d'inscription en mode multi. */
async function account(): Promise<Owner & { email: string; name: string }> {
  const id = randomUUID()
  const name = `Hôte ${++seq}`
  const email = `hote${seq}@example.org`
  await db.insert(schema.user).values({ id, name, email })
  const workspace = await createWorkspace(db, { name: `Espace ${seq}`, ownerId: id })
  return { id, tenantId: workspace.id, email, name }
}

async function addMember(tenantId: string, userId: string, role: Role, createdAt = new Date()): Promise<void> {
  await db.insert(schema.membership).values({ tenantId, userId, role, createdAt })
}

async function leave(tenantId: string, userId: string): Promise<void> {
  await db
    .delete(schema.membership)
    .where(and(eq(schema.membership.tenantId, tenantId), eq(schema.membership.userId, userId)))
}

async function quizOf(owner: Owner, title = 'Quiz'): Promise<{ quizId: string; questionId: string }> {
  const [quiz] = await db.insert(schema.quiz).values({ tenantId: owner.tenantId, ownerId: owner.id, title }).returning()
  const [question] = await db
    .insert(schema.question)
    .values({
      quizId: quiz.id,
      tenantId: owner.tenantId,
      type: 'truefalse',
      prompt: 'Vrai ?',
      orderIndex: 0,
      payload: { answer: true },
    })
    .returning()
  return { quizId: quiz.id, questionId: question.id }
}

async function sessionOf(owner: Owner, quizId: string, status: Status = 'ended', on: Db | Tx = db): Promise<string> {
  const [row] = await on
    .insert(schema.gameSession)
    .values({ tenantId: owner.tenantId, quizId, hostId: owner.id, pin: String(100000 + ++seq), status })
    .returning()
  return row.id
}

/** Partie terminée avec un joueur et sa réponse : ces lignes référencent l'espace sans cascade. */
async function playedSessionOf(owner: Owner, quiz: { quizId: string; questionId: string }): Promise<string> {
  const sessionId = await sessionOf(owner, quiz.quizId)
  const tenantId = owner.tenantId
  const [player] = await db
    .insert(schema.sessionPlayer)
    .values({ sessionId, tenantId, nickname: 'Léa', joinToken: 'jeton' })
    .returning()
  await db.insert(schema.answerRecord).values({
    sessionId,
    tenantId,
    questionId: quiz.questionId,
    playerId: player.id,
    answer: { value: true },
    timeMs: 1200,
    isCorrect: true,
  })
  await db.insert(schema.qnaResult).values({
    sessionId,
    tenantId,
    questionId: quiz.questionId,
    received: 0,
    voters: 0,
    anonymous: true,
    items: [],
  })
  return sessionId
}

async function invite(tenantId: string, invitedBy: string, email: string, status: 'pending' | 'accepted' = 'pending') {
  const [row] = await db
    .insert(schema.invitation)
    .values({ tenantId, invitedBy, email, status, token: randomUUID(), expiresAt: new Date(Date.now() + DAY) })
    .returning()
  return row.id
}

async function count(table: string): Promise<number> {
  const rows = (await db.execute(sql.raw(`select count(*)::int as n from "${table}"`))) as unknown as Array<{
    n: number
  }>
  return rows[0].n
}

async function userExists(id: string): Promise<boolean> {
  return (await db.select().from(schema.user).where(eq(schema.user.id, id))).length === 1
}

async function tenantExists(id: string): Promise<boolean> {
  return (await db.select().from(schema.tenant).where(eq(schema.tenant.id, id))).length === 1
}

async function quizRow(id: string) {
  const [row] = await db.select().from(schema.quiz).where(eq(schema.quiz.id, id))
  return row
}

async function sessionRow(id: string) {
  const [row] = await db.select().from(schema.gameSession).where(eq(schema.gameSession.id, id))
  return row
}

async function roleOf(tenantId: string, userId: string): Promise<string | undefined> {
  const [row] = await db
    .select()
    .from(schema.membership)
    .where(and(eq(schema.membership.tenantId, tenantId), eq(schema.membership.userId, userId)))
  return row?.role
}

/** Attend qu'une requête soit réellement arrêtée sur un verrou : la course est alors certaine. */
async function waitForBlockedQuery(waiting = 1): Promise<void> {
  await vi.waitFor(
    async () => {
      const rows = (await db.execute(
        sql`select count(*)::int as n from pg_locks where not granted`,
      )) as unknown as Array<{ n: number }>
      expect(rows[0].n).toBeGreaterThanOrEqual(waiting)
    },
    { timeout: 10_000, interval: 20 },
  )
}

/** Lance `deleteAccount` pendant qu'une autre transaction a fait `act` sans l'avoir encore validé. */
async function deleteDuring(
  act: (tx: Tx) => Promise<unknown>,
  run: () => ReturnType<typeof deleteAccount>,
): ReturnType<typeof deleteAccount> {
  let pending: ReturnType<typeof deleteAccount> | undefined
  await db.transaction(async (tx) => {
    await act(tx)
    pending = run()
    pending.catch(() => {})
    await waitForBlockedQuery()
  })
  if (!pending) throw new Error('suppression non lancée')
  return pending
}

beforeAll(async () => {
  ctx = await startTestDb()
  await runMigrations(ctx.db)
  db = ctx.db
}, 120_000)

afterAll(async () => {
  await ctx?.stop()
})

beforeEach(async () => {
  for (const table of ['game_session', 'quiz', 'tenant', 'user', 'verification']) {
    await db.execute(sql.raw(`delete from "${table}"`))
  }
})

describe('deleteAccount : sort des espaces', () => {
  it("seul membre, multi : espace, quiz et parties supprimés, y compris ceux d'un ancien membre", async () => {
    const host = await account()
    const former = await account()
    const own = await quizOf(host)
    await playedSessionOf(host, own)
    await addMember(host.tenantId, former.id, 'member')
    const left = await quizOf({ id: former.id, tenantId: host.tenantId })
    await playedSessionOf({ id: former.id, tenantId: host.tenantId }, left)
    await leave(host.tenantId, former.id)
    const elsewhere = await quizOf(former)
    const elsewhereSession = await playedSessionOf(former, elsewhere)

    expect(await deleteAccount(db, host.id, multi, wipes(host.tenantId))).toEqual({
      ok: true,
      wipedTenantIds: [host.tenantId],
    })

    expect(await tenantExists(host.tenantId)).toBe(false)
    expect(await userExists(host.id)).toBe(false)
    // Il ne reste que le compte et l'espace de l'ancien membre, intacts.
    expect(await userExists(former.id)).toBe(true)
    expect(await tenantExists(former.tenantId)).toBe(true)
    expect(await quizRow(elsewhere.quizId)).toBeDefined()
    expect(await sessionRow(elsewhereSession)).toBeDefined()
    for (const table of ['quiz', 'question', 'game_session', 'session_player', 'answer_record', 'qna_result']) {
      expect(await count(table), table).toBe(1)
    }
  })

  it('seul membre, single : espace gardé, contenu et invitations supprimés', async () => {
    const host = await account()
    await db.update(schema.tenant).set({ name: 'default' }).where(eq(schema.tenant.id, host.tenantId))
    await playedSessionOf(host, await quizOf(host))
    await invite(host.tenantId, host.id, 'a@example.org')
    await invite(host.tenantId, host.id, 'b@example.org', 'accepted')

    expect(await deleteAccount(db, host.id, single, wipes(host.tenantId))).toEqual({
      ok: true,
      wipedTenantIds: [host.tenantId],
    })

    expect(await tenantExists(host.tenantId)).toBe(true)
    for (const table of ['user', 'membership', 'quiz', 'game_session', 'invitation']) {
      expect(await count(table), table).toBe(0)
    }
    const next = randomUUID()
    await db.insert(schema.user).values({ id: next, name: 'Suivant', email: 'suivant@example.org' })
    expect(await joinDefaultTenant(db, next)).toBe('owner')
    expect(await roleOf(host.tenantId, next)).toBe('owner')
  })

  it('single, inscriptions fermées : refus', async () => {
    const host = await account()
    const { quizId } = await quizOf(host)

    expect(await deleteAccount(db, host.id, { ...single, signupClosed: true }, wipes(host.tenantId))).toEqual({
      ok: false,
      blockers: ['signup-closed'],
    })

    expect(await userExists(host.id)).toBe(true)
    expect(await quizRow(quizId)).toBeDefined()
  })

  it("inscriptions fermées : sans effet quand aucun espace n'est vidé", async () => {
    const host = await account()
    const other = await account()
    await addMember(host.tenantId, other.id, 'owner')

    const closed = { ...single, signupClosed: true }
    expect(await deleteAccount(db, host.id, closed, wipes(host.tenantId))).toEqual({ ok: true, wipedTenantIds: [] })

    const alone = await account()
    expect(await deleteAccount(db, alone.id, { ...multi, signupClosed: true }, wipes(alone.tenantId))).toEqual({
      ok: true,
      wipedTenantIds: [alone.tenantId],
    })
  })

  it('espace partagé : rattaché au propriétaire le plus ancien', async () => {
    const host = await account()
    const recent = await account()
    const oldest = await account()
    const admin = await account()
    await addMember(host.tenantId, recent.id, 'owner', ago(DAY))
    await addMember(host.tenantId, oldest.id, 'owner', ago(5 * DAY))
    // Plus ancien encore, mais pas propriétaire.
    await addMember(host.tenantId, admin.id, 'admin', ago(9 * DAY))
    const { quizId } = await quizOf(host)
    const sessionId = await sessionOf(host, quizId)
    const colleague = { id: recent.id, tenantId: host.tenantId }
    const kept = await quizOf(colleague)
    const keptSession = await sessionOf(colleague, quizId)
    const before = await quizRow(quizId)

    expect(await deleteAccount(db, host.id, multi, wipes(host.tenantId))).toEqual({ ok: true, wipedTenantIds: [] })

    expect(await userExists(host.id)).toBe(false)
    expect(await quizRow(quizId)).toEqual({ ...before, ownerId: oldest.id })
    expect((await sessionRow(sessionId)).hostId).toBe(oldest.id)
    expect((await quizRow(kept.quizId)).ownerId).toBe(recent.id)
    expect((await sessionRow(keptSession)).hostId).toBe(recent.id)
    expect(await roleOf(host.tenantId, admin.id)).toBe('admin')
  })

  it('unique propriétaire : refus sans successeur, transmission avec', async () => {
    const host = await account()
    const successor = await account()
    const other = await account()
    await addMember(host.tenantId, successor.id, 'member')
    await addMember(host.tenantId, other.id, 'admin', ago(DAY))
    const { quizId } = await quizOf(host)
    const sessionId = await sessionOf(host, quizId)

    expect(await deleteAccount(db, host.id, multi, wipes(host.tenantId))).toEqual({
      ok: false,
      blockers: ['successor-required'],
    })
    expect(await userExists(host.id)).toBe(true)
    expect(await roleOf(host.tenantId, successor.id)).toBe('member')

    expect(await deleteAccount(db, host.id, multi, handing(host.tenantId, successor.id))).toEqual({
      ok: true,
      wipedTenantIds: [],
    })
    expect(await userExists(host.id)).toBe(false)
    expect(await roleOf(host.tenantId, successor.id)).toBe('owner')
    expect(await roleOf(host.tenantId, other.id)).toBe('admin')
    expect((await quizRow(quizId)).ownerId).toBe(successor.id)
    expect((await sessionRow(sessionId)).hostId).toBe(successor.id)
    // L'espace personnel du successeur n'est pas concerné.
    expect(await roleOf(successor.tenantId, successor.id)).toBe('owner')
  })

  it("successeur qui n'est pas membre, ou soi-même : refus", async () => {
    const host = await account()
    const member = await account()
    const stranger = await account()
    await addMember(host.tenantId, member.id, 'member')
    const { quizId } = await quizOf(host)

    for (const successor of [stranger.id, host.id, 'inconnu']) {
      expect(await deleteAccount(db, host.id, multi, handing(host.tenantId, successor))).toEqual({
        ok: false,
        blockers: ['successor-required'],
      })
    }

    expect(await userExists(host.id)).toBe(true)
    expect(await roleOf(host.tenantId, host.id)).toBe('owner')
    expect(await roleOf(host.tenantId, member.id)).toBe('member')
    expect(await roleOf(host.tenantId, stranger.id)).toBeUndefined()
    expect((await quizRow(quizId)).ownerId).toBe(host.id)
  })

  it('contenu laissé dans un espace quitté : rattaché à un propriétaire de cet espace', async () => {
    const host = await account()
    const team = await account()
    const there = { id: host.id, tenantId: team.tenantId }
    await addMember(team.tenantId, host.id, 'member')
    const { quizId } = await quizOf(there)
    const sessionId = await sessionOf(there, quizId)
    await leave(team.tenantId, host.id)

    expect((await getDeletionPlan(db, host.id, multi)).spaces.map((s) => s.tenantId)).toEqual([host.tenantId])
    expect(await deleteAccount(db, host.id, multi, wipes(host.tenantId))).toEqual({
      ok: true,
      wipedTenantIds: [host.tenantId],
    })

    expect((await quizRow(quizId)).ownerId).toBe(team.id)
    expect((await sessionRow(sessionId)).hostId).toBe(team.id)
    expect(await tenantExists(team.tenantId)).toBe(true)
  })

  it('espace quitté sans propriétaire : rattaché au plus ancien membre restant', async () => {
    const host = await account()
    const team = await account()
    const recent = await account()
    const there = { id: host.id, tenantId: team.tenantId }
    await db
      .update(schema.membership)
      .set({ role: 'member', createdAt: ago(5 * DAY) })
      .where(eq(schema.membership.userId, team.id))
    await addMember(team.tenantId, recent.id, 'admin', ago(DAY))
    const own = await quizOf(there)
    const ownSession = await playedSessionOf(there, own)
    const colleagueSession = await sessionOf({ id: recent.id, tenantId: team.tenantId }, own.quizId)

    expect(await deleteAccount(db, host.id, multi, wipes(host.tenantId))).toEqual({
      ok: true,
      wipedTenantIds: [host.tenantId],
    })

    expect((await quizRow(own.quizId)).ownerId).toBe(team.id)
    expect((await sessionRow(ownSession)).hostId).toBe(team.id)
    expect((await sessionRow(colleagueSession)).hostId).toBe(recent.id)
    // Recevoir du contenu ne change pas le rôle.
    expect(await roleOf(team.tenantId, team.id)).toBe('member')
  })

  it('espace quitté sans aucun membre : vidé de ce qui est au nom de la personne, et de cela seulement', async () => {
    const host = await account()
    const team = await account()
    const there = { id: host.id, tenantId: team.tenantId }
    await leave(team.tenantId, team.id)
    const own = await quizOf(there)
    const kept = await quizOf(team)
    await playedSessionOf(there, own)
    await sessionOf(there, kept.quizId)
    const keptSession = await sessionOf(team, kept.quizId)

    // L'espace n'est pas entièrement vidé : son dossier d'images reste.
    expect(await deleteAccount(db, host.id, multi, wipes(host.tenantId))).toEqual({
      ok: true,
      wipedTenantIds: [host.tenantId],
    })

    expect(await tenantExists(team.tenantId)).toBe(true)
    expect((await db.select().from(schema.quiz)).map((q) => q.id)).toEqual([kept.quizId])
    expect((await db.select().from(schema.gameSession)).map((s) => s.id)).toEqual([keptSession])
  })
})

describe("deleteAccount : effacement d'un espace jamais confirmé", () => {
  it("le seul autre membre, désigné, est parti avant l'appel : refus, rien n'est effacé", async () => {
    const host = await account()
    const successor = await account()
    await addMember(host.tenantId, successor.id, 'member')
    const { quizId } = await quizOf(host)
    const sessionId = await sessionOf(host, quizId)
    await leave(host.tenantId, successor.id)

    for (const mode of [multi, single]) {
      expect(await deleteAccount(db, host.id, mode, handing(host.tenantId, successor.id))).toEqual({
        ok: false,
        blockers: ['plan-changed'],
      })
    }

    expect(await userExists(host.id)).toBe(true)
    expect(await tenantExists(host.tenantId)).toBe(true)
    expect(await roleOf(host.tenantId, host.id)).toBe('owner')
    expect((await quizRow(quizId)).ownerId).toBe(host.id)
    expect((await sessionRow(sessionId)).hostId).toBe(host.id)
  })

  it("le seul autre propriétaire est parti avant l'appel : refus, rien n'est effacé", async () => {
    const host = await account()
    const other = await account()
    const team = await createWorkspace(db, { name: 'Équipe', ownerId: host.id })
    await addMember(team.id, other.id, 'owner')
    const { quizId } = await quizOf({ id: host.id, tenantId: team.id })
    const personal = await quizOf(host)
    expect((await getDeletionPlan(db, host.id, multi)).spaces.map((s) => s.outcome)).toEqual(['delete', 'transfer'])
    await leave(team.id, other.id)

    // L'espace personnel, lui confirmé, n'est pas effacé non plus.
    expect(await deleteAccount(db, host.id, multi, wipes(host.tenantId))).toEqual({
      ok: false,
      blockers: ['plan-changed'],
    })

    expect(await userExists(host.id)).toBe(true)
    expect(await tenantExists(team.id)).toBe(true)
    expect((await quizRow(quizId)).ownerId).toBe(host.id)
    expect(await quizRow(personal.quizId)).toBeDefined()
  })

  it('un espace confirmé comme effacé mais désormais partagé est gardé et rattaché', async () => {
    const host = await account()
    const other = await account()
    await addMember(host.tenantId, other.id, 'owner')
    const { quizId } = await quizOf(host)
    const sessionId = await sessionOf(host, quizId)

    expect(await deleteAccount(db, host.id, multi, wipes(host.tenantId, 'inconnu'))).toEqual({
      ok: true,
      wipedTenantIds: [],
    })

    expect(await userExists(host.id)).toBe(false)
    expect(await tenantExists(host.tenantId)).toBe(true)
    expect((await quizRow(quizId)).ownerId).toBe(other.id)
    expect((await sessionRow(sessionId)).hostId).toBe(other.id)
  })
})

describe('deleteAccount : blocages et effacement', () => {
  it('partie en salon ou en cours : refus, animée ici ou dans un espace qui disparaît', async () => {
    const blocked = { ok: false, blockers: ['live-session'] }
    const host = await account()
    const team = await account()
    const own = await quizOf(host)
    for (const status of ['lobby', 'active'] as const) {
      const live = await sessionOf(host, own.quizId, status)
      expect(await deleteAccount(db, host.id, multi, wipes(host.tenantId))).toEqual(blocked)
      expect((await sessionRow(live)).status).toBe(status)
      expect((await getDeletionPlan(db, host.id, multi)).liveSessions).toEqual([
        { id: live, quizTitle: 'Quiz', reachable: true },
      ])
      await db.update(schema.gameSession).set({ status: 'ended' }).where(eq(schema.gameSession.id, live))
    }

    // Animée par un ancien membre dans l'espace qui disparaît.
    const guestLive = await sessionOf({ id: team.id, tenantId: host.tenantId }, own.quizId, 'active')
    expect(await deleteAccount(db, host.id, multi, wipes(host.tenantId))).toEqual(blocked)
    expect(await deleteAccount(db, host.id, single, wipes(host.tenantId))).toEqual(blocked)
    expect((await getDeletionPlan(db, host.id, multi)).liveSessions).toEqual([
      { id: guestLive, quizTitle: 'Quiz', reachable: false },
    ])
    await db.update(schema.gameSession).set({ status: 'abandoned' }).where(eq(schema.gameSession.id, guestLive))

    // Animée par la personne dans un espace quitté : elle bloque, mais l'écran hôte lui est fermé.
    const teamQuiz = await quizOf(team, 'Quiz commun')
    const leftLive = await sessionOf({ id: host.id, tenantId: team.tenantId }, teamQuiz.quizId, 'lobby')
    expect(await deleteAccount(db, host.id, multi, wipes(host.tenantId))).toEqual(blocked)
    expect((await getDeletionPlan(db, host.id, multi)).liveSessions).toEqual([
      { id: leftLive, quizTitle: 'Quiz commun', reachable: false },
    ])
    await db.update(schema.gameSession).set({ status: 'ended' }).where(eq(schema.gameSession.id, leftLive))

    // Celle d'un collègue dans un espace partagé ne bloque pas.
    await addMember(team.tenantId, host.id, 'admin')
    const colleagueLive = await sessionOf(team, teamQuiz.quizId, 'active')
    expect((await getDeletionPlan(db, host.id, multi)).liveSessions).toEqual([])
    expect(await deleteAccount(db, host.id, multi, wipes(host.tenantId))).toEqual({
      ok: true,
      wipedTenantIds: [host.tenantId],
    })
    expect(await sessionRow(colleagueLive)).toMatchObject({ status: 'active', hostId: team.id })
  })

  it("plusieurs blocages : tous rendus, dans l'ordre du type", async () => {
    const host = await account()
    const team = await account()
    const { quizId } = await quizOf(host)
    await sessionOf(host, quizId, 'lobby')
    const shared = await createWorkspace(db, { name: 'Partagé', ownerId: host.id })
    await addMember(shared.id, team.id, 'member')

    expect(await deleteAccount(db, host.id, { ...single, signupClosed: true }, wipes())).toEqual({
      ok: false,
      blockers: ['live-session', 'successor-required', 'signup-closed', 'plan-changed'],
    })
    expect(await userExists(host.id)).toBe(true)
  })

  it('plus rien au nom de la personne', async () => {
    const host = await account()
    const team = await account()
    await db.update(schema.user).set({ email: 'Jeanne@Example.org' }).where(eq(schema.user.id, host.id))
    await addMember(team.tenantId, host.id, 'admin')
    await invite(team.tenantId, host.id, 'x@example.org')
    await invite(team.tenantId, host.id, 'y@example.org', 'accepted')
    await invite(team.tenantId, team.id, 'jeanne@example.org')
    const keptInvitation = await invite(team.tenantId, team.id, 'marie-jeanne@example.org')
    const now = new Date()
    const expiresAt = new Date(Date.now() + DAY)
    for (const { id: userId } of [host, team]) {
      const id = randomUUID()
      await db.insert(schema.session).values({ id, token: id, userId, expiresAt, updatedAt: now })
      await db.insert(schema.account).values({ id, accountId: id, providerId: 'credential', userId, updatedAt: now })
      await db.insert(schema.apikey).values({ id, referenceId: userId, key: id, createdAt: now, updatedAt: now })
      await db.insert(schema.feedback).values({ userId, rating: 5, lang: 'fr', source: 'link' })
      await db.insert(schema.feedbackPrompt).values({ userId })
      await db.insert(schema.feedbackEmailToken).values({ tokenHash: id, userId, expiresAt })
    }
    await db.insert(schema.verification).values([
      { id: 'v1', identifier: 'reset-password:abc', value: host.id, expiresAt },
      { id: 'v2', identifier: 'code', value: JSON.stringify({ type: 'code', userId: host.id }), expiresAt },
      { id: 'v3', identifier: 'jeanne@example.org', value: 'jeton', expiresAt },
      { id: 'v4', identifier: 'marie-jeanne@example.org', value: 'jeton', expiresAt },
      { id: 'v5', identifier: 'reset-password:def', value: team.id, expiresAt },
    ])

    expect(await deleteAccount(db, host.id, multi, wipes(host.tenantId))).toEqual({
      ok: true,
      wipedTenantIds: [host.tenantId],
    })

    expect((await db.select().from(schema.user)).map((u) => u.id)).toEqual([team.id])
    expect((await db.select().from(schema.invitation)).map((i) => i.id)).toEqual([keptInvitation])
    expect((await db.select().from(schema.verification)).map((v) => v.id).sort()).toEqual(['v4', 'v5'])
    expect((await db.select().from(schema.membership)).map((m) => m.userId)).toEqual([team.id])
    expect((await db.select().from(schema.session)).map((r) => r.userId)).toEqual([team.id])
    expect((await db.select().from(schema.account)).map((r) => r.userId)).toEqual([team.id])
    expect((await db.select().from(schema.apikey)).map((r) => r.referenceId)).toEqual([team.id])
    expect((await db.select().from(schema.feedback)).map((r) => r.userId)).toEqual([team.id])
    expect((await db.select().from(schema.feedbackPrompt)).map((r) => r.userId)).toEqual([team.id])
    expect((await db.select().from(schema.feedbackEmailToken)).map((r) => r.userId)).toEqual([team.id])
    const named = await db
      .select()
      .from(schema.quiz)
      .leftJoin(schema.gameSession, eq(schema.gameSession.quizId, schema.quiz.id))
      .where(or(eq(schema.quiz.ownerId, host.id), eq(schema.gameSession.hostId, host.id)))
    expect(named).toEqual([])
  })

  it('compte inconnu : notFound', async () => {
    const other = await account()
    expect(await deleteAccount(db, 'inconnu', multi, wipes())).toEqual({ ok: false, notFound: true })
    expect(await userExists(other.id)).toBe(true)
  })
})

describe('deleteAccount : courses', () => {
  it("un membre arrivé pendant la suppression n'est jamais emporté", async () => {
    const host = await account()
    const newcomer = await account()
    const { quizId } = await quizOf(host)

    const res = await deleteDuring(
      async (tx) => {
        await tx.select().from(schema.tenant).where(eq(schema.tenant.id, host.tenantId)).for('update')
        await tx.insert(schema.membership).values({ tenantId: host.tenantId, userId: newcomer.id, role: 'member' })
      },
      () => deleteAccount(db, host.id, multi, wipes(host.tenantId)),
    )

    expect(res).toEqual({ ok: false, blockers: ['successor-required'] })
    expect(await tenantExists(host.tenantId)).toBe(true)
    expect(await userExists(host.id)).toBe(true)
    expect(await quizRow(quizId)).toBeDefined()
    expect(await roleOf(host.tenantId, newcomer.id)).toBe('member')
  })

  it('une arrivée par simple insertion, sans verrou explicite, est vue de la même façon', async () => {
    const host = await account()
    const newcomer = await account()

    const res = await deleteDuring(
      (tx) => tx.insert(schema.membership).values({ tenantId: host.tenantId, userId: newcomer.id, role: 'member' }),
      () => deleteAccount(db, host.id, multi, wipes(host.tenantId)),
    )

    expect(res).toEqual({ ok: false, blockers: ['successor-required'] })
    expect(await tenantExists(host.tenantId)).toBe(true)
  })

  it('une partie lancée au même moment bloque la suppression', async () => {
    const host = await account()
    const { quizId } = await quizOf(host)

    const res = await deleteDuring(
      (tx) => sessionOf(host, quizId, 'lobby', tx),
      () => deleteAccount(db, host.id, multi, wipes(host.tenantId)),
    )

    expect(res).toEqual({ ok: false, blockers: ['live-session'] })
    expect(await count('game_session')).toBe(1)
  })

  it('le successeur désigné quitte au même moment : refus', async () => {
    const host = await account()
    const successor = await account()
    const other = await account()
    await addMember(host.tenantId, successor.id, 'admin')
    await addMember(host.tenantId, other.id, 'member')

    const res = await deleteDuring(
      (tx) =>
        tx
          .delete(schema.membership)
          .where(and(eq(schema.membership.tenantId, host.tenantId), eq(schema.membership.userId, successor.id))),
      () => deleteAccount(db, host.id, multi, handing(host.tenantId, successor.id)),
    )

    expect(res).toEqual({ ok: false, blockers: ['successor-required'] })
    expect(await userExists(host.id)).toBe(true)
  })

  it("l'autre propriétaire est rétrogradé au même moment : refus sans successeur", async () => {
    const host = await account()
    const other = await account()
    await addMember(host.tenantId, other.id, 'owner')

    const res = await deleteDuring(
      (tx) =>
        tx
          .update(schema.membership)
          .set({ role: 'member' })
          .where(and(eq(schema.membership.tenantId, host.tenantId), eq(schema.membership.userId, other.id))),
      () => deleteAccount(db, host.id, multi, wipes(host.tenantId)),
    )

    expect(res).toEqual({ ok: false, blockers: ['successor-required'] })
    expect(await userExists(host.id)).toBe(true)
  })

  it('deux suppressions simultanées du même compte : une seule aboutit, sans erreur', async () => {
    const host = await account()
    const results = await Promise.all([1, 2].map(() => deleteAccount(db, host.id, multi, wipes(host.tenantId))))
    expect(results).toContainEqual({ ok: true, wipedTenantIds: [host.tenantId] })
    expect(results).toContainEqual({ ok: false, notFound: true })
  })

  it("deux propriétaires qui partent ensemble : l'espace partagé reste au second, qui doit confirmer", async () => {
    const host = await account()
    const other = await account()
    await addMember(host.tenantId, other.id, 'owner')
    await quizOf(host)
    await quizOf({ id: other.id, tenantId: host.tenantId })

    const results = await Promise.all([
      deleteAccount(db, host.id, multi, wipes()),
      deleteAccount(db, other.id, multi, wipes(other.tenantId)),
    ])

    expect(results.filter((res) => res.ok)).toHaveLength(1)
    expect(results).toContainEqual({ ok: false, blockers: ['plan-changed'] })
    const remaining = results[0].ok ? other.id : host.id
    expect((await db.select().from(schema.user)).map((u) => u.id)).toEqual([remaining])
    const quizzes = await db.select().from(schema.quiz).where(eq(schema.quiz.tenantId, host.tenantId))
    expect(quizzes.map((q) => q.ownerId)).toEqual([remaining, remaining])
  }, 20_000)

  it('single, inscription pendant la suppression du dernier membre : le nouveau venu est propriétaire', async () => {
    const host = await account()
    await db.update(schema.tenant).set({ name: 'default' }).where(eq(schema.tenant.id, host.tenantId))
    const next = randomUUID()
    await db.insert(schema.user).values({ id: next, name: 'Suivant', email: 'suivant@example.org' })
    const expiresAt = new Date(Date.now() + DAY)
    await db.insert(schema.verification).values({ id: 'v', identifier: 'x', value: host.id, expiresAt })

    let deletion: ReturnType<typeof deleteAccount> | undefined
    let arrival: ReturnType<typeof joinDefaultTenant> | undefined
    await db.transaction(async (tx) => {
      // La suppression s'arrête sur ce jeton, une fois ses verrous pris et l'espace vidé.
      await tx.select().from(schema.verification).for('update')
      deletion = deleteAccount(db, host.id, single, wipes(host.tenantId))
      deletion.catch(() => {})
      await waitForBlockedQuery()
      arrival = joinDefaultTenant(db, next)
      arrival.catch(() => {})
      await waitForBlockedQuery(2)
    })

    expect(await deletion).toEqual({ ok: true, wipedTenantIds: [host.tenantId] })
    expect(await arrival).toBe('owner')
    expect(await roleOf(host.tenantId, next)).toBe('owner')
  })

  it("interblocage avec un quiz créé dans l'autre ordre des verrous : la suppression reprend et aboutit", async () => {
    const host = await account()
    const other = await account()
    await addMember(host.tenantId, other.id, 'owner')
    const { quizId } = await quizOf(host)

    // Tient l'espace puis demande la personne ; la suppression tient la personne et demande l'espace.
    let pending: ReturnType<typeof deleteAccount> | undefined
    const rival = db.transaction(async (tx) => {
      // Laisse la suppression détecter l'interblocage la première.
      await tx.execute(sql`set local deadlock_timeout = '30s'`)
      await tx.select().from(schema.tenant).where(eq(schema.tenant.id, host.tenantId)).for('key share')
      pending = deleteAccount(db, host.id, multi, wipes(host.tenantId))
      pending.catch(() => {})
      await waitForBlockedQuery()
      await tx.insert(schema.quiz).values({ tenantId: host.tenantId, ownerId: host.id, title: 'Au même moment' })
    })
    await rival

    expect(await pending).toEqual({ ok: true, wipedTenantIds: [] })
    expect((await quizRow(quizId)).ownerId).toBe(other.id)
    const quizzes = await db.select().from(schema.quiz)
    expect(quizzes.map((q) => [q.title, q.ownerId]).sort()).toEqual([
      ['Au même moment', other.id],
      ['Quiz', other.id],
    ])
  }, 20_000)
})

describe('getDeletionPlan', () => {
  it('contenu laissé dans des espaces quittés : totaux conservés et supprimés, sans rien dire de ces espaces', async () => {
    const host = await account()
    const [team, orphan, deserted, untouched] = [await account(), await account(), await account(), await account()]
    // Un espace avec propriétaire, un autre où il ne reste qu'un simple membre : conservés tous les deux.
    await db.update(schema.membership).set({ role: 'member' }).where(eq(schema.membership.userId, orphan.id))
    for (const { tenantId } of [team, orphan]) {
      const there = { id: host.id, tenantId }
      const { quizId } = await quizOf(there)
      await sessionOf(there, quizId)
    }
    await quizOf({ id: host.id, tenantId: team.tenantId })
    // Plus aucun membre : supprimés, avec la partie d'une autre personne jouée sur le quiz supprimé.
    await leave(deserted.tenantId, deserted.id)
    const lost = await quizOf({ id: host.id, tenantId: deserted.tenantId })
    const others = await quizOf(deserted)
    await sessionOf({ id: host.id, tenantId: deserted.tenantId }, lost.quizId)
    await sessionOf({ id: host.id, tenantId: deserted.tenantId }, others.quizId)
    await sessionOf(deserted, lost.quizId)
    await sessionOf(deserted, others.quizId)
    await quizOf(untouched)

    const plan = await getDeletionPlan(db, host.id, multi)
    expect(plan.leftContent).toEqual({ kept: { quizzes: 3, sessions: 2 }, deleted: { quizzes: 1, sessions: 3 } })
    expect(plan.spaces.map((s) => s.tenantId)).toEqual([host.tenantId])
    for (const { tenantId } of [team, orphan, deserted]) expect(JSON.stringify(plan)).not.toContain(tenantId)

    // La suppression fait exactement ce qui était annoncé.
    const before = { quizzes: await count('quiz'), sessions: await count('game_session') }
    expect(await deleteAccount(db, host.id, multi, wipes(host.tenantId))).toMatchObject({ ok: true })
    expect(before.quizzes - (await count('quiz'))).toBe(1)
    expect(before.sessions - (await count('game_session'))).toBe(3)
  })

  it("compte tout l'espace pour delete et empty, le contenu de la personne pour transfer et choose", async () => {
    const host = await account()
    const colleague = await account()
    const transfer = await createWorkspace(db, { name: 'Équipe', ownerId: host.id })
    const choose = await createWorkspace(db, { name: 'Club photo', ownerId: host.id })
    await addMember(transfer.id, colleague.id, 'owner')
    await addMember(choose.id, colleague.id, 'admin')
    for (const tenantId of [host.tenantId, transfer.id, choose.id]) {
      const mine = await quizOf({ id: host.id, tenantId })
      await quizOf({ id: host.id, tenantId })
      await sessionOf({ id: host.id, tenantId }, mine.quizId)
      await quizOf({ id: colleague.id, tenantId })
      await sessionOf({ id: colleague.id, tenantId }, mine.quizId)
      await sessionOf({ id: colleague.id, tenantId }, mine.quizId)
    }

    const plan = await getDeletionPlan(db, host.id, multi)
    expect(plan).toEqual({
      spaces: [
        {
          tenantId: host.tenantId,
          name: expect.any(String),
          outcome: 'delete',
          quizCount: 3,
          sessionCount: 3,
          candidates: [],
        },
        { tenantId: transfer.id, name: 'Équipe', outcome: 'transfer', quizCount: 2, sessionCount: 1, candidates: [] },
        {
          tenantId: choose.id,
          name: 'Club photo',
          outcome: 'choose',
          quizCount: 2,
          sessionCount: 1,
          candidates: [{ userId: colleague.id, name: colleague.name, email: colleague.email }],
        },
      ],
      liveSessions: [],
      signupClosed: false,
      leftContent: NOTHING_LEFT,
    })

    const inSingle = await getDeletionPlan(db, host.id, { ...single, signupClosed: true })
    expect(inSingle.signupClosed).toBe(true)
    expect(inSingle.spaces[0]).toMatchObject({ outcome: 'empty', quizCount: 3, sessionCount: 3, candidates: [] })
    expect(inSingle.spaces.map((s) => s.outcome)).toEqual(['empty', 'transfer', 'choose'])
  })

  it('compte inconnu : récapitulatif vide', async () => {
    expect(await getDeletionPlan(db, 'inconnu', multi)).toEqual({
      spaces: [],
      liveSessions: [],
      signupClosed: false,
      leftContent: NOTHING_LEFT,
    })
  })
})
