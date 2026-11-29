import type { FastifyInstance } from 'fastify'
import type { AppConfig } from '@splootlabs/shared'
import { LANGS, type Lang } from '@splootlabs/shared/i18n'
import { langOf } from '../i18n/localize.js'
import { buildOpenApiDocument } from '../openapi/document.js'
import { localizeOpenApiDocument } from '../openapi/i18n/localize.js'

/**
 * `GET /api/openapi.json` : description OpenAPI 3.1 des routes ouvertes aux clés API, publique (ni
 * session ni clé). Le document est construit une fois, à l'enregistrement, avec l'adresse publique et
 * les réglages de l'instance, puis rendu dans chaque langue. La langue est celle de `?lang=`, sinon
 * celle de l'en-tête `Accept-Language`, sinon le français ; seuls les textes changent, pas la
 * structure. À n'enregistrer que si les clés API sont activées.
 */
export function registerOpenApiRoute(app: FastifyInstance, config: AppConfig): void {
  const document = buildOpenApiDocument({
    baseUrl: config.authUrl,
    rateLimitPerMinute: config.access.rateLimitPerMinute,
    quizMaxPerWorkspace: config.quizMaxPerWorkspace,
    mediaQuotaBytes: config.mediaQuotaBytes,
  })
  const bodies = Object.fromEntries(
    LANGS.map((lang) => [lang, JSON.stringify(localizeOpenApiDocument(document, lang))]),
  ) as Record<Lang, string>
  app.get('/api/openapi.json', async (request, reply) => {
    const lang = langOf(request)
    return (
      reply
        .header('cache-control', 'public, max-age=300')
        // Un cache partagé ne doit pas servir à un lecteur la langue d'un autre.
        .header('vary', 'Accept-Language')
        .header('content-language', lang)
        .type('application/json; charset=utf-8')
        .send(bodies[lang])
    )
  })
}
