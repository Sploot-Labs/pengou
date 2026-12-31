import type { Lang } from '@splootlabs/shared/i18n'
import { describe, expect, it } from 'vitest'
import {
  accountDeletedMail,
  escapeHtml,
  feedbackNotificationMail,
  feedbackRequestMail,
  invitationMail,
  passwordChangedMail,
  resetPasswordMail,
  trimBase,
  verifyEmailMail,
} from '../index.js'

const baseUrl = 'https://app.pengou.fr'
const url = 'https://app.pengou.fr/action/abc123'
const bad = 'https://evil.example/x'

const inv = (over: Partial<Parameters<typeof invitationMail>[0]> = {}) =>
  invitationMail({
    baseUrl,
    url,
    inviterName: 'Camille Martin',
    workspaceName: 'Lycée Victor Hugo, SVT',
    role: 'member',
    expiresAt: new Date('2026-11-11T10:00:00Z'),
    ...over,
  })

const cases = [
  {
    nom: 'invitation',
    make: (u: string) => inv({ url: u }),
    subject: 'Camille Martin vous invite sur Pengou',
    title: 'Une invitation vous attend !',
  },
  {
    nom: 'réinitialisation',
    make: (u: string) => resetPasswordMail({ baseUrl, url: u }),
    subject: 'Réinitialiser votre mot de passe Pengou',
    title: 'Choisir un nouveau mot de passe',
  },
  {
    nom: 'mot de passe modifié',
    make: (u: string) => passwordChangedMail({ baseUrl, url: u, credentialsRevoked: true }),
    subject: 'Votre mot de passe Pengou a été modifié',
    title: 'Votre mot de passe a été modifié',
  },
  {
    nom: 'confirmation',
    make: (u: string) => verifyEmailMail({ baseUrl, url: u }),
    subject: 'Confirmez votre adresse e-mail Pengou',
    title: 'Confirmez votre adresse e-mail',
  },
]

describe.each(cases)('gabarit $nom', ({ make, subject, title }) => {
  const mail = make(url)
  it('a le bon sujet', () => expect(mail.subject).toBe(subject))
  it('a une structure HTML accessible', () => {
    expect(mail.html).toContain('lang="fr"')
    expect(mail.html).toContain('alt="Pengou"')
    expect(mail.html).toContain('role="presentation"')
    expect(mail.html.match(/<h1/g)).toHaveLength(1)
    expect(mail.html).toContain(`${baseUrl}/email/logo.png`)
  })
  it('contient le lien deux fois dans le HTML', () => {
    expect(mail.html.split(`href="${url}"`)).toHaveLength(3)
  })
  it('a un texte avec lien et titre', () => {
    expect(mail.text).toContain(url)
    expect(mail.text).toContain(title)
  })
  it('évite les caractères typographiques proscrits', () => {
    for (const s of [mail.text, mail.html, mail.subject]) expect(s).not.toMatch(/[·—–]/)
  })
  it('refuse une URL hors de baseUrl', () => {
    expect(() => make(bad)).toThrow()
  })
})

describe('invitation', () => {
  it('échappe le HTML mais pas le texte', () => {
    const name = '<script>alert(1)</script> & "Co"'
    const mail = inv({ inviterName: name })
    expect(mail.html).toContain('&lt;script&gt;')
    expect(mail.html).toContain('&quot;')
    expect(mail.html).not.toContain('<script>')
    expect(mail.text).toContain(name)
  })
  it('affiche la date en français', () => {
    const mail = inv()
    expect(mail.html).toContain('11 novembre 2026')
    expect(mail.text).toContain('11 novembre 2026')
  })
  it("affiche le rôle et la lettre de l'espace", () => {
    expect(inv().html).toContain('Rôle : membre')
    expect(inv({ role: 'admin', workspaceName: 'école' }).html).toContain('Rôle : administrateur')
    expect(inv({ workspaceName: 'école' }).html).toMatch(/>É<\/td>/)
  })
})

