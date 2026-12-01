import type { FeedbackWithAuthor } from '@splootlabs/db'
import { feedbackNotificationMail, sendAndLog, type Mailer, type MailLogger } from '@splootlabs/mail'

export type FeedbackNotifyDeps = {
  mailer?: Mailer
  mailLogger: MailLogger
  transport: string
  /** FEEDBACK_EMAIL : nul, aucune notification. */
  to: string | null
  baseUrl: string
}

/**
 * Prévient l'exploitant d'un nouvel avis. Sans destinataire ni mailer actif, ne fait rien. Ne lève
 * jamais : un échec d'envoi est journalisé par `sendAndLog` (sans adresse, nom ni commentaire), un
 * échec de rendu ici par le seul nom de l'erreur, et ni l'un ni l'autre n'affecte l'avis, déjà enregistré.
 */
export async function notifyOperator(deps: FeedbackNotifyDeps, feedback: FeedbackWithAuthor): Promise<void> {
  try {
    if (!deps.to || !deps.mailer?.enabled) return
    const rendered = feedbackNotificationMail({
      baseUrl: deps.baseUrl,
      rating: feedback.rating,
      comment: feedback.comment,
      lang: feedback.lang,
      source: feedback.source,
      createdAt: feedback.createdAt,
      authorName: feedback.authorName,
      authorEmail: feedback.authorEmail,
    })
    await sendAndLog(deps.mailer, { ...rendered, to: deps.to, kind: 'feedback' }, deps.mailLogger, deps.transport)
  } catch (error) {
    // Rendu impossible (l'envoi, lui, ne lève pas) : l'avis est déjà en base. Seul le nom de l'erreur
    // est journalisé, son message pouvant citer le commentaire, le nom ou l'adresse de l'auteur.
    const err = error instanceof Error ? error.name : typeof error
    deps.mailLogger.error({ kind: 'feedback', err }, "Échec du rendu de la notification d'avis")
  }
}
