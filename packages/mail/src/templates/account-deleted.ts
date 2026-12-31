import { DEFAULT_LANG, type Lang } from '@splootlabs/shared/i18n'
import { escapeHtml } from './escape.js'
import type { RenderedMail } from './layout.js'
import { P_STYLE, renderLayout, renderText, SMALL_STYLE } from './layout.js'

const TEXT: Record<Lang, { subject: string; title: string; intro: string; security: string }> = {
  fr: {
    subject: 'Votre compte Pengou a été supprimé',
    title: 'Votre compte a été supprimé',
    intro:
      "Votre compte Pengou et les données qui n'appartenaient qu'à vous ont été supprimés, comme demandé depuis la page « Mon compte ». Les quiz et rapports créés dans un espace partagé restent à la disposition de l'équipe.",
    security:
      "Si vous n'êtes pas à l'origine de cette demande, contactez l'administrateur de cette instance de Pengou.",
  },
  en: {
    subject: 'Your Pengou account was deleted',
    title: 'Your account was deleted',
    intro:
      'Your Pengou account and the data that belonged only to you have been deleted, as requested from the "My account" page. Quizzes and reports created in a shared workspace remain available to the team.',
    security: "If you didn't make this request, contact the administrator of this Pengou instance.",
  },
  es: {
    subject: 'Tu cuenta de Pengou se ha eliminado',
    title: 'Tu cuenta se ha eliminado',
    intro:
      'Tu cuenta de Pengou y los datos que solo te pertenecían a ti se han eliminado, tal como se solicitó desde la página «Mi cuenta». Los quiz y los informes creados en un espacio compartido siguen a disposición del equipo.',
    security: 'Si no has hecho esta solicitud, ponte en contacto con el administrador de esta instancia de Pengou.',
  },
}

/** Dernier message, envoyé une fois le compte supprimé. Sans bouton : il n'y a plus rien à ouvrir. */
export function accountDeletedMail(d: { baseUrl: string; lang?: Lang }): RenderedMail {
  const lang = d.lang ?? DEFAULT_LANG
  const t = TEXT[lang]
  return {
    subject: t.subject,
    text: renderText({ title: t.title, body: [t.intro], after: [t.security], lang }),
    html: renderLayout({
      baseUrl: d.baseUrl,
      preheader: t.security,
      title: t.title,
      introHtml: `<p style="${P_STYLE}">${escapeHtml(t.intro)}</p>`,
      afterHtml: `<p style="${SMALL_STYLE}">${escapeHtml(t.security)}</p>`,
      lang,
    }),
  }
}
