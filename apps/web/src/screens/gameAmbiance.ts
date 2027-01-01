import { isScoredType, type QuestionType } from '@splootlabs/quiz'
import type { Ambiance, SceneryProps } from '../motion/index.js'

type BigPhase = 'lobby' | 'reading' | 'question' | 'reveal' | 'scoreboard' | 'podium'

/**
 * Ciel du grand écran. Le vert de la révélation signifie qu'une bonne réponse vient d'être dévoilée :
 * un sondage, un nuage ou les questions de la salle gardent donc le ciel des questions.
 */
export function bigScreenAmbiance(phase: BigPhase, questionType: QuestionType | null): Ambiance {
  if (phase === 'lobby' || phase === 'podium') return phase
  return phase === 'reveal' && questionType !== null && isScoredType(questionType) ? 'reveal' : 'question'
}

type PlayerPhase = 'waiting' | 'reading' | 'question' | 'answered' | 'result' | 'podium'

/** Décor du téléphone. Le ciel de la révélation n'y paraît jamais : vert, il contredirait un « Raté ». */
export function playerScenery(phase: PlayerPhase): { ambiance: Ambiance; ice: 'none' | 'light' } {
  if (phase === 'waiting') return { ambiance: 'lobby', ice: 'none' }
  return { ambiance: phase === 'podium' ? 'podium' : 'question', ice: 'light' }
}

/** Écrans dont le décor ne change pas : « Rejoindre », et le pilotage de l'hôte. */
export const JOIN_SCENERY: SceneryProps = { ambiance: 'lobby', ice: 'dark' }
export const HOST_SCENERY: SceneryProps = { ambiance: 'question', ice: 'light', iceLevel: 'low' }
