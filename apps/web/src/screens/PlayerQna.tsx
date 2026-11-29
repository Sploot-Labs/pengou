import { useEffect, useRef, useState, type FormEvent } from 'react'
import { QNA_MAX_PER_PLAYER, QNA_MAX_TEXT_LENGTH, QNA_MAX_VOTES_PER_PLAYER } from '@splootlabs/quiz'
import type { QnaPlayerMe, QnaStepView, QnaSubmitResult, QnaVoteResult } from '../realtime/contracts'
import { useT } from '../i18n/useT'

interface PlayerQnaProps {
  /** Posé par `question:show` : connu dès le premier rendu. */
  anonymous: boolean
  /** `null` tant qu'aucun `qna:step` n'est arrivé : l'étape est alors la saisie. */
  stepView: QnaStepView | null
  /** `null` tant qu'aucun `qna:me` n'est arrivé. */
  me: QnaPlayerMe | null
  submit: (text: string) => Promise<QnaSubmitResult>
  vote: (itemIds: string[]) => Promise<QnaVoteResult>
}

/**
 * Étape « propositions de la salle » sur le téléphone : saisie, attente, vote, puis renvoi vers
 * l'écran. Les textes des participants sont rendus en texte brut. Les compte à rebours sont
 * rendus par `PlayerLive` (le chrono serveur y vit déjà).
 */
