import { describe, expect, it } from 'vitest'
import {
  constraints,
  curlCommand,
  envName,
  listOperations,
  listTags,
  mediaExamples,
  objectProperties,
  paragraphs,
  refName,
  requestExamples,
  resolveRef,
  responseMedia,
  schemaVariants,
  sharedErrors,
  tagAnchor,
  typeLabel,
  type OpenApiDocument,
} from './openapi'

const doc: OpenApiDocument = {
  openapi: '3.1.0',
  tags: [{ name: 'Compte' }, { name: 'Quiz', description: 'Vos quiz.' }, { name: 'Sans route' }],
  paths: {
    '/api/quizzes/{id}': {
      parameters: [{ $ref: '#/components/parameters/QuizId' }],
      get: { operationId: 'getQuiz', summary: 'Lire un quiz', tags: ['Quiz'] },
      delete: { operationId: 'deleteQuiz', summary: 'Supprimer un quiz', tags: ['Quiz'] },
    },
    '/api/whoami': { get: { operationId: 'whoami', summary: 'Qui suis-je', tags: ['Compte'] } },
    '/api/divers': { post: { summary: 'Sans rubrique' } },
  },
  components: {
    parameters: { QuizId: { name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } } },
    schemas: {
      Quiz: {
        type: 'object',
        required: ['id', 'title'],
        properties: {
          id: { type: 'string', format: 'uuid' },
          title: { type: 'string', minLength: 1, maxLength: 200 },
          description: { type: ['string', 'null'], maxLength: 2000 },
          questions: { type: 'array', items: { $ref: '#/components/schemas/Question' }, maxItems: 100 },
        },
      },
      Question: { type: 'object', properties: { prompt: { type: 'string' } } },
      Boucle: { $ref: '#/components/schemas/Boucle' },
    },
  },
}

describe('resolveRef', () => {
  it('suit un renvoi interne', () => {
    expect(resolveRef(doc, { $ref: '#/components/schemas/Question' })).toBe(doc.components?.schemas?.Question)
  })

  it("rend l'objet tel quel pour un renvoi cassé, externe ou en boucle", () => {
    const broken = { $ref: '#/components/schemas/Absent' }
    expect(resolveRef(doc, broken)).toBe(broken)
    const external = { $ref: 'https://ailleurs.example/schema.json' }
    expect(resolveRef(doc, external)).toBe(external)
    expect(resolveRef(doc, { $ref: '#/components/schemas/Boucle' })).toEqual({ $ref: '#/components/schemas/Boucle' })
  })
})

describe('listOperations et listTags', () => {
  it("range les opérations dans l'ordre des rubriques déclarées, puis du document", () => {
    const operations = listOperations(doc)
    expect(operations.map((op) => `${op.method} ${op.path}`)).toEqual([
      'GET /api/whoami',
      'GET /api/quizzes/{id}',
      'DELETE /api/quizzes/{id}',
      'POST /api/divers',
    ])
    expect(operations[3]).toMatchObject({ tag: 'Autres', id: 'post-api-divers' })
  })

  it('fusionne les paramètres déclarés au niveau du chemin, renvois résolus', () => {
    const [, getQuiz] = listOperations(doc)
    expect(getQuiz.parameters).toEqual([
      { name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } },
    ])
  })

  it("n'affiche que les rubriques qui ont des routes, et ajoute celles que seules des opérations citent", () => {
    expect(listTags(doc, listOperations(doc)).map((t) => t.name)).toEqual(['Compte', 'Quiz', 'Autres'])
  })
})

describe('typeLabel', () => {
  const label = (schema: Parameters<typeof typeLabel>[1]) => typeLabel(doc, schema)

  it('nomme les types simples et les formats', () => {
    expect(label({ type: 'string' })).toBe('texte')
    expect(label({ type: 'integer' })).toBe('entier')
    expect(label({ type: 'string', format: 'date-time' })).toBe('date et heure (ISO 8601)')
    expect(label({ type: 'string', format: 'binary' })).toBe('fichier')
    expect(label({ const: 'mcq' })).toBe('valeur fixe "mcq"')
  })

  it('nomme les listes et les valeurs qui peuvent être nulles', () => {
    expect(label({ type: 'array', items: { type: 'string' } })).toBe('liste de textes')
    expect(label({ type: 'array', items: { $ref: '#/components/schemas/Question' } })).toBe("liste d'objets")
    expect(label({ type: ['string', 'null'] })).toBe('texte ou null')
    expect(label({ type: ['string', 'null'], format: 'date-time' })).toBe('date et heure (ISO 8601) ou null')
    expect(label({ anyOf: [{ type: 'integer' }, { type: 'null' }] })).toBe('entier ou null')
    expect(label({ oneOf: [{ type: 'object' }, { type: 'object' }] })).toBe('une forme parmi 2')
  })
})

