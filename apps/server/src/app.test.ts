import { Writable } from 'node:stream'
import { describe, it, expect } from 'vitest'
import Fastify, { type FastifyInstance } from 'fastify'
import { buildServer } from './app'
import { loadConfig } from '@splootlabs/shared'

/** Flux pino capturé en mémoire : une entrée JSON par ligne. */
function captureLog(): { stream: Writable; entries: () => Array<Record<string, unknown>> } {
  const lines: string[] = []
  const stream = new Writable({
    write(chunk, _enc, done) {
      lines.push(...String(chunk).split('\n').filter(Boolean))
      done()
    },
  })
  return { stream, entries: () => lines.map((line) => JSON.parse(line) as Record<string, unknown>) }
}

const SQL_MESSAGE = 'Failed query: delete from "quiz" where "quiz"."id" = $1\nparams: secret-du-parametre'

/** Routes qui échouent de diverses façons, posées à l'identique sur l'application et sur un Fastify nu. */
function failingRoutes(app: FastifyInstance): void {
  app.get('/boom', async () => {
    throw new Error(SQL_MESSAGE, { cause: Object.assign(new Error('panne'), { code: '08006' }) })
  })
  app.get('/indisponible', async () => {
    throw Object.assign(new Error('base injoignable : secret-de-la-panne'), { statusCode: 503 })
  })
  app.get('/teapot', async () => {
    throw Object.assign(new Error('refus explicite'), { statusCode: 418, code: 'MON_CODE' })
  })
  app.get('/statut-pose', async (_request, reply) => {
    reply.code(422)
    throw new Error('statut posé par la route')
  })
  app.post('/json', async (request) => ({ recu: request.body }))
  app.post(
    '/valide',
    { schema: { body: { type: 'object', required: ['nom'], properties: { nom: { type: 'string' } } } } },
    async () => ({ ok: true }),
  )
}

type Probe = { method: 'GET' | 'POST'; url: string; payload?: string; headers?: Record<string, string> }

const BELOW_500: Probe[] = [
  { method: 'GET', url: '/teapot' },
  { method: 'GET', url: '/statut-pose' },
  { method: 'POST', url: '/json', payload: '', headers: { 'content-type': 'application/json' } },
  { method: 'POST', url: '/json', payload: '{"a":', headers: { 'content-type': 'application/json' } },
  { method: 'POST', url: '/valide', payload: '{}', headers: { 'content-type': 'application/json' } },
]

describe('GET /health', () => {
  it('renvoie ok avec le mode runtime', async () => {
    const app = await buildServer(loadConfig({ NODE_ENV: 'test' }))
    const res = await app.inject({ method: 'GET', url: '/health' })
    expect(res.statusCode).toBe(200)
    expect(res.json()).toMatchObject({
      status: 'ok',
      tenancyMode: 'single',
      scaling: 'memory',
    })
    await app.close()
  })

  it('renvoie ok + statut db', async () => {
    const app = await buildServer(loadConfig({ NODE_ENV: 'test' }), { dbStatus: () => 'up' })
    const res = await app.inject({ method: 'GET', url: '/health' })
    expect(res.statusCode).toBe(200)
    expect(res.json()).toMatchObject({ status: 'ok', db: 'up', tenancyMode: 'single', scaling: 'memory' })
    await app.close()
  })
})

describe('observabilité (readiness + metrics)', () => {
  it('/ready ping la DB : 200 si up, 503 si down', async () => {
    const up = await buildServer(loadConfig({ NODE_ENV: 'test' }), { dbPing: async () => true })
    const rUp = await up.inject({ method: 'GET', url: '/ready' })
    expect(rUp.statusCode).toBe(200)
    expect(rUp.json()).toMatchObject({ status: 'ready', db: 'up' })
    await up.close()

    const down = await buildServer(loadConfig({ NODE_ENV: 'test' }), { dbPing: async () => false })
    const rDown = await down.inject({ method: 'GET', url: '/ready' })
    expect(rDown.statusCode).toBe(503)
    await down.close()
  })

  it('/metrics expose des métriques Prometheus', async () => {
    const app = await buildServer(loadConfig({ NODE_ENV: 'test' }))
    const res = await app.inject({ method: 'GET', url: '/metrics' })
    expect(res.statusCode).toBe(200)
    expect(res.headers['content-type']).toContain('text/plain')
    expect(res.body).toContain('process_cpu_user_seconds_total')
    await app.close()
  })
})

