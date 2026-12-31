import { describe, it, expect, afterAll, beforeAll, vi } from 'vitest'
import { and, eq, sql } from 'drizzle-orm'
import { startTestDb, runMigrations, createWorkspace, deleteAccount, schema, type Invitation } from '@splootlabs/db'
import { loadConfig } from '@splootlabs/shared'
import { buildTestApp, type TestApp } from './testing/test-app.js'
import {
  createInvitation,
  removeMember,
  setMemberRole,
  withoutInvitationToken,
  type WorkspaceActor,
} from './operations/workspace.js'
import type { OpDeps } from './operations/types.js'

let ctx: Awaited<ReturnType<typeof startTestDb>>
let host: TestApp
let deps: OpDeps
let tenantId: string
let ownerId: string
let adminActor: WorkspaceActor
let ownerActor: WorkspaceActor

function actorOf(userId: string, role: WorkspaceActor['role']): WorkspaceActor {
  return {
    user: { id: userId, email: `${userId}@example.com`, name: 'Test', emailVerified: true, isAnonymous: false },
    tenantId,
    role,
  }
}

beforeAll(async () => {
  ctx = await startTestDb()
  await runMigrations(ctx.db)
  host = await buildTestApp(ctx)
  const config = loadConfig({ NODE_ENV: 'test', TENANCY_MODE: 'multi' })
  deps = { systemDb: ctx.db, appDb: ctx.appDb, config, mailEnabled: false }

  const owner = await host.signUp('ws-ops-owner@example.com')
  const workspace = await createWorkspace(ctx.db, { name: 'Espace membres', ownerId: owner.userId })
  tenantId = workspace.id
  ownerId = owner.userId
  const admin = await host.signUp('ws-ops-admin@example.com')
  await ctx.db.insert(schema.membership).values({ userId: admin.userId, tenantId, role: 'admin' })
  ownerActor = actorOf(ownerId, 'owner')
  adminActor = actorOf(admin.userId, 'admin')
}, 120_000)

afterAll(async () => {
  await host?.app.close()
  await ctx?.stop()
})

describe('opérations sur les membres', () => {
  it('setMemberRole refuse à un administrateur de toucher un propriétaire', async () => {
    expect(await setMemberRole(deps, adminActor, ownerId, { role: 'member' })).toEqual({
      ok: false,
      failure: { status: 403, error: 'Seul un owner peut gérer les rôles owner.' },
    })
  })

  it('removeMember refuse de retirer le dernier propriétaire', async () => {
    expect(await removeMember(deps, ownerActor, ownerId)).toMatchObject({ ok: false, failure: { status: 409 } })
  })
})

