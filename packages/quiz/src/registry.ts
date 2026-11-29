import type { z } from 'zod'
import type { QuestionType, QuestionTypeDef } from './types.js'
import { mcq, mcqPayloadExample, mcqPayloadSchema } from './mcq.js'
import { truefalse, truefalsePayloadExample, truefalsePayloadSchema } from './truefalse.js'
import { text, textPayloadExample, textPayloadSchema } from './text.js'
import { slider, sliderPayloadExample, sliderPayloadSchema } from './slider.js'
import { wordcloud, wordcloudPayloadExample, wordcloudPayloadSchema } from './wordcloud.js'
import { poll, pollPayloadExample, pollPayloadSchema } from './poll.js'
import { qna, qnaPayloadExample, qnaPayloadSchema } from './qna.js'

export const questionTypes: Record<QuestionType, QuestionTypeDef> = {
  mcq,
  truefalse,
  text,
  slider,
  wordcloud,
  poll,
  qna,
}

/** Schéma zod du payload de chaque type : structure et bornes, pour décrire l'entrée des outils MCP. */
export const questionPayloadSchemas: Record<QuestionType, z.ZodType> = {
  mcq: mcqPayloadSchema,
  truefalse: truefalsePayloadSchema,
  text: textPayloadSchema,
  slider: sliderPayloadSchema,
  wordcloud: wordcloudPayloadSchema,
  poll: pollPayloadSchema,
  qna: qnaPayloadSchema,
}

/** Un payload valide par type, montré aux assistants IA avec le schéma. */
export const questionPayloadExamples: Record<QuestionType, unknown> = {
  mcq: mcqPayloadExample,
  truefalse: truefalsePayloadExample,
  text: textPayloadExample,
  slider: sliderPayloadExample,
  wordcloud: wordcloudPayloadExample,
  poll: pollPayloadExample,
  qna: qnaPayloadExample,
}

export function isScoredType(type: QuestionType): boolean {
  return questionTypes[type].scored
}

export function validateQuestionPayload(type: QuestionType, raw: unknown): unknown {
  const def = questionTypes[type]
  if (!def) throw new Error(`type de question inconnu : ${type}`)
  return def.validatePayload(raw)
}
