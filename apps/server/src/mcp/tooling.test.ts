import { afterEach, describe, expect, it } from 'vitest'
import type { FastifyRequest } from 'fastify'
import { z } from 'zod'
import { Client, InMemoryTransport } from '@modelcontextprotocol/client'
import { McpServer } from '@modelcontextprotocol/server'
import type { Scope } from '@splootlabs/shared'
import { fail, ok } from '../operations/types.js'
import type { Principal } from '../principal.js'
import { registerTools, type McpDeps, type ToolContext, type ToolDef } from './tooling.js'

// Enregistrement des outils et forme de leurs résultats, sans base : client du SDK relié au serveur
// en mémoire.

type Logged = { level: string; obj: Record<string, unknown>; msg?: string }

function fakeContext(scopes: Scope[], headers: Record<string, string> = {}): { ctx: ToolContext; logged: Logged[] } {
  const logged: Logged[] = []
  const record = (level: string) => (obj: Record<string, unknown>, msg?: string) => logged.push({ level, obj, msg })
  const user = { id: 'user-1', email: 'hote@example.com', name: 'Hôte', emailVerified: true, isAnonymous: false }
  const principal: Principal = {
    user,
    via: 'oauth',
    tenantId: 'tenant-1',
    role: 'owner',
    scopes: new Set(scopes),
    credentialId: 'grant-1',
    expiresAt: new Date('2026-11-13T10:10:00Z'),
  }
  const ctx: ToolContext = {
    principal,
    actor: { user, context: { tenantId: 'tenant-1' } },
    workspaceActor: { user, tenantId: 'tenant-1', role: 'owner' },
    deps: {} as McpDeps,
    request: {
      headers,
      log: { error: record('error'), warn: record('warn'), info: record('info') },
    } as unknown as FastifyRequest,
  }
  return { ctx, logged }
}

const opened: Array<() => Promise<void>> = []

afterEach(async () => {
  for (const close of opened.splice(0)) await close()
})

async function connect(ctx: ToolContext, tools: readonly ToolDef[]): Promise<Client> {
  const server = new McpServer({ name: 'pengou-test', version: '0.0.0' })
  registerTools(server, ctx, tools)
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair()
  await server.connect(serverTransport)
  const client = new Client({ name: 'test', version: '0.0.0' })
  await client.connect(clientTransport)
  opened.push(async () => {
    await client.close()
    await server.close()
  })
  return client
}

function tool(name: string, scopes: readonly Scope[], run: ToolDef['run'], extra: Partial<ToolDef> = {}): ToolDef {
  return { name, title: name, description: `Outil ${name}`, scopes, annotations: { readOnlyHint: true }, run, ...extra }
}

const okRun =
  (value: unknown): ToolDef['run'] =>
  async () =>
    ok(value)

