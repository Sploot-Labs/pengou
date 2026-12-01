import { betterAuth } from 'better-auth'
import { drizzleAdapter } from 'better-auth/adapters/drizzle'
import { APIError, createAuthMiddleware, isAPIError } from 'better-auth/api'
import { anonymous } from 'better-auth/plugins/anonymous'
import { jwt } from 'better-auth/plugins/jwt'
import { apiKey } from '@better-auth/api-key'
import { cimd } from '@better-auth/cimd'
import { fetchClientMetadataResource } from '@better-auth/cimd/node'
import { mcp } from '@better-auth/mcp'
import { verifyOAuthQueryParams, type ClientMetadataResourceFetch } from '@better-auth/oauth-provider'
import { API_KEY_NAME_MAX, API_KEY_PREFIX, SCOPES } from '@splootlabs/shared'
import {
  checkEmailDeliverable,
  DELIVERABILITY_MESSAGES,
  maskTokens,
  passwordChangedMail,
  recipientDomain,
  resetPasswordMail,
  sendAndLog,
  trimBase,
  verifyEmailMail,
  type DnsResolver,
  type Mailer,
  type MailKind,
  type MailLogger,
} from '@splootlabs/mail'
import type { Db } from '@splootlabs/db'
import {
  schema,
  ensureDefaultTenant,
  ensureMembership,
  firstMembershipRole,
  createWorkspace,
  getWorkspaceChoice,
} from '@splootlabs/db'
import { DEFAULT_LANG, matchLang, type Lang } from '@splootlabs/shared/i18n'
import { revokeAllCredentialsWithRetry } from './credentials.js'
import { applySignupSource } from './signup-source.js'
import { applyUserPreferences } from './user-preferences.js'
import { applyTermsOnUserCreate } from './terms.js'

export type AuthConfig = {
  secret: string
  baseURL: string
  tenancyMode?: 'single' | 'multi'
  nodeEnv?: 'development' | 'test' | 'production'
  /** Self-host : coupe l'inscription publique (les comptes existants se connectent toujours). */
  disableSignup?: boolean
  socialProviders?: Record<string, { clientId: string; clientSecret: string }>
  /** Envoi d'e-mails. Absent ou désactivé (`enabled` faux) : ni réinitialisation ni confirmation. */
  mailer?: Mailer
  /** Nom du transport (`config.mail.transport`), repris dans les journaux d'envoi. */
  mailTransport?: string
  /** Contrôle DNS du domaine à l'inscription (la liste des domaines jetables reste toujours active). */
  emailDomainCheck?: boolean
  /** Résolveur DNS injecté (tests). */
  resolver?: DnsResolver
  /** Force l'activation du limiteur de débit (tests dédiés). */
  rateLimitEnabled?: boolean
  logger?: MailLogger
  /** Version courante des CGU (LEGAL_TERMS_VERSION). Absente : aucune acceptation demandée. */
  termsVersion?: string
  /**
   * Serveur d'autorisation OAuth pour le MCP. Absent : aucun plugin OAuth n'est chargé (MCP coupé, ou
   * `BETTER_AUTH_URL` en HTTP hors bouclage, que le plugin refuserait).
   */
  mcp?: {
    /** Ressource protégée, `<BETTER_AUTH_URL>/mcp` : l'audience des jetons d'accès. */
    resource: string
    /** Enregistrement dynamique (`OAUTH_DYNAMIC_CLIENT_REGISTRATION`), en plus des documents CIMD. */
    dynamicClientRegistration: boolean
    /** Lecture des documents de métadonnées des clients, injectable (tests). */
    fetchClientMetadata?: ClientMetadataResourceFetch
  }
}

/** Revendication du jeton d'accès qui porte l'espace Pengou de l'autorisation. */
export const TENANT_CLAIM = 'pengou_tenant'

/** Permissions qu'un client OAuth peut demander : le catalogue Pengou, plus `offline_access`. */
const OAUTH_SCOPES = [...SCOPES, 'offline_access']

/**
 * Chemins HTTP des plugins OAuth fermés (404 du routeur de Better Auth) : session JWT du plugin `jwt`,
 * consentement et reprise (le consentement passe par la route Pengou, qui choisit l'espace), données
 * d'utilisateur (aucun périmètre OpenID n'est proposé), introspection et déconnexion (inutiles ici),
 * gestion des clients et des consentements (Pengou a ses propres écrans). Les appels serveur
 * `auth.api.*` ne passent pas par le routeur et restent possibles.
 */
