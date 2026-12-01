import type { FastifyInstance } from 'fastify'
import { setUserPreferences, type Db } from '@splootlabs/db'
import { isTimeZone } from '@splootlabs/shared'
import { isLang, type Lang } from '@splootlabs/shared/i18n'
import { requireUser } from '../require-user.js'

/**
 * Langue de l'interface et fuseau du navigateur de l'utilisateur, tenus à jour par le client.
 * Session seule (pas de `config.scopes`, hors OpenAPI). Une valeur invalide est ignorée : la
 * réponse est toujours 204. Le fuseau est enregistré tel que reçu.
 */
export function registerPreferencesRoutes(app: FastifyInstance, deps: { systemDb: Db }): void {
  app.patch('/api/me/preferences', { preHandler: requireUser }, async (request, reply) => {
    const body = (request.body ?? {}) as { lang?: unknown; timeZone?: unknown }
    const prefs: { lang?: Lang; timeZone?: string } = {}
    if (isLang(body.lang)) prefs.lang = body.lang
    if (isTimeZone(body.timeZone)) prefs.timeZone = body.timeZone
    await setUserPreferences(deps.systemDb, request.user.id, prefs)
    return reply.code(204).send()
  })
}
