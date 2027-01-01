// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
/**
 * Task 6 — focused coverage for the "Temps de lecture (s)" field: it must
 * read `readingTime` off the selected question and autosave it through the
 * SAME debounced PATCH flow as `timeLimit` (see `HostEditor.tsx`'s
 * autosave effect). Everything else about `HostEditor` (question list,
 * mcq/text/slider forms, launch flow, …) is exercised elsewhere/manually —
 * this file exists solely because no `HostEditor` test predates Task 6.
 */

// `vi.mock` factories are hoisted above ALL top-level statements (including
// `const` declarations) — anything they reference must come from
// `vi.hoisted` (not a plain top-level `const`), or the reference throws
// "Cannot access '...' before initialization" at collection time.
const {
  mockUpdateQuestion,
  mockListQuestions,
  mockCreateQuestion,
  mockDeleteQuestion,
  mockReorderQuestions,
  baseQuestion,
  fixtures,
} = vi.hoisted(() => ({
  mockListQuestions: vi.fn(),
  mockCreateQuestion: vi.fn(),
  mockDeleteQuestion: vi.fn(),
  mockReorderQuestions: vi.fn(),
  fixtures: { quizSource: null as unknown, questionSource: null as unknown, archivedAt: null as string | null },
  mockUpdateQuestion: vi.fn(() => Promise.resolve({ id: 'quest1' })),
  baseQuestion: {
    id: 'quest1',
    quizId: 'quiz1',
    type: 'mcq' as const,
    prompt: 'Une question',
    media: null,
    mediaAlt: null,
    timeLimit: 20,
    readingTime: 5,
    orderIndex: 0,
    payload: {
      options: [
        { label: 'A', correct: true },
        { label: 'B', correct: false },
      ],
    },
    createdAt: '2026-07-20T15:30:00Z',
  },
}))

vi.mock('../api/quizzes', () => ({
  getQuiz: vi.fn(() =>
    Promise.resolve({
      id: 'quiz1',
      tenantId: 't1',
      ownerId: 'u1',
      title: 'Mon quiz',
      description: null,
      cover: null,
      source: fixtures.quizSource,
      createdAt: '2026-07-20T15:30:00Z',
      updatedAt: '2026-07-20T15:30:00Z',
      archivedAt: fixtures.archivedAt,
    }),
  ),
  listQuestions: mockListQuestions,
  createQuestion: mockCreateQuestion,
  deleteQuestion: mockDeleteQuestion,
  reorderQuestions: mockReorderQuestions,
  updateQuestion: mockUpdateQuestion,
  updateQuiz: vi.fn(),
  archiveQuiz: vi.fn(),
  restoreQuiz: vi.fn(),
}))

const mockSendVerificationEmail = vi.fn()
// Le menu de compte ne s'affiche qu'avec une session : `null` par défaut, posée par les tests du menu.
let menuSession: { user: { email: string }; refresh: () => Promise<void> } | null = null
vi.mock('../api/auth', () => ({
  signOut: vi.fn(() => Promise.resolve()),
  useSessionOptional: () => menuSession,
  useSession: () => ({ refresh: vi.fn(), user: { email: 'camille@example.com', emailVerified: false } }),
  sendVerificationEmail: (...args: unknown[]) => mockSendVerificationEmail(...args),
}))

const { mockUploadMedia } = vi.hoisted(() => ({ mockUploadMedia: vi.fn() }))
vi.mock('../api/media', () => ({ uploadMedia: mockUploadMedia }))
// Pas de canvas dans jsdom : le fichier est envoyé tel quel.
vi.mock('../media/downscale', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../media/downscale')>()),
  prepareImageForUpload: (file: File) => Promise.resolve({ blob: file, transformed: false }),
}))

vi.mock('../realtime/GameSocketProvider', () => ({
  useSharedGameSocket: () => ({ emitAck: vi.fn(), connected: true, socket: {}, on: vi.fn() }),
}))

