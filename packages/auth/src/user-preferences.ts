import { isTimeZone } from '@splootlabs/shared'
import { isLang, type Lang } from '@splootlabs/shared/i18n'

/** Seule l'inscription e-mail vient du formulaire de l'application, qui transmet ces champs. */
const EMAIL_SIGN_UP_PATH = '/sign-up/email'

type HookContext = { path?: string; body?: unknown } | null | undefined

/**
 * Hook `databaseHooks.user.create.before` : enregistre la langue de l'interface et le fuseau du
 * navigateur à l'inscription.
 *
 * Le formulaire envoie `interfaceLang` et `browserTimeZone` (les noms `lang` et `timeZone` sont
 * réservés aux champs `input: false`, que Better Auth refuse dans le corps). Une valeur invalide est
 * ignorée sans faire échouer l'inscription. Le fuseau est gardé tel que reçu, sans normalisation.
 */
export function applyUserPreferences<U extends Record<string, unknown>>(
  user: U,
  ctx: HookContext,
): U & { lang: Lang | null; timeZone: string | null } {
  const body = ctx?.path === EMAIL_SIGN_UP_PATH ? (ctx.body as Record<string, unknown> | undefined) : undefined
  const lang = body?.interfaceLang
  const timeZone = body?.browserTimeZone
  return {
    ...user,
    lang: isLang(lang) ? lang : null,
    timeZone: isTimeZone(timeZone) ? timeZone : null,
  }
}
