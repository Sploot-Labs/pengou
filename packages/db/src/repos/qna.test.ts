import { describe, it, expect, afterAll, beforeAll } from 'vitest'
import { getTableColumns } from 'drizzle-orm'
import { startTestDb, runMigrations, schema, withTenantTx } from '../index.js'
import { tenantScope } from '../tenant.js'
import { createQuiz } from './quiz.js'
import { createQuestion } from './question.js'
import { createGameSession } from './session.js'
import { saveQnaResult, listQnaResults, type QnaResultItem } from './qna.js'

let ctx: Awaited<ReturnType<typeof startTestDb>>
let tenantA: string, tenantB: string
let base: Parameters<typeof saveQnaResult>[1]

beforeAll(async () => {
  ctx = await startTestDb()
  await runMigrations(ctx.db)
  const [tA] = await ctx.db.insert(schema.tenant).values({ name: 'A' }).returning()
  const [tB] = await ctx.db.insert(schema.tenant).values({ name: 'B' }).returning()
  const [u] = await ctx.db
    .insert(schema.user)
    .values({ id: crypto.randomUUID(), email: 'qna@x.fr', name: 'Q', emailVerified: false })
    .returning()
  tenantA = tA.id
  tenantB = tB.id
  const scope = tenantScope(ctx.db, tenantA)
  const quiz = await createQuiz(scope, { ownerId: u.id, title: 'Quiz' })
  const question = await createQuestion(scope, quiz.id, {
    type: 'qna',
    prompt: 'Vos questions ?',
    timeLimit: 60,
    payload: { moderation: 'validated', anonymous: true, voteTimeLimit: 60 },
  })
  const session = await createGameSession(scope, { quizId: quiz.id, hostId: u.id, pin: '424242' })
  const items: QnaResultItem[] = [
    { rank: 1, text: 'Première', votes: 5, nickname: null },
    { rank: 2, text: 'Seconde', votes: 2, nickname: null },
  ]
  base = {
    sessionId: session!.id,
    tenantId: tenantA,
    questionId: question!.id,
    received: 7,
    voters: 6,
    anonymous: true,
    items,
  }
}, 120_000)
afterAll(async () => {
  await ctx?.stop()
})

describe('qna_result', () => {
  it("saveQnaResult est idempotent et garde les items dans l'ordre du classement", async () => {
    await saveQnaResult(ctx.db, base)
    await saveQnaResult(ctx.db, { ...base, voters: 99 })
    const rows = await listQnaResults(ctx.db, base.sessionId)
    expect(rows).toHaveLength(1)
    expect(rows[0].voters).toBe(base.voters)
    expect(rows[0].items.map((i) => i.rank)).toEqual([1, 2])
  })

  it("la table n'a aucune colonne liée à un joueur ni horodatage", () => {
    const columns = Object.keys(getTableColumns(schema.qnaResult))
    expect(columns.filter((c) => /player|created|updated|at$/i.test(c))).toEqual([])
  })

  it("RLS : app_role ne voit pas le résultat d'un autre tenant", async () => {
    await saveQnaResult(ctx.db, base)
    const fromB = await withTenantTx(ctx.appDb, { tenantId: tenantB }, (s) => listQnaResults(s.db, base.sessionId))
    expect(fromB).toHaveLength(0)
    const fromA = await withTenantTx(ctx.appDb, { tenantId: tenantA }, (s) => listQnaResults(s.db, base.sessionId))
    expect(fromA).toHaveLength(1)
  })
})