import { HostEditor } from './HostEditor'

const defaultQuestions = () => Promise.resolve([{ ...baseQuestion, source: fixtures.questionSource }])
mockListQuestions.mockImplementation(defaultQuestions)

function renderEditor() {
  return render(
    <MemoryRouter initialEntries={['/quizzes/quiz1']}>
      <Routes>
        <Route path="/quizzes/:quizId" element={<HostEditor />} />
        <Route path="/" element={<p>Page d'accueil</p>} />
        <Route path="/account" element={<p>Page du compte</p>} />
      </Routes>
    </MemoryRouter>,
  )
}

describe('HostEditor — champ Temps de lecture', () => {
  beforeEach(() => vi.clearAllMocks())
  afterEach(cleanup)

  it("affiche le temps de lecture de la question sélectionnée, avec l'aide contextuelle", async () => {
    renderEditor()

    const input = (await screen.findByLabelText('Temps de lecture (s)')) as HTMLInputElement
    expect(input).toHaveValue(5)
    expect(input).toHaveAttribute('min', '0')
    expect(screen.getByText('0 = pas de temps de lecture')).toBeInTheDocument()
  })

  it('saisir une nouvelle valeur déclenche le patch autosave avec readingTime', async () => {
    renderEditor()

    const input = (await screen.findByLabelText('Temps de lecture (s)')) as HTMLInputElement
    fireEvent.change(input, { target: { value: '10' } })

    await waitFor(
      () => {
        expect(mockUpdateQuestion).toHaveBeenCalledWith('quiz1', 'quest1', expect.objectContaining({ readingTime: 10 }))
      },
      { timeout: 2000 },
    )
  })
})

describe('HostEditor : attribution des sources', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    fixtures.quizSource = null
    fixtures.questionSource = null
  })
  afterEach(cleanup)

  it("regroupe les sources dans l'encadré « Sources et licences », avec la licence liée", async () => {
    fixtures.quizSource = { name: 'Open Trivia', license: 'CC BY-SA 4.0' }
    fixtures.questionSource = { name: 'Open Trivia', license: 'CC BY-SA 4.0', url: 'https://example.org/q' }
    renderEditor()
    const panel = await screen.findByRole('region', { name: 'Sources et licences' })
    expect(panel).toHaveTextContent('Toutes les questions : Open Trivia.')
    expect(within(panel).getByRole('link', { name: 'Open Trivia' })).toHaveAttribute('href', 'https://example.org/q')
    expect(within(panel).getByRole('link', { name: 'CC BY-SA 4.0' })).toHaveAttribute(
      'href',
      'https://creativecommons.org/licenses/by-sa/4.0/deed.fr',
    )
    expect(panel).toHaveTextContent('Vos modifications de ces contenus restent sous cette licence.')
    expect(within(panel).getByRole('link', { name: 'Crédits et licences' })).toHaveAttribute('href', '/credits')
  })

  it("n'affiche aucun encadré de sources sans attribution", async () => {
    renderEditor()
    await screen.findByLabelText('Temps de lecture (s)')
    expect(screen.queryByRole('region', { name: 'Sources et licences' })).toBeNull()
  })
})