describe('mot de passe modifié', () => {
  it("dit quoi faire si le changement n'est pas du titulaire, sans jeton dans le lien", () => {
    const lien = 'https://app.pengou.fr/forgot-password'
    const mail = passwordChangedMail({ baseUrl, url: lien, credentialsRevoked: true })
    expect(mail.text).toContain("Si ce n'est pas vous")
    expect(mail.html).toContain('Si ce n&#39;est pas vous')
    expect(mail.text).toContain(lien)
  })
  it('annonce aussi la révocation des clés API et des applications connectées', () => {
    const phrase =
      'Par sécurité, tous les appareils connectés à ce compte ont été déconnectés, et ses clés API et applications connectées ont été révoquées.'
    const mail = passwordChangedMail({
      baseUrl,
      url: 'https://app.pengou.fr/forgot-password',
      credentialsRevoked: true,
    })
    expect(mail.text).toContain(phrase)
    expect(mail.html).toContain(phrase)
  })
  it("en cas d'échec, même partiel, n'affirme ni la révocation ni son absence, et dit où vérifier", () => {
    const mail = passwordChangedMail({
      baseUrl,
      url: 'https://app.pengou.fr/forgot-password',
      credentialsRevoked: false,
    })
    const appareils = 'Par sécurité, tous les appareils connectés à ce compte ont été déconnectés.'
    const echec =
      "En revanche, certaines clés API ou applications connectées de ce compte n'ont peut-être pas été révoquées : vérifiez l'écran « Accès API et IA » de chacun de vos espaces de travail dans Pengou."
    for (const [corps, echappe] of [
      [mail.text, (s: string) => s],
      [mail.html, escapeHtml],
    ] as const) {
      expect(corps).toContain(echappe(appareils))
      expect(corps).toContain(echappe(echec))
      expect(corps).not.toContain('ont été révoquées')
      expect(corps).not.toContain('pas pu être révoquées')
    }
  })
})

describe('mot de passe modifié, appareils déconnectés', () => {
  const url = 'https://app.pengou.fr/forgot-password'
  it.each([
    [
      'others',
      true,
      'Par sécurité, les autres appareils connectés à ce compte ont été déconnectés, et ses clés API et applications connectées ont été révoquées.',
    ],
    ['none', true, 'Par sécurité, les clés API et les applications connectées de ce compte ont été révoquées.'],
    [
      'none',
      false,
      "Attention, certaines clés API ou applications connectées de ce compte n'ont peut-être pas été révoquées : vérifiez l'écran « Accès API et IA » de chacun de vos espaces de travail dans Pengou.",
    ],
  ] as const)('signedOut %s, révocation %s', (signedOut, credentialsRevoked, phrase) => {
    const mail = passwordChangedMail({ baseUrl, url, credentialsRevoked, signedOut })
    expect(mail.text).toContain(phrase)
    expect(mail.html).toContain(escapeHtml(phrase))
    if (signedOut === 'none') expect(mail.text).not.toContain('appareils')
  })
})

describe('compte supprimé', () => {
  it('dit ce qui est parti, ce qui reste à une équipe, et à qui écrire, sans bouton ni lien', () => {
    const mail = accountDeletedMail({ baseUrl })
    expect(mail.subject).toBe('Votre compte Pengou a été supprimé')
    for (const phrase of [
      "Votre compte Pengou et les données qui n'appartenaient qu'à vous ont été supprimés, comme demandé depuis la page « Mon compte ». Les quiz et rapports créés dans un espace partagé restent à la disposition de l'équipe.",
      "Si vous n'êtes pas à l'origine de cette demande, contactez l'administrateur de cette instance de Pengou.",
    ]) {
      expect(mail.text).toContain(phrase)
      expect(mail.html).toContain(escapeHtml(phrase))
    }
    expect(mail.html).not.toContain('<a ')
    expect(mail.text).not.toContain('Ouvrez ce lien')
  })
  it.each([
    ['fr', 'Votre compte Pengou a été supprimé', '« Mon compte »'],
    ['en', 'Your Pengou account was deleted', '"My account"'],
    ['es', 'Tu cuenta de Pengou se ha eliminado', '«Mi cuenta»'],
  ] as const)('en %s', (lang, subject, page) => {
    const mail = accountDeletedMail({ baseUrl, lang })
    expect(mail.subject).toBe(subject)
    expect(mail.text).toContain(page)
    expect(mail.html).toContain(`<html lang="${lang}">`)
    for (const s of [mail.text, mail.html, mail.subject]) expect(s).not.toMatch(/[·—–’]/)
  })
})

