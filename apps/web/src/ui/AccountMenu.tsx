import { useEffect, useId, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { signOut, useSessionOptional, type User } from '../api/auth'
import { useAuthFeatures } from '../api/features'
import { useWorkspacesOptional } from '../api/workspace-context'
import { LanguageSelect } from '../i18n/LanguageSelect'
import { useT } from '../i18n/useT'
import { SchemeSelect } from '../theme/SchemeSelect'
import { Button } from '../ui'

/** Initiales des deux premiers mots du nom, sinon première lettre de l'adresse. */
function initials({ name, email }: User): string {
  const words = (name ?? '').trim().split(/\s+/).filter(Boolean)
  const letters = words.length > 0 ? words.slice(0, 2).map((word) => [...word][0]) : [email.charAt(0)]
  return letters.join('').toUpperCase()
}

/**
 * Menu de compte de l'en-tête. Il contient des listes déroulantes : c'est un bouton qui déplie un
 * panneau de liens et de contrôles, pas un `role="menu"`.
 *
 * `beforeLeave` : travail en attente de l'écran (enregistrement de l'éditeur). Un lien le lance sans
 * l'attendre ; la déconnexion l'attend, car la session ne permet plus d'écrire ensuite.
 */
export function AccountMenu({ beforeLeave }: { beforeLeave?: () => Promise<void> }) {
  const { t } = useT()
  const navigate = useNavigate()
  const session = useSessionOptional()
  const { apiKeysEnabled, mcpEnabled } = useAuthFeatures()
  const multi = useWorkspacesOptional()?.tenancyMode === 'multi'
  const [open, setOpen] = useState(false)
  const [signingOut, setSigningOut] = useState(false)
  const rootRef = useRef<HTMLDivElement>(null)
  const buttonRef = useRef<HTMLButtonElement>(null)
  const panelId = useId()

  useEffect(() => {
    const root = rootRef.current
    if (!open || !root) return
    function closeOnEscape(event: KeyboardEvent) {
      if (event.key !== 'Escape') return
      setOpen(false)
      buttonRef.current?.focus()
    }
    function closeOutside(event: PointerEvent) {
      if (!root?.contains(event.target as Node)) setOpen(false)
    }
    root.addEventListener('keydown', closeOnEscape)
    document.addEventListener('pointerdown', closeOutside)
    return () => {
      root.removeEventListener('keydown', closeOnEscape)
      document.removeEventListener('pointerdown', closeOutside)
    }
  }, [open])

  if (!session?.user) return null
  const { user, refresh } = session

  function leave() {
    // Un échec n'est montré nulle part : la navigation, qui a lieu quand même, démonte l'écran qui enregistre.
    void beforeLeave?.().catch(() => {})
    setOpen(false)
  }

  async function handleSignOut() {
    setSigningOut(true)
    try {
      await beforeLeave?.()
    } catch {
      // Ignoré : la personne a demandé à partir.
    }
    try {
      await signOut()
    } catch {
      // Au mieux : rester « connecté » sur un écran qu'on vient de quitter serait pire qu'une
      // nouvelle demande de connexion.
    } finally {
      await refresh()
      navigate('/login')
    }
  }

  return (
    <div className="account-menu" ref={rootRef}>
      <button
        type="button"
        className="account-menu__button"
        ref={buttonRef}
        aria-label={t('Menu du compte')}
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        onClick={() => setOpen((value) => !value)}
      >
        {initials(user)}
      </button>
      {open && (
        <div className="account-menu__panel" id={panelId}>
          <p className="account-menu__identity">
            {user.name && <strong>{user.name}</strong>}
            <span>{user.email}</span>
          </p>
          <Link className="account-menu__link" to="/account" onClick={leave}>
            {t('Mon compte')}
          </Link>
          {multi && (
            <Link className="account-menu__link" to="/workspace" onClick={leave}>
              {t('Gérer les espaces')}
            </Link>
          )}
          {(apiKeysEnabled || mcpEnabled) && (
            <Link className="account-menu__link" to="/access" onClick={leave}>
              {t('Accès API et IA')}
            </Link>
          )}
          <div className="account-menu__setting">
            <span aria-hidden="true">{t('Langue')}</span>
            <LanguageSelect />
          </div>
          <div className="account-menu__setting">
            <span aria-hidden="true">{t('Thème')}</span>
            <SchemeSelect />
          </div>
          <Button variant="ghost" type="button" disabled={signingOut} onClick={() => void handleSignOut()}>
            {signingOut ? t('Déconnexion…') : t('Se déconnecter')}
          </Button>
        </div>
      )}
    </div>
  )
}
