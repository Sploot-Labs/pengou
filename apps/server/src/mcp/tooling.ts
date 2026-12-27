import type { FastifyRequest } from 'fastify'
import type { z } from 'zod'
import type { CallToolResult, McpServer } from '@modelcontextprotocol/server'
import type { Auth } from '@splootlabs/auth'
import { errorChain } from '@splootlabs/db'
import type { Scope } from '@splootlabs/shared'
import { langOf, localizeMessage } from '../i18n/localize.js'
import type { Principal } from '../principal.js'
import type { Actor, OpResult } from '../operations/types.js'
import type { createInvitationLimiter, InvitationOpDeps, WorkspaceActor } from '../operations/workspace.js'

/** Dépendances des outils : celles des opérations partagées avec REST, plus l'authentification. */
export type McpDeps = InvitationOpDeps & {
  auth: Auth
  termsVersion: string | null
  /** Limite des invitations, la même instance que pour REST : un seul compteur par utilisateur. */
  invitationLimiter: ReturnType<typeof createInvitationLimiter>
}

/** Contexte d'une requête /mcp, construit après l'authentification et remis à chaque outil. */
export type ToolContext = {
  principal: Principal
  actor: Actor
  workspaceActor: WorkspaceActor
  deps: McpDeps
  request: FastifyRequest
}

export type ToolDef = {
  name: string
  title: string
  description: string
  /** Permissions effectives exigées ; vide : tout jeton valide. */
  scopes: readonly Scope[]
  input?: z.ZodObject
  annotations: { readOnlyHint?: boolean; destructiveHint?: boolean; idempotentHint?: boolean; openWorldHint?: boolean }
  /** Faux : l'outil n'est pas proposé (exemple : envoi d'e-mails inactif). */
  available?: (ctx: ToolContext) => boolean
  run: (ctx: ToolContext, input: never) => Promise<OpResult<unknown>>
}

const INTERNAL_ERROR = 'Erreur interne. Réessayez plus tard.'

function text(value: string): CallToolResult['content'] {
  return [{ type: 'text', text: value }]
}

/** `structuredContent` doit être un objet : un tableau devient `{ items }`, une valeur simple `{ result }`. */
function structured(value: unknown): Record<string, unknown> {
  if (Array.isArray(value)) return { items: value }
  if (value !== null && typeof value === 'object') return value as Record<string, unknown>
  return { result: value }
}

function errorName(error: unknown): string {
  return error instanceof Error ? error.name : 'Error'
}

function errorCode(error: unknown): string | number | undefined {
  const code = (error as { code?: unknown } | null)?.code
  return typeof code === 'string' || typeof code === 'number' ? code : undefined
}

/**
 * Nom de l'erreur levée, nom de la plus profonde de ses causes (si différent) et premier code trouvé
 * en descendant. Drizzle enveloppe l'erreur du pilote Postgres, qui porte seule le code SQLSTATE,
 * dans une erreur sans code : sans cette descente, le journal ne dirait pas ce que la base a refusé.
 * Descente bornée, et arrêtée sur une chaîne circulaire (`errorChain`).
 */
function describeError(error: unknown): { err: string; cause?: string; code?: string | number } {
  let deepest = error
  let code: string | number | undefined
  for (const link of errorChain(error)) {
    deepest = link
    code ??= errorCode(link)
  }
  const err = errorName(error)
  const cause = deepest === error ? undefined : errorName(deepest)
  return {
    err,
    ...(cause !== undefined && cause !== err ? { cause } : {}),
    ...(code !== undefined ? { code } : {}),
  }
}

/**
 * Les titres et les descriptions des outils sont en anglais : ils s'adressent au modèle, qui répond à
 * l'hôte dans sa langue, et à la relecture du répertoire de connecteurs. Un message d'échec, lui,
 * suit la langue de la requête quand le client l'annonce (`Accept-Language`), comme une réponse
 * REST ; à défaut, il reste en français.
 */
async function runTool(ctx: ToolContext, tool: ToolDef, input: unknown): Promise<CallToolResult> {
  const lang = langOf(ctx.request)
  let result: OpResult<unknown>
  try {
    result = await tool.run(ctx, input as never)
  } catch (error) {
    // Le SDK transmettrait le message de l'exception au modèle (requête SQL, chemin, donnée d'un
    // autre espace...) : l'appelant reçoit un message générique. Le journal n'en garde que des noms et
    // un code, jamais l'objet entier, dont le message et les paramètres SQL peuvent citer des données.
    ctx.request.log.error(
      { event: 'mcp.tool-failed', tool: tool.name, ...describeError(error) },
      "Échec d'un outil MCP",
    )
    return { content: text(localizeMessage(INTERNAL_ERROR, lang)), isError: true }
  }
  if (!result.ok) return { content: text(localizeMessage(result.failure.error, lang)), isError: true }
  const content = structured(result.value)
  return { content: text(JSON.stringify(content)), structuredContent: content }
}

/**
 * Enregistre les outils que le principal peut utiliser : ses permissions effectives couvrent
 * `scopes`, et `available` ne dit pas non. Un outil absent n'est ni listé ni appelable. Aucun schéma
 * de sortie : les résultats restent libres, et les échecs d'opération reviennent en `isError`.
 */
export function registerTools(server: McpServer, ctx: ToolContext, tools: readonly ToolDef[]): void {
  const granted = ctx.principal.scopes ?? new Set<Scope>()
  for (const tool of tools) {
    if (!tool.scopes.every((scope) => granted.has(scope))) continue
    if (tool.available && !tool.available(ctx)) continue
    // Le titre figure aussi dans les annotations : le répertoire de connecteurs de Claude le lit là.
    const annotations = { title: tool.title, ...tool.annotations }
    const config = { title: tool.title, description: tool.description, annotations }
    if (tool.input) {
      server.registerTool(tool.name, { ...config, inputSchema: tool.input }, (args: unknown) =>
        runTool(ctx, tool, args),
      )
    } else {
      server.registerTool(tool.name, config, () => runTool(ctx, tool, undefined))
    }
  }
}
