import { useEffect, useRef } from 'react'
import { sendFeedback } from '../../api/feedback'
import { useT } from '../../i18n/useT'
import { Button } from '../../ui'
import { FeedbackForm } from './FeedbackForm'

const FOCUSABLE = 'button:not(:disabled), input:not(:disabled), textarea:not(:disabled), [href]'

/**
 * Boîte de dialogue du lien « Donner mon avis » (source `link`). Même motif accessible que
 * `ConfirmDialog` : `role="dialog"` + `aria-modal`, focus posé dans la boîte à l'ouverture, Tab piégé,
 * Échap ferme, et le focus revient à l'élément qui l'avait ouverte. `onSent` est appelé après un envoi
 * réussi (l'accueil y retire son encart d'avis, devenu sans objet).
 */
export function FeedbackDialog({ onClose, onSent }: { onClose: () => void; onSent?: () => void }) {
  const { t } = useT()
  const dialogRef = useRef<HTMLDivElement>(null)
  const closeRef = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null
    dialogRef.current?.querySelector<HTMLElement>('input[type="radio"]')?.focus()
    return () => {
      if (opener?.isConnected) opener.focus()
    }
  }, [])

  return (
    <div className="host-dialog__backdrop">
      <div
        className="host-dialog feedback-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="feedback-dialog-title"
        ref={dialogRef}
        onKeyDown={(e) => {
          if (e.key === 'Escape') {
            e.preventDefault()
            onClose()
            return
          }
          if (e.key !== 'Tab') return
          // Un seul bouton radio de chaque groupe est tabulable : `tabindex=-1` est exclu d'office.
          const nodes = Array.from(dialogRef.current?.querySelectorAll<HTMLElement>(FOCUSABLE) ?? []).filter(
            (node) => node.tabIndex >= 0,
          )
          if (nodes.length === 0) return
          const first = nodes[0]
          const last = nodes[nodes.length - 1]
          if (e.shiftKey && document.activeElement === first) {
            e.preventDefault()
            last.focus()
          } else if (!e.shiftKey && document.activeElement === last) {
            e.preventDefault()
            first.focus()
          }
        }}
      >
        <h2 id="feedback-dialog-title">{t('Votre avis')}</h2>
        <FeedbackForm
          idPrefix="feedback-dialog"
          onSubmit={async (input) => {
            await sendFeedback({ ...input, source: 'link' })
            onSent?.()
            // Le formulaire (et son bouton focalisé) cède la place au remerciement : le focus reste dans la boîte.
            requestAnimationFrame(() => closeRef.current?.focus())
          }}
        />
        <div className="host-dialog__actions">
          <Button variant="ghost" type="button" onClick={onClose} ref={closeRef}>
            {t('Fermer')}
          </Button>
        </div>
      </div>
    </div>
  )
}
