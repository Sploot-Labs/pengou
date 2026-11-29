// Lecture typée des résultats structurés des outils MCP dans les tests : chaque accès vérifie la
// forme attendue et échoue avec un message clair, sans passer par `any`.

export type JsonObject = Record<string, unknown>

export function obj(value: unknown): JsonObject {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new Error(`Objet attendu, reçu : ${JSON.stringify(value)}`)
  }
  return value as JsonObject
}

export function list(value: unknown): JsonObject[] {
  if (!Array.isArray(value)) throw new Error(`Tableau attendu, reçu : ${JSON.stringify(value)}`)
  return value.map(obj)
}

export function str(value: unknown): string {
  if (typeof value !== 'string') throw new Error(`Chaîne attendue, reçue : ${JSON.stringify(value)}`)
  return value
}
