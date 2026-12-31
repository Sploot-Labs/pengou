import type { Scope } from '@splootlabs/shared'

const read: readonly Scope[] = ['quizzes:read']
const write: readonly Scope[] = ['quizzes:write']
const library: readonly Scope[] = ['library:read']
const libraryToQuiz: readonly Scope[] = ['library:read', 'quizzes:write']
const reports: readonly Scope[] = ['reports:read']
const manage: readonly Scope[] = ['workspace:manage']

/**
 * Inventaire des routes `/api` (hors `/api/auth/*` et `HEAD`) : "MÉTHODE chemin" vers les permissions
 * qu'une clé API doit avoir, ou `null` pour une route qui n'est pas ouverte aux clés : route publique
 * (elle répond à une clé comme à un appelant anonyme) ou réservée à la session (`requireUser` refuse la
 * clé). Toute route ajoutée doit être déclarée ici, ce que `route-inventory.test.ts` impose.
 */
export const ROUTE_INVENTORY: Record<string, readonly Scope[] | null> = {
  'GET /api/whoami': [],

  'GET /api/quizzes': read,
  'GET /api/quizzes/:id': read,
  'GET /api/quizzes/:quizId/questions': read,

  'POST /api/quizzes': write,
  'PATCH /api/quizzes/:id': write,
  'POST /api/quizzes/:id/archive': write,
  'POST /api/quizzes/:id/restore': write,
  'DELETE /api/quizzes/:id': write,
  'POST /api/quizzes/:quizId/questions': write,
  'PATCH /api/quizzes/:quizId/questions/:questionId': write,
  'DELETE /api/quizzes/:quizId/questions/:questionId': write,
  'PUT /api/quizzes/:quizId/questions/order': write,

  'GET /api/library/meta': library,
  'GET /api/library/quizzes': library,
  'GET /api/library/quizzes/:id': library,
  'GET /api/library/questions': library,
  'POST /api/library/draw': library,
  'POST /api/library/quizzes/:id/duplicate': libraryToQuiz,
  'POST /api/library/compose': libraryToQuiz,

  'POST /api/media': ['media:write'],

  'GET /api/sessions': reports,
  'GET /api/sessions/:sessionId': reports,
  'GET /api/sessions/:sessionId/export.csv': reports,

  'GET /api/workspaces/:tenantId/members': manage,
  'PATCH /api/workspaces/:tenantId/members/:userId': manage,
  'DELETE /api/workspaces/:tenantId/members/:userId': manage,
  'GET /api/workspaces/:tenantId/invitations': manage,
  'POST /api/workspaces/:tenantId/invitations': manage,
  'POST /api/workspaces/:tenantId/invitations/:id/resend': manage,
  'DELETE /api/workspaces/:tenantId/invitations/:id': manage,

  'GET /api/auth-features': null,
  'GET /api/openapi.json': null,
  'GET /api/api-keys': null,
  'POST /api/api-keys': null,
  'DELETE /api/api-keys/:id': null,
  'GET /api/oauth/consent-request': null,
  'POST /api/oauth/consent': null,
  'GET /api/connected-apps': null,
  'DELETE /api/connected-apps/:id': null,
  'GET /api/me': null,
  'PATCH /api/me/preferences': null,
  'GET /api/account/deletion': null,
  'POST /api/account/delete': null,
  'GET /api/account/export': null,
  'GET /api/feedback/status': null,
  'POST /api/feedback/dismiss': null,
  'POST /api/feedback': null,
  'GET /api/feedback/email/:token': null,
  'POST /api/feedback/email/:token': null,
  'POST /api/emails/unsubscribe': null,
  'GET /api/legal': null,
  'POST /api/legal/accept': null,
  'POST /api/quizzes/example': null,
  'GET /api/workspaces': null,
  'POST /api/workspaces': null,
  'GET /api/invitations/:token': null,
  'POST /api/invitations/:token/accept': null,
  'POST /api/demo': null,
}
