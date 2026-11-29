import type { FastifyInstance } from 'fastify'
import type { SessionReport, SessionStatus, Db } from '@splootlabs/db'
import { pollPercent } from '@splootlabs/quiz'
import type { AppConfig } from '@splootlabs/shared'
import { pluralCategory, type Lang } from '@splootlabs/shared/i18n'
import { requireUser } from '../require-user.js'
import { listSessions, getSessionReport } from '../operations/reports.js'
import { actorOr403, sendOp, type OpDeps } from '../operations/types.js'
import { toCsv } from '../csv.js'
import { csvLabel, langOf } from '../i18n/localize.js'

type Deps = { systemDb: Db; appDb: Db; config: AppConfig }

/** Parse `?limit=` (la borne haute est appliquée par l'opération) depuis la query string : ignore les valeurs absentes/invalides/hors bornes
 * (retombe sur le défaut du repo plutôt que de 400 sur une query mal formée — cette route est
 * une simple lecture). */
function parseLimit(raw: unknown): number | undefined {
  if (typeof raw !== 'string') return undefined
  const n = Number(raw)
  if (!Number.isInteger(n) || n < 1) return undefined
  return n
}

const VALID_STATUSES = ['lobby', 'active', 'ended', 'abandoned'] as const satisfies readonly SessionStatus[]

/** Parse `?status=a,b` en un jeu de statuts valides ; ignore les valeurs inconnues. Renvoie
 * `undefined` si rien de valide (⇒ pas de filtre, comme une query absente). */
function parseStatuses(raw: unknown): SessionStatus[] | undefined {
  if (typeof raw !== 'string') return undefined
  const parsed = raw
    .split(',')
    .map((s) => s.trim())
    .filter((s): s is SessionStatus => (VALID_STATUSES as readonly string[]).includes(s))
  return parsed.length > 0 ? parsed : undefined
}

/** Section CSV : une ligne titre, une ligne d'en-têtes, puis les lignes de données. Deux sections
 * (joueurs, questions) séparées par une ligne vide dans le même fichier — plus simple à consommer
 * dans un tableur qu'un ZIP à deux fichiers, et les deux blocs sont clairement titrés. Les libellés
 * suivent la langue de la requête (`?lang=` posé par le lien du web, puis Accept-Language) ; le
 * contenu saisi par l'hôte et les joueurs n'est jamais traduit. */