describe('HostEditor : archivage', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    fixtures.quizSource = null
    fixtures.questionSource = null
    fixtures.archivedAt = null
  })
  afterEach(cleanup)

  it("« Archiver ce quiz » demande confirmation, archive puis revient à l'accueil", async () => {
    const { archiveQuiz } = await import('../api/quizzes')
    vi.mocked(archiveQuiz).mockResolvedValueOnce({} as never)
    renderEditor()

    const trigger = await screen.findByRole('button', { name: 'Archiver ce quiz' })
    trigger.focus()
    fireEvent.click(trigger)
    const dialog = screen.getByRole('dialog', { name: 'Archiver ce quiz ?' })
    // L'éditeur passe en arrière-plan inerte pour les technologies d'assistance.
    expect(document.getElementById('contenu-principal')).toHaveAttribute('aria-hidden', 'true')

    fireEvent.keyDown(dialog, { key: 'Escape' })
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(trigger).toHaveFocus()
    expect(archiveQuiz).not.toHaveBeenCalled()

    fireEvent.click(trigger)
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Archiver' }))
    await screen.findByText("Page d'accueil")
    expect(archiveQuiz).toHaveBeenCalledWith('quiz1')
  })

  it('un quiz archivé affiche le bandeau « Restaurer », bloque le lancement, et redevient lançable une fois restauré', async () => {
    fixtures.archivedAt = '2026-08-01T10:00:00Z'
    const { restoreQuiz } = await import('../api/quizzes')
    vi.mocked(restoreQuiz).mockResolvedValueOnce({
      id: 'quiz1',
      tenantId: 't1',
      ownerId: 'u1',
      title: 'Mon quiz',
      description: null,
      cover: null,
      source: null,
      createdAt: '2026-07-20T15:30:00Z',
      updatedAt: '2026-07-20T15:30:00Z',
      archivedAt: null,
    })
    renderEditor()

    expect(await screen.findByText(/Ce quiz est archivé\./)).toBeInTheDocument()
    const launch = screen.getByRole('button', { name: 'Lancer la partie' })
    expect(launch).toHaveClass('ab-button--play')
    expect(launch).toHaveAttribute('aria-disabled', 'true')
    expect(launch).toHaveAccessibleDescription(/Ce quiz est archivé/)
    // Contenu toujours modifiable, mais pas de second « Archiver ».
    expect(screen.getByLabelText('Titre du quiz')).not.toBeDisabled()
    expect(screen.queryByRole('button', { name: 'Archiver ce quiz' })).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: 'Restaurer' }))
    await waitFor(() => expect(screen.queryByText(/Ce quiz est archivé\./)).toBeNull())
    expect(restoreQuiz).toHaveBeenCalledWith('quiz1')
    expect(screen.getByRole('button', { name: 'Lancer la partie' })).toHaveAttribute('aria-disabled', 'false')
    expect(screen.getByRole('button', { name: 'Archiver ce quiz' })).toBeInTheDocument()
  })
})

describe('HostEditor : nuage de mots', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    fixtures.quizSource = null
    fixtures.questionSource = null
    fixtures.archivedAt = null
  })
  afterEach(cleanup)

  it('choisir « Nuage de mots » crée une question wordcloud et affiche le texte explicatif', async () => {
    const { createQuestion, deleteQuestion } = await import('../api/quizzes')
    vi.mocked(createQuestion).mockResolvedValueOnce({
      ...baseQuestion,
      id: 'quest2',
      type: 'wordcloud',
      payload: {},
      source: null,
    } as never)
    vi.mocked(deleteQuestion).mockResolvedValueOnce(undefined as never)
    renderEditor()

    const select = (await screen.findByLabelText('Type de question')) as HTMLSelectElement
    expect(within(select).getByRole('option', { name: 'Nuage de mots' })).toHaveValue('wordcloud')
    // La question de départ (QCM) a des réponses : la confirmation s'ouvre d'abord.
    fireEvent.change(select, { target: { value: 'wordcloud' } })
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Changer de type' }))

    await waitFor(() =>
      expect(createQuestion).toHaveBeenCalledWith('quiz1', expect.objectContaining({ type: 'wordcloud', payload: {} })),
    )
    expect(
      await screen.findByText('Les participants proposent leurs idées en direct. Pas de bonne réponse ni de points.'),
    ).toBeInTheDocument()
    expect(screen.queryByText('Incomplète')).toBeNull()
  })
})

