import {
  QNA_MAX_PER_PLAYER,
  QNA_MAX_TOTAL,
  QNA_MAX_VOTE_ITEMS,
  QNA_MAX_VOTES_PER_PLAYER,
  qnaTextKey,
  type QnaPayload,
} from '@splootlabs/quiz'
import type { QnaDecision, QnaItem, QnaState, QnaStep } from './state.js'

export type QnaHostView = {
  questionId: string
  step: QnaStep
  moderation: 'direct' | 'validated'
  anonymous: boolean
  received: number
  voters: number
  total: number
  keptCount: number
  cursor: number
  items: { id: string; text: string; nickname: string | null; decision: QnaDecision; votes?: number }[]
}

export type QnaScreenView = {
  questionId: string
  step: QnaStep
  received: number
  voters: number
  total: number
  cursor: number
  items: { id: string; text: string; nickname: string | null; votes?: number }[]
}

export type QnaStepView = { questionId: string; step: QnaStep; items: { id: string; text: string }[]; maxVotes: number }

export type QnaPlayerMe = { questionId: string; mine: string[]; voted: boolean }

export type QnaSubmitResult = { accepted: boolean; reason?: string; mine?: string[] }

export type QnaVoteResult = { accepted: boolean; reason?: string }

export function createQnaState(questionId: string, now: number): QnaState {
  return {
    questionId,
    step: 'collect',
    stepStartedAt: now,
    received: 0,
    items: [],
    authors: {},
    voters: {},
    voterCount: 0,
    voteItemIds: [],
    cursor: 0,
  }
}

function keptItems(qna: QnaState): QnaItem[] {
  return qna.items.filter((item) => item.decision === 'kept')
}

/** Textes envoyés par ce joueur, dans leur ordre d'envoi. Vide une fois le lien purgé à la clôture. */
export function qnaMine(qna: QnaState, playerId: string): string[] {
  const ids = qna.authors[playerId] ?? []
  return ids.flatMap((id) => qna.items.find((item) => item.id === id)?.text ?? [])
}

/** Motif de refus d'un texte déjà nettoyé, ou `null` s'il est recevable. */
export function qnaSubmitRefusal(qna: QnaState, playerId: string, text: string): string | null {
  const key = qnaTextKey(text)
  if (key === '') return 'proposition invalide'
  const mine = qnaMine(qna, playerId)
  if (mine.some((sent) => qnaTextKey(sent) === key)) return 'proposition déjà envoyée'
  if (mine.length >= QNA_MAX_PER_PLAYER) return `limite de ${QNA_MAX_PER_PLAYER} propositions atteinte`
  if (qna.received >= QNA_MAX_TOTAL) return 'le nombre maximal de propositions est atteint'
  return null
}

export function addQnaItem(
  qna: QnaState,
  playerId: string,
  item: { id: string; text: string; nickname: string | null; decision: QnaDecision },
): void {
  qna.items.push({ ...item, votes: 0 })
  qna.authors[playerId] = [...(qna.authors[playerId] ?? []), item.id]
  qna.received += 1
}

/** Motif de refus d'un vote déjà validé dans sa forme, ou `null` s'il est recevable. */
export function qnaVoteRefusal(qna: QnaState, itemIds: string[]): string | null {
  if (itemIds.some((id) => !qna.voteItemIds.includes(id))) return 'proposition hors de la liste'
  return null
}

/** Seuls un compteur par proposition et l'ensemble des votants existent : rien ne relie un joueur à ses choix. */
export function applyQnaVote(qna: QnaState, playerId: string, itemIds: string[]): void {
  for (const item of qna.items) {
    if (itemIds.includes(item.id)) item.votes += 1
  }
  qna.voters[playerId] = true
  qna.voterCount += 1
}

/** Une proposition retirée reste retirée : seules celles sans décision sont retenues. */
export function keepAllQnaItems(qna: QnaState): void {
  for (const item of qna.items) {
    if (item.decision === 'pending') item.decision = 'kept'
  }
}

export function keepFirstQnaItems(qna: QnaState): void {
  for (const item of keptItems(qna).slice(QNA_MAX_VOTE_ITEMS)) item.decision = 'removed'
}

export function closeQnaCollect(qna: QnaState, now: number): void {
  qna.step = 'prepare'
  qna.stepStartedAt = now
}

export function openQnaVote(qna: QnaState, now: number): boolean {
  const kept = keptItems(qna)
  if (kept.length > QNA_MAX_VOTE_ITEMS) throw new Error(`plus de ${QNA_MAX_VOTE_ITEMS} propositions retenues`)
  if (kept.length === 0) return false
  qna.voteItemIds = kept.map((item) => item.id)
  qna.step = 'vote'
  qna.stepStartedAt = now
  return true
}

/** Fige le classement (votes décroissants, ordre d'arrivée à égalité, le tri étant stable) et efface
 * tout lien entre joueurs et propositions : rien de ce qui suit ne doit dépendre de `authors` ou `voters`. */
export function closeQnaVote(qna: QnaState, now: number): void {
  qna.items = keptItems(qna).sort((x, y) => y.votes - x.votes)
  qna.authors = {}
  qna.voters = {}
  qna.cursor = 0
  qna.step = 'ranking'
  qna.stepStartedAt = now
}

export function advanceQnaCursor(qna: QnaState): boolean {
  if (qna.step !== 'ranking' || qna.cursor + 1 >= qna.items.length) return false
  qna.cursor += 1
  return true
}

export function qnaHostProjection(qna: QnaState, payload: QnaPayload, total: number): QnaHostView {
  const ranked = qna.step === 'ranking'
  return {
    questionId: qna.questionId,
    step: qna.step,
    moderation: payload.moderation,
    anonymous: payload.anonymous,
    received: qna.received,
    voters: qna.voterCount,
    total,
    keptCount: keptItems(qna).length,
    cursor: qna.cursor,
    items: qna.items.map(({ id, text, nickname, decision, votes }) => ({
      id,
      text,
      nickname,
      decision,
      ...(ranked ? { votes } : {}),
    })),
  }
}

/** Le texte n'atteint le grand écran qu'en saisie directe, puis à partir de l'ouverture du vote. */
function isVisibleOnScreen(qna: QnaState, payload: QnaPayload): boolean {
  if (qna.step === 'collect') return payload.moderation === 'direct'
  return qna.step !== 'prepare'
}

export function qnaScreenProjection(qna: QnaState, payload: QnaPayload, total: number): QnaScreenView {
  const ranked = qna.step === 'ranking'
  return {
    questionId: qna.questionId,
    step: qna.step,
    received: qna.received,
    voters: qna.voterCount,
    total,
    cursor: qna.cursor,
    items: isVisibleOnScreen(qna, payload)
      ? keptItems(qna).map(({ id, text, nickname, votes }) => ({
          id,
          text,
          nickname,
          ...(ranked ? { votes } : {}),
        }))
      : [],
  }
}

export function qnaStepProjection(qna: QnaState): QnaStepView {
  return {
    questionId: qna.questionId,
    step: qna.step,
    items: qna.step === 'vote' ? keptItems(qna).map(({ id, text }) => ({ id, text })) : [],
    maxVotes: QNA_MAX_VOTES_PER_PLAYER,
  }
}

export function qnaPlayerProjection(qna: QnaState, playerId: string): QnaPlayerMe {
  return { questionId: qna.questionId, mine: qnaMine(qna, playerId), voted: qna.voters[playerId] === true }
}
