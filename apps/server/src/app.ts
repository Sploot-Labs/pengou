import Fastify, { type FastifyInstance, type FastifyReply } from 'fastify'
import helmet from '@fastify/helmet'
import rateLimit from '@fastify/rate-limit'
import { collectDefaultMetrics, Registry } from 'prom-client'
import type { AppConfig, Scope } from '@splootlabs/shared'
import { registerOriginGuard } from './origin-guard.js'
import { compileTrust, createForwardedForWarner } from './client-ip.js'
import { SanitizedLogController, serializeRequest } from './request-log.js'
import { registerErrorLocalization } from './i18n/localize.js'

declare module 'fastify' {
  interface FastifyContextConfig {
    /** Fichier public du SPA ou image envoyée (posé par registerStatic et registerUploads) : exempté de la limite de débit. */
    spaAsset?: boolean
    /** Route protégée ouverte à un hôte invité (partie de démonstration), voir requireUser. */
    guestAllowed?: boolean
    /** Route de session ouverte même quand de nouvelles CGU attendent une acceptation, voir requireUser. */
    pendingTermsAllowed?: boolean
    /** Permissions exigées d'une clé ou d'un jeton. Absent : route fermée aux identifiants. Tableau vide : ouverte à tout identifiant valide. */
    scopes?: readonly Scope[]
  }
}

export type ServerDeps = {
  dbStatus?: () => 'up' | 'down'
  /** Ping DB réel pour la readiness (P1-10) — distinct du `dbStatus` (drapeau statique). */
  dbPing?: () => Promise<boolean>
  /** Destination des journaux (tests) : active le logger même en NODE_ENV=test. */
  logStream?: { write(line: string): void }
}

/** Corps de toute réponse d'erreur de statut 500 ou plus. */
export const INTERNAL_ERROR_MESSAGE = 'Une erreur interne est survenue.'

/**
 * Statut que le gestionnaire d'erreur par défaut de Fastify donnerait (`setErrorHeaders` et
 * `setErrorStatusCode` de fastify/lib) : celui de l'erreur s'il est entre 400 et 599, sinon celui
 * déjà posé sur la réponse s'il l'est aussi, sinon 500.
 */
function errorStatus(error: unknown, reply: FastifyReply): number {
  const carried = error as { statusCode?: unknown; status?: unknown } | null
  for (const candidate of [carried?.statusCode, carried?.status]) {
    if (typeof candidate === 'number' && candidate >= 400 && candidate <= 599) return candidate
  }
  return reply.statusCode >= 400 && reply.statusCode <= 599 ? reply.statusCode : 500
}

// Observabilité (P1-10) : métriques process/Node (CPU, heap, event-loop lag, GC…) exposées au
// format Prometheus sur /metrics. Registre dédié (pas le registre global) pour éviter les
// doubles inscriptions quand plusieurs `buildServer` coexistent (suites de test).
function buildMetricsRegistry(): Registry {
  const registry = new Registry()
  collectDefaultMetrics({ register: registry })
  return registry
}

