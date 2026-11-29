import { z } from 'zod'
import type { QuestionTypeDef } from './types.js'
import { normalizeText } from './text.js'

export const QNA_MAX_TEXT_LENGTH = 200
export const QNA_MAX_PER_PLAYER = 3
export const QNA_MAX_TOTAL = 500
export const QNA_MAX_VOTE_ITEMS = 40
export const QNA_MAX_VOTES_PER_PLAYER = 3
export const QNA_MIN_VOTE_SECONDS = 10
export const QNA_MAX_VOTE_SECONDS = 600
export const QNA_DEFAULT_VOTE_SECONDS = 60

export const qnaPayloadSchema = z.object({
  moderation: z.enum(['direct', 'validated']).default('validated'),
  anonymous: z.boolean().default(true),
  voteTimeLimit: z.number().int().min(QNA_MIN_VOTE_SECONDS).max(QNA_MAX_VOTE_SECONDS).default(QNA_DEFAULT_VOTE_SECONDS),
})
export type QnaPayload = z.infer<typeof qnaPayloadSchema>

/** Payload valide, montré aux assistants IA (outil MCP `get_context`). */
export const qnaPayloadExample: QnaPayload = { moderation: 'validated', anonymous: true, voteTimeLimit: 60 }

const textSchema = z
  .string()
  .transform((value) => value.trim().replace(/\s+/g, ' '))
  .pipe(z.string().min(1).max(QNA_MAX_TEXT_LENGTH))

const voteSchema = z
  .array(z.string().min(1))
  .min(1)
  .max(QNA_MAX_VOTES_PER_PLAYER)
  .refine((ids) => new Set(ids).size === ids.length, 'choix en double')

/** Nettoie une proposition (trim, espaces réduits) et lève si elle est vide ou trop longue. */
export function parseQnaText(raw: unknown): string {
  return textSchema.parse(raw)
}

/** Choix de vote : 1 à QNA_MAX_VOTES_PER_PLAYER identifiants distincts, lève sinon. */
export function parseQnaVote(raw: unknown): string[] {
  return voteSchema.parse(raw)
}

/** Clé de fusion des propositions : espaces réduits, casse et accents repliés. */
export function qnaTextKey(text: string): string {
  return normalizeText(text.replace(/\s+/g, ' '), false)
}

export const qna: QuestionTypeDef<QnaPayload, never> = {
  key: 'qna',
  scored: false,
  validatePayload: (raw) => qnaPayloadSchema.parse(raw ?? {}),
  validateAnswer: () => {
    throw new Error("l'étape questions de la salle n'utilise pas player:answer")
  },
  playerView: (p) => ({ anonymous: p.anonymous }),
  isCorrect: () => false,
  score: () => 0,
}
