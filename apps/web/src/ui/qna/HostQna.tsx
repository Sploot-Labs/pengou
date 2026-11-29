import { QNA_MAX_VOTE_ITEMS } from '@splootlabs/quiz'
import type { QnaHostView } from '../../realtime/contracts'
import { Button } from '../../ui'
import { useT } from '../../i18n/useT'

type Item = QnaHostView['items'][number]

/**
 * Pilotage de l'étape « Questions de la salle » pour l'animateur : tri des propositions,
 * ouverture du vote puis parcours du classement. Les textes des participants sont rendus en
 * texte brut. `run` est `runHostAction` de `HostLive` (les erreurs d'acquittement y sont
 * affichées).
 */
export function HostQna({
  view,
  run,
  pending = false,
}: {
  view: QnaHostView | null
  run: (event: string, payload?: unknown) => void
  /** Une commande est en vol : les boutons sont inertes pour éviter un double envoi. */
  pending?: boolean
}) {
  const { t, tc, tp, formatNumber } = useT()
  const labels = { pending: tc('En attente', 'proposition'), kept: t('Retenue'), removed: t('Retirée') } as const

  function skip() {
    if (window.confirm(t('Passer directement à la suite, sans afficher les résultats ?'))) run('host:skip', {})
  }

  const skipButton = (
    <Button variant="ghost" type="button" disabled={pending} onClick={skip}>
      {t('Passer')}
    </Button>
  )

  if (!view) {
    return (
      <div className="hostlive-qna">
        <p className="hostlive-progress">{t('En attente des premières propositions…')}</p>
        <div className="hostlive-controls">{skipButton}</div>
      </div>
    )
  }

  function decide(itemId: string, decision: 'kept' | 'removed') {
    run('host:qnaDecide', { itemId, decision })
  }

  function renderItem(item: Item) {
    const textId = `qna-text-${item.id}`
    return (
      <li key={item.id} className="hostlive-qna__item" data-decision={item.decision}>
        <div className="hostlive-qna__body">
          <span id={textId} className="hostlive-qna__text">
            {item.text}
          </span>
          {item.nickname && <span className="hostlive-qna__author">{item.nickname}</span>}
          <span className="hostlive-qna__state">{labels[item.decision]}</span>
        </div>
        <div className="hostlive-qna__actions">
          <Button
            variant="ghost"
            type="button"
            aria-describedby={textId}
            disabled={pending || item.decision === 'kept'}
            onClick={() => decide(item.id, 'kept')}
          >
            {t('Garder')}
          </Button>
          <Button
            variant="ghost"
            type="button"
            aria-describedby={textId}
            disabled={pending || item.decision === 'removed'}
            onClick={() => decide(item.id, 'removed')}
          >
            {t('Retirer')}
          </Button>
        </div>
      </li>
    )
  }

  if (view.step === 'collect') {
    return (
      <div className="hostlive-qna">
        <p className="hostlive-progress" role="status" aria-live="polite">
          {tp(view.received, '{n} proposition reçue', '{n} propositions reçues')}
        </p>
        <ul className="hostlive-qna__list">{view.items.map(renderItem)}</ul>
        <div className="hostlive-controls">
          <Button variant="primary" type="button" disabled={pending} onClick={() => run('host:qnaCloseCollect')}>
            {t('Clore la saisie')}
          </Button>
          {skipButton}
        </div>
      </div>
    )
  }

  if (view.step === 'prepare') {
    const tooMany = view.keptCount > QNA_MAX_VOTE_ITEMS
    const nothingKept = view.keptCount === 0 && view.received > 0
    const openVote = () => {
      if (
        nothingKept &&
        !window.confirm(t("Aucune proposition n'est retenue : le vote sera sauté et la saisie perdue. Continuer ?"))
      ) {
        return
      }
      run('host:qnaOpenVote')
    }
    return (
      <div className="hostlive-qna">
        <p className="hostlive-progress" role="status" aria-live="polite">
          {tp(view.keptCount, '{n} retenue sur {total}', '{n} retenues sur {total}', {
            total: formatNumber(view.received),
          })}
        </p>
        {tooMany && (
          <p className="join-error" role="alert">
            {t('Le vote accepte au plus {max} propositions retenues.', { max: QNA_MAX_VOTE_ITEMS })}
          </p>
        )}
        <ul className="hostlive-qna__list">{view.items.map(renderItem)}</ul>
        <div className="hostlive-controls">
          <Button variant="ghost" type="button" disabled={pending} onClick={() => run('host:qnaKeepAll')}>
            {t('Tout garder')}
          </Button>
          {tooMany && (
            <Button variant="ghost" type="button" disabled={pending} onClick={() => run('host:qnaKeepFirst')}>
              {t('Ne garder que les {max} premières', { max: QNA_MAX_VOTE_ITEMS })}
            </Button>
          )}
          <Button variant="primary" type="button" disabled={pending || tooMany} onClick={openVote}>
            {t('Ouvrir le vote')}
          </Button>
          {skipButton}
        </div>
      </div>
    )
  }

  if (view.step === 'vote') {
    return (
      <div className="hostlive-qna">
        <p className="hostlive-progress" role="status" aria-live="polite">
          {tp(view.voters, '{n} votant sur {total}', '{n} votants sur {total}', { total: formatNumber(view.total) })}
        </p>
        <ol className="hostlive-qna__list">
          {view.items
            .filter((item) => item.decision === 'kept')
            .map((item) => (
              <li key={item.id} className="hostlive-qna__item">
                <span className="hostlive-qna__text">{item.text}</span>
              </li>
            ))}
        </ol>
        <div className="hostlive-controls">
          <Button variant="primary" type="button" disabled={pending} onClick={() => run('host:qnaCloseVote')}>
            {t('Clore le vote')}
          </Button>
          {skipButton}
        </div>
      </div>
    )
  }

  const current = view.items[view.cursor]
  const isLast = view.cursor + 1 >= view.items.length
  const leaveRanking = () => {
    if (isLast || window.confirm(t('Passer à la suite du quiz sans traiter les propositions restantes ?'))) {
      run('host:next')
    }
  }
  return (
    <div className="hostlive-qna">
      <p className="hostlive-progress" role="status" aria-live="polite">
        {t('Proposition {n} sur {total}', {
          n: formatNumber(view.cursor + 1),
          total: formatNumber(view.items.length),
        })}
      </p>
      {current && (
        <div className="hostlive-qna__current">
          <p className="hostlive-qna__text">{current.text}</p>
          {current.nickname && <p className="hostlive-qna__author">{current.nickname}</p>}
          <p className="hostlive-qna__state">{tp(current.votes ?? 0, '{n} vote', '{n} votes')}</p>
        </div>
      )}
      <div className="hostlive-controls">
        <Button variant="primary" type="button" disabled={pending || isLast} onClick={() => run('host:qnaNext')}>
          {t('Suivante')}
        </Button>
        <Button variant="ghost" type="button" disabled={pending} onClick={leaveRanking}>
          {t('Passer à la suite du quiz')}
        </Button>
      </div>
    </div>
  )
}
