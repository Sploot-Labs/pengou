import { createReadStream, type Dirent } from 'node:fs'
import { lstat, readdir } from 'node:fs/promises'
import { join } from 'node:path'
import { Readable, type PassThrough } from 'node:stream'
import { ZipFile } from 'yazl'
import {
  getSessionReport,
  slugify,
  tenantScope,
  type AccountExportData,
  type Db,
  type ExportSpace,
  type SessionReport,
} from '@splootlabs/db'
import type { Lang } from '@splootlabs/shared/i18n'
import { exportLabel } from './i18n/localize.js'
import { buildReportCsv } from './report-csv.js'
import { isUuid } from './validation.js'

/** Version de la forme de `donnees.json`, à augmenter si une clé change de sens ou disparaît. */
const EXPORT_FORMAT = 1

/** Longueur maximale du titre dans un nom de fichier. */
const MAX_SLUG_LENGTH = 60

type ArchiveInput = {
  /** Connexion privilégiée : la portée de chaque lecture est donnée par `data.spaces`. */
  db: Db
  userId: string
  data: AccountExportData
  mediaDir: string
  lang: Lang
  now: Date
}

type SessionRef = AccountExportData['sessions'][number]

type Image = { entry: string; path: string; size: number }

/** Nom de fichier sans séparateur, qui ne commence pas par un point : ni sous-dossier, ni remontée, ni fichier caché. */
const SIMPLE_NAME = /^[A-Za-z0-9_-][A-Za-z0-9._-]*$/

const day = (date: Date): string => date.toISOString().slice(0, 10)

/** Titre réduit à un morceau de nom de fichier ; « partie » s'il n'a ni lettre latine ni chiffre. */
function titleSlug(title: string): string {
  const plain = title.normalize('NFD').replace(/\p{Diacritic}/gu, '')
  return slugify(slugify(plain).slice(0, MAX_SLUG_LENGTH)) || 'partie'
}

/** Nom du CSV de chaque partie, par identifiant de partie. */
function reportNames(sessions: SessionRef[]): Map<string, string> {
  const names = new Map<string, string>()
  const taken = new Set<string>()
  for (const { id, quizTitle, startedAt } of sessions) {
    const prefix = `parties/${startedAt ? day(startedAt) : 'non-demarree'}-${titleSlug(quizTitle)}`
    const short = `${prefix}-${id.slice(0, 8)}.csv`
    const name = taken.has(short) ? `${prefix}-${id}.csv` : short
    taken.add(name)
    names.set(id, name)
  }
  return names
}

/** Nom du fichier si `media` désigne exactement une image de cet espace, sinon `null` (adresse externe, chemin détourné). */
function localImageName(media: string | null, tenantId: string): string | null {
  const prefix = `/uploads/${tenantId}/`
  if (!media?.startsWith(prefix)) return null
  const name = media.slice(prefix.length)
  return SIMPLE_NAME.test(name) ? name : null
}

function isMissing(error: unknown): boolean {
  return (error as NodeJS.ErrnoException | null)?.code === 'ENOENT'
}

/** Taille d'un fichier ordinaire ; `null` s'il est absent ou d'une autre nature (dossier, lien). */
async function regularFileSize(path: string): Promise<number | null> {
  try {
    const stats = await lstat(path)
    return stats.isFile() ? stats.size : null
  } catch (error) {
    if (isMissing(error)) return null
    throw error
  }
}

async function folderEntries(dir: string): Promise<Dirent[]> {
  try {
    return await readdir(dir, { withFileTypes: true })
  } catch (error) {
    if (isMissing(error)) return []
    throw error
  }
}

