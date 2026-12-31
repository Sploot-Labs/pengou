// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { AccountDeletionPlan, AccountSpace } from '../api/account'
import { ApiError } from '../api/client'
import { setLang } from '../i18n/lang'

const { fetchDeletionPlan, deleteAccount } = vi.hoisted(() => ({ fetchDeletionPlan: vi.fn(), deleteAccount: vi.fn() }))
vi.mock('../api/account', async () => ({
  ...(await vi.importActual<typeof import('../api/account')>('../api/account')),
  fetchDeletionPlan,
  deleteAccount,
}))
let features = { mailEnabled: true, loading: false, failed: false }
vi.mock('../api/features', () => ({ useAuthFeatures: () => features }))

import { DeleteAccountSection } from './DeleteAccountSection'

const own: AccountSpace = {
  tenantId: 't-own',
  name: 'Julien',
  outcome: 'delete',
  quizCount: 12,
  sessionCount: 30,
  candidates: [],
}
const team: AccountSpace = {
  tenantId: 't-team',
  name: 'Équipe Marketing',
  outcome: 'transfer',
  quizCount: 4,
  sessionCount: 9,
  candidates: [],
}
const club: AccountSpace = {
  tenantId: 't-club',
  name: 'Club photo',
  outcome: 'choose',
  quizCount: 1,
  sessionCount: 0,
  candidates: [
    { userId: 'u-ana', name: 'Ana', email: 'ana@example.org' },
    { userId: 'u-bob', name: 'Bob', email: 'bob@example.org' },
  ],
}

const NOTHING_LEFT = { kept: { quizzes: 0, sessions: 0 }, deleted: { quizzes: 0, sessions: 0 } }

function plan(over: Partial<AccountDeletionPlan> = {}): AccountDeletionPlan {
  return {
    spaces: [own, team],
    liveSessions: [],
    signupClosed: false,
    leftContent: NOTHING_LEFT,
    hasPassword: true,
    singleSpace: false,
    ...over,
  }
}
function blocked(...blockers: string[]) {
  return new ApiError(409, 'Votre compte ne peut pas être supprimé pour le moment.', 'ACCOUNT_DELETION_BLOCKED', {
    blockers,
  })
}

const mockReplace = vi.fn()
const realLocation = window.location

async function renderSection(...plans: AccountDeletionPlan[]) {
  for (const p of plans) fetchDeletionPlan.mockResolvedValueOnce(p)
  render(
    <MemoryRouter>
      <DeleteAccountSection />
    </MemoryRouter>,
  )
  await waitFor(() => expect(screen.queryByText('Chargement du récapitulatif…')).not.toBeInTheDocument())
}
const passwordField = () => screen.getByLabelText('Mot de passe')
const typePassword = (value = 'motdepasse1') => fireEvent.change(passwordField(), { target: { value } })
const submit = () => fireEvent.click(screen.getByRole('button', { name: 'Supprimer définitivement' }))
const confirm = () =>
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Supprimer définitivement' }))
const successorField = () => screen.getByLabelText('Nouveau propriétaire de Club photo')

