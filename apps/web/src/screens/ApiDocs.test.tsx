// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { OpenApiDocument } from '../api/openapi'

const FEATURES = { apiKeysEnabled: true, loading: false, failed: false }
let features = { ...FEATURES }
vi.mock('../api/features', () => ({ useAuthFeatures: () => features }))

import { ApiDocs } from './ApiDocs'

const DOC: OpenApiDocument = {
  openapi: '3.1.0',
  info: {
    title: 'API de Pengou',
    version: '1.0.0',
    description: 'Pilotez vos quiz avec une clé API.\n\nLes corps sont en JSON.',
  },
  servers: [{ url: 'https://quiz.example.org' }],
  tags: [
    { name: 'Compte', description: 'Ce que la clé peut faire.' },
    { name: 'Quiz', description: 'Créer et modifier vos quiz.' },
  ],
  'x-pengou-scope-labels': { 'quizzes:write': 'Créer, modifier et supprimer des quiz' },
  paths: {
    '/api/whoami': {
      get: {
        operationId: 'whoami',
        summary: 'Qui suis-je',
        description: 'Rend le compte et les permissions de la clé.',
        tags: ['Compte'],
        'x-pengou-scopes': [],
        responses: {
          '200': {
            description: 'La clé est valide.',
            content: {
              'application/json': {
                schema: { type: 'object', properties: { via: { type: 'string' } } },
                example: { via: 'api-key' },
              },
            },
          },
          '401': { $ref: '#/components/responses/CleInvalide' },
          '403': { $ref: '#/components/responses/AccesRefuse' },
        },
      },
    },
    '/api/quizzes/{quizId}/questions': {
      post: {
        operationId: 'addQuestion',
        summary: 'Ajouter une question',
        description: 'Ajoute une question à la fin du quiz. Le champ `payload` dépend du type.',
        tags: ['Quiz'],
        'x-pengou-scopes': ['quizzes:write'],
        parameters: [
          {
            name: 'quizId',
            in: 'path',
            required: true,
            description: 'Identifiant du quiz.',
            schema: { type: 'string', format: 'uuid' },
          },
        ],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                oneOf: [
                  {
                    title: 'Choix multiples',
                    type: 'object',
                    required: ['type', 'prompt'],
                    properties: {
                      type: { const: 'mcq' },
                      prompt: { type: 'string', maxLength: 500, description: 'Énoncé de la question.' },
                      readingTime: { type: 'integer', minimum: 0, default: 6 },
                    },
                  },
                  { title: 'Vrai ou faux', type: 'object', properties: { type: { const: 'truefalse' } } },
                ],
              },
              examples: {
                mcq: { summary: 'Choix multiples', value: { type: 'mcq', prompt: 'Capitale de la France ?' } },
                truefalse: { summary: 'Vrai ou faux', value: { type: 'truefalse', prompt: 'Les manchots volent.' } },
              },
            },
          },
        },
        responses: {
          '201': {
            description: 'La question est créée.',
            content: { 'application/json': { schema: { $ref: '#/components/schemas/Question' } } },
          },
          '401': { $ref: '#/components/responses/CleInvalide' },
          '403': { $ref: '#/components/responses/AccesRefuseCreation' },
        },
      },
    },
  },
  components: {
    securitySchemes: { apiKey: { description: "La clé va dans l'en-tête `Authorization`." } },
    schemas: {
      Question: {
        type: 'object',
        required: ['id'],
        properties: { id: { type: 'string', format: 'uuid', description: 'Identifiant.' } },
      },
    },
    responses: {
      CleInvalide: {
        description: 'La clé est inconnue, expirée ou révoquée.',
        headers: { 'WWW-Authenticate': { description: 'Toujours `Bearer`.' } },
        content: { 'application/json': { example: { error: 'Clé API invalide.', code: 'INVALID_API_KEY' } } },
      },
      // Deux variantes du même statut : une cause commune, une cause propre à la création.
      AccesRefuse: {
        description: "`INSUFFICIENT_SCOPE` : la clé n'a pas les permissions de la route.",
        content: {
          'application/json': {
            examples: {
              scope: { summary: 'Permission manquante', value: { error: 'Refusé.', code: 'INSUFFICIENT_SCOPE' } },
            },
          },
        },
      },
      AccesRefuseCreation: {
        description:
          "`INSUFFICIENT_SCOPE` : la clé n'a pas les permissions de la route.\n\n`workspace_quiz_limit` : l'espace a atteint son plafond de quiz.",
        content: {
          'application/json': {
            examples: {
              scope: { summary: 'Permission manquante', value: { error: 'Refusé.', code: 'INSUFFICIENT_SCOPE' } },
              cap: { summary: "Plafond de l'espace", value: { error: 'Plafond.', code: 'workspace_quiz_limit' } },
            },
          },
        },
      },
    },
  },
}

