import { randomBytes, randomUUID } from 'node:crypto'
import type { ReadStream } from 'node:fs'
import { mkdtempSync, rmSync } from 'node:fs'
import { mkdir, readdir, symlink, unlink, writeFile } from 'node:fs/promises'
import { get, type IncomingMessage } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { buffer } from 'node:stream/consumers'
import { fromBuffer } from 'yauzl'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { eq } from 'drizzle-orm'
import {
  addSessionPlayer,
  ensureMembership,
  recordAnswer,
  runMigrations,
  saveQnaResult,
  schema,
  setWordcloudRemoved,
  startTestDb,
} from '@splootlabs/db'
import { authorize, buildTestApp, type TestApp } from './testing/test-app.js'

// Export du compte par HTTP : contenu de l'archive, absence de secret, coupures en cours de route.
// Le choix des quiz et des parties est testé dans packages/db/src/repos/account-export.test.ts.

/** Fichiers ouverts en lecture par le serveur, pour vérifier qu'ils sont refermés. */
const opened = vi.hoisted(() => ({ streams: [] as ReadStream[] }))
vi.mock('node:fs', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:fs')>()
  return {
    ...actual,
    createReadStream: (...args: Parameters<typeof actual.createReadStream>) => {
      const stream = actual.createReadStream(...args)
      opened.streams.push(stream)
      return stream
    },
  }
})
/** Panne de base simulée pendant la collecte. */
const failure = vi.hoisted(() => ({ collect: false }))
vi.mock('@splootlabs/db', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@splootlabs/db')>()
  return {
    ...actual,
    collectAccountExport: async (...args: Parameters<typeof actual.collectAccountExport>) => {
      if (failure.collect) throw new Error('panne interne')
      return actual.collectAccountExport(...args)
    },
  }
})

type Host = Awaited<ReturnType<TestApp['signUp']>>
type QuestionType = (typeof schema.question.$inferInsert)['type']

let ctx: Awaited<ReturnType<typeof startTestDb>>
let t: TestApp
let mediaDir: string
let port: number
let seq = 0

beforeAll(async () => {
  ctx = await startTestDb()
  await runMigrations(ctx.db)
  mediaDir = mkdtempSync(join(tmpdir(), 'export-media-'))
  t = await buildTestApp(ctx, { env: { MEDIA_DIR: mediaDir } })
  await t.app.listen({ port: 0, host: '127.0.0.1' })
  port = (t.app.server.address() as AddressInfo).port
}, 120_000)

afterAll(async () => {
  await t?.app.close()
  await ctx?.stop()
  if (mediaDir) rmSync(mediaDir, { recursive: true, force: true })
})

const host = () => t.signUp(`export-${++seq}@example.org`)

const download = (cookie: string, query = '?lang=fr', app: TestApp = t) =>
  app.app.inject({ url: `/api/account/export${query}`, headers: { cookie } })

/** Relit une archive entière ; échoue sur un nom invalide ou en double. */
function readZip(archive: Buffer): Promise<Map<string, Buffer>> {
  return new Promise((resolve, reject) => {
    fromBuffer(archive, { lazyEntries: true }, (openError, zip) => {
      if (openError || !zip) return reject(openError)
      const files = new Map<string, Buffer>()
      zip.on('error', reject)
      zip.on('end', () => resolve(files))
      zip.on('entry', (entry) => {
        if (files.has(entry.fileName)) return reject(new Error(`nom en double : ${entry.fileName}`))
        zip.openReadStream(entry, (error, stream) => {
          if (error || !stream) return reject(error)
          buffer(stream).then((content) => {
            files.set(entry.fileName, content)
            zip.readEntry()
          }, reject)
        })
      })
      zip.readEntry()
    })
  })
}

async function exportOf(cookie: string, query?: string) {
  const res = await download(cookie, query)
  expect(res.statusCode).toBe(200)
  const files = await readZip(res.rawPayload)
  return {
    res,
    files,
    names: [...files.keys()],
    json: files.get('donnees.json')!.toString(),
    readme: files.get('LISEZMOI.txt')!.toString(),
  }
}

