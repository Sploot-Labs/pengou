import { EXAMPLE_IDS } from '../components.js'
import { jsonResponse, schemaRef, text } from '../helpers.js'
import { operation } from '../operation.js'
import type { Paths } from '../types.js'

export function accountPaths(): Paths {
  return {
    '/api/whoami': {
      get: operation({
        operationId: 'getWhoami',
        tag: 'Compte',
        scopes: [],
        summary: "Vérifier la clé et voir ce qu'elle permet",
        description: text(
          "Rend le propriétaire de la clé, l'espace auquel elle est liée avec son rôle actuel dans cet espace, les permissions effectivement exercées et la date d'expiration de la clé.",
          "C'est le bon premier appel : il répond à toute clé valide, sans permission particulière. L'identifiant d'espace qu'il rend (`workspace.tenantId`) sert aux routes de l'espace de travail.",
          "Les permissions rendues sont celles de la clé que le rôle actuel permet : la permission `workspace:manage` d'un utilisateur devenu simple membre n'y figure plus.",
        ),
        responses: {
          '200': jsonResponse('Identité de la clé.', schemaRef('Identite'), {
            user: { id: EXAMPLE_IDS.user, email: 'ada@example.org', name: 'Ada' },
            via: 'api-key',
            workspace: { tenantId: EXAMPLE_IDS.tenant, role: 'owner' },
            scopes: ['quizzes:read', 'quizzes:write'],
            expiresAt: '2027-02-11T19:22:48.747Z',
          }),
        },
        forbidden: 'ConditionsAAccepter',
      }),
    },
  }
}