describe('DeleteAccountSection', () => {
  beforeEach(() => {
    fetchDeletionPlan.mockReset()
    deleteAccount.mockReset().mockResolvedValue(undefined)
    mockReplace.mockClear()
    features = { mailEnabled: true, loading: false, failed: false }
    Object.defineProperty(window, 'location', { configurable: true, value: { ...realLocation, replace: mockReplace } })
  })
  afterEach(() => {
    cleanup()
    Object.defineProperty(window, 'location', { configurable: true, value: realLocation })
  })

  it("dit ce qui est supprimé et ce qui reste à l'équipe", async () => {
    await renderSection(plan())
    expect(screen.getByRole('heading', { level: 2, name: 'Supprimer mon compte' })).toBeInTheDocument()
    const removed = screen.getByRole('list', { name: 'Supprimés' })
    expect(removed).toHaveTextContent('Votre compte')
    expect(removed).toHaveTextContent('« Julien » (12 quiz, 30 parties)')
    expect(removed).not.toHaveTextContent('Équipe Marketing')
    const kept = screen.getByRole('list', { name: "Conservés par l'équipe" })
    expect(kept).toHaveTextContent('« Équipe Marketing » (4 quiz, 9 parties)')
    expect(kept).not.toHaveTextContent('Julien')
  })

  it("n'affiche pas « Conservés par l'équipe » quand rien n'y reste", async () => {
    await renderSection(plan({ spaces: [own, { ...team, quizCount: 0, sessionCount: 0 }] }))
    expect(screen.queryByText("Conservés par l'équipe")).not.toBeInTheDocument()
    expect(screen.queryByText(/Équipe Marketing/)).not.toBeInTheDocument()
  })

  it('accorde les nombres 0 et 1, en français comme en anglais', async () => {
    await renderSection(plan({ spaces: [{ ...own, quizCount: 1, sessionCount: 0 }, club] }))
    expect(screen.getByRole('list', { name: 'Supprimés' })).toHaveTextContent('(1 quiz, 0 partie)')
    act(() => setLang('en'))
    expect(screen.getByRole('list', { name: 'Deleted' })).toHaveTextContent('(1 quiz, 0 games)')
    act(() => setLang('fr'))
  })

  it('unique propriétaire : la liste « Nouveau propriétaire de Club photo » est requise', async () => {
    await renderSection(plan({ spaces: [club] }))
    typePassword()
    submit()
    expect(successorField()).toHaveAttribute('aria-invalid', 'true')
    expect(successorField()).toHaveAccessibleDescription(/Choisissez un membre\./)
    expect(successorField()).toHaveFocus()
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(deleteAccount).not.toHaveBeenCalled()

    fireEvent.change(successorField(), { target: { value: 'u-bob' } })
    submit()
    confirm()
    expect(deleteAccount).toHaveBeenCalledWith({
      password: 'motdepasse1',
      confirmedWipes: [],
      successors: { 't-club': 'u-bob' },
    })
    await waitFor(() => expect(mockReplace).toHaveBeenCalled())
  })

  it('mot de passe vide : message sous le champ, aucun dialogue', async () => {
    await renderSection(plan())
    submit()
    expect(passwordField()).toHaveAccessibleDescription('Mot de passe requis.')
    expect(passwordField()).toHaveFocus()
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it("demande confirmation avant d'appeler le serveur, Annuler n'appelle rien", async () => {
    await renderSection(plan())
    typePassword()
    submit()
    const dialog = screen.getByRole('dialog', { name: 'Supprimer votre compte ?' })
    expect(dialog).toHaveAccessibleDescription(
      'Cette action est immédiate et ne peut pas être annulée. Téléchargez vos données avant si vous voulez les garder.',
    )
    expect(deleteAccount).not.toHaveBeenCalled()
    fireEvent.click(within(dialog).getByRole('button', { name: 'Annuler' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(deleteAccount).not.toHaveBeenCalled()
  })

  it('annonce comme effacés les espaces supprimés et vidés, et eux seuls', async () => {
    await renderSection(plan({ spaces: [own, team, { ...own, tenantId: 't-single', outcome: 'empty' }] }))
    typePassword()
    submit()
    confirm()
    expect(deleteAccount).toHaveBeenCalledWith({
      password: 'motdepasse1',
      confirmedWipes: ['t-own', 't-single'],
      successors: {},
    })
    await waitFor(() => expect(mockReplace).toHaveBeenCalled())
  })

  it("mot de passe validé avec Entrée : une seconde pression n'envoie rien", async () => {
    await renderSection(plan())
    typePassword()
    passwordField().focus()
    fireEvent.submit(passwordField())
    expect(within(screen.getByRole('dialog')).getByRole('button', { name: 'Annuler' })).toHaveFocus()
    // jsdom ne traduit pas Entrée en clic : on clique l'élément qui a le focus, comme le navigateur.
    fireEvent.click(document.activeElement as HTMLElement)
    expect(deleteAccount).not.toHaveBeenCalled()
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it("un double clic sur la confirmation ne supprime qu'une fois", async () => {
    await renderSection(plan())
    typePassword()
    submit()
    const button = within(screen.getByRole('dialog')).getByRole('button', { name: 'Supprimer définitivement' })
    fireEvent.click(button)
    fireEvent.click(button)
    expect(deleteAccount).toHaveBeenCalledTimes(1)
    await waitFor(() => expect(mockReplace).toHaveBeenCalled())
  })

  it('mot de passe faux : message sous le champ, focus dessus, dialogue fermé', async () => {
    deleteAccount.mockRejectedValue(new ApiError(403, 'Mot de passe incorrect.', 'WRONG_PASSWORD'))
    await renderSection(plan())
    typePassword()
    submit()
    confirm()
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(passwordField()).toHaveAccessibleDescription('Mot de passe incorrect.')
    // Le focus est posé par un effet, après la fermeture du dialogue.
    await waitFor(() => expect(passwordField()).toHaveFocus())
    expect(passwordField()).toHaveValue('')
    expect(fetchDeletionPlan).toHaveBeenCalledTimes(1)
  })

  it("trop d'essais : message du serveur affiché, mot de passe effacé", async () => {
    deleteAccount.mockRejectedValue(new ApiError(429, 'Trop de tentatives.', 'RATE_LIMITED'))
    await renderSection(plan())
    typePassword()
    submit()
    confirm()
    const alert = await screen.findByText('Trop de tentatives.')
    expect(alert).toHaveAttribute('role', 'alert')
    await waitFor(() => expect(alert).toHaveFocus())
    expect(passwordField()).toHaveValue('')
  })

  it('panne réseau : message affiché, mot de passe et choix gardés', async () => {
    deleteAccount.mockRejectedValue(new TypeError('Failed to fetch'))
    await renderSection(plan({ spaces: [club] }))
    fireEvent.change(successorField(), { target: { value: 'u-ana' } })
    typePassword()
    submit()
    confirm()
    const alert = await screen.findByText('Une erreur réseau est survenue. Réessayez.')
    await waitFor(() => expect(alert).toHaveFocus())
    expect(passwordField()).toHaveValue('motdepasse1')
    expect(successorField()).toHaveValue('u-ana')
    expect(mockReplace).not.toHaveBeenCalled()
  })

  it('partie en cours : bouton absent, lien vers /host/:id si elle est accessible, sinon annonce de sa fermeture', async () => {
    await renderSection(
      plan({
        liveSessions: [
          { id: 's1', quizTitle: 'Culture générale', reachable: true },
          { id: 's2', quizTitle: 'Quiz du voisin', reachable: false },
        ],
      }),
    )
    expect(screen.queryByRole('button', { name: 'Supprimer définitivement' })).not.toBeInTheDocument()
    expect(screen.queryByLabelText('Mot de passe')).not.toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Culture générale' })).toHaveAttribute('href', '/host/s1')
    expect(screen.queryByRole('link', { name: 'Quiz du voisin' })).not.toBeInTheDocument()
    const closing = "Cette partie se ferme d'elle-même après une période d'inactivité."
    const [open, closed] = screen.getAllByRole('listitem').slice(-2)
    expect(open).not.toHaveTextContent(closing)
    expect(closed).toHaveTextContent('Quiz du voisin')
    expect(closed).toHaveTextContent(closing)
  })

  it('409 : le récapitulatif est relu et le blocage affiché', async () => {
    deleteAccount.mockRejectedValue(blocked('live-session'))
    await renderSection(plan(), plan({ liveSessions: [{ id: 's1', quizTitle: 'Culture générale', reachable: true }] }))
    typePassword()
    submit()
    confirm()
    expect(await screen.findByRole('link', { name: 'Culture générale' })).toBeInTheDocument()
    expect(fetchDeletionPlan).toHaveBeenCalledTimes(2)
    await waitFor(() =>
      expect(screen.getByText('Votre compte ne peut pas être supprimé pour le moment.')).toHaveFocus(),
    )
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Supprimer définitivement' })).not.toBeInTheDocument()
  })

  it('plan-changed : nouveau récapitulatif, message, successeurs sans objet oubliés, rien de renvoyé tout seul', async () => {
    deleteAccount.mockRejectedValueOnce(blocked('successor-required', 'plan-changed'))
    const second = { ...club, tenantId: 't-choir', name: 'Chorale' }
    await renderSection(
      plan({ spaces: [club, second] }),
      // Bob a quitté la chorale ; Club photo n'a plus personne d'autre et serait maintenant supprimé.
      plan({
        spaces: [
          { ...club, outcome: 'delete', candidates: [] },
          { ...second, candidates: [club.candidates[0]] },
        ],
      }),
    )
    fireEvent.change(successorField(), { target: { value: 'u-bob' } })
    fireEvent.change(screen.getByLabelText('Nouveau propriétaire de Chorale'), { target: { value: 'u-bob' } })
    typePassword()
    submit()
    confirm()
    expect(
      await screen.findByText('Vos espaces ont changé. Relisez le récapitulatif avant de confirmer.'),
    ).toHaveAttribute('role', 'alert')
    expect(await screen.findByRole('list', { name: 'Supprimés' })).toHaveTextContent('Club photo')
    expect(screen.queryByLabelText('Nouveau propriétaire de Club photo')).not.toBeInTheDocument()
    expect(screen.getByLabelText('Nouveau propriétaire de Chorale')).toHaveValue('')
    expect(passwordField()).toHaveValue('')
    expect(deleteAccount).toHaveBeenCalledTimes(1)

    // La seconde confirmation porte sur le nouveau récapitulatif.
    fireEvent.change(screen.getByLabelText('Nouveau propriétaire de Chorale'), { target: { value: 'u-ana' } })
    typePassword()
    submit()
    confirm()
    expect(deleteAccount).toHaveBeenLastCalledWith({
      password: 'motdepasse1',
      confirmedWipes: ['t-club'],
      successors: { 't-choir': 'u-ana' },
    })
    await waitFor(() => expect(mockReplace).toHaveBeenCalled())
  })

  it('un choix encore valable survit à la relecture du récapitulatif', async () => {
    deleteAccount.mockRejectedValueOnce(blocked('plan-changed'))
    await renderSection(plan({ spaces: [club] }), plan({ spaces: [club, own] }))
    fireEvent.change(successorField(), { target: { value: 'u-ana' } })
    typePassword()
    submit()
    confirm()
    expect(await screen.findByRole('list', { name: 'Supprimés' })).toHaveTextContent('Julien')
    expect(successorField()).toHaveValue('u-ana')
  })

  it.each([
    ['compte déjà supprimé', () => blocked()],
    ['session expirée', () => new ApiError(401, 'Non authentifié')],
  ])('%s : retour à la connexion sans message de réussite', async (_name, error) => {
    deleteAccount.mockRejectedValue(error())
    await renderSection(plan())
    typePassword()
    submit()
    confirm()
    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith('/login'))
    expect(fetchDeletionPlan).toHaveBeenCalledTimes(1)
  })

  it('session expirée au chargement : retour à la connexion', async () => {
    fetchDeletionPlan.mockRejectedValue(new ApiError(401, 'Non authentifié'))
    render(
      <MemoryRouter>
        <DeleteAccountSection />
      </MemoryRouter>,
    )
    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith('/login'))
  })

  it('récapitulatif illisible : message et nouvel essai, aucun bouton de suppression', async () => {
    fetchDeletionPlan.mockRejectedValueOnce(new ApiError(500, 'Panne.'))
    await renderSection(plan())
    expect(screen.getByRole('alert')).toHaveTextContent('Panne.')
    expect(screen.queryByRole('button', { name: 'Supprimer définitivement' })).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Réessayer' }))
    expect(screen.getByRole('heading', { name: 'Supprimer mon compte' })).toHaveFocus()
    expect(await screen.findByRole('list', { name: 'Supprimés' })).toBeInTheDocument()
  })

  it("sans mot de passe : lien « Mot de passe oublié », ou consigne de contacter l'administrateur si l'envoi est éteint", async () => {
    await renderSection(plan({ hasPassword: false }))
    expect(screen.getByRole('link', { name: 'Mot de passe oublié' })).toHaveAttribute('href', '/forgot-password')
    expect(screen.queryByRole('button', { name: 'Supprimer définitivement' })).not.toBeInTheDocument()
    cleanup()

    features = { mailEnabled: false, loading: false, failed: false }
    await renderSection(plan({ hasPassword: false }))
    expect(screen.queryByRole('link', { name: 'Mot de passe oublié' })).not.toBeInTheDocument()
    expect(screen.getByText(/Contactez l'administrateur/)).toBeInTheDocument()
    cleanup()

    // État de l'envoi encore inconnu : ne pas affirmer qu'il est éteint.
    features = { mailEnabled: false, loading: true, failed: false }
    await renderSection(plan({ hasPassword: false }))
    expect(screen.queryByText(/Contactez l'administrateur/)).not.toBeInTheDocument()
  })

  it('inscriptions fermées : explique comment débloquer', async () => {
    await renderSection(plan({ spaces: [{ ...own, outcome: 'empty' }], signupClosed: true }))
    expect(screen.getByText(/Rouvrez les inscriptions ou nommez d'abord un autre membre/)).toBeInTheDocument()
    expect(screen.queryByText(/prochaine personne qui s'inscrira/)).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Supprimer définitivement' })).not.toBeInTheDocument()
  })

  it('espace unique vidé : prévient que le prochain inscrit en devient propriétaire', async () => {
    await renderSection(plan({ spaces: [{ ...own, outcome: 'empty' }] }))
    expect(screen.getByText(/La prochaine personne qui s'inscrira en deviendra propriétaire/)).toBeInTheDocument()
    expect(screen.getByRole('list', { name: 'Supprimés' })).toHaveTextContent(
      'Tout le contenu de cet espace (12 quiz, 30 parties)',
    )
    expect(screen.getByRole('button', { name: 'Supprimer définitivement' })).toBeInTheDocument()
  })

  it('réussite : window.location.replace("/login?compte-supprime=1")', async () => {
    await renderSection(plan())
    typePassword()
    submit()
    confirm()
    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith('/login?compte-supprime=1'))
    expect(mockReplace).toHaveBeenCalledTimes(1)
    // Le mot de passe ne reste pas en mémoire, et le dialogue verrouillé couvre encore le formulaire.
    expect(passwordField()).toHaveValue('')
    expect(screen.getByRole('dialog')).toBeInTheDocument()
  })

  it('contenu laissé dans des espaces quittés : annoncé des deux côtés', async () => {
    await renderSection(
      plan({
        spaces: [own],
        leftContent: { kept: { quizzes: 2, sessions: 1 }, deleted: { quizzes: 1, sessions: 3 } },
      }),
    )
    expect(screen.getByRole('list', { name: 'Supprimés' })).toHaveTextContent(
      /Dans des espaces que vous avez quittés et qui n'ont plus aucun membre : 1 quiz, 3 parties$/,
    )
    expect(screen.getByRole('list', { name: "Conservés par l'équipe" })).toHaveTextContent(
      /Dans des espaces que vous avez quittés : 2 quiz, 1 partie$/,
    )
    expect(screen.getByText(/ou, à défaut, à son plus ancien membre/)).toBeInTheDocument()
  })

  it("ne dit rien des espaces quittés quand rien n'y reste", async () => {
    await renderSection(plan())
    expect(screen.queryByText(/que vous avez quittés/)).not.toBeInTheDocument()
    expect(screen.queryByText(/plus ancien membre/)).not.toBeInTheDocument()
  })

  it.each(['empty', 'transfer', 'choose'] as const)(
    "mode single, %s : le nom interne n'apparaît jamais",
    async (outcome) => {
      const space = { ...club, name: 'default', outcome, candidates: outcome === 'choose' ? club.candidates : [] }
      await renderSection(plan({ spaces: [space], singleSpace: true }))
      expect(screen.queryByText(/default/)).not.toBeInTheDocument()
      expect(screen.getByText(/cet espace \(1 quiz, 0 partie\)/i)).toBeInTheDocument()
      if (outcome === 'choose') {
        expect(screen.getByLabelText("Nouveau propriétaire de l'espace")).toHaveAccessibleDescription(
          /^Cet espace n'a que vous comme propriétaire/,
        )
      }
    },
  )

  it('cite tout ce qui part avec le compte', async () => {
    await renderSection(plan())
    expect(screen.getByRole('list', { name: 'Supprimés' })).toHaveTextContent(
      'Votre compte, vos avis, vos clés API, vos applications connectées et les invitations que vous avez envoyées',
    )
  })

  it('pendant la relecture qui suit un refus, le formulaire est absent', async () => {
    deleteAccount.mockRejectedValue(blocked('plan-changed'))
    await renderSection(plan())
    let answer: (p: AccountDeletionPlan) => void = () => {}
    fetchDeletionPlan.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)))
    typePassword()
    submit()
    confirm()
    expect(await screen.findByText('Chargement du récapitulatif…')).toBeInTheDocument()
    expect(screen.queryByLabelText('Mot de passe')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Supprimer définitivement' })).not.toBeInTheDocument()
    expect(screen.queryByRole('list', { name: 'Supprimés' })).not.toBeInTheDocument()
    await act(async () => answer(plan()))
    expect(passwordField()).toBeInTheDocument()
  })
})
