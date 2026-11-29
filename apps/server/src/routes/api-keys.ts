import type { FastifyInstance } from 'fastify'
import { getMembershipRole, type Db } from '@splootlabs/db'
import type { ApiKeyService } from '@splootlabs/auth'
import {
  API_KEY_DEFAULT_DURATION_DAYS,
  API_KEY_DURATIONS_DAYS,
  API_KEY_MAX_ACTIVE,
  API_KEY_NAME_MAX,
  parseScopes,
  scopesAllowedForRole,
  type AppConfig,
} from '@splootlabs/shared'
import { requireUser, resolveContextOr403 } from '../require-user.js'

type Deps = { systemDb: Db; config: AppConfig; apiKeys: ApiKeyService; mailEnabled?: boolean }

type Duration = (typeof API_KEY_DURATIONS_DAYS)[number]

const isDuration = (value: unknown): value is Duration => (API_KEY_DURATIONS_DAYS as readonly unknown[]).includes(value)

/**
 * Gestion des clés API de l'hôte connecté. Session seule : aucune de ces routes ne déclare `scopes`,
 * donc `requireUser` les refuse à une clé (une clé ne crée pas d'autres clés) et à un compte invité.
 * Le secret n'apparaît que dans la réponse 201 de la création, jamais dans un journal.
 */
export function registerApiKeyRoutes(app: FastifyInstance, deps: Deps): void {
  const { systemDb, config, apiKeys } = deps

  app.get('/api/api-keys', { preHandler: requireUser }, async (request, reply) => {
    const context = await resolveContextOr403(request, reply, systemDb, config)
    if (!context) return
    return { keys: await apiKeys.list(request.user.id, context.tenantId) }
  })

  app.post('/api/api-keys', { preHandler: requireUser }, async (request, reply) => {
    const body = (request.body ?? {}) as { name?: unknown; scopes?: unknown; durationDays?: unknown }
    const name = typeof body.name === 'string' ? body.name.trim() : ''
    if (name.length === 0) return reply.code(400).send({ error: 'Le nom est requis.' })
    if (name.length > API_KEY_NAME_MAX) {
      return reply.code(400).send({ error: `Le nom est trop long (${API_KEY_NAME_MAX} caractères max).` })
    }
    if (!Array.isArray(body.scopes) || body.scopes.length === 0) {
      return reply.code(400).send({ error: 'Choisissez au moins une permission.' })
    }
    const scopes = parseScopes(body.scopes)
    if (!scopes) return reply.code(400).send({ error: 'Permission inconnue.' })
    const durationDays = body.durationDays === undefined ? API_KEY_DEFAULT_DURATION_DAYS : body.durationDays
    if (!isDuration(durationDays)) {
      return reply.code(400).send({ error: 'Durée invalide (30, 90 ou 365 jours).' })
    }

    const context = await resolveContextOr403(request, reply, systemDb, config)
    if (!context) return
    // Rôle relu en base : la clé ne peut pas accorder plus que ce que l'hôte peut faire dans l'espace.
    // Sans appartenance lisible (retirée entre-temps), l'espace est refusé, comme au consentement OAuth.
    const role = await getMembershipRole(systemDb, request.user.id, context.tenantId)
    if (!role) return reply.code(403).send({ error: 'Accès refusé à ce tenant.' })
    const allowed = new Set(scopesAllowedForRole(role))
    if (!scopes.every((scope) => allowed.has(scope))) {
      return reply.code(403).send({ error: "Votre rôle ne permet pas d'accorder cette permission." })
    }
    if (deps.mailEnabled === true && !request.user.emailVerified) {
      return reply.code(403).send({
        error: 'Confirmez votre adresse e-mail pour créer une clé API.',
        code: 'EMAIL_VERIFICATION_REQUIRED',
      })
    }
    const active = await apiKeys.list(request.user.id, context.tenantId)
    if (active.length >= API_KEY_MAX_ACTIVE) {
      return reply.code(409).send({
        error: `Vous avez atteint la limite de ${API_KEY_MAX_ACTIVE} clés actives dans cet espace.`,
        code: 'API_KEY_LIMIT',
      })
    }

    const { key, secret } = await apiKeys.create({
      userId: request.user.id,
      tenantId: context.tenantId,
      name,
      scopes,
      durationDays,
    })
    request.log.info({ event: 'api-key.created', keyId: key.id, tenantId: context.tenantId }, 'Clé API créée')
    return reply.code(201).send({ key, secret })
  })

  // Révoque une clé de l'hôte, quel que soit son espace : inconnue et appartenant à un autre
  // utilisateur se confondent (404), pour ne rien révéler. `tenantId` du journal : espace de la requête.
  app.delete<{ Params: { id: string } }>('/api/api-keys/:id', { preHandler: requireUser }, async (request, reply) => {
    const context = await resolveContextOr403(request, reply, systemDb, config)
    if (!context) return
    const revoked = await apiKeys.revoke(request.user.id, request.params.id)
    if (!revoked) return reply.code(404).send({ error: 'Clé introuvable.' })
    request.log.info(
      { event: 'api-key.revoked', keyId: request.params.id, tenantId: context.tenantId },
      'Clé API révoquée',
    )
    return reply.code(204).send()
  })
}
