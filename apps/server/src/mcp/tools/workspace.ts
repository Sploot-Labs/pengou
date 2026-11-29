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

const userId = z.string().describe("Identifiant de l'utilisateur (champ userId rendu par list_members).")
const invitationId = z.string().describe("Identifiant de l'invitation (champ id rendu par list_invitations).")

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
    title: "Lister les membres de l'espace",
    description: "Liste les membres de l'espace avec leur rôle (owner, admin ou member). Rend { members }.",
    scopes: ['workspace:manage'],
    annotations: READ,
    run: (ctx) => listMembers(ctx.deps, ctx.workspaceActor),
  },
  {
    name: 'list_invitations',
    title: 'Lister les invitations en attente',
    description:
      "Liste les invitations en attente de l'espace. Rend { invitations }. Le jeton d'une invitation n'est jamais rendu : il ne circule que dans le lien envoyé par e-mail.",
    scopes: ['workspace:manage'],
    annotations: READ,
    run: (ctx) => listInvitations(ctx.deps, ctx.workspaceActor),
  },
  {
    name: 'set_member_role',
    title: "Changer le rôle d'un membre",
    description:
      "Change le rôle d'un membre de l'espace. Seul un propriétaire peut promouvoir ou rétrograder un propriétaire, et le dernier propriétaire ne peut pas être rétrogradé. Rend { userId, role }.",
    scopes: ['workspace:manage'],
    input: z.object({ userId, role: z.enum(['owner', 'admin', 'member']).describe('Nouveau rôle.') }),
    annotations: IDEMPOTENT,
    run: (ctx, input: { userId: string; role: string }) =>
      setMemberRole(ctx.deps, ctx.workspaceActor, input.userId, { role: input.role }),
  },
  {
    name: 'remove_member',
    title: "Retirer un membre de l'espace",
    description:
      "Retire un membre de l'espace et révoque ses invitations en attente. Seul un propriétaire peut retirer un propriétaire, et le dernier propriétaire ne peut pas être retiré. Irréversible : le membre devra être invité de nouveau.",
    scopes: ['workspace:manage'],
    input: z.object({ userId }),
    annotations: DESTRUCTIVE,
    run: (ctx, input: { userId: string }) => removeMember(ctx.deps, ctx.workspaceActor, input.userId),
  },
  {
    name: 'invite_member',
    title: 'Inviter un membre',
    description:
      "Invite une personne dans l'espace : Pengou lui envoie un e-mail contenant le lien d'invitation. Rend { invitation, emailSent } sans le jeton, que ni vous ni cet outil ne voyez. Rôle admin ou member (member par défaut). Limité à 20 invitations par heure, renvois compris. Si votre propre adresse n'est pas confirmée, l'invitation est créée mais l'e-mail ne part pas (emailSkipped).",
    scopes: ['workspace:manage'],
    input: z.object({
      email: z.string().describe('Adresse e-mail de la personne à inviter.'),
      role: z.enum(['admin', 'member']).optional().describe('Rôle proposé (member par défaut).'),
    }),
    annotations: SENDS_MAIL,
    available: mailEnabled,
    run: (ctx, input: { email: string; role?: string }) =>
      limited(ctx, () => createInvitation(ctx.deps, ctx.workspaceActor, input)),
  },
  {
    name: 'resend_invitation',
    title: 'Renvoyer une invitation',
    description:
      "Renvoie l'e-mail d'une invitation en attente avec un nouveau lien, ce qui invalide l'ancien. Rend { invitation, emailSent } sans le jeton. Compte dans la limite de 20 invitations par heure.",
    scopes: ['workspace:manage'],
    input: z.object({ invitationId }),
    annotations: SENDS_MAIL,
    available: mailEnabled,
    run: (ctx, input: { invitationId: string }) =>
      limited(ctx, () => resendInvitation(ctx.deps, ctx.workspaceActor, input.invitationId)),
  },
  {
    name: 'revoke_invitation',
    title: 'Révoquer une invitation',
    description:
      'Révoque une invitation en attente : son lien cesse de fonctionner. Irréversible, il faut inviter de nouveau.',
    scopes: ['workspace:manage'],
    input: z.object({ invitationId }),
    annotations: DESTRUCTIVE,
    run: (ctx, input: { invitationId: string }) => revokeInvitation(ctx.deps, ctx.workspaceActor, input.invitationId),
  },
]
