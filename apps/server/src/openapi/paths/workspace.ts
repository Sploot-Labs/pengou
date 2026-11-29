import { EXAMPLE_IDS, INVITATION_DAYS } from '../components.js'
import { errorResponse, json, jsonResponse, pathParameter, schemaRef, text } from '../helpers.js'
import { operation } from '../operation.js'
import type { Paths } from '../types.js'

const tenantId = pathParameter(
  'tenantId',
  "Identifiant de l'espace : obligatoirement celui de la clé, que rend `GET /api/whoami` (`workspace.tenantId`).",
  { type: 'string', format: 'uuid' },
)
const userId = pathParameter('userId', 'Identifiant du membre (champ `userId` de la liste des membres).', {
  type: 'string',
})
const invitationId = pathParameter('id', "Identifiant de l'invitation (champ `id`).", {
  type: 'string',
  format: 'uuid',
})

const BAD_TENANT = errorResponse("L'identifiant d'espace n'a pas la forme d'un UUID.", {
  error: 'Identifiant de workspace invalide.',
})
const MEMBER_NOT_FOUND = errorResponse("Cet utilisateur n'est pas membre de l'espace.", {
  error: 'Membre introuvable.',
})
const INVITATION_NOT_FOUND = errorResponse("Aucune invitation en attente avec cet identifiant dans l'espace.", {
  error: 'Invitation en attente introuvable.',
})

const MANAGERS =
  "Ces routes demandent `workspace:manage`, que seuls un propriétaire ou un administrateur de l'espace exercent."

const INVITATION_EXAMPLE = {
  id: EXAMPLE_IDS.invitation,
  tenantId: EXAMPLE_IDS.tenant,
  email: 'collegue@example.org',
  role: 'member',
  invitedBy: EXAMPLE_IDS.user,
  status: 'pending',
  expiresAt: '2026-11-21T10:26:34.951Z',
  acceptedAt: null,
  emailedAt: '2026-11-14T10:26:35.208Z',
  createdAt: '2026-11-14T10:26:34.951Z',
}

const SENT_EXAMPLE = {
  invitation: { ...INVITATION_EXAMPLE, token: '66623871ff0e44f2942663b76578d8d6' },
  emailSent: true,
}

const SENDING = (baseUrl: string) =>
  text(
    `L'invitation est valable ${INVITATION_DAYS} jours. Sur une instance qui envoie des e-mails, elle part aussitôt à l'adresse invitée : \`emailSent\` dit si l'envoi a réussi. La réponse porte toujours le jeton, et le lien \`${baseUrl}/invitations/<jeton>\` peut aussi être transmis à la main.`,
    'Les créations et les renvois sont limités à 20 par heure et par utilisateur.',
  )