/** Images d'un espace : celles que citent les quiz exportés, plus tout le dossier si la personne y est seule. */
async function listImages(
  space: ExportSpace,
  quizzes: AccountExportData['quizzes'],
  mediaDir: string,
): Promise<{ images: Image[]; missing: string[] }> {
  const { tenantId } = space
  if (!isUuid(tenantId)) throw new Error('Identifiant de tenant inattendu.')
  const dir = join(mediaDir, tenantId)
  const names = new Set<string>()
  for (const quiz of quizzes) {
    if (quiz.tenantId !== tenantId) continue
    for (const media of [quiz.cover, ...quiz.questions.map((question) => question.media)]) {
      const name = localImageName(media, tenantId)
      if (name) names.add(name)
    }
  }
  if (space.scope === 'all') {
    for (const file of await folderEntries(dir)) {
      if (file.isFile() && SIMPLE_NAME.test(file.name)) names.add(file.name)
    }
  }
  const images: Image[] = []
  const missing: string[] = []
  for (const name of [...names].sort()) {
    const path = join(dir, name)
    const entry = `images/${tenantId}/${name}`
    const size = await regularFileSize(path)
    if (size === null) missing.push(entry)
    else images.push({ entry, path, size })
  }
  return { images, missing }
}

function buildReadme(lang: Lang, now: Date, missing: string[]): string {
  const l = exportLabel.bind(null, lang)
  const paragraphs = [
    l('Export de vos données Pengou du {date}', { date: day(now) }),
    l(
      'donnees.json : votre profil, vos espaces, vos quiz et leurs questions, vos parties et leurs résultats, vos avis, vos connexions, vos clés API et vos applications connectées. Les dates sont en temps universel (UTC).',
    ),
    l(
      "parties/ : un tableau CSV par partie, le même que celui du rapport. Le nom d'un fichier commence par la date de la partie, en temps universel (UTC), ou par « non-demarree » si elle n'a jamais commencé.",
    ),
    l(
      "images/ : les images, rangées par espace. Le nom de chaque dossier est l'identifiant de l'espace dans donnees.json.",
    ),
    l(
      "Dans un espace dont vous êtes l'unique membre, tout le contenu est exporté. Dans un espace partagé, l'export se limite à vos quiz, aux images qu'ils utilisent et aux parties que vous avez animées.",
    ),
    l(
      "Le contenu laissé dans des espaces que vous avez quittés n'est pas inclus. Vous pouvez le demander à l'administrateur de l'instance.",
    ),
    l("L'export ne contient ni mot de passe, ni clé secrète, ni jeton d'accès."),
  ]
  if (missing.length > 0) {
    const intro = l(
      'Ces images sont citées par vos quiz mais introuvables sur le serveur. Elles manquent dans cet export :',
    )
    paragraphs.push([intro, ...missing].join('\n'))
  }
  return `${paragraphs.join('\n\n')}\n`
}

// Formes de `donnees.json`. Chaque champ est nommé un à un, sans jamais recopier une ligne de la base :
// une colonne ajoutée plus tard n'entre pas dans l'export sans une décision ici.

type Source = AccountExportData['quizzes'][number]['source']

const sourceJson = (source: Source) =>
  source && { nom: source.name, licence: source.license, adresse: source.url ?? null }

const profileJson = (profile: AccountExportData['profile']) => ({
  nom: profile.name,
  adresseEmail: profile.email,
  adresseConfirmee: profile.emailVerified,
  inscritLe: profile.createdAt,
  versionCguAcceptee: profile.termsVersion,
  cguAccepteesLe: profile.termsAcceptedAt,
  langue: profile.lang,
  fuseauHoraire: profile.timeZone,
  provenanceInscription: profile.signupSource,
  oppositionEmailsLe: profile.emailsOptOutAt,
})

const loginSessionJson = (session: AccountExportData['loginSessions'][number]) => ({
  creeeLe: session.createdAt,
  expireLe: session.expiresAt,
  adresseIp: session.ipAddress,
  navigateur: session.userAgent,
})

const spaceJson = (space: ExportSpace) => ({
  id: space.tenantId,
  nom: space.name,
  role: space.role,
  contenuExporte: space.scope === 'all' ? 'tout' : 'personnel',
})