describe('opérations sur un membre promu au même moment par la suppression du compte du propriétaire', () => {
  let n = 0

  /** Lance `act` sur le successeur alors que `deleteAccount` vient de le promouvoir sans avoir validé. */
  async function duringHandover<T>(act: (leaving: WorkspaceActor, successorId: string) => Promise<T>) {
    const leavingId = crypto.randomUUID()
    const successorId = crypto.randomUUID()
    for (const id of [leavingId, successorId]) {
      await ctx.db.insert(schema.user).values({ id, name: 'Course', email: `course-${++n}@example.com` })
    }
    const space = await createWorkspace(ctx.db, { name: 'Course', ownerId: leavingId })
    await ctx.db.insert(schema.membership).values({ userId: successorId, tenantId: space.id, role: 'member' })
    const expiresAt = new Date(Date.now() + 60_000)
    await ctx.db.insert(schema.verification).values({ id: leavingId, identifier: 'x', value: leavingId, expiresAt })

    const waitForBlocked = (count: number) =>
      vi.waitFor(
        async () => {
          const rows = (await ctx.db.execute(
            sql`select count(*)::int as n from pg_locks where not granted`,
          )) as unknown as Array<{ n: number }>
          expect(rows[0]?.n).toBe(count)
        },
        { timeout: 10_000, interval: 20 },
      )
    let deletion: ReturnType<typeof deleteAccount> | undefined
    let action: Promise<T> | undefined
    await ctx.db.transaction(async (tx) => {
      // La suppression s'arrête sur ce jeton, une fois le successeur promu.
      await tx.select().from(schema.verification).where(eq(schema.verification.id, leavingId)).for('update')
      const choice = { successors: { [space.id]: successorId }, confirmedWipes: [] }
      deletion = deleteAccount(ctx.db, leavingId, { tenancyMode: 'multi', signupClosed: false }, choice)
      deletion.catch(() => {})
      await waitForBlocked(1)
      action = act({ ...actorOf(leavingId, 'owner'), tenantId: space.id }, successorId)
      action.catch(() => {})
      await waitForBlocked(2)
    })
    expect(await deletion).toEqual({ ok: true, wipedTenantIds: [] })
    const result = await action
    const owners = await ctx.db
      .select({ userId: schema.membership.userId })
      .from(schema.membership)
      .where(and(eq(schema.membership.tenantId, space.id), eq(schema.membership.role, 'owner')))
    expect(owners).toEqual([{ userId: successorId }])
    return result
  }

  it("removeMember : 409, l'espace garde un propriétaire", async () => {
    expect(await duringHandover((leaving, id) => removeMember(deps, leaving, id))).toMatchObject({
      ok: false,
      failure: { status: 409 },
    })
  })

  it("setMemberRole : 409, l'espace garde un propriétaire", async () => {
    expect(await duringHandover((leaving, id) => setMemberRole(deps, leaving, id, { role: 'admin' }))).toMatchObject({
      ok: false,
      failure: { status: 409 },
    })
  })
})

describe('createInvitation : rôle', () => {
  const silent = { info() {}, warn() {}, error() {} }

  it('refuse un rôle présent mais invalide, owner compris, sans rien créer', async () => {
    for (const role of ['owner', 'chef', '', 42, ['admin']]) {
      expect(
        await createInvitation({ ...deps, mailLogger: silent }, ownerActor, { email: 'role@example.com', role }),
        String(role),
      ).toEqual({ ok: false, failure: { status: 400, error: 'Rôle invalide (admin ou member attendu).' } })
    }
    const rows = await ctx.db.select().from(schema.invitation).where(eq(schema.invitation.email, 'role@example.com'))
    expect(rows).toEqual([])
  })

  it('donne member à un rôle absent ou null et garde un rôle valide', async () => {
    const absent = await createInvitation({ ...deps, mailLogger: silent }, ownerActor, {
      email: 'sans-role@example.com',
    })
    expect(absent).toMatchObject({ ok: true, value: { invitation: { role: 'member' } } })
    const nul = await createInvitation({ ...deps, mailLogger: silent }, ownerActor, {
      email: 'role-null@example.com',
      role: null,
    })
    expect(nul).toMatchObject({ ok: true, value: { invitation: { role: 'member' } } })
    const admin = await createInvitation({ ...deps, mailLogger: silent }, ownerActor, {
      email: 'admin-invite@example.com',
      role: 'admin',
    })
    expect(admin).toMatchObject({ ok: true, value: { invitation: { role: 'admin' } } })
  })

  it("vérifie l'adresse avant le rôle", async () => {
    expect(
      await createInvitation({ ...deps, mailLogger: silent }, ownerActor, { email: 'pas-une-adresse', role: 'owner' }),
    ).toEqual({ ok: false, failure: { status: 400, error: 'E-mail invalide.' } })
  })
})

describe('withoutInvitationToken', () => {
  it("retire le jeton et rien d'autre", () => {
    const invitation = {
      id: 'inv-1',
      email: 'invite@example.com',
      role: 'member',
      status: 'pending',
      invitedBy: ownerId,
      expiresAt: new Date(),
      createdAt: new Date(),
      emailedAt: null,
    } as unknown as Omit<Invitation, 'token'>
    const out = withoutInvitationToken({ invitation: { ...invitation, token: 'secret' }, emailSent: true })
    expect(JSON.stringify(out)).not.toContain('secret')
    expect(out).toMatchObject({ emailSent: true, invitation: { email: invitation.email } })
  })
})