describe('registerTools', () => {
  it("rend le message générique quand un outil lève, sans le message de l'exception", async () => {
    const { ctx, logged } = fakeContext([])
    const client = await connect(ctx, [
      tool('boom', [], async () => {
        throw new Error('secret interne')
      }),
    ])
    const result = await client.callTool({ name: 'boom', arguments: {} })
    expect(result.isError).toBe(true)
    expect(result.content).toEqual([{ type: 'text', text: 'Erreur interne. Réessayez plus tard.' }])
    expect(JSON.stringify(result)).not.toContain('secret interne')
    expect(logged).toEqual([
      expect.objectContaining({ level: 'error', obj: expect.objectContaining({ tool: 'boom' }) }),
    ])
  })

  it("ne journalise que le nom et le code de l'erreur, jamais ses paramètres SQL", async () => {
    const { ctx, logged } = fakeContext([])
    const client = await connect(ctx, [
      tool('sql', [], async () => {
        const error = Object.assign(new Error('invalid input syntax for type uuid: "secret-du-parametre"'), {
          code: '22P02',
          parameters: ['secret-du-parametre'],
        })
        error.name = 'PostgresError'
        throw error
      }),
    ])
    await client.callTool({ name: 'sql', arguments: {} })
    expect(logged).toEqual([
      {
        level: 'error',
        obj: { event: 'mcp.tool-failed', tool: 'sql', err: 'PostgresError', code: '22P02' },
        msg: "Échec d'un outil MCP",
      },
    ])
    expect(JSON.stringify(logged)).not.toContain('secret-du-parametre')
  })

  it("descend la chaîne des causes : erreur Drizzle qui enveloppe l'erreur Postgres", async () => {
    const { ctx, logged } = fakeContext([])
    const client = await connect(ctx, [
      tool('drizzle', [], async () => {
        const postgres = Object.assign(new Error('duplicate key value violates "secret-de-la-cause"'), {
          code: '23505',
          detail: 'Key (id)=(secret-du-detail) already exists.',
        })
        postgres.name = 'PostgresError'
        const wrapped = new Error('Failed query: insert into "quiz" params: secret-du-parametre', { cause: postgres })
        wrapped.name = 'DrizzleQueryError'
        throw wrapped
      }),
    ])
    await client.callTool({ name: 'drizzle', arguments: {} })
    expect(logged).toEqual([
      {
        level: 'error',
        obj: {
          event: 'mcp.tool-failed',
          tool: 'drizzle',
          err: 'DrizzleQueryError',
          cause: 'PostgresError',
          code: '23505',
        },
        msg: "Échec d'un outil MCP",
      },
    ])
    expect(JSON.stringify(logged)).not.toMatch(/secret/)
  })

  it('borne la descente à cinq niveaux, même sur une chaîne circulaire', async () => {
    const { ctx, logged } = fakeContext([])
    const deep = (levels: number) => {
      let error: Error = Object.assign(new Error('fond'), { code: 'TROP_LOIN' })
      error.name = 'Fond'
      for (let i = 0; i < levels; i++) error = new Error(`niveau ${i}`, { cause: error })
      return error
    }
    const loop = new Error('boucle')
    loop.name = 'Boucle'
    ;(loop as { cause?: unknown }).cause = loop
    const client = await connect(ctx, [
      tool('profond', [], async () => {
        throw deep(6)
      }),
      tool('cinq', [], async () => {
        throw deep(5)
      }),
      tool('boucle', [], async () => {
        throw loop
      }),
    ])
    await client.callTool({ name: 'profond', arguments: {} })
    await client.callTool({ name: 'cinq', arguments: {} })
    await client.callTool({ name: 'boucle', arguments: {} })
    expect(logged.map((entry) => entry.obj)).toEqual([
      { event: 'mcp.tool-failed', tool: 'profond', err: 'Error' },
      { event: 'mcp.tool-failed', tool: 'cinq', err: 'Error', cause: 'Fond', code: 'TROP_LOIN' },
      { event: 'mcp.tool-failed', tool: 'boucle', err: 'Boucle' },
    ])
  })

  it('ne liste pas un outil hors permissions, ni un outil indisponible', async () => {
    const { ctx } = fakeContext(['quizzes:read'])
    const client = await connect(ctx, [
      tool('libre', [], okRun({})),
      tool('lire', ['quizzes:read'], okRun({})),
      tool('ecrire', ['quizzes:write'], okRun({})),
      tool('lire_et_ecrire', ['quizzes:read', 'quizzes:write'], okRun({})),
      tool('indisponible', [], okRun({}), { available: () => false }),
    ])
    const { tools } = await client.listTools()
    expect(tools.map((t) => t.name).sort()).toEqual(['libre', 'lire'])
    const refused = await client.callTool({ name: 'ecrire', arguments: {} }).catch((error: unknown) => error)
    expect(refused).toBeInstanceOf(Error)
  })

  it('publie titre, description et annotations, sans schéma de sortie', async () => {
    const { ctx } = fakeContext([])
    const client = await connect(ctx, [
      tool('detruire', [], okRun({}), {
        title: 'Détruire',
        description: 'Détruit quelque chose.',
        annotations: { destructiveHint: true, openWorldHint: false },
      }),
    ])
    const [listed] = (await client.listTools()).tools
    expect(listed).toMatchObject({
      name: 'detruire',
      title: 'Détruire',
      description: 'Détruit quelque chose.',
      annotations: { title: 'Détruire', destructiveHint: true, openWorldHint: false },
    })
    expect(listed).not.toHaveProperty('outputSchema')
  })

  it.each([
    ['un objet', { quiz: { id: 'q1' } }, { quiz: { id: 'q1' } }],
    ['un tableau', [1, 2], { items: [1, 2] }],
    ['une valeur simple', 42, { result: 42 }],
  ])('met %s dans structuredContent, et le même JSON en texte', async (_label, value, structured) => {
    const { ctx } = fakeContext([])
    const client = await connect(ctx, [tool('valeur', [], okRun(value))])
    const result = await client.callTool({ name: 'valeur', arguments: {} })
    expect(result.isError).toBeFalsy()
    expect(result.structuredContent).toEqual(structured)
    expect(result.content).toEqual([{ type: 'text', text: JSON.stringify(structured) }])
  })

  it("rend l'échec d'une opération avec son message", async () => {
    const { ctx } = fakeContext([])
    const client = await connect(ctx, [tool('refus', [], async () => fail(404, 'Quiz introuvable.'))])
    const result = await client.callTool({ name: 'refus', arguments: {} })
    expect(result.isError).toBe(true)
    expect(result.content).toEqual([{ type: 'text', text: 'Quiz introuvable.' }])
  })

  it('rend les échecs dans la langue que le client annonce, en français à défaut', async () => {
    const tools = [
      tool('refus', [], async () => fail(404, 'Quiz introuvable.')),
      tool('lot', [], async () => fail(400, "Question 2 : L'énoncé (prompt) est requis.")),
      tool('boom', [], async () => {
        throw new Error('secret interne')
      }),
    ]
    const textOf = async (lang: string, name: string) => {
      const { ctx } = fakeContext([], { 'accept-language': lang })
      const client = await connect(ctx, tools)
      const result = await client.callTool({ name, arguments: {} })
      expect(result.isError).toBe(true)
      return result.content
    }
    expect(await textOf('en', 'refus')).toEqual([{ type: 'text', text: 'Quiz not found.' }])
    expect(await textOf('es-ES,es;q=0.9', 'refus')).toEqual([{ type: 'text', text: 'Quiz no encontrado.' }])
    // Le refus d'une question d'un lot est traduit avec le message qu'il porte.
    expect(await textOf('en', 'lot')).toEqual([
      { type: 'text', text: 'Question 2: The question text (prompt) is required.' },
    ])
    expect(await textOf('es', 'boom')).toEqual([{ type: 'text', text: 'Error interno. Inténtalo de nuevo más tarde.' }])
    expect(await textOf('de', 'refus')).toEqual([{ type: 'text', text: 'Quiz introuvable.' }])
  })

  it("passe l'entrée validée et le contexte à l'outil", async () => {
    const { ctx } = fakeContext([])
    const seen: unknown[] = []
    const client = await connect(ctx, [
      tool(
        'doubler',
        [],
        async (c, input: { n: number }) => {
          seen.push(c.principal.credentialId)
          return ok({ double: input.n * 2 })
        },
        { input: z.object({ n: z.number() }) },
      ),
    ])
    const result = await client.callTool({ name: 'doubler', arguments: { n: 21 } })
    expect(result.structuredContent).toEqual({ double: 42 })
    expect(seen).toEqual(['grant-1'])
    const invalid = await client.callTool({ name: 'doubler', arguments: { n: 'x' } })
    expect(invalid.isError).toBe(true)
  })
})
