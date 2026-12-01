import { useState, type FormEvent, type ReactNode } from 'react'
import { ApiError } from '../../api/client'
import { useT } from '../../i18n/useT'
import { Button } from '../../ui'
import { StarRating } from './StarRating'

/** Même plafond que le serveur et la base : 2 000 points de code (pas d'unités UTF-16). */
const MAX_COMMENT_CODE_POINTS = 2000

function clampComment(value: string): string {
  const points = Array.from(value)
  return points.length > MAX_COMMENT_CODE_POINTS ? points.slice(0, MAX_COMMENT_CODE_POINTS).join('') : value
}

/**
 * Formulaire d'avis : note de 1 à 5 (obligatoire) et commentaire libre. Réutilisé par l'encart de
 * l'accueil, la boîte de dialogue du lien « Donner mon avis » et l'écran public `/avis/:jeton`
 * (`initialRating` y préremplit la note du lien de l'e-mail). L'envoi lui-même revient à
 * `onSubmit`, qui rejette avec une `ApiError` dont le message, déjà traduit par le serveur, s'affiche
 * tel quel. Après succès, un remerciement remplace le formulaire.
 */
export function FeedbackForm({
  idPrefix,
  initialRating = null,
  onSubmit,
  secondaryAction,
}: {
  /** Préfixe des ids et du nom du groupe de boutons radio, unique dans la page. */
  idPrefix: string
  initialRating?: number | null
  onSubmit: (input: { rating: number; comment: string }) => Promise<void>
  secondaryAction?: ReactNode
}) {
  const { t } = useT()
  const [rating, setRating] = useState<number | null>(initialRating)
  const [comment, setComment] = useState('')
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [done, setDone] = useState(false)

  async function handleSubmit(event: FormEvent) {
    event.preventDefault()
    if (rating === null || pending) return
    setPending(true)
    setError(null)
    try {
      await onSubmit({ rating, comment })
      setDone(true)
    } catch (err) {
      setError(err instanceof ApiError ? err.message : t('Une erreur réseau est survenue. Réessayez.'))
    } finally {
      setPending(false)
    }
  }

  if (done) {
    return (
      <div className="feedback-thanks" role="status">
        <p className="feedback-thanks__title">{t('Merci pour votre avis !')}</p>
        <p>{t('Il a bien été transmis à Pengou.')}</p>
      </div>
    )
  }

  return (
    <form className="feedback-form" onSubmit={(e) => void handleSubmit(e)} noValidate>
      <StarRating name={`${idPrefix}-rating`} legend={t('Votre note')} value={rating} onChange={setRating} />
      <div className="host-field">
        <label htmlFor={`${idPrefix}-comment`}>{t('Un commentaire ? (facultatif)')}</label>
        <textarea
          id={`${idPrefix}-comment`}
          rows={4}
          value={comment}
          onChange={(e) => setComment(clampComment(e.target.value))}
        />
      </div>
      {error && (
        <p className="join-error" role="alert">
          {error}
        </p>
      )}
      <div className="feedback-form__actions">
        {secondaryAction}
        <Button variant="primary" type="submit" disabled={rating === null || pending}>
          {pending ? t('Envoi…') : t('Envoyer')}
        </Button>
      </div>
    </form>
  )
}
