import { z } from 'zod'
import type { QuestionTypeDef } from './types.js'
import { speedBonus } from './scoring.js'

// Bornes de longueur (P2) : évite qu'un hôte stocke des mégaoctets par option (abus stockage /
// dégradation des clients qui re-diffusent le payload). 200 caractères couvrent largement un libellé.
export const mcqPayloadSchema = z
  .object({
    options: z
      .array(z.object({ label: z.string().min(1).max(200), correct: z.boolean() }))
      .min(2)
      .max(6),
  })
  .refine((p) => p.options.some((o) => o.correct), { message: 'au moins une option correcte requise' })

export type McqPayload = z.infer<typeof mcqPayloadSchema>

/** Payload valide, montré aux assistants IA (outil MCP `get_context`). */
export const mcqPayloadExample: McqPayload = {
  options: [
    { label: 'Paris', correct: true },
    { label: 'Lyon', correct: false },
    { label: 'Marseille', correct: false },
    { label: 'Bordeaux', correct: false },
  ],
}

const answerSchema = z.object({ optionIndex: z.number().int().nonnegative() })
export type McqAnswer = z.infer<typeof answerSchema>

export const mcq: QuestionTypeDef<McqPayload, McqAnswer> = {
  key: 'mcq',
  scored: true,
  validatePayload: (raw) => mcqPayloadSchema.parse(raw),
  validateAnswer: (raw) => answerSchema.parse(raw),
  playerView: (p) => ({ options: p.options.map((o) => ({ label: o.label })) }), // pas de `correct`
  isCorrect: (p, a) => p.options[a.optionIndex]?.correct === true,
  score: (p, a, o) => (mcq.isCorrect(p, a) ? speedBonus(o.basePoints, o.timeMs, o.maxMs) : 0),
}