const OAUTH_CLOSED_PATHS = [
  '/token',
  '/oauth2/consent',
  '/oauth2/continue',
  '/oauth2/userinfo',
  '/oauth2/introspect',
  '/oauth2/end-session',
  '/oauth2/end-session/confirm',
  '/oauth2/create-client',
  '/oauth2/get-client',
  '/oauth2/get-clients',
  '/oauth2/public-client',
  '/oauth2/public-client-prelogin',
  '/oauth2/update-client',
  '/oauth2/client/rotate-secret',
  '/oauth2/client/rotate-keys',
  '/oauth2/delete-client',
  '/oauth2/get-consent',
  '/oauth2/get-consents',
  '/oauth2/update-consent',
  '/oauth2/delete-consent',
]

/**
 * Plugins du serveur d'autorisation, dans l'ordre documenté : `jwt` (clés et signature), `mcp` (le
 * fournisseur OAuth 2.1 lié à la ressource /mcp), `cimd` (clients identifiés par document de
 * métadonnées). Pages : le web sert `/login` et `/oauth/consent`.
 *
 * L'espace d'une autorisation est le « reference id » du fournisseur : il le recalcule par
 * `consentReferenceId` à la demande, au consentement et à l'émission du code, puis le recopie dans le
 * code et les jetons de rafraîchissement. On y lit l'espace que la route de consentement de Pengou a
 * retenu pour la session (30 secondes), jamais une valeur venue du client. Sans choix, aucune
 * autorisation existante ne correspond et le fournisseur renvoie vers l'écran de consentement.
 */
function oauthPlugins(db: Db, options: NonNullable<AuthConfig['mcp']>) {
  return [
    // L'en-tête `set-auth-jwt` sur /get-session n'a pas d'usage ici.
    jwt({ disableSettingJwtHeader: true }),
    mcp({
      resource: options.resource,
      loginPage: '/login',
      consentPage: '/oauth/consent',
      scopes: OAUTH_SCOPES,
      grantTypes: ['authorization_code', 'refresh_token'],
      accessTokenExpiresIn: 600,
      refreshTokenExpiresIn: 2_592_000,
      // Rotation stricte : un jeton de rafraîchissement déjà utilisé est refusé, et sa réutilisation
      // invalide toute la famille du client pour cet utilisateur.
      refreshTokenReuseInterval: 0,
      allowDynamicClientRegistration: options.dynamicClientRegistration,
      allowUnauthenticatedClientRegistration: options.dynamicClientRegistration,
      postLogin: {
        page: '/oauth/consent',
        shouldRedirect: () => false,
        consentReferenceId: async ({ session }) => (await getWorkspaceChoice(db, session.id, new Date())) ?? undefined,
      },
      customAccessTokenClaims: ({ referenceId }) => (referenceId ? { [TENANT_CLAIM]: referenceId } : {}),
    }),
    cimd({
      fetchClientMetadataResource: options.fetchClientMetadata ?? fetchClientMetadataResource,
      metadataProfile: 'mcp-2026-07-28',
    }),
  ]
}

const silentLogger: MailLogger = { info() {}, warn() {}, error() {} }

/** Langue de la requête qui déclenche le courriel (Accept-Language du client), français sans requête. */
function requestLang(request: Request | undefined): Lang {
  return request ? matchLang(request.headers.get('accept-language')) : DEFAULT_LANG
}

/** Nom du workspace personnel créé au signup multi : nom d'affichage s'il est non vide, sinon la
 * partie locale de l'e-mail, sinon un repli générique. Le slug unique est dérivé par `createWorkspace`. */
function personalWorkspaceName(user: { name?: string | null; email?: string | null }): string {
  const name = user.name?.trim()
  if (name) return name
  const local = user.email?.split('@')[0]?.trim()
  if (local) return local
  return 'Mon espace'
}

/** Utilisateur d'une réponse réussie de /change-password (`{ token, user }`), ou `null`. */
function changedPasswordUser(returned: unknown): { id: string; email: string } | null {
  if (!returned || typeof returned !== 'object' || isAPIError(returned)) return null
  const user = (returned as { user?: { id?: unknown; email?: unknown } }).user
  if (typeof user?.id !== 'string' || typeof user.email !== 'string') return null
  return { id: user.id, email: user.email }
}