function respondWith(status: number, body?: unknown) {
  vi.stubGlobal(
    'fetch',
    vi.fn().mockResolvedValue({ status, ok: status >= 200 && status < 300, json: async () => body }),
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

describe('ApiDocs', () => {
  beforeEach(() => {
    window.location.hash = ''
    features = { ...FEATURES }
    respondWith(200, DOC)
  })
  afterEach(() => {
    cleanup()
    vi.unstubAllGlobals()
  })

  it("charge la description servie par l'instance et en affiche les rubriques et les routes", async () => {
    renderScreen()
    expect(screen.getByText('Chargement de la documentation…')).toHaveAttribute('role', 'status')
    expect(await screen.findByRole('heading', { level: 2, name: 'Quiz' })).toBeInTheDocument()
    expect(fetch).toHaveBeenCalledWith('/api/openapi.json?lang=fr', expect.anything())
    expect(screen.getByRole('heading', { level: 1, name: "Documentation de l'API" })).toBeInTheDocument()
    expect(screen.getByText('Pilotez vos quiz avec une clé API.')).toBeInTheDocument()
    expect(screen.getByText('Créer et modifier vos quiz.')).toBeInTheDocument()
    // La zone d'annonce reste en place, vidée : c'est son changement de contenu qui est relu.
    expect(screen.queryByText('Chargement de la documentation…')).not.toBeInTheDocument()
    const nav = within(screen.getByRole('navigation', { name: 'Sommaire de la documentation' }))
    expect(nav.getByRole('link', { name: 'Quiz' })).toHaveAttribute('href', '#rubrique-quiz')
    expect(nav.getByRole('link', { name: 'Ajouter une question' })).toHaveAttribute('href', '#addQuestion')
    expect(nav.getByRole('link', { name: 'Erreurs partagées' })).toHaveAttribute('href', '#erreurs')
    expect(screen.getByRole('link', { name: 'Gérer mes clés API' })).toHaveAttribute('href', '/access')
    expect(screen.getByRole('link', { name: 'Télécharger la description OpenAPI' })).toHaveAttribute(
      'href',
      '/api/openapi.json?lang=fr',
    )
  })

  it("donne le premier appel avec l'adresse de l'instance annoncée par le document", async () => {
    renderScreen()
    await screen.findByRole('heading', { level: 2, name: 'Premiers pas' })
    expect(screen.getByLabelText('Commande curl : premier appel')).toHaveTextContent(
      'curl "https://quiz.example.org/api/whoami" \\ -H "Authorization: Bearer $PENGOU_KEY"',
    )
    expect(screen.getByText("La clé va dans l'en-tête", { exact: false })).toContainHTML(
      '<code class="code-inline">Authorization</code>',
    )
    // Les commandes supposent un terminal de type bash : la page dit quoi changer sous PowerShell.
    expect(screen.getByText('curl.exe')).toBeInTheDocument()
    expect(screen.getByText('$env:PENGOU_KEY')).toBeInTheDocument()
  })

  it('détaille une route : permissions en clair, paramètres, champs par variante, réponses', async () => {
    renderScreen()
    const details = await operation('Ajouter une question')
    expect(details).toHaveAttribute('id', 'addQuestion')
    const view = within(details)
    expect(view.getByText('POST')).toBeInTheDocument()
    expect(view.getByText('/api/quizzes/{quizId}/questions')).toBeInTheDocument()
    expect(view.getByText('quizzes:write').parentElement).toHaveTextContent(
      'quizzes:write : Créer, modifier et supprimer des quiz',
    )
    expect(view.getByText('Identifiant du quiz.')).toBeInTheDocument()
    expect(view.getByText("identifiant (UUID), dans l'adresse")).toBeInTheDocument()
    // Le contenu dépend du type : une variante par forme, repliée sous son titre.
    const mcq = view.getByText('Choix multiples', { selector: '.docs-variant__title' }).closest('details')
    expect(mcq).not.toHaveAttribute('open')
    expect(view.getByText('Vrai ou faux', { selector: '.docs-variant__title' })).toBeInTheDocument()
    const field = (name: string) =>
      within(mcq as HTMLElement)
        .getByText(name, { selector: '.docs-fields__name' })
        .closest('li') as HTMLElement
    // « obligatoire » marque les champs exigés, et eux seuls.
    expect(within(field('prompt')).getByText('obligatoire')).toBeInTheDocument()
    expect(within(field('prompt')).getByText('Énoncé de la question.')).toBeInTheDocument()
    expect(within(field('prompt')).getByText('500 caractères au plus')).toBeInTheDocument()
    expect(within(field('readingTime')).queryByText('obligatoire')).not.toBeInTheDocument()
    expect(within(field('readingTime')).getByText('0 au moins ; par défaut : 6')).toBeInTheDocument()
    expect(view.getByText('La question est créée.')).toBeInTheDocument()
    // La description admet du code entre accents graves.
    expect(view.getByText('payload', { selector: 'code' })).toBeInTheDocument()
    // Les titres d'une route sont de niveau 3 et nomment la route, pour qui navigue par titres.
    expect(view.getByText('Permissions', { selector: 'h3' })).toHaveTextContent('Permissions : Ajouter une question')
  })

  it("écrit la commande curl avec l'exemple choisi, et la copie", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
    renderScreen()
    const view = within(await operation('Ajouter une question'))
    const command = view.getByLabelText('Commande curl : Ajouter une question')
    expect(command).toHaveTextContent('curl -X POST "https://quiz.example.org/api/quizzes/$QUIZ_ID/questions"')
    expect(command).toHaveTextContent('"type": "mcq"')
    fireEvent.change(view.getByLabelText('Exemple'), { target: { value: '1' } })
    expect(command).toHaveTextContent('"type": "truefalse"')
    expect(command).not.toHaveTextContent('"type": "mcq"')
    fireEvent.click(view.getByRole('button', { name: 'Copier la commande' }))
    await waitFor(() =>
      expect(writeText).toHaveBeenCalledWith(expect.stringContaining('"prompt": "Les manchots volent."')),
    )
    expect(await view.findByText('Commande copiée')).toHaveAttribute('role', 'status')
  })

  it("montre pour chaque réponse d'une route ses causes et tous ses exemples", async () => {
    renderScreen()
    const whoami = within(await operation('Qui suis-je'))
    expect(whoami.getByText('Toute clé valide, sans permission particulière.')).toBeInTheDocument()
    // La réponse 401 est un renvoi vers une erreur partagée : sa description est résolue.
    expect(whoami.getByText('La clé est inconnue, expirée ou révoquée.')).toBeInTheDocument()
    expect(whoami.getByText('WWW-Authenticate')).toBeInTheDocument()
    expect(whoami.getByLabelText('Exemple de réponse 401')).toHaveTextContent('"code": "INVALID_API_KEY"')

    // Une réponse à plusieurs exemples nommés les montre tous, chacun sous son libellé.
    const create = within(await operation('Ajouter une question'))
    expect(create.getByText("l'espace a atteint son plafond de quiz.", { exact: false })).toBeInTheDocument()
    expect(create.getByLabelText('Exemple de réponse 403 : Permission manquante')).toHaveTextContent(
      '"code": "INSUFFICIENT_SCOPE"',
    )
    expect(create.getByLabelText("Exemple de réponse 403 : Plafond de l'espace")).toHaveTextContent(
      '"code": "workspace_quiz_limit"',
    )
  })

  it('réunit les erreurs partagées par statut, sans doublon et sans nom interne', async () => {
    renderScreen()
    const errors = within(await screen.findByRole('region', { name: 'Erreurs partagées' }))
    // La section ne prétend pas que chaque erreur peut venir de toute route.
    expect(errors.getByText(/chaque route ne liste que celles qui la concernent/)).toBeInTheDocument()
    expect(errors.queryByText(/n'importe quelle route/)).not.toBeInTheDocument()
    const entry = (status: string) =>
      errors.getByText(status, { selector: '.docs-status' }).closest('li') as HTMLElement
    expect(within(entry('401')).getByLabelText("Exemple d'erreur 401")).toHaveTextContent('"code": "INVALID_API_KEY"')
    // Deux variantes de 403 : la cause commune n'apparaît qu'une fois, la cause propre s'y ajoute.
    const forbidden = within(entry('403'))
    expect(forbidden.getAllByText(/la clé n'a pas les permissions de la route/)).toHaveLength(1)
    expect(forbidden.getByText("l'espace a atteint son plafond de quiz.", { exact: false })).toBeInTheDocument()
    expect(forbidden.getAllByText('Permission manquante')).toHaveLength(1)
    expect(forbidden.getByLabelText("Exemple d'erreur 403 : Plafond de l'espace")).toHaveTextContent(
      '"code": "workspace_quiz_limit"',
    )
    // Les noms des composants du document ne sont pas montrés au lecteur.
    expect(errors.queryByText('CleInvalide')).not.toBeInTheDocument()
    expect(errors.queryByText('AccesRefuseCreation')).not.toBeInTheDocument()
  })

  it("ouvre la route visée par l'ancre de l'adresse, à l'arrivée puis au clic dans le sommaire", async () => {
    window.location.hash = '#addQuestion'
    renderScreen()
    const details = await operation('Ajouter une question')
    await waitFor(() => expect(details).toHaveAttribute('open'))
    const whoami = await operation('Qui suis-je')
    expect(whoami).not.toHaveAttribute('open')
    window.location.hash = '#whoami'
    window.dispatchEvent(new HashChangeEvent('hashchange'))
    await waitFor(() => expect(whoami).toHaveAttribute('open'))
  })

  it("reste lisible quand l'ancre de l'adresse est mal formée", async () => {
    window.location.hash = '#%'
    renderScreen()
    expect(await screen.findByRole('heading', { level: 2, name: 'Quiz' })).toBeInTheDocument()
    expect(await operation('Qui suis-je')).not.toHaveAttribute('open')
  })

  it("dit que l'accès par clé est désactivé quand l'instance le confirme", async () => {
    features = { ...FEATURES, apiKeysEnabled: false }
    respondWith(404)
    renderScreen()
    expect(await screen.findByText(/L'accès par clé API n'est pas activé sur cette instance\./)).toBeInTheDocument()
    expect(screen.queryByRole('navigation', { name: 'Sommaire de la documentation' })).not.toBeInTheDocument()
  })

  it("ne dit pas que l'accès est désactivé sur un simple 404 : le serveur peut être d'une autre version", async () => {
    respondWith(404)
    renderScreen()
    expect(await screen.findByRole('alert')).toHaveTextContent("La documentation n'a pas pu être chargée.")
    expect(screen.queryByText(/n'est pas activé sur cette instance/)).not.toBeInTheDocument()
  })

  it("attend de savoir ce que propose l'instance avant de conclure sur un 404", async () => {
    features = { ...FEATURES, apiKeysEnabled: false, loading: true }
    respondWith(404)
    renderScreen()
    await waitFor(() => expect(fetch).toHaveBeenCalled())
    expect(await screen.findByText('Chargement de la documentation…')).toBeInTheDocument()
    expect(screen.queryByText(/n'est pas activé sur cette instance/)).not.toBeInTheDocument()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('signale un échec de chargement et propose de réessayer', async () => {
    respondWith(500)
    renderScreen()
    expect(await screen.findByRole('alert')).toHaveTextContent("La documentation n'a pas pu être chargée.")
    expect(screen.getByRole('button', { name: 'Réessayer' })).toBeInTheDocument()
  })
})