async function putImage(tenantId: string, name: string, bytes: Buffer = randomBytes(64)): Promise<Buffer> {
  await mkdir(join(mediaDir, tenantId), { recursive: true })
  await writeFile(join(mediaDir, tenantId, name), bytes)
  return bytes
}

async function quizIn(tenantId: string, ownerId: string, title: string, cover: string | null = null): Promise<string> {
  const [row] = await ctx.db.insert(schema.quiz).values({ tenantId, ownerId, title, cover }).returning()
  return row.id
}

async function questionIn(
  tenantId: string,
  quizId: string,
  orderIndex: number,
  values: { type?: QuestionType; prompt?: string; payload?: unknown; media?: string } = {},
): Promise<string> {
  const [row] = await ctx.db
    .insert(schema.question)
    .values({ tenantId, quizId, orderIndex, type: 'truefalse', prompt: 'Vrai ?', payload: { answer: true }, ...values })
    .returning()
  return row.id
}

async function gameIn(tenantId: string, quizId: string, hostId: string, startedAt: Date | null): Promise<string> {
  const [row] = await ctx.db
    .insert(schema.gameSession)
    .values({ tenantId, quizId, hostId, pin: String(100000 + ++seq), status: 'ended', startedAt })
    .returning()
  return row.id
}

const DECEMBER_20 = new Date('2026-12-20T18:30:00Z')

/** Partie jouée par deux personnes, avec chaque type dont le détail ne doit pas sortir. */
async function playedGame(u: Host) {
  const quizId = await quizIn(u.tenantId, u.userId, 'Culture générale')
  const truefalse = await questionIn(u.tenantId, quizId, 0)
  const cloud = await questionIn(u.tenantId, quizId, 1, { type: 'wordcloud', prompt: 'Un mot ?', payload: {} })
  const poll = await questionIn(u.tenantId, quizId, 2, {
    type: 'poll',
    prompt: 'Votre choix ?',
    payload: { options: [{ label: 'Thé' }, { label: 'Café' }] },
  })
  const qna = await questionIn(u.tenantId, quizId, 3, { type: 'qna', prompt: 'Vos questions', payload: {} })
  const sessionId = await gameIn(u.tenantId, quizId, u.userId, DECEMBER_20)
  const lea = await addSessionPlayer(ctx.db, sessionId, { nickname: 'Léa', joinToken: `SECRET-${randomUUID()}` })
  const tom = await addSessionPlayer(ctx.db, sessionId, { nickname: 'Tom', joinToken: `SECRET-${randomUUID()}` })
  const answer = (questionId: string, playerId: string, value: unknown) =>
    recordAnswer(ctx.db, { sessionId, questionId, playerId, answer: value, timeMs: 1200, isCorrect: true, points: 0 })
  await answer(truefalse, lea.id, { value: true })
  await answer(cloud, lea.id, { words: ['banquise', 'grossier'] })
  await answer(cloud, tom.id, { words: ['banquise'] })
  await answer(poll, lea.id, { optionIndexes: [1] })
  await setWordcloudRemoved(ctx.db, sessionId, cloud, ['grossier'])
  await saveQnaResult(ctx.db, {
    sessionId,
    tenantId: u.tenantId,
    questionId: qna,
    received: 1,
    voters: 1,
    anonymous: true,
    // Un pseudo resté en base malgré l'anonymat ne doit pas sortir non plus.
    items: [{ rank: 1, text: 'À quelle heure la pause ?', votes: 1, nickname: 'Pseudo-anonyme' }],
  })
  return { quizId, sessionId, playerIds: [lea.id, tom.id] }
}