function buildReportCsv(report: SessionReport, lang: Lang): string {
  const l = csvLabel.bind(null, lang)
  const participants = (count: number) =>
    l(pluralCategory(lang, count) === 'one' ? '{count} participant' : '{count} participants', { count })
  const words = (count: number) => l(pluralCategory(lang, count) === 'one' ? '{count} mot' : '{count} mots', { count })
  const votersLabel = (count: number) =>
    l(pluralCategory(lang, count) === 'one' ? '{count} votant' : '{count} votants', { count })
  const rows: (string | number | null)[][] = []

  rows.push([l('Partie {pin} — {title}', { pin: report.session.pin, title: report.session.quizTitle })])
  rows.push([])

  rows.push([l('Joueurs')])
  rows.push([l('Pseudo'), l('Score total'), l('Réponses correctes'), l('Réponses données')])
  for (const p of report.players) {
    rows.push([p.nickname, p.totalScore, p.correctCount, p.answerCount])
  }
  rows.push([])

  rows.push([l('Questions')])
  rows.push(['# ', l('Énoncé'), l('Réponses données'), l('Réponses correctes'), l('Temps moyen (ms)')])
  for (const q of report.questions) {
    if (q.wordcloud) {
      rows.push([q.orderIndex + 1, q.prompt, q.wordcloud.participants, null, null])
    } else if (q.poll) {
      rows.push([q.orderIndex + 1, q.prompt, q.poll.voters, null, null])
    } else if (q.qna) {
      rows.push([q.orderIndex + 1, q.prompt, q.qna.voters, null, null])
    } else {
      rows.push([q.orderIndex + 1, q.prompt, q.answerCount, q.correctCount, q.avgTimeMs])
    }
  }

  // Une section par nuage de mots : les mots dans l'ordre de l'agrégat.
  for (const q of report.questions) {
    if (!q.wordcloud) continue
    rows.push([])
    rows.push([
      l('Nuage de mots : {prompt} ({participants}, {words})', {
        prompt: q.prompt,
        participants: participants(q.wordcloud.participants),
        words: words(q.wordcloud.totalWords),
      }),
    ])
    rows.push([l('Mot'), l('Occurrences')])
    for (const w of q.wordcloud.words) rows.push([w.text, w.count])
  }

  // Une section par sondage : une ligne par choix, dans l'ordre de création.
  for (const q of report.questions) {
    if (!q.poll) continue
    rows.push([])
    const { voters } = q.poll
    rows.push([l('Sondage : {prompt} ({participants})', { prompt: q.prompt, participants: participants(voters) })])
    rows.push([l('Choix'), l('Votes'), l('Pourcentage')])
    for (const o of q.poll.options) rows.push([o.label, o.votes, pollPercent(o.votes, voters)])
  }

  // Une section par étape « Questions de la salle » : propositions classées, pseudo seulement si
  // l'étape n'est pas anonyme (le champ est de toute façon null en anonyme).
  for (const q of report.questions) {
    if (!q.qna) continue
    rows.push([])
    const { voters, anonymous, items } = q.qna
    rows.push([l('Questions de la salle : {prompt} ({voters})', { prompt: q.prompt, voters: votersLabel(voters) })])
    rows.push(
      anonymous ? [l('Rang'), l('Proposition'), l('Votes')] : [l('Rang'), l('Proposition'), l('Votes'), l('Pseudo')],
    )
    for (const it of items) {
      rows.push(anonymous ? [it.rank, it.text, it.votes] : [it.rank, it.text, it.votes, it.nickname])
    }
  }

  return toCsv(rows, { bom: true })
}

export function registerReportRoutes(app: FastifyInstance, deps: Deps): void {
  const opDeps: OpDeps = { ...deps, mailEnabled: false }

  app.get(
    '/api/sessions',
    { preHandler: requireUser, config: { scopes: ['reports:read'] } },
    async (request, reply) => {
      const actor = await actorOr403(request, reply, opDeps)
      if (!actor) return
      const query = request.query as { limit?: unknown; status?: unknown } | undefined
      return sendOp(
        reply,
        await listSessions(opDeps, actor, { limit: parseLimit(query?.limit), status: parseStatuses(query?.status) }),
      )
    },
  )

  app.get<{ Params: { sessionId: string } }>(
    '/api/sessions/:sessionId',
    { preHandler: requireUser, config: { scopes: ['reports:read'] } },
    async (request, reply) => {
      const actor = await actorOr403(request, reply, opDeps)
      if (!actor) return
      return sendOp(reply, await getSessionReport(opDeps, actor, request.params.sessionId))
    },
  )

  app.get<{ Params: { sessionId: string } }>(
    '/api/sessions/:sessionId/export.csv',
    { preHandler: requireUser, config: { scopes: ['reports:read'] } },
    async (request, reply) => {
      const actor = await actorOr403(request, reply, opDeps)
      if (!actor) return
      const result = await getSessionReport(opDeps, actor, request.params.sessionId)
      if (!result.ok) return sendOp(reply, result)
      const report = result.value

      // Nom de fichier dérivé du PIN (chiffres uniquement) : jamais le titre du quiz, texte
      // non-fiable saisi par l'hôte, qui ne doit jamais atterrir tel quel dans un en-tête HTTP.
      const pinDigits = report.session.pin.replace(/[^0-9]/g, '')
      const filename = `pengou-partie-${pinDigits}.csv`

      reply
        .header('content-type', 'text/csv; charset=utf-8')
        .header('content-disposition', `attachment; filename="${filename}"`)
      return buildReportCsv(report, langOf(request))
    },
  )
}