describe('constraints', () => {
  it('dit les bornes, les valeurs admises et la valeur par défaut', () => {
    expect(constraints(doc, { type: 'string', minLength: 1, maxLength: 200 })).toEqual(['de 1 à 200 caractères'])
    expect(constraints(doc, { type: 'string', maxLength: 500 })).toEqual(['500 caractères au plus'])
    expect(constraints(doc, { type: 'integer', minimum: 1, maximum: 50, default: 20 })).toEqual([
      'de 1 à 50',
      'par défaut : 20',
    ])
    expect(constraints(doc, { enum: ['admin', 'member'] })).toEqual(['valeurs admises : "admin", "member"'])
    expect(constraints(doc, { type: 'array', minItems: 2, maxItems: 6 })).toEqual(['de 2 à 6 éléments'])
    expect(constraints(doc, { type: 'integer', exclusiveMinimum: 0 })).toEqual(['supérieur à 0'])
    expect(constraints(doc, undefined)).toEqual([])
  })
})

describe('objectProperties et schemaVariants', () => {
  it('liste les propriétés avec leur caractère obligatoire, renvoi suivi', () => {
    const properties = objectProperties(doc, { $ref: '#/components/schemas/Quiz' })
    expect(properties.map((p) => [p.name, p.required])).toEqual([
      ['id', true],
      ['title', true],
      ['description', false],
      ['questions', false],
    ])
  })

  it('fusionne les parties de allOf', () => {
    const properties = objectProperties(doc, {
      allOf: [
        { $ref: '#/components/schemas/Question' },
        { type: 'object', required: ['id'], properties: { id: { type: 'string' } } },
      ],
    })
    expect(properties.map((p) => [p.name, p.required])).toEqual([
      ['prompt', false],
      ['id', true],
    ])
  })

  it('ne compte comme variantes que plusieurs formes réelles', () => {
    expect(schemaVariants(doc, { anyOf: [{ type: 'string' }, { type: 'null' }] })).toBeNull()
    expect(schemaVariants(doc, { oneOf: [{ title: 'A' }, { title: 'B' }, { type: 'null' }] })).toHaveLength(2)
    expect(schemaVariants(doc, { type: 'string' })).toBeNull()
  })
})

describe('petits utilitaires', () => {
  it('donne le nom du schéma partagé visé par un renvoi', () => {
    expect(refName({ $ref: '#/components/schemas/Quiz' })).toBe('Quiz')
    expect(refName({ type: 'string' })).toBeNull()
  })

  it('fabrique une ancre lisible pour une rubrique', () => {
    expect(tagAnchor('Espace de travail')).toBe('rubrique-espace-de-travail')
    expect(tagAnchor('Bibliothèque')).toBe('rubrique-bibliotheque')
  })

  it("nomme la variable d'environnement d'un paramètre de chemin", () => {
    expect(envName('quizId')).toBe('QUIZ_ID')
    expect(envName('id')).toBe('ID')
    expect(envName('tenantId')).toBe('TENANT_ID')
  })
})

describe('requestExamples', () => {
  it("rend l'exemple unique, ou les exemples nommés avec leur résumé", () => {
    expect(requestExamples(doc, {})).toBeNull()
    const single = requestExamples(doc, {
      requestBody: { content: { 'application/json': { example: { title: 'Culture générale' } } } },
    })
    expect(single?.examples).toEqual([{ name: null, label: 'Exemple', value: { title: 'Culture générale' } }])
    const named = requestExamples(doc, {
      requestBody: {
        content: {
          'application/json': {
            examples: {
              mcq: { summary: 'Choix multiples', value: { type: 'mcq' } },
              text: { value: { type: 'text' } },
            },
          },
        },
      },
    })
    expect(named?.examples).toEqual([
      { name: 'mcq', label: 'Choix multiples', value: { type: 'mcq' } },
      { name: 'text', label: 'text', value: { type: 'text' } },
    ])
  })

  it("prend le premier type de contenu quand le corps n'est pas du JSON", () => {
    const upload = requestExamples(doc, {
      requestBody: { content: { 'multipart/form-data': { schema: { type: 'object' } } } },
    })
    expect(upload).toMatchObject({ contentType: 'multipart/form-data', examples: [] })
  })
})

describe('curlCommand', () => {
  const server = 'https://quiz.example.org/'

  it('écrit un appel de lecture avec la clé en variable et les paramètres de chemin en variables', () => {
    expect(curlCommand(server, { method: 'GET', path: '/api/quizzes/{quizId}/questions' })).toBe(
      'curl "https://quiz.example.org/api/quizzes/$QUIZ_ID/questions" \\\n  -H "Authorization: Bearer $PENGOU_KEY"',
    )
  })

  it("joint le corps d'exemple en JSON, en retrait, sans apostrophe qui fermerait la chaîne", () => {
    const command = curlCommand(
      server,
      { method: 'POST', path: '/api/quizzes' },
      { contentType: 'application/json', value: { title: "L'océan" } },
    )
    expect(command).toBe(
      [
        'curl -X POST "https://quiz.example.org/api/quizzes"',
        '-H "Authorization: Bearer $PENGOU_KEY"',
        '-H "content-type: application/json"',
        `-d '{\n    "title": "L\\u0027océan"\n  }'`,
      ].join(' \\\n  '),
    )
  })

  it('écrit un envoi de fichier en formulaire, avec un champ par défaut sans exemple', () => {
    expect(
      curlCommand(
        server,
        { method: 'POST', path: '/api/media' },
        { contentType: 'multipart/form-data', value: undefined },
      ),
    ).toBe(
      'curl -X POST "https://quiz.example.org/api/media" \\\n  -H "Authorization: Bearer $PENGOU_KEY" \\\n  -F "file=@image.png"',
    )
    expect(
      curlCommand(
        server,
        { method: 'POST', path: '/api/media' },
        { contentType: 'multipart/form-data', value: { file: '@manchot.png' } },
      ),
    ).toContain('-F "file=@manchot.png"')
  })
})