export function PlayerQna({ anonymous, stepView, me, submit, vote }: PlayerQnaProps) {
  const { t } = useT()
  const step = stepView?.step ?? 'collect'

  const [mine, setMine] = useState<string[]>(me?.mine ?? [])
  const [voted, setVoted] = useState(me?.voted ?? false)
  useEffect(() => {
    if (!me) return
    setMine(me.mine)
    setVoted(me.voted)
  }, [me])

  const [text, setText] = useState('')
  const [picked, setPicked] = useState<string[]>([])
  const [error, setError] = useState<string | null>(null)
  const [pending, setPending] = useState(false)
  // La garde synchrone évite un double envoi avant que `pending` ne soit rendu.
  const pendingRef = useRef(false)
  const textareaRef = useRef<HTMLTextAreaElement>(null)

  // Au plafond, le champ disparaît : sans cela le focus retomberait sur `body` (WCAG 2.4.3). Seul
  // un envoi déplace le focus, une reconnexion déjà au plafond n'a rien à rattraper.
  const atCap = mine.length >= QNA_MAX_PER_PLAYER
  const capMessageRef = useRef<HTMLParagraphElement>(null)
  const justSubmittedRef = useRef(false)
  // biome-ignore lint/correctness/useExhaustiveDependencies: `mine` change à chaque envoi accepté, ce qui réarme `justSubmittedRef`.
  useEffect(() => {
    if (atCap && justSubmittedRef.current) capMessageRef.current?.focus()
    justSubmittedRef.current = false
  }, [atCap, mine])

  async function onSubmit(e: FormEvent) {
    e.preventDefault()
    const value = text.trim()
    if (pendingRef.current || value.length === 0) return
    pendingRef.current = true
    setPending(true)
    setError(null)
    try {
      const ack = await submit(value)
      if (ack.accepted) {
        justSubmittedRef.current = true
        setText('')
        setMine((current) => ack.mine ?? [...current, value])
      } else {
        setError(ack.reason ?? t('Proposition non prise en compte.'))
      }
    } catch (err) {
      setError(
        err instanceof Error
          ? t('Proposition non envoyée ({message}).', { message: err.message })
          : t('Proposition non envoyée.'),
      )
    } finally {
      pendingRef.current = false
      setPending(false)
      textareaRef.current?.focus()
    }
  }

  async function onVote() {
    if (pendingRef.current || picked.length === 0) return
    pendingRef.current = true
    setPending(true)
    setError(null)
    try {
      const ack = await vote(picked)
      if (ack.accepted) setVoted(true)
      else setError(ack.reason ?? t('Vote non pris en compte.'))
    } catch (err) {
      setError(
        err instanceof Error ? t('Vote non envoyé ({message}).', { message: err.message }) : t('Vote non envoyé.'),
      )
    } finally {
      pendingRef.current = false
      setPending(false)
    }
  }

  function toggle(id: string) {
    setPicked((current) => {
      if (current.includes(id)) return current.filter((other) => other !== id)
      return current.length >= QNA_MAX_VOTES_PER_PLAYER ? current : [...current, id]
    })
  }

  const alert = error && (
    <p className="player-answered" role="alert">
      {error}
    </p>
  )

  if (step === 'prepare') {
    return (
      <div className="player-qna">
        <h2>{t('Merci !')}</h2>
        <p role="status">{t('Le vote va commencer, garde ton téléphone en main.')}</p>
      </div>
    )
  }

  if (step === 'ranking') {
    return (
      <div className="player-qna">
        <p role="status">{t("Regarde l'écran pour la suite.")}</p>
      </div>
    )
  }

  if (step === 'vote') {
    if (voted) {
      return (
        <div className="player-qna">
          <p className="player-answered" role="status">
            {t('Vote enregistré')}
          </p>
        </div>
      )
    }
    const items = stepView?.items ?? []
    const full = picked.length >= QNA_MAX_VOTES_PER_PLAYER
    return (
      <div className="player-qna">
        <fieldset className="player-qna__vote">
          <legend>{t("Choisis jusqu'à {max} propositions", { max: QNA_MAX_VOTES_PER_PLAYER })}</legend>
          <ul className="player-qna__list">
            {items.map((item) => {
              const checked = picked.includes(item.id)
              return (
                <li key={item.id}>
                  <label className={checked ? 'player-qna__row player-qna__row--on' : 'player-qna__row'}>
                    <input
                      type="checkbox"
                      checked={checked}
                      disabled={pending || (full && !checked)}
                      onChange={() => toggle(item.id)}
                    />
                    <span className="player-qna__text">{item.text}</span>
                  </label>
                </li>
              )
            })}
          </ul>
        </fieldset>
        <button type="button" className="player-cta" disabled={pending || picked.length === 0} onClick={onVote}>
          {t('Valider')}
        </button>
        {alert}
      </div>
    )
  }

  return (
    <div className="player-qna">
      <p className="player-qna__notice">
        {anonymous ? t('Ta proposition est anonyme') : t('Ton pseudo sera affiché avec ta proposition')}
      </p>
      {atCap ? (
        <p className="player-answered" role="status" ref={capMessageRef} tabIndex={-1}>
          {t('Tu as envoyé tes {max} propositions.', { max: QNA_MAX_PER_PLAYER })}
        </p>
      ) : (
        <form className="player-text" onSubmit={onSubmit}>
          <label htmlFor="player-qna-input">{t('Ta proposition')}</label>
          <textarea
            id="player-qna-input"
            ref={textareaRef}
            rows={4}
            maxLength={QNA_MAX_TEXT_LENGTH}
            value={text}
            onChange={(e) => setText(e.target.value)}
            aria-describedby="player-qna-help"
          />
          <div className="player-text__row">
            <span id="player-qna-help">{t("Jusqu'à {max} propositions", { max: QNA_MAX_PER_PLAYER })}</span>
            <span className="player-text__count">
              {text.length}/{QNA_MAX_TEXT_LENGTH}
            </span>
          </div>
          <button type="submit" className="player-cta" disabled={pending || text.trim().length === 0}>
            {t('Envoyer')}
          </button>
        </form>
      )}
      {alert}
      {mine.length > 0 && (
        <section aria-labelledby="player-qna-mine">
          <h2 id="player-qna-mine">{t('Tes propositions envoyées')}</h2>
          <ul className="player-qna__list">
            {mine.map((sent, index) => (
              <li key={`${index}-${sent}`} className="player-qna__text">
                {sent}
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  )
}
