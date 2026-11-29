import { eq } from 'drizzle-orm'
import type { Db } from '../client.js'
import { schema } from '../index.js'

export type QnaResultItem = { rank: number; text: string; votes: number; nickname: string | null }

type SaveQnaResultInput = {
  sessionId: string
  tenantId: string
  questionId: string
  received: number
  voters: number
  anonymous: boolean
  items: QnaResultItem[]
}

// Idempotent : la persistance de fin d'étape est rejouable sans doublon (ON CONFLICT DO NOTHING).
export async function saveQnaResult(db: Db, input: SaveQnaResultInput): Promise<void> {
  await db.insert(schema.qnaResult).values(input).onConflictDoNothing()
}

export async function listQnaResults(db: Db, sessionId: string): Promise<(typeof schema.qnaResult.$inferSelect)[]> {
  return db.select().from(schema.qnaResult).where(eq(schema.qnaResult.sessionId, sessionId))
}
