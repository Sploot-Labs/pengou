// @vitest-environment jsdom
import type { Lang } from '@splootlabs/shared/i18n'
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { constraints, listOperations, typeLabel, type OpenApiDocument } from '../api/openapi'
import { setLang } from '../i18n/lang'

vi.mock('../api/features', () => ({
  useAuthFeatures: () => ({ apiKeysEnabled: true, loading: false, failed: false }),
}))

import { ApiDocs } from './ApiDocs'

/** Textes que le serveur traduit lui-même : la page les affiche tels qu'elle les reçoit. */
const SERVER_TEXTS: Record<Lang, Record<'tag' | 'about' | 'summary' | 'scope' | 'parameter' | 'created', string>> = {
  fr: {
    tag: 'Bibliothèque',
    about: 'Les quiz prêts à copier.',
    summary: 'Copier un quiz de la bibliothèque',
    scope: 'Créer, modifier et supprimer des quiz',
    parameter: 'Identifiant du quiz.',
    created: 'Le quiz est copié.',
  },
  en: {
    tag: 'Library',
    about: 'Ready-made quizzes to copy.',
    summary: 'Copy a library quiz',
    scope: 'Create, edit and delete quizzes',
    parameter: 'Quiz identifier.',
    created: 'The quiz is copied.',
  },
  es: {
    tag: 'Biblioteca',
    about: 'Los quiz listos para copiar.',
    summary: 'Copiar un quiz de la biblioteca',
    scope: 'Crear, editar y eliminar quiz',
    parameter: 'Identificador del quiz.',
    created: 'El quiz se ha copiado.',
  },
}

/** Document sans schéma de sécurité : la section « Authentification » affiche le texte de repli du web. */
function documentIn(lang: Lang): OpenApiDocument {
  const text = SERVER_TEXTS[lang]
  return {
    openapi: '3.1.0',
    servers: [{ url: 'https://quiz.example.org' }],
    tags: [{ name: text.tag, description: text.about }],
    'x-pengou-scope-labels': { 'quizzes:write': text.scope },
    paths: {
      '/api/library/quizzes/{quizId}/copy': {
        post: {
          operationId: 'copyLibraryQuiz',
          summary: text.summary,
          tags: [text.tag],
          'x-pengou-scopes': ['quizzes:write'],
          parameters: [
            {
              name: 'quizId',
              in: 'path',
              required: true,
              description: text.parameter,
              schema: { type: 'string', format: 'uuid' },
            },
          ],
          requestBody: {
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  required: ['title'],
                  properties: { title: { type: 'string', maxLength: 200 } },
                },
                example: { title: 'Quiz' },
              },
            },
          },
          responses: {
            '201': { description: text.created },
            '401': { $ref: '#/components/responses/CleInvalide' },
          },
        },
      },
    },
    components: {
      responses: {
        CleInvalide: {
          headers: { 'WWW-Authenticate': { description: '`Bearer`' } },
          content: { 'application/json': { example: { code: 'INVALID_API_KEY' } } },
        },
      },
    },
  }
}

/** Sert le document dans la langue demandée par `?lang=` ; `pending` retient la réponse d'une langue. */
function serveDocuments(pending: Partial<Record<Lang, Promise<void>>> = {}) {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      const lang = new URL(url, 'http://localhost').searchParams.get('lang') as Lang
      await pending[lang]
      return { status: 200, ok: true, json: async () => documentIn(lang) }
    }),
  )
}

function renderScreen() {
  return render(
    <MemoryRouter>
      <ApiDocs />
    </MemoryRouter>,
  )
}

async function operation(summary: string): Promise<HTMLDetailsElement> {
  const label = await screen.findByText(summary, { selector: '.docs-operation__summary' })
  return label.closest('details') as HTMLDetailsElement
}

