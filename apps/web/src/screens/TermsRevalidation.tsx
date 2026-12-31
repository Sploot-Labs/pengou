import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { signOut, useSession } from '../api/auth'
import { ApiError } from '../api/client'
import { acceptTerms, fetchLegal, formatTermsDate, isLegalActive, type ActiveLegalInfo } from '../api/legal'
import { LanguageSelect } from '../i18n/LanguageSelect'
import { useT } from '../i18n/useT'
import { Button, Logo } from '../ui'
import { ExternalLink } from '../ui/ExternalLink'

/**
 * Écran bloquant affiché par `<RequireAuth>` quand l'hôte connecté n'a pas accepté la version
 * courante des CGU (compte antérieur, compte créé par un fournisseur tiers, ou CGU modifiées).
 * L'API refuse les routes protégées tant que l'acceptation n'est pas enregistrée ; seules restent
 * ouvertes la session, la déconnexion, l'acceptation et « Mon compte » (`/account` et ses trois
 * routes `/api/account/*`), d'où le bouton de déconnexion et le lien vers « Mon compte ».
 *
 * Focus sur le titre à l'affichage : l'écran remplace celui que l'hôte attendait, il doit être
 * annoncé tout de suite.
 */
export function TermsRevalidation() {
  const { t } = useT()
  const navigate = useNavigate()
  const { refresh } = useSession()
  const [legal, setLegal] = useState<ActiveLegalInfo | null>(null)
  const [loadFailed, setLoadFailed] = useState(false)
  const [checked, setChecked] = useState(false)
  const [checkError, setCheckError] = useState<string | null>(null)
  const [formError, setFormError] = useState<string | null>(null)
  const [pending, setPending] = useState(false)
  const [signingOut, setSigningOut] = useState(false)

  const headingRef = useRef<HTMLHeadingElement>(null)
  const checkRef = useRef<HTMLInputElement>(null)
  const formErrorRef = useRef<HTMLParagraphElement>(null)

  const load = useCallback(async () => {
    setLoadFailed(false)
    try {
      const info = await fetchLegal()
      setLegal(isLegalActive(info) ? info : null)
      return info
    } catch {
      setLoadFailed(true)
      return null
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  useEffect(() => {
    headingRef.current?.focus()
  }, [])

  useEffect(() => {
    if (formError) formErrorRef.current?.focus()
  }, [formError])

  async function handleSubmit(event: FormEvent) {
    event.preventDefault()
    setFormError(null)
    if (!legal) return
    if (!checked) {
      setCheckError(t("Cochez la case pour accepter les conditions d'utilisation."))
      checkRef.current?.focus()
      return
    }
    setPending(true)
    try {
      await acceptTerms(legal.termsVersion)
      await refresh()
    } catch (err) {
      setPending(false)
      if (err instanceof ApiError && err.code === 'TERMS_VERSION_MISMATCH') {
        // Les CGU ont changé pendant la lecture : on affiche la nouvelle version, à relire.
        setChecked(false)
        await load()
      }
      setFormError(
        err instanceof ApiError ? err.message : t('Enregistrement impossible. Vérifiez votre connexion et réessayez.'),
      )
    }
  }

  async function handleSignOut() {
    setSigningOut(true)
    try {
      await signOut()
    } catch {
      // Au mieux : même raisonnement que la déconnexion du menu de compte.
    } finally {
      await refresh()
      navigate('/login')
    }
  }

  return (
    <main className="join-screen" id="contenu-principal" tabIndex={-1}>
      <Logo />

      <form className="join-card" onSubmit={handleSubmit} noValidate aria-labelledby="cgu-titre">
        <h1 id="cgu-titre" tabIndex={-1} ref={headingRef}>
          {t("Les conditions d'utilisation ont changé")}
        </h1>
        {legal ? (
          <p className="join-subtitle">
            {t(
              'Une nouvelle version, datée du {date}, est en vigueur. Lisez-la puis acceptez-la pour continuer à utiliser votre compte.',
              { date: formatTermsDate(legal.termsVersion) },
            )}
          </p>
        ) : (
          !loadFailed && <p role="status">{t("Chargement des conditions d'utilisation…")}</p>
        )}

        {loadFailed && (
          <>
            <p className="join-error" role="alert">
              {t("Impossible de charger les conditions d'utilisation. Vérifiez votre connexion et réessayez.")}
            </p>
            <Button variant="ghost" type="button" onClick={() => void load()}>
              {t('Réessayer')}
            </Button>
          </>
        )}

        {formError && (
          <p className="join-error" role="alert" tabIndex={-1} ref={formErrorRef}>
            {formError}
          </p>
        )}

        {legal && (
          <>
            <p>
              {t('Lire les')} <ExternalLink href={legal.termsUrl}>{t("conditions d'utilisation")}</ExternalLink>
            </p>

            <div className="join-field">
              <div className="join-check">
                <input
                  id="cgu-acceptation"
                  ref={checkRef}
                  type="checkbox"
                  checked={checked}
                  onChange={(e) => {
                    setChecked(e.target.checked)
                    if (e.target.checked) setCheckError(null)
                  }}
                  aria-invalid={checkError ? true : undefined}
                  aria-describedby={checkError ? 'cgu-acceptation-error' : undefined}
                />
                <label htmlFor="cgu-acceptation">{t("J'accepte les conditions d'utilisation")}</label>
              </div>
              {checkError && (
                <p className="join-error" id="cgu-acceptation-error" role="alert">
                  {checkError}
                </p>
              )}
            </div>

            <Button variant="primary" type="submit" disabled={pending}>
              {pending ? t('Enregistrement…') : t('Accepter et continuer')}
            </Button>
          </>
        )}

        <p className="join-reassure">
          <Link to="/account">{t('Exporter mes données ou supprimer mon compte')}</Link>
        </p>

        <p className="join-reassure">
          <Button variant="ghost" type="button" onClick={() => void handleSignOut()} disabled={signingOut}>
            {signingOut ? t('Déconnexion…') : t('Se déconnecter')}
          </Button>
        </p>
      </form>
      <LanguageSelect className="join-lang" />
    </main>
  )
}
