import { z } from 'zod'
import type { QuestionTypeDef } from './types.js'
import { speedBonus } from './scoring.js'

export const truefalsePayloadSchema = z.object({ correct: z.boolean() })
export type TrueFalsePayload = z.infer<typeof truefalsePayloadSchema>

/** Payload valide, montré aux assistants IA (outil MCP `get_context`). */
export const truefalsePayloadExample: TrueFalsePayload = { correct: true }

const answerSchema = z.object({ value: z.boolean() })
export type TrueFalseAnswer = z.infer<typeof answerSchema>

export const truefalse: QuestionTypeDef<TrueFalsePayload, TrueFalseAnswer> = {
  key: 'truefalse',
  scored: true,
  validatePayload: (raw) => truefalsePayloadSchema.parse(raw),
  validateAnswer: (raw) => answerSchema.parse(raw),
  playerView: () => ({}), // pas de `correct`
  isCorrect: (p, a) => a.value === p.correct,
  score: (p, a, o) => (truefalse.isCorrect(p, a) ? speedBonus(o.basePoints, o.timeMs, o.maxMs) : 0),
}
