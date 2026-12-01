import type { Lang } from '@splootlabs/shared/i18n'
import { useEffect } from 'react'
import { getLang, subscribeLang } from '../i18n/lang'
import type { User } from './auth'
import { apiPatch } from './client'

/** Fuseau IANA du navigateur, `null` s'il n'est pas disponible. */
export function browserTimeZone(): string | null {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || null
  } catch {
    return null
  }
}

export async function updatePreferences(prefs: { lang?: Lang; timeZone?: string }): Promise<void> {
  await apiPatch('/api/me/preferences', prefs)
}

/** Envoi au mieux : une préférence non enregistrée ne doit jamais gêner l'utilisateur. */
function pushPreferences(prefs: { lang?: Lang; timeZone?: string }): void {
  updatePreferences(prefs).catch(() => {})
}

/**
 * Tient la langue et le fuseau du compte alignés sur ceux du navigateur. À chaque nouvelle sonde de
 * session, un PATCH part si l'une des valeurs diffère de celle du serveur ; ensuite, tout changement
 * de langue de l'interface est transmis. Rien pour un compte anonyme ni quand les CGU sont à revalider.
 */
export function usePreferencesSync(user: User | null, termsAcceptanceRequired: boolean): void {
  const eligible = user !== null && user.isAnonymous !== true && !termsAcceptanceRequired

  useEffect(() => {
    if (!eligible || !user) return
    const lang = getLang()
    const timeZone = browserTimeZone()
    if (user.lang !== lang || (timeZone !== null && user.timeZone !== timeZone)) {
      pushPreferences(timeZone !== null ? { lang, timeZone } : { lang })
    }
    return subscribeLang(() => pushPreferences({ lang: getLang() }))
  }, [eligible, user])
}