// `buildServer` est ASYNC et `await`e l'enregistrement des plugins de sécurité :
// dans Fastify, un hook (ici l'`onRequest` de helmet/rate-limit) ne s'applique QU'AUX
// routes déclarées APRÈS lui, et un `register()` non attendu ne charge le plugin qu'au
// `ready()` — donc trop tard pour /health et pour les routes auth/éditeur montées ensuite.
// `await app.register(...)` amorce le plugin immédiatement (les instances Fastify sont
// thenables) → les hooks sont posés avant toute route, protégeant l'ensemble de l'app.
export async function buildServer(config: AppConfig, deps: ServerDeps = {}): Promise<FastifyInstance> {
  // `trustProxy` : Fastify ne lit X-Forwarded-For que si le pair TCP figure dans
  // TRUSTED_PROXIES (IP ou CIDR du reverse proxy). `request.ip` vaut alors le dernier saut non
  // fiable de la chaîne, que le client ne peut pas forger. Liste vide (défaut) : l'en-tête est
  // ignoré et `request.ip` est l'adresse du pair. Auparavant `trustProxy: true` croyait
  // n'importe quel client, ce qui permettait de contourner les limites de débit (constat
  // d'audit `betterAuth-rateLimit-untrusted-client-ip`). Derrière un proxy sans TRUSTED_PROXIES,
  // tous les clients partagent l'IP du proxy : un avertissement est journalisé au démarrage.
  // Logger pino (P1-10) : niveau via LOG_LEVEL (défaut info), et REDACTION des secrets/cookies
  // dans les logs de requêtes (Authorization, Cookie, Set-Cookie) — sans ça, un cookie de session
  // ou un header d'auth se retrouverait en clair dans les logs. Coupé en test.
  // `serializers.req` remplace celui de Fastify, utilisé par « incoming request » et par les
  // journaux d'erreur : l'URL y perd sa query string et ses segments à allure de jeton (liens de
  // réinitialisation, de confirmation et d'invitation, cf. request-log.ts).
  const loggerOptions = {
    level: process.env.LOG_LEVEL ?? 'info',
    serializers: { req: serializeRequest },
    redact: {
      paths: ['req.headers.authorization', 'req.headers.cookie', 'res.headers["set-cookie"]'],
      censor: '[redacted]',
    },
  }
  const logger = deps.logStream
    ? { ...loggerOptions, stream: deps.logStream }
    : config.nodeEnv !== 'test'
      ? loggerOptions
      : false
  const logController = new SanitizedLogController()
  const app = Fastify({
    logger,
    logController,
    trustProxy: config.trustedProxies.length ? config.trustedProxies : false,
  })

  // Posé avant toute route et toute portée, qui l'héritent. Une erreur inattendue (panne de base,
  // bogue) sortait avec son message, qui pour Drizzle cite la requête SQL et ses paramètres : à 500 et
  // au-delà, la réponse ne dit plus rien de la cause, le journal la garde en entier.
  app.setErrorHandler((error, request, reply) => {
    const status = errorStatus(error, reply)
    // En dessous de 500 (validation, corps JSON vide ou mal formé, limite de débit, refus d'un
    // plugin) : l'erreur relancée passe au gestionnaire parent, celui de Fastify, qui la rend telle
    // qu'avant.
    if (status < 500) throw error
    const headers = (error as { headers?: Record<string, string> } | null)?.headers
    if (headers !== undefined) reply.headers(headers)
    reply.code(status)
    // La ligne que Fastify écrivait : niveau erreur, avec la requête, la réponse et l'erreur.
    logController.defaultErrorLog(error as Error, request, reply)
    reply.send({ error: INTERNAL_ERROR_MESSAGE })
  })

  if (config.nodeEnv === 'production' && config.trustedProxies.length === 0) {
    // Journalisé une fois, au `ready()` déclenché par `listen` au démarrage.
    app.addHook('onReady', async () => {
      app.log.warn(
        'TRUSTED_PROXIES est vide : derrière un reverse proxy, tous les clients partagent la même IP pour les limites de débit.',
      )
    })
  }

  // TRUSTED_PROXIES faux (ex. reverse proxy sur l'hôte vu depuis le conteneur par la passerelle
  // Docker) : X-Forwarded-For est ignoré en silence et tous les clients partagent une IP. Un
  // avertissement unique le signale dès la première requête concernée.
  const warnForwardedFor = createForwardedForWarner(compileTrust(config.trustedProxies), (msg) => app.log.warn(msg))
  app.addHook('onRequest', async (request) => {
    warnForwardedFor(request.raw)
  })

  // En-têtes communs à toutes les réponses (HTML, fichiers, API, erreurs), posés dès `onRequest` par
  // un hook synchrone. Surtout pas par un hook `onSend` asynchrone : la réponse d'un garde
  // (`requireUser`, 401) ne partirait plus dans le même tour, voir require-user.ts.
  //  - X-Robots-Tag : l'application n'a rien à faire dans l'index des moteurs (elle concurrencerait
  //    le site vitrine sur sa propre marque). index.html porte aussi la balise robots en filet de
  //    sécurité (voir static.ts). Réglable par ROBOTS_NOINDEX.
  //  - Permissions-Policy, alignée sur le site vitrine : l'application n'utilise ni caméra, ni
  //    micro, ni géolocalisation, et n'en accorde pas l'accès à du contenu embarqué (médias de quiz).
  app.addHook('onRequest', (_request, reply, done) => {
    if (config.robotsNoindex) reply.header('x-robots-tag', 'noindex')
    reply.header('permissions-policy', 'camera=(), microphone=(), geolocation=()')
    done()
  })

  // Messages `{ error }` traduits à la sortie selon `?lang=` puis Accept-Language (français par
  // défaut). Crochet onSend synchrone, posé avant toute route pour les couvrir toutes.
  registerErrorLocalization(app)

  // Sécurité (P2) : en-têtes HTTP durcis (anti-clickjacking, anti-sniffing MIME, Referrer-Policy…).
  // CSP réglée pour rester compatible avec le SPA servi par le même serveur : styles inline
  // (framer-motion), images data:/blob:, et connexions websocket (Socket.IO). Les polices sont
  // auto-hébergées (Fontsource, voir apps/web/src/theme/fonts.css) : styles et polices ne
  // viennent que de 'self', aucune requête ne part vers un domaine tiers.
  await app.register(helmet, {
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'"],
        styleSrc: ["'self'", "'unsafe-inline'"],
        fontSrc: ["'self'"],
        // `https:` autorisé pour couvertures/médias externes en http(s) (cohérent avec la
        // validation isSafeMedia côté serveur, qui accepte les URLs http(s)).
        imgSrc: ["'self'", 'data:', 'blob:', 'https:'],
        connectSrc: ["'self'", 'ws:', 'wss:'],
        // Aucun écran de l'application ne s'affiche dans un cadre : comme le site vitrine, on
        // interdit tout encadrement (anti-clickjacking), y compris par l'application elle-même.
        frameAncestors: ["'none'"],
      },
    },
    xFrameOptions: { action: 'deny' },
    // Même origine SPA↔API : COEP casserait le chargement des polices tierces sans bénéfice ici.
    crossOriginEmbedderPolicy: false,
  })

  // Contrôle d'origine des requêtes mutantes de l'API (Better Auth gère déjà /api/auth/*).
  registerOriginGuard(app, config)

  // Sécurité (P1) : limite de débit globale par IP (anti-DoS/abus, énumération de parties).
  // L'anti-brute-force spécifique de l'authentification est géré par Better Auth (voir
  // createAuth). Socket.IO s'attache au serveur HTTP brut (hors routage Fastify) et n'est
  // donc pas plafonné ici ; le throttle des events joueur est un durcissement à part.
  // Les fichiers du SPA (index.html, bundles, styles, icônes) sont exemptés : une salle de
  // 640 joueurs derrière la même IP publique (NAT d'établissement, wifi d'événement) charge
  // la page des centaines de fois par minute et recevrait des 429 avant même d'ouvrir le
  // socket. L'exemption repose sur le marqueur `spaAsset` que static.ts pose sur les routes de
  // @fastify/static : elle dépend de la route trouvée, pas de l'URL, et le client ne peut donc
  // pas s'en servir pour contourner la limite de l'API, de /health, /ready ou /metrics. Le
  // fallback SPA (gestionnaire 404) n'est pas une route et n'a jamais été compté.
  await app.register(rateLimit, {
    global: true,
    max: config.rateLimitMax,
    timeWindow: '1 minute',
    allowList: (req) => req.routeOptions.config.spaAsset === true,
  })

  // Liveness (P1-10) : le process répond. Volontairement SANS I/O — un /health qui pinguerait la
  // DB ferait redémarrer le pod en boucle sur une simple lenteur DB. La readiness (ci-dessous) est
  // le bon endroit pour tester les dépendances.
  app.get('/health', async () => ({
    status: 'ok',
    db: deps.dbStatus ? deps.dbStatus() : 'unknown',
    tenancyMode: config.tenancyMode,
    scaling: config.scaling,
  }))

  // Readiness (P1-10) : ping DB RÉEL → 200 si prêt, 503 sinon. À câbler sur la `readinessProbe`
  // K8s (n'envoie du trafic qu'aux pods prêts ; ne redémarre pas sur un simple 503 transitoire).
  app.get('/ready', async (_request, reply) => {
    const dbReady = deps.dbPing ? await deps.dbPing() : true
    if (!dbReady) return reply.code(503).send({ status: 'not-ready', db: 'down' })
    return { status: 'ready', db: 'up' }
  })

  // Métriques Prometheus (P1-10). Non plafonné par le rate-limit ? Si, il l'est (route Fastify) —
  // en pratique le scraper est interne ; ajuster RATE_LIMIT_MAX ou une allowlist si besoin.
  const metricsRegistry = buildMetricsRegistry()
  app.get('/metrics', async (_request, reply) => {
    reply.header('content-type', metricsRegistry.contentType)
    return metricsRegistry.metrics()
  })

  return app
}
