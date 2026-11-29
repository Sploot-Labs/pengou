import type { QuestionType } from '@splootlabs/quiz'

export type Phase = 'lobby' | 'reading' | 'question' | 'reveal' | 'scoreboard' | 'podium'

export type Player = {
  id: string
  nickname: string
  joinToken: string
  score: number
  connected: boolean
}

/** Question telle que vue par le moteur (payload complet, incluant la bonne réponse). */
export type EngineQuestion = {
  id: string
  type: QuestionType
  prompt: string
  timeLimit: number // secondes
  readingTime: number // secondes, 0 = pas de phase de lecture (rétro-compatible)
  basePoints: number
  payload: unknown
  // Image facultative. Optionnels car l'état moteur est persisté en JSON : un état écrit avant
  // cette version n'a pas ces clés (les projections renvoient alors null).
  media?: string | null
  mediaAlt?: string | null
}

export type SubmittedAnswer = {
  answer: unknown
  timeMs: number
  correct: boolean
  points: number
}

export type GameSession = {
  id: string
  pin: string
  quizId: string
  tenantId: string
  hostId: string
  phase: Phase
  questions: EngineQuestion[]
  currentIndex: number // -1 en lobby
  questionStartedAt: number | null
  readingStartedAt: number | null
  players: Record<string, Player>
  // par index de question, puis par id de joueur
  answers: Record<number, Record<string, SubmittedAnswer>>
  // par index de question : true une fois que ses points ont été crédités aux joueurs (reveal()
  // idempotent, découplé de `phase` — voir engine.ts:reveal).
  credited: Record<number, boolean>
  // joinTokens des joueurs exclus par l'animateur : refusés à la reconnexion. Optionnel pour
  // tolérer un `engine_state` antérieur à l'exclusion (lu `?? []`, absent tant qu'aucune exclusion).
  kickedJoinTokens?: string[]
  // nuage de mots : clés de fusion retirées par l'hôte, par id de question (et non par index :
  // clés string, donc intactes à la désérialisation). Optionnel pour lire les états d'avant migration.
  wordcloudRemoved?: Record<string, string[]>
  // questions de la salle : sous-état de l'étape en cours, retiré à la sortie de l'étape.
  qna?: QnaState
}

export type QnaStep = 'collect' | 'prepare' | 'vote' | 'ranking'
export type QnaDecision = 'pending' | 'kept' | 'removed'

export type QnaItem = { id: string; text: string; nickname: string | null; decision: QnaDecision; votes: number }

export type QnaState = {
  questionId: string
  step: QnaStep
  stepStartedAt: number
  received: number
  // en 'ranking' : retenues seulement, triées par classement
  items: QnaItem[]
  // playerId -> ids de ses propositions. Seul lien entre un joueur et un texte : vidé à la clôture.
  authors: Record<string, string[]>
  // qui a voté, jamais pour quoi. Vidé à la clôture.
  voters: Record<string, true>
  voterCount: number
  voteItemIds: string[]
  cursor: number
}