// Sans `globals`, React Testing Library ne démonte pas seul : un écran resté monté en en/es se
// réaffiche hors act quand la langue est remise à zéro.
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('ApiDocs traduite', () => {
  it('affiche la page en anglais et demande le document en anglais', async () => {
    serveDocuments()
    act(() => setLang('en'))
    renderScreen()
    expect(screen.getByRole('heading', { level: 1, name: 'API documentation' })).toBeInTheDocument()
    expect(screen.getByText('Loading the documentation…')).toHaveAttribute('role', 'status')
    expect(await screen.findByRole('heading', { level: 2, name: 'Getting started' })).toBeInTheDocument()
    expect(fetch).toHaveBeenCalledWith('/api/openapi.json?lang=en', expect.anything())
    expect(screen.getByRole('link', { name: 'Manage my API keys' })).toHaveAttribute('href', '/access')
    expect(screen.getByRole('link', { name: 'API and AI access' })).toHaveAttribute('href', '/access')
    expect(screen.getByRole('link', { name: 'Download the OpenAPI description' })).toHaveAttribute(
      'href',
      '/api/openapi.json?lang=en',
    )
    const nav = within(screen.getByRole('navigation', { name: 'Documentation contents' }))
    expect(nav.getByRole('link', { name: 'Shared errors' })).toHaveAttribute('href', '#erreurs')
    // Les textes du document sont ceux du serveur, la rubrique et ses routes comprises.
    expect(nav.getByRole('link', { name: 'Library' })).toBeInTheDocument()
    expect(screen.getByText('Ready-made quizzes to copy.')).toBeInTheDocument()
    expect(screen.getByText('Every request carries the key in the', { exact: false })).toContainHTML(
      '<code class="code-inline">Authorization</code>',
    )

    const view = within(await operation('Copy a library quiz'))
    expect(view.getByText('Permissions', { selector: 'h3' })).toHaveTextContent('Permissions: Copy a library quiz')
    expect(view.getByText('quizzes:write').parentElement).toHaveTextContent(
      'quizzes:write: Create, edit and delete quizzes',
    )
    expect(view.getByText('identifier (UUID), in the path')).toBeInTheDocument()
    expect(view.getAllByText('required')).toHaveLength(2)
    expect(view.getByText('at most 200 characters')).toBeInTheDocument()
    expect(view.getByLabelText('curl command: Copy a library quiz')).toHaveTextContent('curl -X POST')
    expect(view.getByRole('button', { name: 'Copy the command' })).toBeInTheDocument()
    expect(view.getByLabelText('Example 401 response')).toHaveTextContent('"code": "INVALID_API_KEY"')
    // Les réponses du serveur, pas les « Answers » d'une question du côté joueur.
    expect(view.getByText('Responses', { selector: 'h3' })).toBeInTheDocument()

    const errors = within(screen.getByRole('region', { name: 'Shared errors' }))
    expect(errors.getByLabelText('Example 401 error')).toHaveTextContent('"code": "INVALID_API_KEY"')
    expect(errors.getByText('WWW-Authenticate').parentElement).toHaveTextContent('Header WWW-Authenticate: Bearer')
  })

  it('affiche la page en espagnol et demande le document en espagnol', async () => {
    serveDocuments()
    act(() => setLang('es'))
    renderScreen()
    expect(screen.getByRole('heading', { level: 1, name: 'Documentación de la API' })).toBeInTheDocument()
    expect(screen.getByText('Cargando la documentación…')).toHaveAttribute('role', 'status')
    expect(await screen.findByRole('heading', { level: 2, name: 'Primeros pasos' })).toBeInTheDocument()
    expect(fetch).toHaveBeenCalledWith('/api/openapi.json?lang=es', expect.anything())
    expect(screen.getByRole('link', { name: 'Gestionar mis claves de API' })).toHaveAttribute('href', '/access')
    expect(screen.getByRole('link', { name: 'Acceso por API e IA' })).toHaveAttribute('href', '/access')
    expect(screen.getByRole('link', { name: 'Descargar la descripción OpenAPI' })).toHaveAttribute(
      'href',
      '/api/openapi.json?lang=es',
    )
    const nav = within(screen.getByRole('navigation', { name: 'Índice de la documentación' }))
    expect(nav.getByRole('link', { name: 'Errores compartidos' })).toHaveAttribute('href', '#erreurs')
    expect(nav.getByRole('link', { name: 'Biblioteca' })).toBeInTheDocument()

    const view = within(await operation('Copiar un quiz de la biblioteca'))
    expect(view.getByText('Permisos', { selector: 'h3' })).toHaveTextContent(
      'Permisos: Copiar un quiz de la biblioteca',
    )
    expect(view.getByText('identificador (UUID), en la ruta')).toBeInTheDocument()
    expect(view.getAllByText('obligatorio')).toHaveLength(2)
    expect(view.getByText('como máximo 200 caracteres')).toBeInTheDocument()
    expect(view.getByLabelText('Comando curl: Copiar un quiz de la biblioteca')).toHaveTextContent('curl -X POST')
    expect(view.getByRole('button', { name: 'Copiar el comando' })).toBeInTheDocument()
    expect(view.getByLabelText('Ejemplo de respuesta 401')).toHaveTextContent('"code": "INVALID_API_KEY"')
    expect(view.getByText('Respuestas', { selector: 'h3' })).toBeInTheDocument()
  })

  it('redemande le document dans la nouvelle langue au changement du sélecteur, sans démonter la page', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
    let release = () => {}
    serveDocuments({
      en: new Promise<void>((resolve) => {
        release = resolve
      }),
    })
    renderScreen()
    const details = await operation('Copier un quiz de la bibliothèque')
    expect(fetch).toHaveBeenLastCalledWith('/api/openapi.json?lang=fr', expect.anything())
    details.open = true
    fireEvent.click(within(details).getByRole('button', { name: 'Copier la commande' }))
    expect(await within(details).findByText('Commande copiée')).toBeInTheDocument()
    const main = screen.getByRole('main')

    fireEvent.change(screen.getByLabelText("Langue de l'interface"), { target: { value: 'en' } })

    // Les textes du web changent aussitôt ; le document déjà affiché reste lisible en attendant le suivant.
    expect(fetch).toHaveBeenLastCalledWith('/api/openapi.json?lang=en', expect.anything())
    expect(screen.getByRole('heading', { level: 1, name: 'API documentation' })).toBeInTheDocument()
    expect(within(details).getByText('Command copied')).toHaveAttribute('role', 'status')
    expect(screen.getByText('Les quiz prêts à copier.')).toBeInTheDocument()
    expect(screen.queryByText('Loading the documentation…')).not.toBeInTheDocument()

    release()
    expect(await screen.findByText('Ready-made quizzes to copy.')).toBeInTheDocument()
    expect(screen.queryByText('Les quiz prêts à copier.')).not.toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Download the OpenAPI description' })).toHaveAttribute(
      'href',
      '/api/openapi.json?lang=en',
    )
    // Ni la page ni la route ne sont remontées : la route ouverte le reste, avec son texte traduit.
    expect(screen.getByRole('main')).toBe(main)
    expect(await operation('Copy a library quiz')).toBe(details)
    expect(details).toHaveAttribute('open')
  })
})