describe("garde d'URL et sujet", () => {
  it('refuse les hôtes qui ressemblent à la base', () => {
    expect(() => inv({ url: 'https://app.pengou.fr.evil.com/x' })).toThrow()
    expect(() => inv({ url: 'https://app.pengou.frevil.com/x' })).toThrow()
  })
  it('accepte une base avec barre finale', () => {
    expect(() => inv({ baseUrl: 'https://app.pengou.fr/', url: 'https://app.pengou.fr/invitations/abc' })).not.toThrow()
  })
  it('retire les sauts de ligne du sujet', () => {
    const mail = inv({ inviterName: 'Camille\r\nBcc: x@y' })
    expect(mail.subject).not.toMatch(/[\r\n]/)
    expect(mail.subject).toBe('Camille Bcc: x@y vous invite sur Pengou')
  })
})

describe('trimBase', () => {
  it.each([
    ['https://app.pengou.fr', 'https://app.pengou.fr'],
    ['https://app.pengou.fr/', 'https://app.pengou.fr'],
    ['https://app.pengou.fr/pengou///', 'https://app.pengou.fr/pengou'],
    ['///', ''],
    ['', ''],
  ])('réduit %j à %j', (entree, attendu) => {
    expect(trimBase(entree)).toBe(attendu)
  })
  it('garde les barres qui ne sont pas finales, même très nombreuses', () => {
    const entree = `${'/'.repeat(100_000)}x`
    expect(trimBase(entree)).toBe(entree)
  })
})

describe('escapeHtml', () => {
  it('échappe les cinq caractères sensibles', () => {
    expect(escapeHtml(`<&>"'`)).toBe('&lt;&amp;&gt;&quot;&#39;')
  })
})

