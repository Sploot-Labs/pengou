import { describe, expect, it } from 'vitest'
import { z } from 'zod'
import { contextTools } from './context.js'
import { libraryTools } from './library.js'
import { quizTools } from './quizzes.js'
import { reportTools } from './reports.js'
import { workspaceTools } from './workspace.js'

// Exigences du répertoire de connecteurs de Claude, vérifiées sur la définition de chaque outil.
const tools = [...contextTools, ...quizTools, ...libraryTools, ...reportTools, ...workspaceTools]

const FRENCH = /[àâçéèêëîïôûùœ«»]|\b(le|la|les|des|une|du|et|ou|vous|votre|pour|dans|avec)\b/i

// Le répertoire refuse les descriptions qui dictent sa conduite au modèle.
const INSTRUCTION = /(^|[.:;,] )(call|use|write|treat|ask|always|never|do not)\b|\b(must|should)\b/i

describe('définition des outils MCP', () => {
  it('donne un nom unique à chaque outil', () => {
    expect(new Set(tools.map((tool) => tool.name)).size).toBe(tools.length)
  })

  it.each(tools.map((tool) => [tool.name, tool] as const))('%s', (name, tool) => {
    expect(name).toMatch(/^[a-z_]{1,64}$/)
    expect(tool.title).toBeTruthy()
    expect(tool.annotations.readOnlyHint).toBeTypeOf('boolean')
    if (!tool.annotations.readOnlyHint) expect(tool.annotations.destructiveHint).toBeTypeOf('boolean')

    // Le portail refuse un paramètre sans type.
    const schema = tool.input ? z.toJSONSchema(tool.input, { io: 'input' }) : {}
    for (const [param, property] of Object.entries(schema.properties ?? {})) {
      const typed = typeof property === 'object' && ('type' in property || 'anyOf' in property || 'oneOf' in property)
      expect(typed, param).toBe(true)
    }

    // Textes lus par le modèle : en anglais, descriptions des champs comprises.
    const described: string[] = [tool.title, tool.description]
    if (tool.input) {
      JSON.stringify(z.toJSONSchema(tool.input, { io: 'input' }), (key, value: unknown) => {
        if (key === 'description' && typeof value === 'string') described.push(value)
        return value
      })
    }
    for (const text of described) expect(text).not.toMatch(FRENCH)
    expect(tool.description).not.toMatch(INSTRUCTION)
  })
})