describe('durcissement sécurité (helmet + rate-limit)', () => {
  it('helmet pose des en-têtes de sécurité (X-Content-Type-Options, X-Frame-Options, CSP)', async () => {
    const app = await buildServer(loadConfig({ NODE_ENV: 'test' }))
    const res = await app.inject({ method: 'GET', url: '/health' })
    expect(res.headers['x-content-type-options']).toBe('nosniff')
    expect(res.headers['x-frame-options']).toBe('DENY')
    expect(res.headers['content-security-policy']).toBeDefined()
    await app.close()
  })

  it('aligne frame-ancestors et Permissions-Policy sur le site vitrine', async () => {
    const app = await buildServer(loadConfig({ NODE_ENV: 'test' }))
    const res = await app.inject({ method: 'GET', url: '/health' })
    expect(String(res.headers['content-security-policy'])).toContain("frame-ancestors 'none'")
    expect(res.headers['permissions-policy']).toBe('camera=(), microphone=(), geolocation=()')
    await app.close()
  })

  it("la CSP n'autorise aucun domaine de Google Fonts (polices auto-hébergées)", async () => {
    const app = await buildServer(loadConfig({ NODE_ENV: 'test' }))
    const res = await app.inject({ method: 'GET', url: '/health' })
    const csp = String(res.headers['content-security-policy'])
    expect(csp).not.toMatch(/fonts\.googleapis\.com|fonts\.gstatic\.com/)
    expect(csp).toContain("font-src 'self'")
    expect(csp).toMatch(/style-src 'self' 'unsafe-inline'(;|$)/)
    await app.close()
  })

  it('rate-limit renvoie 429 une fois le plafond dépassé', async () => {
    // Plafond bas via RATE_LIMIT_MAX pour prouver le 429 sans marteler.
    const app = await buildServer(loadConfig({ NODE_ENV: 'test', RATE_LIMIT_MAX: '3' }))
    const codes: number[] = []
    for (let i = 0; i < 5; i++) {
      const res = await app.inject({ method: 'GET', url: '/health' })
      codes.push(res.statusCode)
    }
    expect(codes.filter((c) => c === 200).length).toBe(3)
    expect(codes.filter((c) => c === 429).length).toBe(2)
    await app.close()
  })
})