describe('libellés écrits à la lecture du document', () => {
  const doc: OpenApiDocument = {}
  const nullableObjects = { anyOf: [{ type: 'object' }, { type: 'object' }, { type: 'null' }] }

  it('nomme les types, les listes, les contraintes et la rubrique de repli en anglais', () => {
    act(() => setLang('en'))
    expect(typeLabel(doc, { type: 'array', items: { type: 'string' } })).toBe('list of texts')
    expect(typeLabel(doc, { type: 'array', items: { type: ['integer', 'null'] } })).toBe('list (integer or null)')
    expect(typeLabel(doc, nullableObjects)).toBe('one of 2 shapes or null')
    expect(typeLabel(doc, { const: 'mcq' })).toBe('fixed value "mcq"')
    expect(typeLabel(doc, { type: 'null' })).toBe('null')
    expect(constraints(doc, { type: 'string', minLength: 1, maxLength: 200 })).toEqual(['from 1 to 200 characters'])
    expect(constraints(doc, { type: 'array', minItems: 2, default: [] })).toEqual(['at least 2 items', 'default: []'])
    expect(constraints(doc, { enum: ['admin', 'member'] })).toEqual(['allowed values: "admin", "member"'])
    expect(listOperations({ paths: { '/api/divers': { get: {} } } })[0].tag).toBe('Other')
  })

  it('les nomme en espagnol', () => {
    act(() => setLang('es'))
    expect(typeLabel(doc, { type: 'array', items: { type: 'string' } })).toBe('lista de textos')
    expect(typeLabel(doc, { type: 'array', items: { type: ['integer', 'null'] } })).toBe('lista (entero o null)')
    expect(typeLabel(doc, nullableObjects)).toBe('una de 2 formas o null')
    expect(constraints(doc, { type: 'integer', minimum: 0, default: 6 })).toEqual(['como mínimo 0', 'por defecto: 6'])
    expect(listOperations({ paths: { '/api/divers': { get: {} } } })[0].tag).toBe('Otros')
  })

  it('accorde le nom au nombre dans les trois langues, la borne écrite telle que le document la donne', () => {
    const bounds = () => [
      ...constraints(doc, { type: 'string', maxLength: 1 }),
      ...constraints(doc, { type: 'string', maxLength: 2000 }),
      ...constraints(doc, { type: 'array', minItems: 1 }),
    ]
    expect(bounds()).toEqual(['1 caractère au plus', '2000 caractères au plus', '1 élément au moins'])
    act(() => setLang('en'))
    expect(bounds()).toEqual(['at most 1 character', 'at most 2000 characters', 'at least 1 item'])
    act(() => setLang('es'))
    expect(bounds()).toEqual(['como máximo 1 carácter', 'como máximo 2000 caracteres', 'como mínimo 1 elemento'])
  })
})
