import { DEFAULT_LANG, type Lang } from '@splootlabs/shared/i18n'
import { escapeHtml } from './escape.js'
import type { RenderedMail } from './layout.js'
import { assertUrlUnderBase, P_STYLE, renderLayout, renderText, SMALL_STYLE } from './layout.js'

type SignedOut = 'all' | 'others' | 'none'

/**
 * Note de sécurité : une phrase entière par cas (révocation aboutie ou non, appareils déconnectés),
 * pour que chaque langue garde sa propre syntaxe plutôt que d'assembler des morceaux.
 *
 * Les deux révocations (clés, autorisations OAuth) sont indépendantes : l'une a pu réussir et l'autre
 * échouer. Les phrases `notRevoked` ne disent donc ni que tout a été révoqué, ni que rien ne l'a été.
 * L'écran ne montre que les clés de l'espace actif : il faut le vérifier dans chaque espace.
 */
type SecurityNotes = Record<'revoked' | 'notRevoked', Record<SignedOut, string>>

const TEXT: Record<
  Lang,
  {
    subject: string
    title: string
    intro: string
    action: string
    security: SecurityNotes
    preheader: string
    button: string
  }
> = {
  fr: {
    subject: 'Votre mot de passe Pengou a été modifié',
    title: 'Votre mot de passe a été modifié',
    intro: 'Le mot de passe du compte Pengou associé à cette adresse vient de changer.',
    action:
      "Si c'est vous, vous n'avez rien à faire. Si ce n'est pas vous, choisissez sans attendre un nouveau mot de passe.",
    security: {
      revoked: {
        all: 'Par sécurité, tous les appareils connectés à ce compte ont été déconnectés, et ses clés API et applications connectées ont été révoquées.',
        others:
          'Par sécurité, les autres appareils connectés à ce compte ont été déconnectés, et ses clés API et applications connectées ont été révoquées.',
        none: 'Par sécurité, les clés API et les applications connectées de ce compte ont été révoquées.',
      },
      notRevoked: {
        all: "Par sécurité, tous les appareils connectés à ce compte ont été déconnectés. En revanche, certaines clés API ou applications connectées de ce compte n'ont peut-être pas été révoquées : vérifiez l'écran « Accès API et IA » de chacun de vos espaces de travail dans Pengou.",
        others:
          "Par sécurité, les autres appareils connectés à ce compte ont été déconnectés. En revanche, certaines clés API ou applications connectées de ce compte n'ont peut-être pas été révoquées : vérifiez l'écran « Accès API et IA » de chacun de vos espaces de travail dans Pengou.",
        none: "Attention, certaines clés API ou applications connectées de ce compte n'ont peut-être pas été révoquées : vérifiez l'écran « Accès API et IA » de chacun de vos espaces de travail dans Pengou.",
      },
    },
    preheader: "Si vous n'êtes pas à l'origine de ce changement, sécurisez votre compte.",
    button: 'Choisir un nouveau mot de passe',
  },
  en: {
    subject: 'Your Pengou password was changed',
    title: 'Your password was changed',
    intro: 'The password of the Pengou account linked to this address has just changed.',
    action: "If it was you, there is nothing to do. If it wasn't, choose a new password right away.",
    security: {
      revoked: {
        all: 'For security, all devices signed in to this account have been signed out, and its API keys and connected apps have been revoked.',
        others:
          'For security, the other devices signed in to this account have been signed out, and its API keys and connected apps have been revoked.',
        none: 'For security, the API keys and connected apps of this account have been revoked.',
      },
      notRevoked: {
        all: 'For security, all devices signed in to this account have been signed out. However, some API keys or connected apps of this account may not have been revoked: check the "API and AI access" screen of each of your workspaces in Pengou.',
        others:
          'For security, the other devices signed in to this account have been signed out. However, some API keys or connected apps of this account may not have been revoked: check the "API and AI access" screen of each of your workspaces in Pengou.',
        none: 'Warning, some API keys or connected apps of this account may not have been revoked: check the "API and AI access" screen of each of your workspaces in Pengou.',
      },
    },
    preheader: "If you didn't make this change, secure your account.",
    button: 'Choose a new password',
  },
  es: {
    subject: 'Tu contraseña de Pengou ha cambiado',
    title: 'Tu contraseña ha cambiado',
    intro: 'La contraseña de la cuenta de Pengou asociada a esta dirección acaba de cambiar.',
    action: 'Si has sido tú, no tienes que hacer nada. Si no has sido tú, elige una contraseña nueva cuanto antes.',
    security: {
      revoked: {
        all: 'Por seguridad, se ha cerrado la sesión en todos los dispositivos conectados a esta cuenta, y se han revocado sus claves de API y aplicaciones conectadas.',
        others:
          'Por seguridad, se ha cerrado la sesión en los demás dispositivos conectados a esta cuenta, y se han revocado sus claves de API y aplicaciones conectadas.',
        none: 'Por seguridad, se han revocado las claves de API y las aplicaciones conectadas de esta cuenta.',
      },
      notRevoked: {
        all: 'Por seguridad, se ha cerrado la sesión en todos los dispositivos conectados a esta cuenta. En cambio, puede que algunas claves de API o aplicaciones conectadas de esta cuenta no se hayan revocado: revisa la pantalla «Acceso por API e IA» de cada uno de tus espacios de trabajo en Pengou.',
        others:
          'Por seguridad, se ha cerrado la sesión en los demás dispositivos conectados a esta cuenta. En cambio, puede que algunas claves de API o aplicaciones conectadas de esta cuenta no se hayan revocado: revisa la pantalla «Acceso por API e IA» de cada uno de tus espacios de trabajo en Pengou.',
        none: 'Atención, puede que algunas claves de API o aplicaciones conectadas de esta cuenta no se hayan revocado: revisa la pantalla «Acceso por API e IA» de cada uno de tus espacios de trabajo en Pengou.',
      },
    },
    preheader: 'Si no has hecho este cambio, protege tu cuenta.',
    button: 'Elegir una contraseña nueva',
  },
}

/**
 * Avis envoyé après un changement de mot de passe (réinitialisation, ou changement par le titulaire
 * connecté). `credentialsRevoked` dit si la révocation des clés API et des applications connectées a
 * abouti en entier : l'avis ne promet jamais une révocation qui a échoué, même en partie, il dit alors
 * au titulaire où vérifier. `signedOut` dit quels appareils ont été déconnectés : tous (réinitialisation, défaut), les
 * autres (changement avec déconnexion des autres sessions) ou aucun.
 */
export function passwordChangedMail(d: {
  baseUrl: string
  url: string
  credentialsRevoked: boolean
  signedOut?: SignedOut
  lang?: Lang
}): RenderedMail {
  assertUrlUnderBase(d.baseUrl, d.url)
  const lang = d.lang ?? DEFAULT_LANG
  const t = TEXT[lang]
  const after = t.security[d.credentialsRevoked ? 'revoked' : 'notRevoked'][d.signedOut ?? 'all']
  return {
    subject: t.subject,
    text: renderText({ title: t.title, body: [t.intro, t.action], url: d.url, after: [after], lang }),
    html: renderLayout({
      baseUrl: d.baseUrl,
      preheader: t.preheader,
      title: t.title,
      introHtml: `<p style="${P_STYLE}">${escapeHtml(t.intro)}</p><p style="${P_STYLE}">${escapeHtml(t.action)}</p>`,
      buttonLabel: t.button,
      url: d.url,
      afterHtml: `<p style="${SMALL_STYLE}">${escapeHtml(after)}</p>`,
      lang,
    }),
  }
}