describe("contenu de l'archive", () => {
  it('contient le JSON, un CSV par partie, les images et la notice', async () => {
    const u = await host()
    const { sessionId, quizId } = await playedGame(u)
    const image = `${randomUUID()}.png`
    const imageBytes = await putImage(u.tenantId, image)

    const { res, files, json } = await exportOf(u.cookie)
    expect(res.headers['content-type']).toBe('application/zip')
    expect(res.headers['cache-control']).toBe('no-store')
    const data = JSON.parse(json)
    expect(res.headers['content-disposition']).toBe(
      `attachment; filename="pengou-export-${data.exporteLe.slice(0, 10)}.zip"`,
    )
    expect(data.format).toBe(1)
    expect(Object.keys(data).sort()).toEqual([
      'applicationsConnectees',
      'avis',
      'clesApi',
      'connexions',
      'espaces',
      'exporteLe',
      'format',
      'parties',
      'profil',
      'quiz',
    ])
    const csvName = `parties/2026-12-20-culture-generale-${sessionId.slice(0, 8)}.csv`
    expect([...files.keys()].sort()).toEqual(
      ['LISEZMOI.txt', 'donnees.json', csvName, `images/${u.tenantId}/${image}`].sort(),
    )
    expect(files.get(`images/${u.tenantId}/${image}`)).toEqual(imageBytes)

    expect(data.profil).toMatchObject({ adresseEmail: `export-${seq - 1}@example.org`, adresseConfirmee: false })
    expect(data.espaces).toEqual([{ id: u.tenantId, nom: expect.any(String), role: 'owner', contenuExporte: 'tout' }])
    expect(data.quiz).toHaveLength(1)
    expect(data.quiz[0]).toMatchObject({ id: quizId, espace: u.tenantId, titre: 'Culture générale' })
    expect(data.quiz[0].questions).toHaveLength(4)
    expect(data.parties).toHaveLength(1)
    expect(data.parties[0]).toMatchObject({
      id: sessionId,
      quiz: { id: quizId, titre: 'Culture générale' },
      demarreeLe: DECEMBER_20.toISOString(),
      fichier: csvName,
    })
  })

  it('le CSV est identique à celui du rapport', async () => {
    const u = await host()
    const { sessionId } = await playedGame(u)
    for (const lang of ['fr', 'en', 'es']) {
      const { files, names } = await exportOf(u.cookie, `?lang=${lang}`)
      const csv = await t.app.inject({
        url: `/api/sessions/${sessionId}/export.csv?lang=${lang}`,
        headers: { cookie: u.cookie, 'x-tenant-id': u.tenantId },
      })
      expect(csv.statusCode).toBe(200)
      expect(files.get(names.find((name) => name.startsWith('parties/'))!)).toEqual(csv.rawPayload)
    }
  })

  it('notice dans la langue demandée, puis dans celle du navigateur', async () => {
    const u = await host()
    expect((await exportOf(u.cookie, '?lang=fr')).readme).toContain('Export de vos données Pengou')
    expect((await exportOf(u.cookie, '?lang=es')).readme).toContain('Exportación de tus datos de Pengou')
    const res = await t.app.inject({
      url: '/api/account/export',
      headers: { cookie: u.cookie, 'accept-language': 'en-GB' },
    })
    expect((await readZip(res.rawPayload)).get('LISEZMOI.txt')!.toString()).toContain('Export of your Pengou data')
  })

  it('notice : contenu des espaces quittés, parties jamais commencées, dates en UTC', async () => {
    const u = await host()
    const quizId = await quizIn(u.tenantId, u.userId, 'Jamais jouée')
    await ctx.db
      .insert(schema.gameSession)
      .values({ tenantId: u.tenantId, quizId, hostId: u.userId, pin: '730164', status: 'abandoned' })
    const { names, readme } = await exportOf(u.cookie)
    expect(names.some((name) => name.startsWith('parties/non-demarree-jamais-jouee-'))).toBe(true)
    expect(readme).toContain(
      "Le nom d'un fichier commence par la date de la partie, en temps universel (UTC), ou par « non-demarree » si elle n'a jamais commencé.",
    )
    expect(readme).toContain(
      "Le contenu laissé dans des espaces que vous avez quittés n'est pas inclus. Vous pouvez le demander à l'administrateur de l'instance.",
    )
  })

  it('aucun secret', async () => {
    const u = await host()
    await playedGame(u)
    const key = await t.apiKeys.create({
      userId: u.userId,
      tenantId: u.tenantId,
      name: 'Ma clé',
      scopes: ['quizzes:read'],
      durationDays: 90,
    })
    const tokens = await authorize(t, u.cookie, {
      scope: 'quizzes:read offline_access',
      tenantId: u.tenantId,
      grant: ['quizzes:read'],
    })
    const { db } = ctx
    const [account] = await db.select().from(schema.account).where(eq(schema.account.userId, u.userId))
    const sessions = await db.select().from(schema.session).where(eq(schema.session.userId, u.userId))
    const [apikey] = await db.select().from(schema.apikey).where(eq(schema.apikey.referenceId, u.userId))
    const refresh = await db
      .select()
      .from(schema.oauthRefreshToken)
      .where(eq(schema.oauthRefreshToken.userId, u.userId))
    const secrets = [
      account.password,
      ...sessions.flatMap((row) => [row.token, row.id]),
      apikey.key,
      apikey.start,
      apikey.id,
      key.secret,
      ...refresh.map((row) => row.token),
      tokens.access_token,
      tokens.refresh_token,
      'SECRET-',
    ].filter((secret): secret is string => typeof secret === 'string' && secret.length > 0)
    expect(secrets.length).toBeGreaterThanOrEqual(10)

    const { files, json } = await exportOf(u.cookie)
    for (const [name, content] of files) {
      for (const secret of secrets) expect(content.includes(secret), `${name} : ${secret.slice(0, 8)}`).toBe(false)
    }
    const data = JSON.parse(json)
    expect(Object.keys(data.connexions[0]).sort()).toEqual(['adresseIp', 'creeeLe', 'expireLe', 'navigateur'])
    expect(data.clesApi).toEqual([
      {
        nom: 'Ma clé',
        espace: u.tenantId,
        permissions: ['quizzes:read'],
        creeeLe: expect.any(String),
        expireLe: expect.any(String),
        dernierUsageLe: null,
      },
    ])
    expect(data.applicationsConnectees).toEqual([
      { nom: 'Client de test', espace: u.tenantId, permissions: expect.any(Array), autoriseeLe: expect.any(String) },
    ])
  })

  it('aucun vote ni mot rattaché à un joueur, mots retirés absents, questions anonymes sans pseudo', async () => {
    const u = await host()
    const { playerIds } = await playedGame(u)
    const { files, json } = await exportOf(u.cookie)
    const [game] = JSON.parse(json).parties
    expect(game.joueurs).toEqual([
      {
        pseudo: expect.any(String),
        scoreTotal: 0,
        reponsesCorrectes: expect.any(Number),
        reponsesDonnees: expect.any(Number),
      },
      {
        pseudo: expect.any(String),
        scoreTotal: 0,
        reponsesCorrectes: expect.any(Number),
        reponsesDonnees: expect.any(Number),
      },
    ])
    expect(game.questions[1].nuageDeMots).toEqual({
      participants: 2,
      totalMots: 2,
      mots: [{ texte: 'banquise', occurrences: 2 }],
    })
    expect(game.questions[2].sondage).toEqual({
      votants: 1,
      choixMultiple: false,
      choix: [
        { texte: 'Thé', votes: 0 },
        { texte: 'Café', votes: 1 },
      ],
    })
    expect(game.questions[3].questionsDeLaSalle).toEqual({
      recues: 1,
      votants: 1,
      anonymes: true,
      propositions: [{ rang: 1, texte: 'À quelle heure la pause ?', votes: 1, pseudo: null }],
    })
    for (const content of files.values()) {
      for (const hidden of ['grossier', 'Pseudo-anonyme', 'optionIndexes', ...playerIds]) {
        expect(content.includes(hidden), hidden).toBe(false)
      }
    }
  })

  it('espace partagé : seulement les images de ses quiz', async () => {
    const team = await host()
    const u = await host()
    // Propriétaire elle aussi : elle pourrait tout voir, mais n'exporte que ce qui est à elle.
    await ensureMembership(ctx.db, u.userId, team.tenantId, 'owner')
    const url = (name: string) => `/uploads/${team.tenantId}/${name}`
    const quizId = await quizIn(team.tenantId, u.userId, 'Le mien', url('couverture.png'))
    await questionIn(team.tenantId, quizId, 0, { media: url('question.png') })
    const theirs = await quizIn(team.tenantId, team.userId, 'Quiz du collègue', url('collegue.png'))
    await gameIn(team.tenantId, theirs, team.userId, DECEMBER_20)
    for (const name of ['couverture.png', 'question.png', 'collegue.png', 'orpheline.png']) {
      await putImage(team.tenantId, name)
    }

    const { names, json, readme } = await exportOf(u.cookie)
    expect(names.filter((name) => name.startsWith('images/')).sort()).toEqual([
      `images/${team.tenantId}/couverture.png`,
      `images/${team.tenantId}/question.png`,
    ])
    expect(names.some((name) => name.startsWith('parties/'))).toBe(false)
    expect(json).not.toContain('collègue')
    expect(json).not.toContain('collegue.png')
    expect(readme).not.toContain('.png')
  })

  it('espace où la personne est seule : chaque fichier simple du dossier, sans dossier, lien ni fichier caché', async () => {
    const u = await host()
    await putImage(u.tenantId, 'orpheline.png')
    await putImage(u.tenantId, '.cache')
    await mkdir(join(mediaDir, u.tenantId, 'dossier.png'))
    // Sans le droit de créer un lien (Windows sans mode développeur), le reste du test demeure.
    await symlink(join(mediaDir, u.tenantId, 'orpheline.png'), join(mediaDir, u.tenantId, 'lien.png')).catch(() => {})
    const { names } = await exportOf(u.cookie)
    expect(names.filter((name) => name.startsWith('images/'))).toEqual([`images/${u.tenantId}/orpheline.png`])
  })

  it('image absente au départ : export complet, nom cité dans LISEZMOI.txt', async () => {
    const u = await host()
    const quizId = await quizIn(u.tenantId, u.userId, 'Images', `/uploads/${u.tenantId}/perdue.png`)
    await questionIn(u.tenantId, quizId, 0, { media: `/uploads/${u.tenantId}/presente.png` })
    await putImage(u.tenantId, 'presente.png')
    const { names, readme } = await exportOf(u.cookie)
    expect(names).toContain(`images/${u.tenantId}/presente.png`)
    expect(names).not.toContain(`images/${u.tenantId}/perdue.png`)
    expect(readme).toContain(`images/${u.tenantId}/perdue.png`)
    expect(readme).not.toContain('presente.png')
  })

  it('media externe ou hors du dossier : jamais lu', async () => {
    const other = await host()
    const u = await host()
    await ensureMembership(ctx.db, other.userId, u.tenantId, 'member')
    await putImage(other.tenantId, 'x.png')
    await putImage(u.tenantId, 'interne.png')
    await writeFile(join(mediaDir, 'racine.png'), 'racine')
    const quizId = await quizIn(u.tenantId, u.userId, 'Médias', 'https://exemple.org/uploads/x.png')
    const medias = [
      `/uploads/${u.tenantId}/../${other.tenantId}/x.png`,
      `/uploads/${other.tenantId}/x.png`,
      `/uploads/${u.tenantId}/../racine.png`,
      `/uploads/${u.tenantId}/..`,
      `/uploads/${u.tenantId}/`,
      `/uploads/${u.tenantId}/..%2Fracine.png`,
      `/uploads/${u.tenantId}/..\\racine.png`,
      `/uploads/${u.tenantId}//interne.png`,
      `/uploads/${u.tenantId}/interne.png?x=1`,
      `uploads/${u.tenantId}/interne.png`,
      `https://exemple.org/uploads/${u.tenantId}/interne.png`,
    ]
    for (const [index, media] of medias.entries()) await questionIn(u.tenantId, quizId, index, { media })
    opened.streams = []
    const { names, readme } = await exportOf(u.cookie)
    expect(names.filter((name) => name.startsWith('images/'))).toEqual([])
    expect(readme).not.toContain('.png')
    expect(opened.streams).toEqual([])
  })

  it('titres homonymes ou sans lettre : noms distincts et valides', async () => {
    const u = await host()
    const long = 'a'.repeat(300)
    const expected: string[] = []
    for (const [title, startedAt, prefix] of [
      ['Éléphant / Bleu !', DECEMBER_20, '2026-12-20-elephant-bleu'],
      ['Éléphant / Bleu !', DECEMBER_20, '2026-12-20-elephant-bleu'],
      ['🎉', DECEMBER_20, '2026-12-20-partie'],
      ['🎉', null, 'non-demarree-partie'],
      ['../../etc', null, 'non-demarree-etc'],
      [long, null, `non-demarree-${'a'.repeat(60)}`],
    ] as const) {
      const id = await gameIn(u.tenantId, await quizIn(u.tenantId, u.userId, title), u.userId, startedAt)
      expected.push(`parties/${prefix}-${id.slice(0, 8)}.csv`)
    }
    const { names } = await exportOf(u.cookie)
    expect(names.filter((name) => name.startsWith('parties/')).sort()).toEqual(expected.sort())
  })

  it("deux parties au même début d'identifiant : deux fichiers", async () => {
    const u = await host()
    const quizId = await quizIn(u.tenantId, u.userId, 'Jumeaux')
    const tails = ['4000-8000-000000000001', '4000-8000-000000000002']
    for (const tail of tails) {
      await ctx.db.insert(schema.gameSession).values({
        id: `abcdef12-0000-${tail}`,
        tenantId: u.tenantId,
        quizId,
        hostId: u.userId,
        pin: String(100000 + ++seq),
        status: 'ended',
        startedAt: DECEMBER_20,
      })
    }
    const { names } = await exportOf(u.cookie)
    expect(names.filter((name) => name.startsWith('parties/'))).toHaveLength(2)
  })
})