const quizJson = (quiz: AccountExportData['quizzes'][number]) => ({
  id: quiz.id,
  espace: quiz.tenantId,
  titre: quiz.title,
  description: quiz.description,
  couverture: quiz.cover,
  source: sourceJson(quiz.source),
  creeLe: quiz.createdAt,
  modifieLe: quiz.updatedAt,
  archiveLe: quiz.archivedAt,
  questions: quiz.questions.map((question) => ({
    type: question.type,
    enonce: question.prompt,
    contenu: question.payload,
    media: question.media,
    texteAlternatif: question.mediaAlt,
    tempsReponseSecondes: question.timeLimit,
    tempsLectureSecondes: question.readingTime,
    source: sourceJson(question.source),
  })),
})

function reportQuestionJson({ wordcloud, poll, qna, ...question }: SessionReport['questions'][number]) {
  return {
    enonce: question.prompt,
    type: question.type,
    reponsesDonnees: question.answerCount,
    reponsesCorrectes: question.correctCount,
    tempsMoyenMs: question.avgTimeMs,
    nuageDeMots: wordcloud && {
      participants: wordcloud.participants,
      totalMots: wordcloud.totalWords,
      mots: wordcloud.words.map((word) => ({ texte: word.text, occurrences: word.count })),
    },
    sondage: poll && {
      votants: poll.voters,
      choixMultiple: poll.multiple,
      choix: poll.options.map((option) => ({ texte: option.label, votes: option.votes })),
    },
    questionsDeLaSalle: qna && {
      recues: qna.received,
      votants: qna.voters,
      anonymes: qna.anonymous,
      propositions: qna.items.map((item) => ({
        rang: item.rank,
        texte: item.text,
        votes: item.votes,
        pseudo: qna.anonymous ? null : item.nickname,
      })),
    },
  }
}

/** Une partie, d'après son rapport : jamais les réponses brutes, qui diraient qui a voté ou écrit quoi. */
const reportJson = (report: SessionReport, ref: SessionRef, file: string | undefined) => ({
  id: ref.id,
  espace: ref.tenantId,
  quiz: { id: report.session.quizId, titre: report.session.quizTitle },
  code: report.session.pin,
  statut: report.session.status,
  demarreeLe: report.session.startedAt,
  termineeLe: report.session.endedAt,
  fichier: file,
  joueurs: report.players.map((player) => ({
    pseudo: player.nickname,
    scoreTotal: player.totalScore,
    reponsesCorrectes: player.correctCount,
    reponsesDonnees: player.answerCount,
  })),
  questions: report.questions.map(reportQuestionJson),
})

const feedbackJson = (feedback: AccountExportData['feedback'][number]) => ({
  note: feedback.rating,
  commentaire: feedback.comment,
  langue: feedback.lang,
  provenance: feedback.source,
  donneLe: feedback.createdAt,
})

const apiKeyJson = (key: AccountExportData['apiKeys'][number]) => ({
  nom: key.name,
  espace: key.tenantId,
  permissions: key.permissions,
  creeeLe: key.createdAt,
  expireLe: key.expiresAt,
  dernierUsageLe: key.lastRequest,
})

const connectedAppJson = (app: AccountExportData['connectedApps'][number]) => ({
  nom: app.clientName,
  espace: app.tenantId,
  permissions: app.scopes,
  autoriseeLe: app.createdAt,
})

type ReadReport = (ref: SessionRef) => Promise<SessionReport>

