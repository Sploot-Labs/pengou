import { DEFAULT_LANG, type Lang } from '@splootlabs/shared/i18n'
import { escapeHtml } from './escape.js'
import type { RenderedMail } from './layout.js'
import { assertUrlUnderBase, FONT, P_STYLE, renderLayout, renderText } from './layout.js'

export type FeedbackRequestData = {
  baseUrl: string
  name: string
  /** Adresses des étoiles 1 à 5, dans cet ordre. */
  starUrls: readonly [string, string, string, string, string]
  unsubscribeUrl: string
  lang?: Lang
}

const TEXT: Record<
  Lang,
  {
    subject: string
    greeting: (name: string) => string
    intro: string
    question: string
    unsubscribe: string
    preheader: string
  }
> = {
  fr: {
    subject: "Deux parties sur Pengou, qu'en avez-vous pensé ?",
    greeting: (n) => `Bonjour ${n},`,
    intro: "Vous avez animé deux parties avec Pengou. Votre avis nous aide à l'améliorer.",
    question: 'Quelle note lui donnez-vous ?',
    unsubscribe: 'Ne plus recevoir ces messages',
    preheader: 'Un clic sur une étoile suffit pour nous donner votre avis.',
  },
  en: {
    subject: 'Two games on Pengou, what did you think?',
    greeting: (n) => `Hello ${n},`,
    intro: 'You have hosted two games with Pengou. Your feedback helps us improve it.',
    question: 'What rating do you give it?',
    unsubscribe: 'Stop receiving these messages',
    preheader: 'One click on a star is all it takes to give us your feedback.',
  },
  es: {
    subject: 'Dos partidas en Pengou, ¿qué te han parecido?',
    greeting: (n) => `Hola ${n},`,
    intro: 'Has dirigido dos partidas con Pengou. Tu opinión nos ayuda a mejorarlo.',
    question: '¿Qué nota le das?',
    unsubscribe: 'Dejar de recibir estos mensajes',
    preheader: 'Un clic en una estrella basta para darnos tu opinión.',
  },
}

/** Cinq étoiles cliquables, en cellules de tableau pour les messageries sans CSS moderne. */
function starsHtml(urls: readonly string[]): string {
  const cells = urls
    .map(
      (u, i) =>
        `<td align="center" bgcolor="#EEF6FB" style="background:#EEF6FB;border-radius:10px;"><a href="${escapeHtml(u)}" style="display:block;padding:12px 14px;font-family:${FONT};font-size:18px;font-weight:800;color:#0B2545;text-decoration:none;">&#9733;${i + 1}</a></td>`,
    )
    .join('<td width="6" style="width:6px;font-size:0;line-height:0;">&nbsp;</td>')
  return `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:4px 0 22px;"><tr>${cells}</tr></table>`
}

export function feedbackRequestMail(d: FeedbackRequestData): RenderedMail {
  for (const u of d.starUrls) assertUrlUnderBase(d.baseUrl, u)
  assertUrlUnderBase(d.baseUrl, d.unsubscribeUrl)
  const lang = d.lang ?? DEFAULT_LANG
  const t = TEXT[lang]
  const title = t.greeting(d.name.replace(/[\r\n]+/g, ' '))
  const unsubscribe = { label: t.unsubscribe, url: d.unsubscribeUrl }

  const introHtml = `<p style="${P_STYLE}">${escapeHtml(t.intro)}</p>
<p style="${P_STYLE}">${escapeHtml(t.question)}</p>
${starsHtml(d.starUrls)}`

  return {
    subject: t.subject,
    text: renderText({
      title,
      body: [t.intro, t.question, d.starUrls.map((u, i) => `★${i + 1} ${u}`).join('\n')],
      after: [],
      unsubscribe,
      lang,
    }),
    html: renderLayout({
      baseUrl: d.baseUrl,
      preheader: t.preheader,
      title,
      introHtml,
      afterHtml: '',
      unsubscribe,
      lang,
    }),
  }
}