describe('exemples et texte des réponses', () => {
  it("rend les exemples nommés avec leur résumé, ou l'exemple unique sans libellé", () => {
    expect(mediaExamples(doc, undefined)).toEqual([])
    expect(mediaExamples(doc, { example: { ok: true } })).toEqual([{ name: null, label: null, value: { ok: true } }])
    expect(
      mediaExamples(doc, {
        example: { ignored: true },
        examples: { key: { summary: 'Limite de la clé', value: { code: 'RATE_LIMITED' } }, ip: { value: 'texte' } },
      }),
    ).toEqual([
      { name: 'key', label: 'Limite de la clé', value: { code: 'RATE_LIMITED' } },
      { name: 'ip', label: 'ip', value: 'texte' },
    ])
  })

  it('choisit le contenu JSON, sinon le premier type déclaré', () => {
    expect(responseMedia({ description: 'vide' })).toBeNull()
    expect(responseMedia({ content: { 'text/csv': { example: 'a;b' }, 'application/json': { example: 1 } } })).toEqual({
      contentType: 'application/json',
      media: { example: 1 },
    })
    expect(responseMedia({ content: { 'text/csv': { example: 'a;b' } } })?.contentType).toBe('text/csv')
  })

  it('découpe un texte en paragraphes', () => {
    expect(paragraphs(undefined)).toEqual([])
    expect(paragraphs('Un.\n\nDeux,\nsuite.\n \n  Trois.  ')).toEqual(['Un.', 'Deux,\nsuite.', 'Trois.'])
  })
})

describe('sharedErrors', () => {
  const shared: OpenApiDocument = {
    paths: {
      '/api/a': {
        get: {
          responses: {
            '200': { description: 'Réponse propre à la route.' },
            '403': { $ref: '#/components/responses/Refus' },
            '401': { $ref: '#/components/responses/Cle' },
            '404': { $ref: '#/components/responses/Absente' },
          },
        },
      },
      '/api/b': {
        post: {
          responses: {
            '401': { $ref: '#/components/responses/Cle' },
            '403': { $ref: '#/components/responses/RefusCreation' },
          },
        },
      },
    },
    components: {
      responses: {
        Cle: {
          description: 'Clé invalide.',
          headers: { 'WWW-Authenticate': { description: 'Toujours `Bearer`.' } },
          content: { 'application/json': { example: { code: 'INVALID_API_KEY' } } },
        },
        Refus: {
          description: 'Permission manquante.',
          content: { 'application/json': { examples: { scope: { summary: 'Permission', value: { code: 'SCOPE' } } } } },
        },
        RefusCreation: {
          description: 'Permission manquante.\n\nPlafond atteint.',
          content: {
            'application/json': {
              examples: {
                scope: { summary: 'Permission', value: { code: 'SCOPE' } },
                cap: { summary: 'Plafond', value: { code: 'CAP' } },
              },
            },
          },
        },
        Inutilisee: { description: "Aucune route n'y renvoie." },
      },
    },
  }

  it("réunit les variantes par statut, dans l'ordre des statuts, sans doublon de cause ni d'exemple", () => {
    expect(sharedErrors(shared)).toEqual([
      {
        status: '401',
        paragraphs: ['Clé invalide.'],
        headers: [{ name: 'WWW-Authenticate', description: 'Toujours `Bearer`.' }],
        examples: [{ name: null, label: null, value: { code: 'INVALID_API_KEY' } }],
      },
      {
        status: '403',
        paragraphs: ['Permission manquante.', 'Plafond atteint.'],
        headers: [],
        examples: [
          { name: 'scope', label: 'Permission', value: { code: 'SCOPE' } },
          { name: 'cap', label: 'Plafond', value: { code: 'CAP' } },
        ],
      },
      // Un renvoi vers une réponse absente du document ne casse rien : le statut reste, sans contenu.
      { status: '404', paragraphs: [], headers: [], examples: [] },
    ])
  })

  it("ignore les réponses décrites sur place et les réponses partagées qu'aucune route ne cite", () => {
    const statuses = sharedErrors(shared).map((error) => error.status)
    expect(statuses).not.toContain('200')
    expect(JSON.stringify(sharedErrors(shared))).not.toContain("Aucune route n'y renvoie.")
    expect(sharedErrors({})).toEqual([])
  })
})