export function createAuth(db: Db, config: AuthConfig) {
  const logger = config.logger ?? silentLogger
  const transport = config.mailTransport ?? 'inconnu'
  // Sans envoi réel, aucun hook d'envoi n'est branché : Better Auth refuse alors la demande de
  // réinitialisation et n'envoie pas de confirmation (le web masque ces parcours).
  const mailer = config.mailer?.enabled ? config.mailer : undefined
  // Échec avant l'envoi (rendu du gabarit) : même forme de journal que `sendAndLog`.
  const logRenderFailure = (kind: MailKind, email: string, error: unknown) => {
    const err = maskTokens(error instanceof Error ? error.message : String(error))
    logger.error({ kind, transport, domain: recipientDomain(email), err }, "Échec de l'envoi de l'e-mail")
  }
  // Avis « mot de passe modifié », commun à la réinitialisation et au changement par le titulaire. Le
  // mot de passe est déjà changé à cet appel : un envoi lent ou en échec ne doit ni retarder ni faire
  // échouer la réponse. `sendAndLog` ne lève pas ; le `catch` couvre le rendu du gabarit.
  const notifyPasswordChanged = (
    email: string,
    credentialsRevoked: boolean,
    signedOut: 'all' | 'others' | 'none',
    lang: Lang,
  ): void => {
    if (!mailer) return
    void (async () => {
      const url = `${trimBase(config.baseURL)}/forgot-password`
      const rendered = passwordChangedMail({ baseUrl: config.baseURL, url, credentialsRevoked, signedOut, lang })
      await sendAndLog(mailer, { to: email, kind: 'password-changed', ...rendered }, logger, transport)
    })().catch((error: unknown) => logRenderFailure('password-changed', email, error))
  }

  return betterAuth({
    database: drizzleAdapter(db, { provider: 'pg', schema }),
    secret: config.secret,
    baseURL: config.baseURL,
    emailAndPassword: {
      enabled: true,
      disableSignUp: config.disableSignup ?? false,
      ...(mailer && {
        // Envoi non attendu : le temps de réponse dépend le moins possible de l'existence du compte.
        // `sendAndLog` ne lève pas ; le `catch` couvre le rendu du gabarit (garde d'URL).
        sendResetPassword: async ({ user, url }, request) => {
          void (async () => {
            const rendered = resetPasswordMail({ baseUrl: config.baseURL, url, lang: requestLang(request) })
            await sendAndLog(mailer, { to: user.email, kind: 'reset-password', ...rendered }, logger, transport)
          })().catch((error: unknown) => logRenderFailure('reset-password', user.email, error))
        },
        onPasswordReset: async ({ user }, request) => {
          // Révocation attendue : à la réponse, plus aucune clé n'ouvre le compte. Un échec (après une
          // seconde tentative) ne fait pas échouer la réinitialisation, le mot de passe est déjà changé :
          // il est journalisé sans secret, et l'avis dit au titulaire de révoquer lui-même.
          const credentialsRevoked = await revokeAllCredentialsWithRetry(db, user.id, logger, 'password-reset')
          notifyPasswordChanged(user.email, credentialsRevoked, 'all', requestLang(request))
        },
        resetPasswordTokenExpiresIn: 3600,
        revokeSessionsOnPasswordReset: true,
      }),
    },
    ...(mailer && {
      emailVerification: {
        sendOnSignUp: true,
        expiresIn: 86400,
        autoSignInAfterVerification: true,
        // Attendu par Better Auth pendant l'inscription, après création du compte : un échec est
        // journalisé sans être propagé (le compte existe, l'utilisateur pourra redemander l'e-mail).
        sendVerificationEmail: async ({ user, url }, request) => {
          try {
            const rendered = verifyEmailMail({ baseUrl: config.baseURL, url, lang: requestLang(request) })
            await sendAndLog(mailer, { to: user.email, kind: 'verify-email', ...rendered }, logger, transport)
          } catch (error) {
            logRenderFailure('verify-email', user.email, error)
          }
        },
      },
    }),
    hooks: {
      // Contrôle des adresses à l'inscription : domaines jetables, puis (si activé) domaine DNS.
      // Ni à la connexion ni à la demande de réinitialisation (on ne révèle rien, on ne bloque
      // pas un compte existant).
      before: createAuthMiddleware(async (ctx) => {
        if (ctx.path !== '/sign-up/email') return
        const email: unknown = ctx.body?.email
        if (typeof email !== 'string') return
        const verdict = await checkEmailDeliverable(email, {
          dns: config.emailDomainCheck ?? false,
          resolver: config.resolver,
          logger,
        })
        if (verdict !== 'ok') throw new APIError('BAD_REQUEST', { message: DELIVERABILITY_MESSAGES[verdict] })
      }),
      // Changement de mot de passe par le titulaire connecté (POST /change-password, sans écran dans le
      // web mais ouvert par Better Auth) : mêmes suites qu'une réinitialisation, envoi d'e-mails actif ou
      // non. Better Auth n'a pas de rappel dédié à ce chemin ; le hook `after` voit la réponse, et ne
      // fait rien si elle est une erreur (mot de passe actuel faux, session trop ancienne).
      after: createAuthMiddleware(async (ctx) => {
        if (ctx.path !== '/change-password') return
        const user = changedPasswordUser(ctx.context.returned)
        if (!user) return
        const credentialsRevoked = await revokeAllCredentialsWithRetry(db, user.id, logger, 'password-change')
        const signedOut = (ctx.body as { revokeOtherSessions?: unknown } | undefined)?.revokeOtherSessions === true
        notifyPasswordChanged(user.email, credentialsRevoked, signedOut ? 'others' : 'none', requestLang(ctx.request))
      }),
    },
    // Sécurité (P2) : cookie de session `Secure` dès que l'URL publique est en HTTPS.
    // En production, servez impérativement Pengou derrière HTTPS et fixez BETTER_AUTH_URL
    // en https:// (sinon le cookie de session pourrait transiter en clair). httpOnly +
    // sameSite=lax sont déjà les défauts Better Auth.
    advanced: {
      useSecureCookies: config.baseURL.startsWith('https://'),
    },
    // Sécurité (P1) : anti-brute-force / credential stuffing sur /api/auth/*. Actif en dev ET en
    // prod, désactivé seulement en test (les suites enchaînent volontairement les requêtes) et
    // si `nodeEnv` est absent (contexte de test construisant l'auth sans le préciser). On NE gate
    // PAS sur `=== 'production'` seul : `loadConfig` fait défaut `NODE_ENV` à 'development' (jamais
    // undefined côté serveur réel), donc un déploiement avec NODE_ENV non mis à 'production'
    // resterait protégé (pas de fail-open). Fenêtre glissante en mémoire — suffisant en
    // mono-instance ; à externaliser (secondary storage) lors d'un passage multi-instance.
    // `rateLimitEnabled` force le limiteur pour les tests dédiés. Les règles personnalisées
    // remplacent la règle intégrée de ces chemins (3 par 60 s) : 3 demandes par 10 minutes et par IP.
    rateLimit: {
      enabled: config.rateLimitEnabled ?? (config.nodeEnv === 'development' || config.nodeEnv === 'production'),
      window: 60,
      max: 20,
      customRules: {
        '/request-password-reset': { window: 600, max: 3 },
        '/send-verification-email': { window: 600, max: 3 },
      },
    },
    socialProviders: config.socialProviders ?? {},
    // Hôte invité de la partie de démonstration : un compte sans adresse réelle (`user.is_anonymous`).
    // Le plugin est toujours chargé, mais ses deux points d'entrée HTTP sont fermés (`disabledPaths`,
    // 404 rendu par le routeur de Better Auth, sur le chemin qu'il a lui-même normalisé) : seule la
    // route POST /api/demo crée un invité, par l'appel serveur `auth.api.signInAnonymous`, qui ne
    // passe pas par le routeur. Le compte invité n'est pas supprimé quand son porteur s'inscrit
    // ensuite : sa purge passe par le balayage des invités, qui emporte aussi son espace.
    // Clés API : les routes HTTP du plugin laisseraient le titulaire choisir un préfixe, retirer
    // l'expiration ou créer une clé sans espace. Elles sont fermées de la même façon ; les clés se
    // créent par `auth.api.createApiKey` depuis le service (api-keys.ts), qui n'est pas concerné.
    disabledPaths: [
      '/sign-in/anonymous',
      '/delete-anonymous-user',
      '/api-key/create',
      '/api-key/update',
      '/api-key/delete',
      '/api-key/get',
      '/api-key/list',
      ...(config.mcp ? OAUTH_CLOSED_PATHS : []),
    ],
    plugins: [
      anonymous({
        disableDeleteAnonymousUser: true,
        emailDomainName: 'invite.invalid',
        generateName: () => 'Invité',
      }),
      // Clés API : toujours chargé, comme `anonymous`. Le secret `pengou_` + 64 lettres n'est stocké
      // que haché ; le plugin sert à le générer, le hacher et l'enregistrer, la lecture passe par le
      // service. Limite de débit du plugin coupée : la limite par clé est celle du serveur HTTP.
      apiKey({
        defaultPrefix: API_KEY_PREFIX,
        defaultKeyLength: 64,
        requireName: true,
        maximumNameLength: API_KEY_NAME_MAX,
        startingCharactersConfig: { shouldStore: true, charactersLength: 11 },
        enableMetadata: true,
        keyExpiration: { defaultExpiresIn: 90 * 86_400, minExpiresIn: 1, maxExpiresIn: 365 },
        rateLimit: { enabled: false },
        enableSessionForAPIKeys: false,
      }),
      ...(config.mcp ? oauthPlugins(db, config.mcp) : []),
    ],
    user: {
      // Acceptation des CGU : renseignée uniquement par le serveur (hook `before` ci-dessous et
      // POST /api/legal/accept). `input: false` fait refuser par Better Auth toute valeur envoyée
      // par le client, à l'inscription comme sur /update-user.
      additionalFields: {
        termsVersion: { type: 'string', required: false, input: false },
        termsAcceptedAt: { type: 'date', required: false, input: false },
        // Provenance de l'inscription : lue par le serveur dans le champ `from` du corps (voir
        // signup-source.ts), jamais fixée directement par le client (`input: false`) ni renvoyée au
        // navigateur dans l'utilisateur de la session (`returned: false`). Elle ne sert qu'à
        // l'export agrégé de l'exploitant.
        signupSource: { type: 'string', required: false, input: false, returned: false },
        // Langue de l'interface et fuseau du navigateur : lus par le serveur dans `interfaceLang` et
        // `browserTimeZone` à l'inscription (voir user-preferences.ts), jamais fixés directement par
        // le client. `emailsOptOutAt` (désinscription des e-mails que Pengou envoie de lui-même, comme
        // les demandes d'avis, pas des messages liés au compte) reste côté serveur.
        lang: { type: 'string', required: false, input: false },
        timeZone: { type: 'string', required: false, input: false },
        emailsOptOutAt: { type: 'date', required: false, input: false, returned: false },
      },
    },
    databaseHooks: {
      user: {
        create: {
          before: async (user, context) => {
            const { data } = applyTermsOnUserCreate(config.termsVersion, user, context)
            return { data: applyUserPreferences(applySignupSource(data, context), context) }
          },
          // Better Auth v1.6.24 (@better-auth/core init-options.ts) : la signature réelle
          // est `after?: (user, context: GenericEndpointContext | null) => Promise<void>`
          // (un 2e paramètre contexte, non utilisé ici) — conforme au brief.
          after: async (user) => {
            if ((config.tenancyMode ?? 'single') === 'single') {
              const tenantId = await ensureDefaultTenant(db)
              // Défaut de rôle (Slice 1) : 1er membre du tenant = owner, suivants = member.
              const role = await firstMembershipRole(db, tenantId)
              await ensureMembership(db, user.id, tenantId, role)
              return
            }
            // Multi (Slice 3) : chaque inscription obtient un workspace personnel dont elle est
            // owner — pas d'état « aucun workspace ». Nom dérivé du nom d'affichage, à défaut de la
            // partie locale de l'e-mail. L'utilisateur pourra créer/rejoindre d'autres workspaces.
            // Hôte invité (partie de démonstration) : tous s'appellent « Invité ». Un nom d'espace
            // propre à chacun évite qu'ils se disputent le même slug quand ils naissent ensemble.
            const label =
              (user as { isAnonymous?: boolean | null }).isAnonymous === true
                ? `Démonstration ${crypto.randomUUID().slice(0, 8)}`
                : personalWorkspaceName(user)
            await createWorkspace(db, { name: label, ownerId: user.id })
          },
        },
      },
    },
  })
}

export type Auth = ReturnType<typeof createAuth>

/** Vrai si le serveur d'autorisation OAuth (plugin `oauth-provider`, apporté par `mcp()`) est chargé. */
export function hasOAuthProvider(auth: Auth): boolean {
  return (auth.options.plugins ?? []).some((plugin) => plugin.id === 'oauth-provider')
}

/**
 * Vérifie la signature et l'expiration d'une requête signée par le fournisseur OAuth (paramètres de
 * l'écran de consentement), avec le secret de Better Auth. Une signature valide prouve seulement que
 * la demande vient de ce serveur : session, client et permissions restent à contrôler.
 */
export async function verifyOAuthQuery(auth: Auth, oauthQuery: string): Promise<boolean> {
  const { secret } = await auth.$context
  return verifyOAuthQueryParams(oauthQuery, secret)
}
