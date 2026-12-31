import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { and, eq } from 'drizzle-orm'
import { createWorkspace, runMigrations, schema, startTestDb, type Db } from '../index.js'
import { collectAccountExport } from './account-export.js'

let ctx: Awaited<ReturnType<typeof startTestDb>>
let db: Db
let seq = 0

type Role = 'owner' | 'admin' | 'member'

beforeAll(async () => {
  ctx = await startTestDb()
  await runMigrations(ctx.db)
  db = ctx.db
}, 120_000)

afterAll(async () => {
  await ctx?.stop()
})

/** Compte avec son espace personnel. */
async function account(): Promise<{ id: string; tenantId: string; email: string }> {
  const id = randomUUID()
  const email = `export${++seq}@example.org`
  await db.insert(schema.user).values({ id, name: `Hôte ${seq}`, email })
  const workspace = await createWorkspace(db, { name: `Espace ${seq}`, ownerId: id })
  return { id, tenantId: workspace.id, email }
}

async function join(tenantId: string, userId: string, role: Role): Promise<void> {
  await db.insert(schema.membership).values({ tenantId, userId, role })
}

async function leave(tenantId: string, userId: string): Promise<void> {
  await db
    .delete(schema.membership)
    .where(and(eq(schema.membership.tenantId, tenantId), eq(schema.membership.userId, userId)))
}

async function quizOf(tenantId: string, ownerId: string, title: string): Promise<string> {
  const [quiz] = await db
    .insert(schema.quiz)
    .values({ tenantId, ownerId, title, source: { name: 'Bibliothèque', license: 'CC0' } })
    .returning()
  // Insérées dans le désordre : l'export suit l'ordre du quiz.
  for (const orderIndex of [1, 0]) {
    await db.insert(schema.question).values({
      quizId: quiz.id,
      tenantId,
      type: 'truefalse',
      prompt: `${title} ${orderIndex}`,
      orderIndex,
      payload: { answer: true },
    })
  }
  return quiz.id
}

async function gameOf(tenantId: string, quizId: string, hostId: string, startedAt: Date | null = null) {
  const [row] = await db
    .insert(schema.gameSession)
    .values({ tenantId, quizId, hostId, pin: String(100000 + ++seq), status: 'ended', startedAt })
    .returning()
  return row.id
}

const ids = (rows: { id: string }[]) => rows.map((row) => row.id).sort()

