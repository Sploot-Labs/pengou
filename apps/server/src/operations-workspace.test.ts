import { describe, it, expect, afterAll, beforeAll } from 'vitest'
import { eq } from 'drizzle-orm'
import { startTestDb, runMigrations, createWorkspace, schema, type Invitation } from '@splootlabs/db'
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