describe('HostEditor : questions de la salle', () => {
  const qnaQuestion = (payload: Record<string, unknown>) => ({
    ...baseQuestion,
    id: 'quest3',
    type: 'qna' as const,
    payload,
    source: null,
  })
  const defaults = { moderation: 'validated', anonymous: true, voteTimeLimit: 60 }

  beforeEach(() => {
    vi.clearAllMocks()
    fixtures.quizSource = null
    fixtures.questionSource = null
    fixtures.archivedAt = null
  })
  afterEach(cleanup)

  async function openQna(payload: Record<string, unknown> = defaults) {
    const { createQuestion, deleteQuestion } = await import('../api/quizzes')
    vi.mocked(createQuestion).mockResolvedValueOnce(qnaQuestion(payload) as never)
    vi.mocked(deleteQuestion).mockResolvedValueOnce(undefined as never)
    renderEditor()
    const select = (await screen.findByLabelText('Type de question')) as HTMLSelectElement
    fireEvent.change(select, { target: { value: 'qna' } })
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Changer de type' }))
    await screen.findByLabelText('Anonyme')
    return { createQuestion }
  }

  it('choisir « Questions de la salle » crée une étape avec les réglages par défaut', async () => {
    const { createQuestion } = await openQna()
    const select = screen.getByLabelText('Type de question') as HTMLSelectElement
    expect(within(select).getByRole('option', { name: 'Questions de la salle' })).toHaveValue('qna')
    expect(createQuestion).toHaveBeenCalledWith('quiz1', expect.objectContaining({ type: 'qna', payload: defaults }))
    expect(screen.getByLabelText('Durée de la saisie (secondes)')).toBeInTheDocument()
    expect(screen.getByLabelText('Durée du vote (secondes)')).toHaveValue(60)
    expect(screen.queryByText('Incomplète')).toBeNull()
  })

  it('la durée de saisie vaut 120 s par défaut au passage vers « Questions de la salle »', async () => {
    const { createQuestion } = await openQna()
    expect(createQuestion).toHaveBeenCalledWith('quiz1', expect.objectContaining({ type: 'qna', timeLimit: 120 }))
  })

  it('la durée de saisie accepte 600 s et refuse 601 s', async () => {
    await openQna()
    const field = screen.getByLabelText('Durée de la saisie (secondes)')
    expect(field).toHaveAttribute('max', '600')
    fireEvent.change(field, { target: { value: '600' } })
    expect(screen.queryByText('Durée entre 5 et 600 s.')).toBeNull()
    expect(screen.queryByText('Incomplète')).toBeNull()
    fireEvent.change(field, { target: { value: '601' } })
    expect((await screen.findAllByText('Durée entre 5 et 600 s.')).length).toBeGreaterThan(0)
    expect(screen.getAllByText('Incomplète').length).toBeGreaterThan(0)
  })

  it('un QCM reste borné à 120 s', async () => {
    renderEditor()
    const field = await screen.findByLabelText('Durée (secondes)')
    expect(field).toHaveAttribute('max', '120')
    fireEvent.change(field, { target: { value: '121' } })
    expect((await screen.findAllByText('Durée entre 5 et 120 s.')).length).toBeGreaterThan(0)
  })

  it("une étape de plus de 120 s convertie en QCM affiche l'erreur, sans bridage", async () => {
    const { createQuestion } = await openQna()
    const { deleteQuestion } = await import('../api/quizzes')
    fireEvent.change(screen.getByLabelText('Durée de la saisie (secondes)'), { target: { value: '300' } })
    vi.mocked(createQuestion).mockImplementationOnce(
      async (_quizId, input) =>
        ({
          ...baseQuestion,
          id: 'quest4',
          type: 'mcq',
          timeLimit: input.timeLimit,
          payload: input.payload,
          source: null,
        }) as never,
    )
    vi.mocked(deleteQuestion).mockResolvedValueOnce(undefined as never)
    fireEvent.change(screen.getByLabelText('Type de question'), { target: { value: 'mcq' } })
    await waitFor(() =>
      expect(createQuestion).toHaveBeenCalledWith('quiz1', expect.objectContaining({ type: 'mcq', timeLimit: 300 })),
    )
    expect(await screen.findByLabelText('Durée (secondes)')).toHaveValue(300)
    expect((await screen.findAllByText('Durée entre 5 et 120 s.')).length).toBeGreaterThan(0)
  })

  it('décocher « Anonyme » et choisir « Affichage direct » envoie le patch correspondant', async () => {
    await openQna()
    fireEvent.click(screen.getByLabelText('Anonyme'))
    expect(
      screen.getByText("Le pseudo de chaque participant s'affichera à côté de sa proposition."),
    ).toBeInTheDocument()
    fireEvent.click(screen.getByLabelText('Affichage direct'))
    await waitFor(
      () =>
        expect(mockUpdateQuestion).toHaveBeenCalledWith(
          'quiz1',
          'quest3',
          expect.objectContaining({ payload: { moderation: 'direct', anonymous: false, voteTimeLimit: 60 } }),
        ),
      { timeout: 2000 },
    )
  })

  it("un voteTimeLimit de 9 rend l'étape incomplète", async () => {
    await openQna({ ...defaults, voteTimeLimit: 9 })
    expect(await screen.findByText('Durée du vote entre 10 et 600 s.')).toBeInTheDocument()
    expect(screen.getAllByText('Incomplète').length).toBeGreaterThan(0)
  })
})