describe("garde d'origine des requêtes mutantes", () => {
  const config = () => loadConfig({ NODE_ENV: 'test', BETTER_AUTH_URL: 'http://localhost:3000' })
  // Route factice : l'éditeur (base de données) n'est pas monté par buildServer seul.
  async function serveur() {
    const app = await buildServer(config())
    app.post('/api/invitations/:token/accept', async (_req, reply) =>
      reply.code(401).send({ error: 'Non authentifié.' }),
    )
    return app
  }

  it('POST /api/invitations/x/accept avec Origin étrangère renvoie 403', async () => {
    const app = await serveur()
    const res = await app.inject({
      method: 'POST',
      url: '/api/invitations/x/accept',
      headers: { origin: 'https://evil.example' },
    })
    expect(res.statusCode).toBe(403)
    expect(res.json()).toEqual({ error: 'Origine non autorisée.' })
    await app.close()
  })

  it('POST sans corps avec Sec-Fetch-Site: same-site renvoie 403', async () => {
    const app = await serveur()
    const res = await app.inject({
      method: 'POST',
      url: '/api/invitations/x/accept',
      headers: { 'sec-fetch-site': 'same-site' },
    })
    expect(res.statusCode).toBe(403)
    await app.close()
  })

  it('POST même origine passe la garde (401 sans cookie)', async () => {
    const app = await serveur()
    const res = await app.inject({
      method: 'POST',
      url: '/api/invitations/x/accept',
      headers: { origin: 'http://localhost:3000', 'sec-fetch-site': 'same-origin' },
    })
    expect(res.statusCode).toBe(401)
    await app.close()
  })

  it('BETTER_AUTH_URL avec barre finale : son origine reste acceptée', async () => {
    const app = await buildServer(loadConfig({ NODE_ENV: 'test', BETTER_AUTH_URL: 'http://localhost:3000/' }))
    app.post('/api/invitations/:token/accept', async (_req, reply) =>
      reply.code(401).send({ error: 'Non authentifié.' }),
    )
    const res = await app.inject({
      method: 'POST',
      url: '/api/invitations/x/accept',
      headers: { origin: 'http://localhost:3000', host: 'pengou.example' },
    })
    expect(res.statusCode).toBe(401)
    await app.close()
  })

  it("une Origin dont l'hôte est celui de l'en-tête Host passe la garde (démarrage rapide en LAN)", async () => {
    const app = await serveur()
    const res = await app.inject({
      method: 'POST',
      url: '/api/invitations/x/accept',
      headers: { origin: 'http://192.168.1.20:3000', host: '192.168.1.20:3000' },
    })
    expect(res.statusCode).toBe(401)
    await app.close()
  })

  it("un sous-domaine frère reste refusé, même avec le Host de l'app", async () => {
    const app = await buildServer(loadConfig({ NODE_ENV: 'test', BETTER_AUTH_URL: 'https://app.example.com' }))
    app.post('/api/invitations/:token/accept', async (_req, reply) =>
      reply.code(401).send({ error: 'Non authentifié.' }),
    )
    const res = await app.inject({
      method: 'POST',
      url: '/api/invitations/x/accept',
      headers: { origin: 'https://evil.example.com', host: 'app.example.com' },
    })
    expect(res.statusCode).toBe(403)
    await app.close()
  })

  it.each(['none', 'same-origin'])('POST sans Origin avec Sec-Fetch-Site: %s passe la garde', async (site) => {
    const app = await serveur()
    const res = await app.inject({
      method: 'POST',
      url: '/api/invitations/x/accept',
      headers: { 'sec-fetch-site': site },
    })
    expect(res.statusCode).toBe(401)
    await app.close()
  })

  it.each(['/%61pi/invitations/x/accept', '/api/%69nvitations/x/accept', '/%61%70%69/invitations/x/accept?a=1'])(
    "la garde suit la route atteinte, quelle que soit l'écriture du chemin : %s",
    async (url) => {
      const app = await serveur()
      const refus = await app.inject({ method: 'POST', url, headers: { origin: 'https://evil.example' } })
      expect(refus.statusCode).toBe(403)
      const passe = await app.inject({ method: 'POST', url, headers: { origin: 'http://localhost:3000' } })
      expect(passe.statusCode).toBe(401)
      await app.close()
    },
  )

  it('un chemin sans route répond 404, sans passer par une route', async () => {
    const app = await serveur()
    const res = await app.inject({ method: 'POST', url: '/api/inconnu', headers: { origin: 'http://localhost:3000' } })
    expect(res.statusCode).toBe(404)
    await app.close()
  })

  it("un GET avec Origin étrangère n'est pas bloqué par la garde", async () => {
    const app = await serveur()
    const res = await app.inject({ method: 'GET', url: '/health', headers: { origin: 'https://evil.example' } })
    expect(res.statusCode).toBe(200)
    await app.close()
  })
})