/** `donnees.json` au fil de l'eau : une seule partie en mémoire à la fois. */
async function* writeJson(
  data: AccountExportData,
  now: Date,
  readReport: ReadReport,
  names: Map<string, string>,
): AsyncGenerator<string> {
  yield `{\n"format": ${EXPORT_FORMAT},\n"exporteLe": ${JSON.stringify(now)},\n`
  yield `"profil": ${JSON.stringify(profileJson(data.profile))},\n`
  yield `"connexions": ${JSON.stringify(data.loginSessions.map(loginSessionJson))},\n`
  yield `"espaces": ${JSON.stringify(data.spaces.map(spaceJson))},\n`
  yield `"avis": ${JSON.stringify(data.feedback.map(feedbackJson))},\n`
  yield `"clesApi": ${JSON.stringify(data.apiKeys.map(apiKeyJson))},\n`
  yield `"applicationsConnectees": ${JSON.stringify(data.connectedApps.map(connectedAppJson))},\n`
  yield '"quiz": ['
  let separator = '\n'
  for (const quiz of data.quizzes) {
    yield separator + JSON.stringify(quizJson(quiz))
    separator = ',\n'
  }
  yield '],\n"parties": ['
  separator = '\n'
  for (const ref of data.sessions) {
    yield separator + JSON.stringify(reportJson(await readReport(ref), ref, names.get(ref.id)))
    separator = ',\n'
  }
  yield ']\n}\n'
}

/**
 * Archive ZIP de l'export, écrite au rythme de son lecteur : une seule entrée ouverte et une seule partie
 * en mémoire à la fois. Les images déjà absentes sont repérées avant de commencer et citées dans
 * `LISEZMOI.txt`. Ensuite, toute erreur détruit le flux : l'archive reste alors sans son index final, donc
 * illisible, et ne peut pas passer pour complète. Détruire le flux referme l'entrée ouverte.
 */
export async function createAccountArchive(input: ArchiveInput): Promise<Readable> {
  const { db, userId, data, mediaDir, lang, now } = input
  const images: Image[] = []
  const missing: string[] = []
  for (const space of data.spaces) {
    const found = await listImages(space, data.quizzes, mediaDir)
    images.push(...found.images)
    missing.push(...found.missing)
  }

  const scopes = new Map(
    data.spaces.map((space) => [
      space.tenantId,
      tenantScope(db, space.tenantId, space.scope === 'own' ? userId : undefined),
    ]),
  )
  const readReport: ReadReport = async (ref) => {
    const scope = scopes.get(ref.tenantId)
    const report = scope && (await getSessionReport(scope, ref.id))
    if (!report) throw new Error(`Export : partie ${ref.id} introuvable`)
    return report
  }

  const zip = new ZipFile()
  const output = zip.outputStream as PassThrough
  let current: Readable | null = null
  const fail = (error: unknown) => {
    output.destroy(error instanceof Error ? error : new Error(String(error)))
  }
  // Le lecteur reçoit l'erreur par le flux ; cette écoute évite seulement qu'une erreur survenue avant
  // qu'il ne s'y branche n'arrête le processus.
  output.on('error', () => {})
  output.on('close', () => current?.destroy())
  zip.on('error', fail)

  /** Ajoute une entrée dont la source n'est ouverte qu'à son tour, et jamais après la fin du flux. */
  const addLazy = (name: string, options: { compress?: boolean; size?: number }, open: () => Promise<Readable>) => {
    zip.addReadStreamLazy(name, { ...options, mtime: now }, (ready) => {
      if (output.destroyed) return
      open().then((source) => {
        source.on('error', fail)
        if (output.destroyed) {
          source.destroy()
          return
        }
        current = source
        ready(null, source)
      }, fail)
    })
  }

  const names = reportNames(data.sessions)
  zip.addBuffer(Buffer.from(buildReadme(lang, now, missing)), 'LISEZMOI.txt', { mtime: now })
  addLazy('donnees.json', {}, async () => Readable.from(writeJson(data, now, readReport, names)))
  for (const ref of data.sessions) {
    addLazy(names.get(ref.id) as string, {}, async () =>
      Readable.from([Buffer.from(buildReportCsv(await readReport(ref), lang))]),
    )
  }
  for (const { entry, path, size } of images) {
    // Déjà compressées par leur format. La taille relevée au départ est vérifiée par yazl.
    addLazy(entry, { compress: false, size }, async () => createReadStream(path))
  }
  zip.end()
  return output
}
