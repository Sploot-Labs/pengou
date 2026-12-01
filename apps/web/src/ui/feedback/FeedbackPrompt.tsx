import { useRef } from 'react'
import { dismissFeedbackPrompt, sendFeedback } from '../../api/feedback'
import { useT } from '../../i18n/useT'
import { Button } from '../../ui'
import { FeedbackForm } from './FeedbackForm'

/**
 * Encart d'avis de l'accueil, proposé par le serveur après deux parties. « Plus tard » et la croix
 * le masquent pour un temps (`dismissFeedbackPrompt`, au mieux : un échec réseau ne bloque pas la
 * fermeture). Une fois l'avis envoyé, la croix ferme sans refus à enregistrer.
 */
export function FeedbackPrompt({ onClose }: { onClose: () => void }) {
  const { t } = useT()
  const sent = useRef(false)

  function close() {
    onClose()
    if (!sent.current) void Promise.resolve(dismissFeedbackPrompt()).catch(() => {})
  }

  return (
    <section className="feedback-prompt" aria-labelledby="feedback-prompt-title">
      <div className="feedback-prompt__header">
        <h2 id="feedback-prompt-title">{t('Votre avis nous intéresse')}</h2>
        <Button variant="ghost" type="button" className="feedback-prompt__close" onClick={close}>
          {t('Fermer')}
        </Button>
      </div>
      <p className="feedback-prompt__intro">
        {t('Vous venez de lancer plusieurs parties. Dites-nous en deux clics comment ça se passe.')}
      </p>
      <FeedbackForm
        idPrefix="feedback-prompt"
        onSubmit={async (input) => {
          await sendFeedback({ ...input, source: 'prompt' })
          sent.current = true
        }}
        secondaryAction={
          <Button variant="ghost" type="button" onClick={close}>
            {t('Plus tard')}
          </Button>
        }
      />
    </section>
  )
}
