import type { Lang } from '@splootlabs/shared/i18n'
import { escapeHtml } from './escape.js'
import type { RenderedMail } from './layout.js'
import { P_STYLE, renderLayout, renderText, SMALL_STYLE } from './layout.js'

export type FeedbackNotificationData = {
  baseUrl: string
  rating: number
  comment: string | null
  lang: Lang
  source: 'prompt' | 'link' | 'email'
  createdAt: Date
  authorName: string
  authorEmail: string
}

const SOURCES: Record<FeedbackNotificationData['source'], string> = {
  prompt: "encart de l'accueil",
  link: 'lien permanent',
  email: 'e-mail du lendemain',
}

const oneLine = (value: string): string => value.replace(/[\r\n]+/g, ' ')

function formatDate(date: Date): string {
  return new Intl.DateTimeFormat('fr-FR', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'Europe/Paris',
  }).format(date)
}

/** Notification à l'exploitant : française seulement, avec nom et adresse de l'auteur (voulu). */
export function feedbackNotificationMail(d: FeedbackNotificationData): RenderedMail {
  const title = `Nouvel avis Pengou : ${d.rating}/5`
  const author = `${oneLine(d.authorName)} (${oneLine(d.authorEmail)})`
  const rows: [string, string][] = [
    ['Note', `${d.rating}/5`],
    ['Langue', d.lang],
    ['Origine', SOURCES[d.source]],
    ['Date', formatDate(d.createdAt)],
    ['Auteur', author],
  ]
  const comment = d.comment === null || d.comment.trim() === '' ? null : d.comment

  const rowsHtml = rows.map(([k, v]) => `<p style="${P_STYLE}">${escapeHtml(k)} : ${escapeHtml(v)}</p>`).join('\n')
  const commentHtml =
    comment === null
      ? `<p style="${SMALL_STYLE}">Aucun commentaire.</p>`
      : `<p style="${P_STYLE}white-space:pre-wrap;">${escapeHtml(comment)}</p>`

  return {
    subject: title,
    text: renderText({
      title,
      body: [
        ...rows.map(([k, v]) => `${k} : ${v}`),
        comment === null ? 'Aucun commentaire.' : `Commentaire :\n${comment}`,
      ],
      after: [],
      lang: 'fr',
    }),
    html: renderLayout({
      baseUrl: d.baseUrl,
      preheader: `${d.rating}/5, ${oneLine(d.authorName)}`,
      title,
      introHtml: `${rowsHtml}\n${commentHtml}`,
      afterHtml: '',
      lang: 'fr',
    }),
  }
}
