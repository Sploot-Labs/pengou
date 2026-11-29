import { useEffect, useRef, useState } from 'react'
import type { QnaScreenView } from '../../realtime/contracts'
import { useFocusOnMount } from '../../motion'
import { promptSizeTier, useFitToScreen } from '../bigPromptFit'
import { useT } from '../../i18n/useT'
import { clampPage, pageCount, pageForCursor, QNA_PAGE_ROTATION_MS, QNA_PAGE_SIZE } from './pagination'

type Item = QnaScreenView['items'][number]

/**
 * Grand écran de l'étape « Questions de la salle » : saisie, préparation, vote paginé, classement.
 * Les textes des participants sont rendus en texte brut. Le pseudo n'apparaît que s'il est fourni
 * par le serveur (jamais pour une étape anonyme). Le chrono est affiché par `BigScreen`.
 */
export function BigQna({ prompt, view, pin }: { prompt: string; view: QnaScreenView | null; pin: string }) {
  const { t, tp, formatNumber } = useT()
  const focusHeading = useFocusOnMount<HTMLHeadingElement>()
  const step = view?.step ?? 'collect'
  const total = view?.items.length ?? 0
  const pages = pageCount(total)

  // Rotation des pages pendant le vote seulement, et seulement s'il y a plus d'une page. Le
  // minuteur est coupé au changement d'étape et au démontage.
  const [rotation, setRotation] = useState(0)
  const rotating = step === 'vote' && pages > 1
  useEffect(() => {
    setRotation(0)
    if (!rotating) return
    const id = window.setInterval(() => setRotation((p) => p + 1), QNA_PAGE_ROTATION_MS)
    return () => window.clearInterval(id)
  }, [rotating])

  let page = 0
  if (step === 'ranking') page = clampPage(pageForCursor(view?.cursor ?? 0), total)
  else if (step === 'vote') page = pages > 0 ? rotation % pages : 0

  // Même filet de sécurité que les autres vues du grand écran (`useFitToScreen`) : si la page ne
  // tient pas en hauteur (textes longs, petit écran), le texte et les espacements se resserrent.
  // Nouvelle mesure à chaque changement de ce qui est affiché : étape, page, ligne en cours, liste.
  const cursor = view?.cursor ?? 0
  const lastId = view?.items[total - 1]?.id ?? ''
  const fitRef = useFitToScreen<HTMLDivElement>(`${step}:${page}:${cursor}:${total}:${lastId}`)

  // Dernier recours, si même réduite la page déborde : la ligne en cours du classement reste à l'écran.
  const listRef = useRef<HTMLUListElement>(null)
  // biome-ignore lint/correctness/useExhaustiveDependencies: `page` et `cursor` signalent une nouvelle ligne en cours.
  useEffect(() => {
    if (step !== 'ranking') return
    listRef.current?.querySelector<HTMLElement>('.is-current')?.scrollIntoView?.({ block: 'nearest' })
  }, [step, page, cursor])

  function renderText(item: Item) {
    return (
      <span className="big-qna__body">
        <span className="big-qna__text">{item.text}</span>
        {item.nickname !== null && <span className="big-qna__author">{item.nickname}</span>}
      </span>
    )
  }

  function renderPager() {
    if (pages <= 1) return null
    return (
      <p className="big-qna__page" role="status" aria-live="off">
        {t('Page {n} sur {total}', { n: formatNumber(page + 1), total: formatNumber(pages) })}
      </p>
    )
  }

  function renderBody() {
    if (!view) return <p className="big-qna__notice">{t('En attente des premières propositions…')}</p>

    if (step === 'prepare') {
      return (
        <div className="big-qna__notice-block">
          <p className="big-qna__notice">{t('La saisie est terminée')}</p>
          <p className="big-qna__sub">{t('Le vote va bientôt commencer')}</p>
        </div>
      )
    }

    if (step === 'collect') {
      const label = tp(view.received, 'proposition reçue', 'propositions reçues')
      if (view.items.length === 0) {
        return (
          <div className="big-qna__counter">
            <span className="big-qna__count">{formatNumber(view.received)}</span>
            <span className="big-qna__count-label">{label}</span>
          </div>
        )
      }
      // Les dernières arrivées, dans leur ordre d'arrivée et dans la limite d'une page : la liste
      // ne défile jamais, les plus anciennes sont seulement comptées.
      const recent = view.items.slice(-QNA_PAGE_SIZE)
      const hidden = view.items.length - recent.length
      return (
        <>
          <ul className="big-qna__list">
            {recent.map((item) => (
              <li key={item.id} className="big-qna__row">
                {renderText(item)}
              </li>
            ))}
          </ul>
          {hidden > 0 && <p className="big-qna__more">{tp(hidden, 'et {n} autre', 'et {n} autres')}</p>}
          <p className="big-qna__sub">{tp(view.received, '{n} proposition reçue', '{n} propositions reçues')}</p>
        </>
      )
    }

    if (view.items.length === 0) {
      return (
        <p className="big-qna__notice">
          {step === 'vote' ? t('Aucune proposition à voter.') : t('Aucune proposition à classer.')}
        </p>
      )
    }

    const start = page * QNA_PAGE_SIZE
    const visible = view.items.slice(start, start + QNA_PAGE_SIZE)
    return (
      <>
        <ul className="big-qna__list" ref={listRef}>
          {visible.map((item, i) => {
            const index = start + i
            const ranking = step === 'ranking'
            const current = ranking && index === cursor
            const done = ranking && index < cursor
            return (
              <li
                key={item.id}
                className={`big-qna__row${done ? ' is-done' : ''}${current ? ' is-current' : ''}`}
                aria-current={current ? 'true' : undefined}
              >
                <span className="big-qna__num">{index + 1}</span>
                {renderText(item)}
                {ranking && item.votes !== undefined && (
                  <span className="big-qna__votes">{tp(item.votes, '{n} vote', '{n} votes')}</span>
                )}
              </li>
            )
          })}
        </ul>
        {renderPager()}
        {step === 'vote' && (
          <p className="big-qna__sub">
            {tp(view.voters, '{n} votant sur {total}', '{n} votants sur {total}', { total: formatNumber(view.total) })}
          </p>
        )}
      </>
    )
  }

  // Dès qu'une liste s'affiche, l'énoncé cède la place aux propositions.
  const compact = step !== 'prepare' && total > 0
  return (
    <div className={compact ? 'big-qna big-qna--compact' : 'big-qna'} ref={fitRef}>
      <div className="big-live__header">
        <span className="host-badge">{t('Propositions de la salle')}</span>
      </div>
      <h1 className={`big-live__prompt big-live__prompt--${promptSizeTier(prompt)}`} ref={focusHeading} tabIndex={-1}>
        {prompt}
      </h1>
      {step === 'collect' && pin && (
        <p className="big-qna__sub">{t('Rendez-vous sur {host}, code {pin}', { host: window.location.host, pin })}</p>
      )}
      {renderBody()}
    </div>
  )
}
