import { accountExportUrl } from '../api/account'
import { useSession } from '../api/auth'
import { useT } from '../i18n/useT'
import { AppHeader } from '../ui/AppHeader'
import { DeleteAccountSection } from './DeleteAccountSection'

/** « Mon compte » (`/account`). Ouvert même quand de nouvelles CGU attendent une acceptation. */
export function Account() {
  const { t, lang } = useT()
  const { user } = useSession()

  return (
    <div className="ab-shell">
      <AppHeader />
      <main className="ab-shell__main" id="contenu-principal" tabIndex={-1}>
        <h1 style={{ marginBottom: 'var(--space-4)' }}>{t('Mon compte')}</h1>
        {user && (
          <section className="account-identity">
            {user.name && <p>{user.name}</p>}
            <p>{user.email}</p>
          </section>
        )}
        <section className="account-section" aria-labelledby="account-export-heading">
          <h2 id="account-export-heading">{t('Vos données')}</h2>
          <p>
            {t(
              "Un fichier ZIP avec vos quiz, vos rapports de partie et vos images. Dans un espace partagé, il ne contient que ce que vous avez créé. Le contenu laissé dans des espaces que vous avez quittés n'y figure pas.",
            )}
          </p>
          {/* Lien simple, comme le CSV d'un rapport : le navigateur gère le téléchargement et envoie la session. */}
          <a className="ab-button ab-button--ghost" href={accountExportUrl(lang)} download>
            {t('Télécharger mes données')}
          </a>
          <p className="account-hint">{t('Cinq téléchargements par heure au maximum.')}</p>
        </section>
        <DeleteAccountSection />
      </main>
    </div>
  )
}
