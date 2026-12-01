import { useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { ApiError } from '../api/client'
import { unsubscribeEmails } from '../api/feedback'
import { LanguageSelect } from '../i18n/LanguageSelect'
import { useT } from '../i18n/useT'
import { Button, Logo } from '../ui'

/**
 * Écran PUBLIC `/desinscription/:jeton` : confirmation de désinscription des e-mails que Pengou envoie
 * de lui-même (demandes d'avis…), pas des messages liés au compte.
 * Rien n'est appelé au chargement (les robots de messagerie suivent les liens) : seul le bouton
 * déclenche la désinscription.
 */
export function Unsubscribe() {
  const { t } = useT()
  const { token = '' } = useParams()
  const [pending, setPending] = useState(false)
  const [done, setDone] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function handleUnsubscribe() {
    setPending(true)
    setError(null)
    try {
      await unsubscribeEmails(token)
      setDone(true)
    } catch (err) {
      setError(err instanceof ApiError ? err.message : t('Une erreur réseau est survenue. Réessayez.'))
    } finally {
      setPending(false)
    }
  }

  return (
    <main className="join-screen" id="contenu-principal" tabIndex={-1}>
      <Logo />
      <div className="join-card">
        <h1>{t('Désinscription')}</h1>
        {done ? (
          <>
            <p role="status">
              {t(
                "Vous ne recevrez plus les e-mails que Pengou envoie de lui-même, comme les demandes d'avis. Les messages liés à votre compte (confirmation d'adresse, mot de passe, invitations) continueront d'arriver.",
              )}
            </p>
            <p className="join-reassure">
              <Link to="/">{t("Retour à l'accueil")}</Link>
            </p>
          </>
        ) : (
          <>
            <p className="join-subtitle">
              {t(
                "Confirmez que vous ne souhaitez plus recevoir les e-mails que Pengou envoie de lui-même, comme les demandes d'avis.",
              )}
            </p>
            {error && (
              <p className="join-error" role="alert">
                {error}
              </p>
            )}
            <Button variant="primary" type="button" disabled={pending} onClick={() => void handleUnsubscribe()}>
              {pending ? t('Désinscription…') : t('Me désinscrire')}
            </Button>
          </>
        )}
      </div>
      <LanguageSelect className="join-lang" />
    </main>
  )
}
