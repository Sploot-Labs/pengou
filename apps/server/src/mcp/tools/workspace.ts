import { z } from 'zod'
import {
  createInvitation,
  listInvitations,
  listMembers,
  removeMember,
  resendInvitation,
  revokeInvitation,
  setMemberRole,
  withoutInvitationToken,
  type InvitationSendResult,
} from '../../operations/workspace.js'
import { fail, ok, type OpResult } from '../../operations/types.js'
import type { ToolContext, ToolDef } from '../tooling.js'

const READ = { readOnlyHint: true, openWorldHint: false } as const
const IDEMPOTENT = { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false } as const
const DESTRUCTIVE = { readOnlyHint: false, destructiveHint: true, openWorldHint: false } as const
// L'e-mail d'invitation part vers un tiers : l'outil touche le monde extérieur.
const SENDS_MAIL = { readOnlyHint: false, destructiveHint: false, openWorldHint: true } as const

const userId = z.string().describe('User ID (userId field returned by list_members).')
const invitationId = z.string().describe('Invitation ID (id field returned by list_invitations).')

/** Les deux outils d'envoi n'existent que si Pengou peut envoyer des e-mails. */
const mailEnabled = (ctx: ToolContext): boolean => ctx.deps.mailer?.enabled === true

/**
 * Passe par la limite partagée avec REST (20 par heure et par utilisateur), puis lance l'envoi. Le
 * jeton de l'invitation est un secret porteur : il est retiré avant que le résultat ne quitte l'outil.
 */
async function limited(
  ctx: ToolContext,
  send: () => Promise<OpResult<InvitationSendResult>>,
): Promise<OpResult<unknown>> {
  if (await ctx.deps.invitationLimiter(ctx.request)) {
    return fail(429, "Trop d'invitations envoyées en une heure. Réessayez plus tard.")
  }
  const result = await send()
  return result.ok ? ok(withoutInvitationToken(result.value)) : result
}

export const workspaceTools: readonly ToolDef[] = [
  {
    name: 'list_members',
    title: 'List workspace members',
    description: 'Lists the workspace members with their role (owner, admin or member). Returns { members }.',
    scopes: ['workspace:manage'],
    annotations: READ,
    run: (ctx) => listMembers(ctx.deps, ctx.workspaceActor),
  },
  {
    name: 'list_invitations',
    title: 'List pending invitations',
    description:
      'Lists the pending invitations of the workspace. Returns { invitations }. The token of an invitation is never returned: it only travels in the link sent by email.',
    scopes: ['workspace:manage'],
    annotations: READ,
    run: (ctx) => listInvitations(ctx.deps, ctx.workspaceActor),
  },
  {
    name: 'set_member_role',
    title: 'Change a member role',
    description:
      'Changes the role of a workspace member. Only an owner can promote or demote an owner, and the last owner cannot be demoted. Returns { userId, role }.',
    scopes: ['workspace:manage'],
    input: z.object({ userId, role: z.enum(['owner', 'admin', 'member']).describe('New role.') }),
    annotations: IDEMPOTENT,
    run: (ctx, input: { userId: string; role: string }) =>
      setMemberRole(ctx.deps, ctx.workspaceActor, input.userId, { role: input.role }),
  },
  {
    name: 'remove_member',
    title: 'Remove a workspace member',
    description:
      'Removes a member from the workspace and revokes their pending invitations. Only an owner can remove an owner, and the last owner cannot be removed. This cannot be undone: the member has to be invited again.',
    scopes: ['workspace:manage'],
    input: z.object({ userId }),
    annotations: DESTRUCTIVE,
    run: (ctx, input: { userId: string }) => removeMember(ctx.deps, ctx.workspaceActor, input.userId),
  },
  {
    name: 'invite_member',
    title: 'Invite a member',
    description:
      'Invites a person to the workspace: Pengou sends them an email with the invitation link. Returns { invitation, emailSent } without the token, which neither you nor this tool can see. Role admin or member (member by default). Limited to 20 invitations per hour, including resends. If your own email address is not confirmed, the invitation is created but the email is not sent (emailSkipped).',
    scopes: ['workspace:manage'],
    input: z.object({
      email: z.string().describe('Email address of the person to invite.'),
      role: z.enum(['admin', 'member']).optional().describe('Role offered (member by default).'),
    }),
    annotations: SENDS_MAIL,
    available: mailEnabled,
    run: (ctx, input: { email: string; role?: string }) =>
      limited(ctx, () => createInvitation(ctx.deps, ctx.workspaceActor, input)),
  },
  {
    name: 'resend_invitation',
    title: 'Resend an invitation',
    description:
      'Sends the email of a pending invitation again with a new link, which invalidates the previous one. Returns { invitation, emailSent } without the token. Counts toward the limit of 20 invitations per hour.',
    scopes: ['workspace:manage'],
    input: z.object({ invitationId }),
    annotations: SENDS_MAIL,
    available: mailEnabled,
    run: (ctx, input: { invitationId: string }) =>
      limited(ctx, () => resendInvitation(ctx.deps, ctx.workspaceActor, input.invitationId)),
  },
  {
    name: 'revoke_invitation',
    title: 'Revoke an invitation',
    description:
      'Revokes a pending invitation: its link stops working. This cannot be undone, the person has to be invited again.',
    scopes: ['workspace:manage'],
    input: z.object({ invitationId }),
    annotations: DESTRUCTIVE,
    run: (ctx, input: { invitationId: string }) => revokeInvitation(ctx.deps, ctx.workspaceActor, input.invitationId),
  },
]