describe('HostEditor : sondage', () => {
  const pollQuestion = (options: string[], multiple = false) => ({
    ...baseQuestion,
    id: 'quest2',
    type: 'poll' as const,
    payload: { options: options.map((label) => ({ label })), multiple },
    source: null,
  })

  beforeEach(() => {
    vi.clearAllMocks()
    fixtures.quizSource = null
    fixtures.questionSource = null
    fixtures.archivedAt = null
  })
  afterEach(cleanup)

  async function openPoll(options: string[], multiple = false) {
    const { createQuestion, deleteQuestion } = await import('../api/quizzes')
    vi.mocked(createQuestion).mockResolvedValueOnce(pollQuestion(options, multiple) as never)
    vi.mocked(deleteQuestion).mockResolvedValueOnce(undefined as never)
    renderEditor()
    const select = (await screen.findByLabelText('Type de question')) as HTMLSelectElement
    fireEvent.change(select, { target: { value: 'poll' } })
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Changer de type' }))
    await screen.findByLabelText('Plusieurs réponses possibles')
    return { createQuestion }
  }

  it('choisir « Sondage » crée un sondage à quatre choix sans bonne réponse', async () => {
    const { createQuestion } = await openPoll(['Choix 1', 'Choix 2', 'Choix 3', 'Choix 4'])
    const select = screen.getByLabelText('Type de question') as HTMLSelectElement
    expect(within(select).getByRole('option', { name: 'Sondage' })).toHaveValue('poll')
    expect(createQuestion).toHaveBeenCalledWith(
      'quiz1',
      expect.objectContaining({
        type: 'poll',
        payload: {
          options: [{ label: 'Choix 1' }, { label: 'Choix 2' }, { label: 'Choix 3' }, { label: 'Choix 4' }],
          multiple: false,
        },
      }),
    )
    expect(screen.queryByText('Correcte')).toBeNull()
    expect(screen.queryByRole('radio')).toBeNull()
    expect(screen.queryByText('Incomplète')).toBeNull()
  })

  it('cocher « Plusieurs réponses possibles » envoie un patch multiple: true', async () => {
    await openPoll(['Choix 1', 'Choix 2', 'Choix 3', 'Choix 4'])
    fireEvent.click(screen.getByLabelText('Plusieurs réponses possibles'))
    await waitFor(
      () =>
        expect(mockUpdateQuestion).toHaveBeenCalledWith(
          'quiz1',
          'quest2',
          expect.objectContaining({ payload: expect.objectContaining({ multiple: true }) }),
        ),
      { timeout: 2000 },
    )
  })

  it('vider un libellé marque la question incomplète', async () => {
    await openPoll(['Choix 1', 'Choix 2', 'Choix 3', 'Choix 4'])
    fireEvent.change(screen.getByLabelText(/Libellé choix 2/), { target: { value: '' } })
    expect(await screen.findByText('Chaque choix doit avoir un libellé.')).toBeInTheDocument()
    expect(screen.getAllByText('Incomplète').length).toBeGreaterThan(0)
  })

  it("désactive l'ajout à six choix et le retrait à deux", async () => {
    await openPoll(['A', 'B', 'C', 'D', 'E', 'F'])
    expect(screen.getByRole('button', { name: 'Ajouter un choix' })).toBeDisabled()
    for (let i = 0; i < 4; i++) {
      fireEvent.click(screen.getAllByRole('button', { name: /^Retirer le choix/ })[0])
    }
    expect(screen.getAllByRole('button', { name: /^Retirer le choix/ })[0]).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Ajouter un choix' })).toBeEnabled()
  })

  it("« Restaurer » refusé faute d'adresse confirmée : message dédié et renvoi sur place", async () => {
    fixtures.archivedAt = '2026-08-01T10:00:00Z'
    const { restoreQuiz } = await import('../api/quizzes')
    const { ApiError } = await import('../api/client')
    vi.mocked(restoreQuiz).mockRejectedValueOnce(
      new ApiError(403, "Confirmez votre adresse e-mail pour créer d'autres quiz.", 'email_unverified_quiz_limit'),
    )
    mockSendVerificationEmail.mockResolvedValue(undefined)
    renderEditor()
    fireEvent.click(await screen.findByRole('button', { name: 'Restaurer' }))
    const notice = (await screen.findByText("Confirmez votre adresse e-mail pour créer d'autres quiz.")).closest(
      '[role="alert"]',
    ) as HTMLElement
    fireEvent.click(within(notice).getByRole('button', { name: "Renvoyer l'e-mail" }))
    await waitFor(() => expect(within(notice).getByText('E-mail envoyé')).toBeInTheDocument())
  })
})