describe('langues des gabarits', () => {
  const makers = {
    verify: (lang: Lang) => verifyEmailMail({ baseUrl, url, lang }),
    reset: (lang: Lang) => resetPasswordMail({ baseUrl, url, lang }),
    changed: (lang: Lang) => passwordChangedMail({ baseUrl, url, credentialsRevoked: true, lang }),
    invitation: (lang: Lang) => inv({ lang }),
  }
  const expected: Record<keyof typeof makers, Record<Lang, { subject: string; title: string }>> = {
    verify: {
      fr: { subject: 'Confirmez votre adresse e-mail Pengou', title: 'Confirmez votre adresse e-mail' },
      en: { subject: 'Confirm your Pengou email address', title: 'Confirm your email address' },
      es: { subject: 'Confirma tu dirección de correo en Pengou', title: 'Confirma tu dirección de correo' },
    },
    reset: {
      fr: { subject: 'Réinitialiser votre mot de passe Pengou', title: 'Choisir un nouveau mot de passe' },
      en: { subject: 'Reset your Pengou password', title: 'Choose a new password' },
      es: { subject: 'Restablece tu contraseña de Pengou', title: 'Elige una contraseña nueva' },
    },
    changed: {
      fr: { subject: 'Votre mot de passe Pengou a été modifié', title: 'Votre mot de passe a été modifié' },
      en: { subject: 'Your Pengou password was changed', title: 'Your password was changed' },
      es: { subject: 'Tu contraseña de Pengou ha cambiado', title: 'Tu contraseña ha cambiado' },
    },
    invitation: {
      fr: { subject: 'Camille Martin vous invite sur Pengou', title: 'Une invitation vous attend !' },
      en: { subject: 'Camille Martin invites you to Pengou', title: 'An invitation is waiting for you!' },
      es: { subject: 'Camille Martin te invita a Pengou', title: '¡Te espera una invitación!' },
    },
  }
  const cases = (Object.keys(makers) as (keyof typeof makers)[]).flatMap((nom) =>
    (['fr', 'en', 'es'] as const).map((lang) => ({ nom, lang, ...expected[nom][lang] })),
  )
  it.each(cases)('$nom en $lang', ({ nom, lang, subject, title }) => {
    const mail = makers[nom](lang)
    expect(mail.subject).toBe(subject)
    expect(mail.text).toContain(title)
    expect(mail.html).toContain(title.replace(/'/g, '&#39;'))
    expect(mail.html).toContain(`<html lang="${lang}">`)
    for (const s of [mail.text, mail.html, mail.subject]) expect(s).not.toMatch(/[·—–]/)
  })
  it('sans langue, le français', () => {
    expect(verifyEmailMail({ baseUrl, url }).html).toContain('<html lang="fr">')
  })
  it("date et rôle de l'invitation dans la langue", () => {
    expect(inv({ lang: 'en' }).text).toContain('November 11, 2026')
    expect(inv({ lang: 'es' }).text).toContain('11 de noviembre de 2026')
    expect(inv({ lang: 'en' }).html).toContain('Role: member')
    expect(inv({ lang: 'es', role: 'admin' }).html).toContain('Rol: administrador')
  })
})

describe('feedbackRequestMail', () => {
  const stars = [1, 2, 3, 4, 5].map((n) => `${baseUrl}/avis/tok?note=${n}&lang=fr`) as [
    string,
    string,
    string,
    string,
    string,
  ]
  const unsubscribeUrl = `${baseUrl}/desinscription/tok`
  const make = (over: Partial<Parameters<typeof feedbackRequestMail>[0]> = {}) =>
    feedbackRequestMail({ baseUrl, name: 'Camille', starUrls: stars, unsubscribeUrl, ...over })

  it("cinq liens d'étoiles en HTML et cinq adresses dans le texte, dans l'ordre 1 à 5", () => {
    const mail = make()
    let from = 0
    for (const [i, star] of stars.entries()) {
      const at = mail.html.indexOf(`href="${escapeHtml(star)}"`, from)
      expect(at).toBeGreaterThan(-1)
      expect(mail.html.slice(at, at + 400)).toContain(`&#9733;${i + 1}`)
      from = at + 1
    }
    let t = 0
    for (const star of stars) {
      const at = mail.text.indexOf(star, t)
      expect(at).toBeGreaterThan(-1)
      t = at + star.length
    }
    expect(mail.html).not.toContain('Le bouton ne fonctionne pas')
    expect(mail.text).not.toContain('Ouvrez ce lien')
  })

  it('lien de désinscription dans le pied, en HTML et en texte', () => {
    const mail = make()
    expect(mail.html).toContain(`href="${unsubscribeUrl}"`)
    expect(mail.html.indexOf('Ne plus recevoir')).toBeGreaterThan(mail.html.indexOf('Pengou, des quiz en direct'))
    expect(mail.text).toContain('Ne plus recevoir ces messages')
    expect(mail.text).toContain(unsubscribeUrl)
  })

  it('objet en fr, en et es', () => {
    expect(make().subject).toBe("Deux parties sur Pengou, qu'en avez-vous pensé ?")
    expect(make({ lang: 'en' }).subject).toBe('Two games on Pengou, what did you think?')
    expect(make({ lang: 'es' }).subject).toBe('Dos partidas en Pengou, ¿qué te han parecido?')
    expect(make({ lang: 'en' }).html).toContain('<html lang="en">')
    expect(make({ lang: 'es' }).text).toContain('Dejar de recibir estos mensajes')
    expect(make({ lang: 'en' }).text).toContain('Stop receiving these messages')
    for (const lang of ['fr', 'en', 'es'] as const) {
      const mail = make({ lang })
      for (const s of [mail.text, mail.html, mail.subject]) expect(s).not.toMatch(/[·—–]/)
    }
  })

  it('salue par le nom dans chaque langue', () => {
    expect(make().text).toContain('Bonjour Camille,')
    expect(make({ lang: 'en' }).text).toContain('Hello Camille,')
    expect(make({ lang: 'es' }).text).toContain('Hola Camille,')
  })

  it('échappe le nom', () => {
    const mail = make({ name: '<b>Camille</b>' })
    expect(mail.html).not.toContain('<b>Camille</b>')
    expect(mail.html).toContain('&lt;b&gt;Camille&lt;/b&gt;')
  })

  it("refuse une adresse d'étoile ou de désinscription hors de baseUrl", () => {
    expect(() => make({ starUrls: [stars[0], stars[1], bad, stars[3], stars[4]] })).toThrow()
    expect(() => make({ unsubscribeUrl: bad })).toThrow()
  })

  it('les gabarits existants gardent leur bouton', () => {
    const mail = inv()
    expect(mail.html).toContain('Rejoindre l&#39;espace')
    expect(mail.html).toContain('Le bouton ne fonctionne pas ?')
    expect(mail.html).not.toContain('Ne plus recevoir')
    expect(mail.text).toContain('Ouvrez ce lien :')
  })
})

describe('feedbackNotificationMail', () => {
  const make = (over: Partial<Parameters<typeof feedbackNotificationMail>[0]> = {}) =>
    feedbackNotificationMail({
      baseUrl,
      rating: 4,
      comment: 'Très <i>bien</i>',
      lang: 'es',
      source: 'email',
      createdAt: new Date('2026-12-02T08:30:00Z'),
      authorName: 'Camille Martin',
      authorEmail: 'camille@example.org',
      ...over,
    })

  it('objet « Nouvel avis Pengou : 4/5 »', () => {
    expect(make().subject).toBe('Nouvel avis Pengou : 4/5')
  })

  it('corps : note, commentaire échappé, langue, origine, date, nom et adresse', () => {
    const mail = make()
    expect(mail.html).not.toContain('<i>bien</i>')
    expect(mail.html).toContain('Très &lt;i&gt;bien&lt;/i&gt;')
    expect(mail.text).toContain('Très <i>bien</i>')
    for (const s of [mail.text, mail.html]) {
      expect(s).toContain('4/5')
      expect(s).toContain('e-mail du lendemain')
      expect(s).toContain('2 décembre 2026')
      expect(s).toContain('Camille Martin')
      expect(s).toContain('camille@example.org')
    }
    expect(mail.text).toContain('Langue : es')
    expect(mail.html).not.toContain('Le bouton ne fonctionne pas')
    expect(mail.html).not.toContain('Ouvrez ce lien')
    expect(mail.text).not.toContain('Ouvrez ce lien')
    expect(mail.html).toContain('<html lang="fr">')
  })

  it("libellés d'origine", () => {
    expect(make({ source: 'prompt' }).text).toContain("encart de l'accueil")
    expect(make({ source: 'link' }).text).toContain('lien permanent')
  })

  it('commentaire absent : mention « Aucun commentaire »', () => {
    const mail = make({ comment: null })
    expect(mail.text).toContain('Aucun commentaire')
    expect(mail.html).toContain('Aucun commentaire')
  })

  it('évite les caractères typographiques proscrits', () => {
    const mail = make()
    for (const s of [mail.text, mail.html, mail.subject]) expect(s).not.toMatch(/[·—–]/)
  })
})
