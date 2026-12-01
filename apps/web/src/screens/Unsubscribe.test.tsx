// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from '../api/client'

const unsubscribeEmails = vi.fn()
vi.mock('../api/feedback', () => ({
  unsubscribeEmails: (...args: unknown[]) => unsubscribeEmails(...args),
}))

import { Unsubscribe } from './Unsubscribe'

function renderAt(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/desinscription/:token" element={<Unsubscribe />} />
      </Routes>
    </MemoryRouter>,
  )
}

describe('Unsubscribe', () => {
  beforeEach(() => {
    unsubscribeEmails.mockReset().mockResolvedValue(undefined)
  })
  afterEach(cleanup)

  it("rien n'est appelé au chargement ; le bouton appelle unsubscribeEmails puis confirme", async () => {
    renderAt('/desinscription/tok')
    expect(unsubscribeEmails).not.toHaveBeenCalled()
    expect(
      screen.getByText(
        "Confirmez que vous ne souhaitez plus recevoir les e-mails que Pengou envoie de lui-même, comme les demandes d'avis.",
      ),
    ).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Me désinscrire' }))
    await waitFor(() => expect(unsubscribeEmails).toHaveBeenCalledWith('tok'))
    expect(
      await screen.findByText(
        "Vous ne recevrez plus les e-mails que Pengou envoie de lui-même, comme les demandes d'avis. Les messages liés à votre compte (confirmation d'adresse, mot de passe, invitations) continueront d'arriver.",
      ),
    ).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Me désinscrire' })).toBeNull()
  })

  it("jeton invalide (400) : message d'erreur", async () => {
    unsubscribeEmails.mockImplementation(async () => {
      throw new ApiError(400, 'Lien de désinscription invalide.')
    })
    renderAt('/desinscription/tok')
    fireEvent.click(screen.getByRole('button', { name: 'Me désinscrire' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Lien de désinscription invalide.')
  })
})
