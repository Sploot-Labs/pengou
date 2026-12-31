import type { ReactNode } from 'react'
import { useSessionOptional } from '../api/auth'
import { LanguageSelect } from '../i18n/LanguageSelect'
import { SchemeSelect } from '../theme/SchemeSelect'
import { Logo } from '../ui'
import { AccountMenu } from './AccountMenu'

export function AppHeader({
  brandline,
  actions,
  beforeLeave,
}: {
  brandline?: ReactNode
  actions?: ReactNode
  /** Travail en attente de l'écran, transmis au menu de compte. */
  beforeLeave?: () => Promise<void>
}) {
  const user = useSessionOptional()?.user
  // Sans compte (visiteur, hôte invité de la démonstration) : pas de menu, les deux réglages restent visibles.
  const signedIn = user != null && user.isAnonymous !== true
  return (
    <header className="ab-shell__header">
      <Logo to="/" />
      {brandline && (
        <div className="host-brandline" style={{ flex: 1, minWidth: 0 }}>
          {brandline}
        </div>
      )}
      <div className="ab-shell__actions">
        {signedIn ? (
          <>
            {actions}
            <AccountMenu beforeLeave={beforeLeave} />
          </>
        ) : (
          <>
            <LanguageSelect />
            <SchemeSelect />
            {actions}
          </>
        )}
      </div>
    </header>
  )
}
