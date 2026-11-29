import { McpServer } from '@modelcontextprotocol/server'
import { registerTools, type ToolContext } from './tooling.js'
import { contextTools } from './tools/context.js'
import { libraryTools } from './tools/library.js'
import { quizTools } from './tools/quizzes.js'
import { reportTools } from './tools/reports.js'
import { workspaceTools } from './tools/workspace.js'

/**
 * Serveur MCP d'une requête : construit à chaque appel (sans état, aucune entrée-sortie) avec les
 * seuls outils que le principal de cette requête peut utiliser.
 */
export function buildMcpServer(ctx: ToolContext): McpServer {
  const server = new McpServer({ name: 'pengou', title: 'Pengou', version: '1.0.0' })
  registerTools(server, ctx, [...contextTools, ...quizTools, ...libraryTools, ...reportTools, ...workspaceTools])
  return server
}