describe('collectAccountExport', () => {
  it("espace où la personne est seule : tout, y compris le contenu d'un ancien membre", async () => {
    const u = await account()
    const former = await account()
    await join(u.tenantId, former.id, 'member')
    const mine = await quizOf(u.tenantId, u.id, 'Le mien')
    const theirs = await quizOf(u.tenantId, former.id, 'Le sien')
    const game = await gameOf(u.tenantId, theirs, former.id, new Date('2026-12-20T10:00:00Z'))
    await leave(u.tenantId, former.id)

    const data = await collectAccountExport(db, u.id)
    expect(data.spaces).toEqual([{ tenantId: u.tenantId, name: expect.any(String), role: 'owner', scope: 'all' }])
    expect(ids(data.quizzes)).toEqual([mine, theirs].sort())
    const exported = data.quizzes.find((quiz) => quiz.id === mine)
    expect(exported?.questions.map((question) => question.prompt)).toEqual(['Le mien 0', 'Le mien 1'])
    expect(exported?.source).toEqual({ name: 'Bibliothèque', license: 'CC0' })
    expect(data.sessions).toEqual([
      { id: game, tenantId: u.tenantId, quizTitle: 'Le sien', startedAt: new Date('2026-12-20T10:00:00Z') },
    ])
  })

  it.each(['owner', 'admin', 'member'] as const)(
    'espace partagé, rôle %s : seulement ses quiz et les parties animées par la personne',
    async (role) => {
      const team = await account()
      const u = await account()
      await join(team.tenantId, u.id, role)
      const mine = await quizOf(team.tenantId, u.id, 'Le mien')
      const theirs = await quizOf(team.tenantId, team.id, "Celui d'un collègue")
      const hostedMine = await gameOf(team.tenantId, mine, u.id)
      const hostedTheirs = await gameOf(team.tenantId, theirs, u.id)
      await gameOf(team.tenantId, mine, team.id)

      const data = await collectAccountExport(db, u.id)
      expect(data.spaces.find((space) => space.tenantId === team.tenantId)).toMatchObject({ role, scope: 'own' })
      expect(ids(data.quizzes)).toEqual([mine])
      expect(ids(data.sessions)).toEqual([hostedMine, hostedTheirs].sort())
    },
  )

  it("rien d'un espace quitté", async () => {
    const team = await account()
    const u = await account()
    await join(team.tenantId, u.id, 'admin')
    const quizId = await quizOf(team.tenantId, u.id, 'Laissé')
    await gameOf(team.tenantId, quizId, u.id)
    await db.insert(schema.apikey).values({
      id: randomUUID(),
      referenceId: u.id,
      key: randomUUID(),
      name: 'Oubliée',
      metadata: JSON.stringify({ tenantId: team.tenantId }),
      createdAt: new Date(),
      updatedAt: new Date(),
    })
    await leave(team.tenantId, u.id)

    const data = await collectAccountExport(db, u.id)
    expect(data.spaces.map((space) => space.tenantId)).toEqual([u.tenantId])
    expect(data.quizzes).toEqual([])
    expect(data.sessions).toEqual([])
    expect(data.apiKeys).toEqual([])
  })

  it('soixante parties rendues sur soixante', async () => {
    const u = await account()
    const quizId = await quizOf(u.tenantId, u.id, 'Souvent joué')
    const expected: string[] = []
    for (let i = 0; i < 60; i++) expected.push(await gameOf(u.tenantId, quizId, u.id))
    expect(ids((await collectAccountExport(db, u.id)).sessions)).toEqual(expected.sort())
  })

  it('profil, connexions, avis, clés et applications : ceux de la personne seulement, sans jeton ni empreinte', async () => {
    const u = await account()
    const other = await account()
    const at = new Date('2026-12-01T08:00:00Z')
    await db.insert(schema.oauthClient).values({
      id: randomUUID(),
      clientId: 'client-export',
      clientSecret: 'SECRET-client',
      name: 'Assistant',
      redirectUris: ['http://127.0.0.1/'],
    })
    for (const person of [u, other]) {
      await db.insert(schema.session).values({
        id: randomUUID(),
        token: `SECRET-session-${person.id}`,
        userId: person.id,
        expiresAt: at,
        createdAt: at,
        updatedAt: at,
        ipAddress: '192.0.2.7',
        userAgent: person.email,
      })
      await db
        .insert(schema.feedback)
        .values({ userId: person.id, rating: 4, comment: person.email, lang: 'fr', source: 'prompt', createdAt: at })
      await db.insert(schema.apikey).values({
        id: randomUUID(),
        referenceId: person.id,
        key: `SECRET-cle-${person.id}`,
        start: 'SECRET-debut',
        name: person.email,
        metadata: JSON.stringify({ tenantId: person.tenantId }),
        permissions: JSON.stringify({ pengou: ['quizzes:read'] }),
        createdAt: at,
        updatedAt: at,
        expiresAt: at,
      })
      await db.insert(schema.oauthConsent).values({
        id: randomUUID(),
        clientId: 'client-export',
        userId: person.id,
        referenceId: person.tenantId,
        scopes: ['quizzes:read'],
        createdAt: at,
      })
    }

    const data = await collectAccountExport(db, u.id)
    expect(data.profile).toEqual({
      name: expect.any(String),
      email: u.email,
      emailVerified: false,
      createdAt: expect.any(Date),
      termsVersion: null,
      termsAcceptedAt: null,
      lang: null,
      timeZone: null,
      signupSource: null,
      emailsOptOutAt: null,
    })
    expect(data.loginSessions).toEqual([{ createdAt: at, expiresAt: at, ipAddress: '192.0.2.7', userAgent: u.email }])
    expect(data.feedback).toEqual([{ rating: 4, comment: u.email, lang: 'fr', source: 'prompt', createdAt: at }])
    expect(data.apiKeys).toEqual([
      {
        name: u.email,
        tenantId: u.tenantId,
        permissions: ['quizzes:read'],
        createdAt: at,
        expiresAt: at,
        lastRequest: null,
      },
    ])
    expect(data.connectedApps).toEqual([
      { clientName: 'Assistant', tenantId: u.tenantId, scopes: ['quizzes:read'], createdAt: at },
    ])
    expect(JSON.stringify(data)).not.toContain('SECRET')
    expect(JSON.stringify(data)).not.toContain(other.email)
  })
})
