import type { FeedbackReportRow } from '@splootlabs/db'
import { toCsv } from './csv.js'

/**
 * CSV des avis des utilisateurs. La note est un nombre ; le commentaire, le nom et l'e-mail sont
 * du texte libre : `toCsv` neutralise les débuts de formule (=, +, -, @).
 */
export function feedbackCsv(rows: FeedbackReportRow[]): string {
  return toCsv([
    ['date', 'note', 'commentaire', 'langue', 'origine', 'nom', 'email'],
    ...rows.map((row) => [
      row.createdAt.toISOString(),
      row.rating,
      row.comment,
      row.lang,
      row.source,
      row.authorName,
      row.authorEmail,
    ]),
  ])
}