export function workspacePaths(baseUrl: string): Paths {
  return {
    '/api/workspaces/{tenantId}/members': {
      get: operation({
        operationId: 'listMembers',
        tag: 'Espace de travail',
        scopes: ['workspace:manage'],
        summary: "Lister les membres de l'espace",
        description: text("Rend les membres de l'espace avec leur rôle, du plus ancien au plus récent.", MANAGERS),
        parameters: [tenantId],
        responses: {
          '200': jsonResponse(
            "Membres de l'espace.",
            {
              type: 'object',
              required: ['members'],
              properties: { members: { type: 'array', items: schemaRef('Membre') } },
            },
            {
              members: [
                {
                  userId: EXAMPLE_IDS.user,
                  email: 'ada@example.org',
                  name: 'Ada',
                  role: 'owner',
                  createdAt: '2026-10-02T08:30:12.004Z',
                },
                {
                  userId: EXAMPLE_IDS.otherUser,
                  email: 'collegue@example.org',
                  name: 'Charles',
                  role: 'member',
                  createdAt: '2026-11-14T11:02:47.316Z',
                },
              ],
            },
          ),
          '400': BAD_TENANT,
        },
        forbidden: 'AccesRefuseEspace',
      }),
    },
    '/api/workspaces/{tenantId}/members/{userId}': {
      patch: operation({
        operationId: 'updateMemberRole',
        tag: 'Espace de travail',
        scopes: ['workspace:manage'],
        summary: "Changer le rôle d'un membre",
        description: text(
          "Donne au membre le rôle `owner`, `admin` ou `member`. Seul un propriétaire peut nommer ou rétrograder un propriétaire, et le dernier propriétaire de l'espace ne peut pas être rétrogradé.",
          "Un membre qui perd le droit de gérer l'espace voit ses invitations en attente révoquées.",
          MANAGERS,
        ),
        parameters: [tenantId, userId],
        requestBody: { required: true, content: json(schemaRef('ChangementDeRole'), { role: 'admin' }) },
        responses: {
          '200': jsonResponse('Rôle enregistré.', schemaRef('RoleAttribue'), {
            userId: EXAMPLE_IDS.otherUser,
            role: 'admin',
          }),
          '400': errorResponse("Rôle absent ou inconnu, ou identifiant d'espace invalide.", {
            error: 'Rôle invalide (owner, admin ou member attendu).',
          }),
          '404': MEMBER_NOT_FOUND,
          '409': errorResponse("Le membre visé est le dernier propriétaire de l'espace.", {
            error: 'Impossible de rétrograder le dernier owner du workspace.',
          }),
        },
        forbidden: 'AccesRefuseMembre',
      }),
      delete: operation({
        operationId: 'removeMember',
        tag: 'Espace de travail',
        scopes: ['workspace:manage'],
        summary: "Retirer un membre de l'espace",
        description: text(
          "Retire le membre de l'espace. Ses invitations en attente sont révoquées, et ses clés API et applications connectées liées à cet espace sont supprimées : elles ne reviennent pas s'il est invité de nouveau. Ses quiz restent dans l'espace.",
          'Seul un propriétaire peut retirer un propriétaire, et le dernier propriétaire ne peut pas être retiré.',
          MANAGERS,
        ),
        parameters: [tenantId, userId],
        responses: {
          '200': jsonResponse('Membre retiré.', schemaRef('Ok'), { ok: true }),
          '400': BAD_TENANT,
          '404': MEMBER_NOT_FOUND,
          '409': errorResponse("Le membre visé est le dernier propriétaire de l'espace.", {
            error: 'Impossible de retirer le dernier owner du workspace.',
          }),
        },
        forbidden: 'AccesRefuseRetrait',
      }),
    },
    '/api/workspaces/{tenantId}/invitations': {
      get: operation({
        operationId: 'listInvitations',
        tag: 'Espace de travail',
        scopes: ['workspace:manage'],
        summary: 'Lister les invitations en attente',
        description: text(
          "Rend les invitations de l'espace qui n'ont été ni acceptées ni révoquées, expirées comprises. Les jetons n'y figurent pas : un jeton n'est rendu qu'à la création et au renvoi.",
          MANAGERS,
        ),
        parameters: [tenantId],
        responses: {
          '200': jsonResponse(
            'Invitations en attente.',
            {
              type: 'object',
              required: ['invitations'],
              properties: { invitations: { type: 'array', items: schemaRef('Invitation') } },
            },
            { invitations: [INVITATION_EXAMPLE] },
          ),
          '400': BAD_TENANT,
        },
        forbidden: 'AccesRefuseEspace',
      }),
      post: operation({
        operationId: 'createInvitation',
        tag: 'Espace de travail',
        scopes: ['workspace:manage'],
        summary: "Inviter une personne dans l'espace",
        description: text(
          "Crée une invitation pour l'adresse donnée, avec le rôle `admin` ou `member` (`member` si le champ est absent ou `null`). Tout autre rôle est refusé (400), `owner` compris : la propriété d'un espace ne se donne pas par invitation, nommez propriétaire un membre existant.",
          SENDING(baseUrl),
          MANAGERS,
        ),
        parameters: [tenantId],
        requestBody: {
          required: true,
          content: json(schemaRef('NouvelleInvitation'), { email: 'collegue@example.org', role: 'member' }),
        },
        responses: {
          '201': jsonResponse('Invitation créée.', schemaRef('InvitationEnvoyee'), SENT_EXAMPLE),
          '400': {
            description:
              "Adresse invalide, ou domaine qui ne peut pas recevoir d'e-mails (sur une instance qui le vérifie), rôle présent mais autre que `admin` ou `member` (`owner` compris), ou identifiant d'espace invalide.",
            content: {
              'application/json': {
                schema: schemaRef('Erreur'),
                examples: {
                  email: { summary: 'Adresse invalide', value: { error: 'E-mail invalide.' } },
                  role: { summary: 'Rôle invalide', value: { error: 'Rôle invalide (admin ou member attendu).' } },
                },
              },
            },
          },
        },
        forbidden: 'AccesRefuseEspaceEcriture',
        rateLimited: 'LimiteDeDebitInvitations',
      }),
    },
    '/api/workspaces/{tenantId}/invitations/{id}/resend': {
      post: operation({
        operationId: 'resendInvitation',
        tag: 'Espace de travail',
        scopes: ['workspace:manage'],
        summary: 'Renvoyer une invitation',
        description: text(
          `Donne à l'invitation en attente un nouveau jeton et ${INVITATION_DAYS} nouveaux jours de validité, puis la renvoie par e-mail. L'ancien lien cesse de fonctionner, et l'invitation passe au nom du propriétaire de la clé.`,
          SENDING(baseUrl),
          "La requête n'a pas de corps : ne lui donnez pas d'en-tête `content-type: application/json`, qui ferait refuser un corps vide (400).",
          MANAGERS,
        ),
        parameters: [tenantId, invitationId],
        responses: {
          '200': jsonResponse('Invitation renvoyée.', schemaRef('InvitationEnvoyee'), SENT_EXAMPLE),
          '400': BAD_TENANT,
          '404': INVITATION_NOT_FOUND,
        },
        forbidden: 'AccesRefuseEspaceEcriture',
        rateLimited: 'LimiteDeDebitInvitations',
      }),
    },
    '/api/workspaces/{tenantId}/invitations/{id}': {
      delete: operation({
        operationId: 'revokeInvitation',
        tag: 'Espace de travail',
        scopes: ['workspace:manage'],
        summary: 'Révoquer une invitation',
        description: text("Révoque l'invitation en attente : son lien cesse de fonctionner.", MANAGERS),
        parameters: [tenantId, invitationId],
        responses: {
          '200': jsonResponse('Invitation révoquée.', schemaRef('Ok'), { ok: true }),
          '400': BAD_TENANT,
          '404': INVITATION_NOT_FOUND,
        },
        forbidden: 'AccesRefuseEspaceEcriture',
      }),
    },
  }
}
