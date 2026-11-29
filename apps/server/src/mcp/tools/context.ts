import { eq } from 'drizzle-orm'
import { z } from 'zod'
import { schema } from '@splootlabs/db'
import {
  isScoredType,
  questionPayloadExamples,
  questionPayloadSchemas,
  questionTypes,
  type QuestionType,
} from '@splootlabs/quiz'
import { BULK_QUESTIONS_MAX, SCOPES } from '@splootlabs/shared'
import { ok } from '../../operations/types.js'
import { LIMITS } from '../../validation.js'
import type { ToolDef } from '../tooling.js'

/**
 * Description de chaque type de question, calculée une fois : le schéma JSON du payload attendu en
 * entrée (les champs à valeur par défaut y sont facultatifs) et un exemple valide.
 */
const QUESTION_TYPES = (Object.keys(questionTypes) as QuestionType[]).map((type) => ({
  type,
  scored: isScoredType(type),
  payloadSchema: z.toJSONSchema(questionPayloadSchemas[type], { io: 'input' }),
  example: questionPayloadExamples[type],
}))

const CONTEXT_LIMITS = {
  title: LIMITS.title,
  description: LIMITS.description,
  prompt: LIMITS.prompt,
  mediaAlt: LIMITS.mediaAlt,
  questionsPerCall: BULK_QUESTIONS_MAX,
}

export const contextTools: readonly ToolDef[] = [
  {
    name: 'get_context',
    title: 'Contexte de travail',
    description:
      'Espace Pengou de cette connexion, votre rôle, les permissions accordées et leur échéance, puis, pour chaque type de question, le schéma JSON du payload et un exemple valide, et les limites de longueur. Appelez cet outil avant de créer des questions.',
    scopes: [],
    annotations: { readOnlyHint: true, openWorldHint: false },
    run: async (ctx) => {
      const tenantId = ctx.workspaceActor.tenantId
      const [tenant] = await ctx.deps.systemDb
        .select({ name: schema.tenant.name })
        .from(schema.tenant)
        .where(eq(schema.tenant.id, tenantId))
        .limit(1)
      const granted = ctx.principal.scopes
      return ok({
        workspace: { tenantId, name: tenant?.name ?? '', role: ctx.workspaceActor.role },
        scopes: SCOPES.filter((scope) => granted?.has(scope)),
        expiresAt: ctx.principal.expiresAt?.toISOString() ?? null,
        questionTypes: QUESTION_TYPES,
        limits: CONTEXT_LIMITS,
      })
    },
  },
]
