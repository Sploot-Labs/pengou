import { useEffect, useState } from 'react'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import { ApiError } from '../api/client'
import { fetchEmailFeedbackState, sendEmailFeedback, type EmailFeedbackState } from '../api/feedback'
import { LanguageSelect } from '../i18n/LanguageSelect'
import { useT } from '../i18n/useT'
import { Logo } from '../ui'
import { FeedbackForm } from '../ui/feedback/FeedbackForm'

/** `?note=N` : seul un entier de 1 à 5 présélectionne une étoile, le reste est ignoré. */
function parseNote(raw: string | null): number | null {
  if (raw === null || !/^[1-5]$/.test(raw)) return null
  return Number(raw)
}

/**
 * Écran PUBLIC `/avis/:jeton` : avis laissé depuis l'e-mail du lendemain. Le jeton est la capacité.
 * Charger la page ne fait que lire l'état du jeton ; rien n'est enregistré avant le clic sur
 * « Envoyer », pour que les robots de messagerie qui suivent les liens ne déposent pas d'avis.
 */
export function FeedbackFromEmail() {
  const { t } = useT()
  const { token = '' } = useParams()
  const [searchParams] = useSearchParams()
  const initialRating = parseNote(searchParams.get('note'))

  const [state, setState] = useState<EmailFeedbackState | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    setState(null)
    setLoadError(null)
    fetchEmailFeedbackState(token)
      .then((s) => {
        if (!cancelled) setState(s)
      })
      .catch((err) => {
        if (!cancelled)
          setLoadError(err instanceof ApiError ? err.message : t('Une erreur réseau est survenue. Réessayez.'))
      })
    return () => {
      cancelled = true
    }
    // `t` change avec la langue : le rechargement de l'état n'a aucune raison d'en dépendre.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token])

  const loading = state === null && loadError === null

  return (
    <main className="join-screen" id="contenu-principal" tabIndex={-1}>
      <Logo />
      <div className="join-card">
        <h1>{t('Votre avis')}</h1>

        {loading && <p role="status">{t('Chargement…')}</p>}
        {loadError && (
          <p className="join-error" role="alert">
            {loadError}
          </p>
        )}

        {state === 'valid' && (
          <FeedbackForm
            idPrefix="avis-email"
            initialRating={initialRating}
            onSubmit={async (input) => {
              try {
                await sendEmailFeedback(token, input)
              } catch (err) {
                // Jeton consommé ou expiré entre le chargement et l'envoi : même écran que si le GET
                // l'avait dit, sans formulaire ni « Envoyer » actif. Les autres refus restent sous le formulaire.
                if (err instanceof ApiError && err.status === 409) setState('used')
                else if (err instanceof ApiError && err.status === 410) setState('expired')
                throw err
              }
            }}
          />
        )}
        {state === 'used' && <p role="status">{t('Votre avis a déjà été enregistré.')}</p>}
        {state === 'expired' && (
          <>
            <p role="status">
              {t('Ce lien a expiré. Vous pouvez donner votre avis depuis votre compte, après connexion.')}
            </p>
            <p className="join-reassure">
              <Link to="/">{t("Retour à l'accueil")}</Link>
            </p>
          </>
        )}
        {state === 'unknown' && <p role="alert">{t('Ce lien est introuvable.')}</p>}
      </div>
      <LanguageSelect className="join-lang" />
    </main>
  )
}