/** Téléchargement par le réseau, réponse reçue mais pas encore lue. */
function openDownload(cookie: string): Promise<IncomingMessage> {
  return new Promise((resolve, reject) => {
    get({ host: '127.0.0.1', port, path: '/api/account/export', headers: { cookie }, agent: false }, resolve).on(
      'error',
      reject,
    )
  })
}

/** Assez pour que l'envoi attende le client : bien plus que les tampons du réseau. */
const LARGE = 40 * 1024 * 1024

describe('coupures en cours de route', () => {
  it("image disparue pendant l'export : le flux est coupé en erreur", async () => {
    const u = await host()
    await putImage(u.tenantId, 'a.png', randomBytes(LARGE))
    await putImage(u.tenantId, 'b.png')
    const res = await openDownload(u.cookie)
    expect(res.statusCode).toBe(200)
    await unlink(join(mediaDir, u.tenantId, 'b.png'))
    await expect(buffer(res)).rejects.toThrow()
    expect(res.complete).toBe(false)
  })

  it("partie supprimée pendant l'export : le flux est coupé en erreur", async () => {
    const u = await host()
    const { createAccountArchive } = await import('./account-export.js')
    const { collectAccountExport } = await import('@splootlabs/db')
    const { sessionId } = await playedGame(u)
    const data = await collectAccountExport(ctx.db, u.userId)
    await ctx.db.delete(schema.gameSession).where(eq(schema.gameSession.id, sessionId))
    const archive = await createAccountArchive({
      db: ctx.db,
      userId: u.userId,
      data,
      mediaDir,
      lang: 'fr',
      now: new Date(),
    })
    await expect(buffer(archive)).rejects.toThrow('introuvable')
  })

  it('client parti en cours de route : aucun fichier laissé ouvert, le serveur répond encore', async () => {
    const u = await host()
    await putImage(u.tenantId, 'a.png', randomBytes(LARGE))
    await putImage(u.tenantId, 'b.png')
    opened.streams = []
    const res = await openDownload(u.cookie)
    res.on('error', () => {})
    await vi.waitFor(() => expect(opened.streams).toHaveLength(1))
    expect(opened.streams[0].closed).toBe(false)
    res.destroy()
    await vi.waitFor(() => expect(opened.streams.every((stream) => stream.closed)).toBe(true))
    // L'image suivante n'a pas été ouverte pour personne.
    expect(opened.streams).toHaveLength(1)
    expect((await t.app.inject({ url: '/health' })).statusCode).toBe(200)
    expect((await readdir(join(mediaDir, u.tenantId))).sort()).toEqual(['a.png', 'b.png'])
  })

  it('panne avant le premier octet : 500 en JSON, sans en-tête de téléchargement', async () => {
    const u = await host()
    failure.collect = true
    try {
      const res = await download(u.cookie)
      expect(res.statusCode).toBe(500)
      expect(res.json()).toEqual({ error: 'Une erreur interne est survenue.' })
      expect(res.headers['content-type']).toContain('application/json')
      expect(res.headers['content-disposition']).toBeUndefined()
    } finally {
      failure.collect = false
    }
  })
})