describe("réponses d'erreur", () => {
  it('une erreur inattendue répond 500 sans son message, et reste journalisée en entier', async () => {
    const log = captureLog()
    const app = await buildServer(loadConfig({ NODE_ENV: 'test' }), { logStream: log.stream })
    failingRoutes(app)
    const res = await app.inject({ method: 'GET', url: '/boom' })
    expect(res.statusCode).toBe(500)
    expect(res.headers['content-type']).toContain('application/json')
    expect(res.json()).toEqual({ error: 'Une erreur interne est survenue.' })
    expect(res.body).not.toMatch(/secret|delete from|Failed query/)
    await app.close()

    const logged = log.entries().filter((entry) => entry.level === 50)
    expect(logged).toHaveLength(1)
    expect(logged[0]).toMatchObject({
      msg: SQL_MESSAGE,
      // Le sérialiseur de pino ajoute au message ceux des causes.
      err: { type: 'Error', message: `${SQL_MESSAGE}: panne` },
      req: { method: 'GET', url: '/boom' },
      res: { statusCode: 500 },
    })
  })

  it("garde le statut d'origine d'une erreur 5xx, sans son message", async () => {
    const app = await buildServer(loadConfig({ NODE_ENV: 'test' }))
    failingRoutes(app)
    const res = await app.inject({ method: 'GET', url: '/indisponible' })
    expect(res.statusCode).toBe(503)
    expect(res.json()).toEqual({ error: 'Une erreur interne est survenue.' })
    await app.close()
  })

  it('laisse les erreurs de statut inférieur à 500 exactement comme le gestionnaire de Fastify', async () => {
    const app = await buildServer(loadConfig({ NODE_ENV: 'test' }))
    failingRoutes(app)
    const bare = Fastify()
    failingRoutes(bare)
    for (const probe of BELOW_500) {
      const [ours, reference] = [await app.inject(probe), await bare.inject(probe)]
      const label = `${probe.method} ${probe.url} ${probe.payload ?? ''}`
      expect(reference.statusCode, label).toBeGreaterThanOrEqual(400)
      expect(reference.statusCode, label).toBeLessThan(500)
      expect(ours.statusCode, label).toBe(reference.statusCode)
      expect(ours.headers['content-type'], label).toBe(reference.headers['content-type'])
      expect(ours.body, label).toBe(reference.body)
    }
    // Les deux refus de corps JSON que le guide décrit, à la lettre.
    const empty = await app.inject(BELOW_500[2]!)
    expect(empty.json()).toEqual({
      statusCode: 400,
      code: 'FST_ERR_CTP_EMPTY_JSON_BODY',
      error: 'Bad Request',
      message: "Body cannot be empty when content-type is set to 'application/json'",
    })
    expect(((await app.inject(BELOW_500[3]!)).json() as { code: string }).code).toBe('FST_ERR_CTP_INVALID_JSON_BODY')
    await app.close()
    await bare.close()
  })

  it('laisse le 429 de la limite par adresse IP tel que @fastify/rate-limit le rend', async () => {
    const app = await buildServer(loadConfig({ NODE_ENV: 'test', RATE_LIMIT_MAX: '1' }))
    await app.inject({ method: 'GET', url: '/health' })
    const res = await app.inject({ method: 'GET', url: '/health' })
    expect(res.statusCode).toBe(429)
    expect(res.headers['retry-after']).toBe('60')
    expect(res.json()).toEqual({
      statusCode: 429,
      error: 'Too Many Requests',
      message: 'Rate limit exceeded, retry in 1 minute',
    })
    await app.close()
  })

  it("passe par le gestionnaire d'une portée, puis par le nôtre si elle relance une erreur 5xx", async () => {
    const app = await buildServer(loadConfig({ NODE_ENV: 'test' }))
    await app.register(async (scope) => {
      scope.setErrorHandler((err, _req, reply) => {
        if ((err as { statusCode?: number }).statusCode === 404) return reply.code(404).send({ error: 'not found' })
        return reply.send(err)
      })
      scope.get('/portee/absent', async () => {
        throw Object.assign(new Error('absent'), { statusCode: 404 })
      })
      scope.get('/portee/boom', async () => {
        throw new Error(SQL_MESSAGE)
      })
    })
    const absent = await app.inject({ method: 'GET', url: '/portee/absent' })
    expect(absent.statusCode).toBe(404)
    expect(absent.json()).toEqual({ error: 'not found' })
    const boom = await app.inject({ method: 'GET', url: '/portee/boom' })
    expect(boom.statusCode).toBe(500)
    expect(boom.json()).toEqual({ error: 'Une erreur interne est survenue.' })
    await app.close()
  })
})
