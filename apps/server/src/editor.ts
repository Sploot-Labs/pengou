import type { FastifyInstance } from 'fastify'
import type { Db } from '@splootlabs/db'
import { createApiKeyService, hasOAuthProvider, type Auth } from '@splootlabs/auth'
import type { AppConfig } from '@splootlabs/shared'
import type { Mailer } from '@splootlabs/mail'
import { registerRequireUser } from './require-user.js'
import { registerWhoamiRoute } from './routes/whoami.js'
import { registerPreferencesRoutes } from './routes/preferences.js'
import { registerAccountRoutes } from './routes/account.js'
import { registerFeedbackRoutes } from './routes/feedback.js'
import { registerFeedbackEmailRoutes } from './routes/feedback-email.js'
import { registerOpenApiRoute } from './routes/openapi.js'
import { registerQuizRoutes } from './routes/quizzes.js'
import { registerQuestionRoutes } from './routes/questions.js' // Task 5
import { registerReportRoutes } from './routes/sessions.js'
import { registerWorkspaceRoutes } from './routes/workspaces.js' // Slice 3a
import { registerMemberRoutes } from './routes/members.js' // Slice 3b
import { registerInvitationRoutes, type InvitationDeps } from './routes/invitations.js' // Slice 3b
import { registerLibraryRoutes } from './routes/library.js' // Bibliothèque de questions
import { registerMediaRoutes } from './routes/media.js'
import { registerUploads } from './uploads.js'
import { registerDemoRoutes } from './routes/demo.js'
import { registerApiKeyRoutes } from './routes/api-keys.js'
import { registerConnectedAppRoutes } from './routes/connected-apps.js'
import { registerOAuthConsentRoutes } from './routes/oauth-consent.js'
import { registerOAuthDiscovery } from './oauth-discovery.js'
import { createInvitationLimiter } from './operations/workspace.js'
import { registerMcp } from './mcp/route.js'

export function registerEditor(
  app: FastifyInstance,
  // `mailer` et les options d'envoi servent aux routes d'invitation ; sans mailer, l'envoi est
  // désactivé (routes de test qui n'en ont pas besoin).
  // `now` : horloge de la partie de démonstration et de l'expiration des jetons sur /mcp (tests).
  deps: {
    systemDb: Db
    appDb: Db
    auth: Auth
    config: AppConfig
    mailer?: Mailer
    now?: () => number
    /** Copie du quiz de démonstration, injectable (tests). */
    demoCopyQuiz?: (tenantId: string, ownerId: string) => Promise<string>
  } & Pick<InvitationDeps, 'mailLogger' | 'resolver' | 'invitationRateLimit'>,
): void {
  // Clés API : service construit seulement si l'accès est activé (API_KEYS_ENABLED). Sinon la garde
  // refuse tout en-tête `Authorization: Bearer` (401), sans jamais se replier sur le cookie.
  const apiKeys = deps.config.access.apiKeys ? createApiKeyService(deps.systemDb, deps.auth) : undefined
  registerRequireUser(app, deps.auth, deps.config.legal?.termsVersion ?? null, {
    systemDb: deps.systemDb,
    apiKeys,
    rateLimitPerMinute: deps.config.access.rateLimitPerMinute,
  })
  registerWhoamiRoute(app)
  registerPreferencesRoutes(app, { systemDb: deps.systemDb })
  // Suppression du compte par son titulaire (session seule, ouverte malgré des CGU en attente).
  registerAccountRoutes(app, {
    systemDb: deps.systemDb,
    auth: deps.auth,
    config: deps.config,
    mailer: deps.mailer,
    mailLogger: deps.mailLogger ?? app.log,
  })
  // Avis des utilisateurs : encart de l'accueil, refus et envoi (session seule).
  registerFeedbackRoutes(app, {
    systemDb: deps.systemDb,
    config: deps.config,
    mailer: deps.mailer,
    mailLogger: deps.mailLogger ?? app.log,
    now: deps.now,
  })
  // Avis depuis l'e-mail et désinscription en un clic : routes publiques portées par un jeton.
  registerFeedbackEmailRoutes(app, {
    systemDb: deps.systemDb,
    config: deps.config,
    mailer: deps.mailer,
    mailLogger: deps.mailLogger ?? app.log,
    now: deps.now,
  })
  // Description OpenAPI de l'API ouverte aux clés : publique, absente (404) quand les clés sont désactivées.
  if (deps.config.access.apiKeys) registerOpenApiRoute(app, deps.config)
  const routeDeps = { systemDb: deps.systemDb, appDb: deps.appDb, config: deps.config }
  // Limite d'un quiz sans adresse confirmée : active seulement si l'envoi d'e-mails l'est.
  const quotaDeps = { ...routeDeps, mailEnabled: deps.mailer?.enabled === true }
  registerQuizRoutes(app, quotaDeps)
  registerQuestionRoutes(app, routeDeps) // Task 5
  registerReportRoutes(app, routeDeps)
  registerWorkspaceRoutes(app, routeDeps) // Slice 3a : gestion des workspaces
  registerMemberRoutes(app, routeDeps) // Slice 3b : gestion des membres
  // Limite des invitations construite une fois : REST et MCP partagent le même compteur.
  const invitationLimiter = createInvitationLimiter(app, deps.invitationRateLimit ?? deps.config.nodeEnv !== 'test')
  const mailLogger = deps.mailLogger ?? app.log
  registerInvitationRoutes(app, {
    ...routeDeps,
    mailer: deps.mailer,
    mailLogger,
    resolver: deps.resolver,
    invitationLimiter,
  }) // Slice 3b : invitations, envoyées par e-mail
  // Gestion des clés par l'hôte connecté (session seule) : absente quand les clés sont désactivées.
  if (apiKeys) registerApiKeyRoutes(app, { ...quotaDeps, apiKeys })
  // Serveur d'autorisation OAuth du MCP et ressource /mcp : découverte, écran de consentement et
  // route MCP, seulement si le fournisseur est réellement chargé (MCP actif et BETTER_AUTH_URL en
  // HTTPS ou sur bouclage).
  if (deps.config.access.mcp && hasOAuthProvider(deps.auth)) {
    registerOAuthDiscovery(app, { auth: deps.auth, config: deps.config })
    registerOAuthConsentRoutes(app, { ...quotaDeps, auth: deps.auth })
    registerConnectedAppRoutes(app, quotaDeps)
    const now = deps.now
    registerMcp(app, {
      ...quotaDeps,
      mailer: deps.mailer,
      mailLogger,
      resolver: deps.resolver,
      auth: deps.auth,
      termsVersion: deps.config.legal?.termsVersion ?? null,
      invitationLimiter,
      now: now ? () => new Date(now()) : undefined,
    })
  }
  registerLibraryRoutes(app, quotaDeps) // Bibliothèque de questions
  registerMediaRoutes(app, quotaDeps) // images de question
  registerUploads(app, deps.config.mediaDir) // service en lecture seule des images envoyées
  // Partie de démonstration sans compte.
  registerDemoRoutes(app, { ...routeDeps, auth: deps.auth, now: deps.now, copyQuiz: deps.demoCopyQuiz })
}
// NOTE : les routes 3b (membres/invitations) sont enregistrées ci-dessus ; leurs fichiers sont
// livrés dans le même chantier. Voir routes/members.ts, routes/invitations.ts, require-permission.ts.
