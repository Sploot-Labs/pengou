import { describe, expect, it } from 'vitest'
import { applyUserPreferences } from './user-preferences'

describe('applyUserPreferences', () => {
  it('lit interfaceLang et browserTimeZone sur /sign-up/email', () => {
    const out = applyUserPreferences(
      { email: 'a@b.c' },
      { path: '/sign-up/email', body: { interfaceLang: 'es', browserTimeZone: 'America/Bogota' } },
    )
    expect(out).toMatchObject({ email: 'a@b.c', lang: 'es', timeZone: 'America/Bogota' })
  })

  it('ignore sans erreur une langue ou un fuseau invalides, et tout autre chemin', () => {
    expect(
      applyUserPreferences(
        {},
        { path: '/sign-up/email', body: { interfaceLang: 'de', browserTimeZone: 'Nulle/Part' } },
      ),
    ).toMatchObject({ lang: null, timeZone: null })
    expect(applyUserPreferences({}, { path: '/sign-in/social', body: { interfaceLang: 'en' } })).toMatchObject({
      lang: null,
    })
    expect(applyUserPreferences({}, null)).toMatchObject({ lang: null, timeZone: null })
  })
})