describe('accès', () => {
  it("sixième export dans l'heure : 429, compté par compte", async () => {
    const u = await host()
    const other = await host()
    for (let i = 0; i < 5; i++) expect((await download(u.cookie)).statusCode).toBe(200)
    const sixth = await download(u.cookie)
    expect(sixth.statusCode).toBe(429)
    expect(sixth.json().code).toBe('RATE_LIMITED')
    expect(Number(sixth.headers['retry-after'])).toBeGreaterThan(600)
    expect(Number(sixth.headers['retry-after'])).toBeLessThanOrEqual(3600)
    expect((await download(other.cookie)).statusCode).toBe(200)
  })

  it('CGU en attente : 200', async () => {
    const legal = await buildTestApp(ctx, {
      env: {
        MEDIA_DIR: mediaDir,
        LEGAL_TERMS_URL: 'https://pengou.fr/cgu/',
        LEGAL_PRIVACY_URL: 'https://pengou.fr/politique-de-confidentialite/',
        LEGAL_TERMS_VERSION: '2026-10-31',
      },
    })
    try {
      const u = await host()
      const quizzes = await legal.app.inject({
        url: '/api/quizzes',
        headers: { cookie: u.cookie, 'x-tenant-id': u.tenantId },
      })
      expect(quizzes.json().code).toBe('TERMS_ACCEPTANCE_REQUIRED')
      expect((await download(u.cookie, '', legal)).statusCode).toBe(200)
    } finally {
      await legal.app.close()
    }
  })

  it('sans session : 401 ; clé API : 403 ; invité : 403 ; HEAD : aucune route', async () => {
    expect((await download('')).statusCode).toBe(401)
    const u = await host()
    const { secret } = await t.apiKeys.create({
      userId: u.userId,
      tenantId: u.tenantId,
      name: 'Essai',
      scopes: ['workspace:manage'],
      durationDays: 90,
    })
    const byKey = await t.app.inject({
      url: '/api/account/export',
      headers: { authorization: `Bearer ${secret}`, cookie: u.cookie },
    })
    expect(byKey.statusCode).toBe(403)
    expect(byKey.json().code).toBe('INSUFFICIENT_SCOPE')
    const guest = await t.auth.api.signInAnonymous({ headers: new Headers(), returnHeaders: true })
    const cookie = guest.headers
      .getSetCookie()
      .map((c) => c.split(';')[0])
      .join('; ')
    const byGuest = await download(cookie)
    expect(byGuest.statusCode).toBe(403)
    expect(byGuest.json().code).toBe('GUEST_NOT_ALLOWED')
    const head = await t.app.inject({ method: 'HEAD', url: '/api/account/export', headers: { cookie: u.cookie } })
    expect(head.statusCode).toBe(404)
  })
})