describe('HostEditor — image de la question', () => {
  const withImage = { ...baseQuestion, media: '/uploads/t/a.png', mediaAlt: 'Un manchot' }
  beforeEach(() => {
    vi.clearAllMocks()
    mockListQuestions.mockResolvedValue([withImage])
  })
  afterEach(() => {
    cleanup()
    mockListQuestions.mockImplementation(defaultQuestions)
  })

  it("retirer l'image envoie un PATCH avec media et mediaAlt à null", async () => {
    renderEditor()
    fireEvent.click(await screen.findByRole('button', { name: "Retirer l'image" }))
    await waitFor(
      () =>
        expect(mockUpdateQuestion).toHaveBeenCalledWith(
          'quiz1',
          'quest1',
          expect.objectContaining({ media: null, mediaAlt: null }),
        ),
      { timeout: 2000 },
    )
  })

  it("changer le type d'une question conserve son image", async () => {
    mockCreateQuestion.mockResolvedValue({ ...withImage, id: 'quest2', type: 'truefalse', payload: { correct: true } })
    mockDeleteQuestion.mockResolvedValue(undefined)
    mockReorderQuestions.mockResolvedValue(undefined)
    renderEditor()
    fireEvent.change(await screen.findByLabelText('Type de question'), { target: { value: 'truefalse' } })
    fireEvent.click(await screen.findByRole('button', { name: 'Changer de type' }))
    await waitFor(() =>
      expect(mockCreateQuestion).toHaveBeenCalledWith(
        'quiz1',
        expect.objectContaining({ media: '/uploads/t/a.png', mediaAlt: 'Un manchot' }),
      ),
    )
  })

  it('annuler une suppression recrée la question avec son image', async () => {
    mockCreateQuestion.mockResolvedValue({ ...withImage, id: 'quest3' })
    mockDeleteQuestion.mockResolvedValue(undefined)
    mockReorderQuestions.mockResolvedValue(undefined)
    renderEditor()
    fireEvent.click(await screen.findByRole('button', { name: 'Supprimer la question' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Annuler' }))
    await waitFor(() =>
      expect(mockCreateQuestion).toHaveBeenCalledWith(
        'quiz1',
        expect.objectContaining({ media: '/uploads/t/a.png', mediaAlt: 'Un manchot' }),
      ),
    )
  })
})

describe("HostEditor — envoi d'image et changement de question", () => {
  const second = { ...baseQuestion, id: 'quest2', prompt: 'Deuxième question', orderIndex: 1 }
  beforeEach(() => {
    vi.clearAllMocks()
    mockListQuestions.mockResolvedValue([baseQuestion, second])
  })
  afterEach(() => {
    cleanup()
    mockListQuestions.mockImplementation(defaultQuestions)
  })

  it("un envoi terminé après être passé à une autre question est enregistré sur la question d'origine", async () => {
    let resolveUpload: (value: { url: string }) => void = () => {}
    mockUploadMedia.mockReturnValue(
      new Promise((resolve) => {
        resolveUpload = resolve
      }),
    )
    renderEditor()
    fireEvent.change(await screen.findByTestId('question-image-file'), {
      target: { files: [new File(['x'], 'photo.png', { type: 'image/png' })] },
    })
    await waitFor(() => expect(mockUploadMedia).toHaveBeenCalled())
    fireEvent.click(screen.getByRole('button', { name: /Deuxième question/ }))
    expect(await screen.findByDisplayValue('Deuxième question')).toBeInTheDocument()
    // Le champ image est propre à chaque question : pas d'« Envoi… » hérité de la première.
    expect(screen.getByRole('button', { name: 'Envoyer une image' })).toBeEnabled()

    resolveUpload({ url: '/uploads/t/nouvelle.png' })

    await waitFor(() =>
      expect(mockUpdateQuestion).toHaveBeenCalledWith(
        'quiz1',
        'quest1',
        expect.objectContaining({ media: '/uploads/t/nouvelle.png' }),
      ),
    )
    expect(mockUpdateQuestion).not.toHaveBeenCalledWith('quiz1', 'quest2', expect.anything())
  })
})

describe('HostEditor : sortie par le menu de compte', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    fixtures.quizSource = null
    fixtures.questionSource = null
    fixtures.archivedAt = null
    menuSession = { user: { email: 'camille@example.com' }, refresh: () => Promise.resolve() }
  })
  afterEach(() => {
    cleanup()
    menuSession = null
  })

  async function editAndOpenMenu() {
    renderEditor()
    fireEvent.change(await screen.findByLabelText('Temps de lecture (s)'), { target: { value: '10' } })
    // Encore dans le délai d'enregistrement : rien n'est parti.
    expect(mockUpdateQuestion).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'Menu du compte' }))
  }

  it('enregistre la modification en attente quand on clique « Mon compte »', async () => {
    await editAndOpenMenu()
    fireEvent.click(screen.getByRole('link', { name: 'Mon compte' }))
    expect(screen.getByText('Page du compte')).toBeInTheDocument()
    expect(mockUpdateQuestion).toHaveBeenCalledWith('quiz1', 'quest1', expect.objectContaining({ readingTime: 10 }))
  })

  it("enregistre la modification en attente avant de se déconnecter, et attend qu'elle soit écrite", async () => {
    const { signOut } = await import('../api/auth')
    let saved: (value: { id: string }) => void = () => {}
    mockUpdateQuestion.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          saved = resolve
        }),
    )
    await editAndOpenMenu()
    fireEvent.click(screen.getByRole('button', { name: 'Se déconnecter' }))
    expect(mockUpdateQuestion).toHaveBeenCalledWith('quiz1', 'quest1', expect.objectContaining({ readingTime: 10 }))
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(signOut).not.toHaveBeenCalled()
    saved({ id: 'quest1' })
    await waitFor(() => expect(signOut).toHaveBeenCalledOnce())
  })
})
