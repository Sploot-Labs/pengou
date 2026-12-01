// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from '../api/client'

const fetchEmailFeedbackState = vi.fn()
const sendEmailFeedback = vi.fn()
vi.mock('../api/feedback', () => ({
  fetchEmailFeedbackState: (...args: unknown[]) => fetchEmailFeedbackState(...args),
  sendEmailFeedback: (...args: unknown[]) => sendEmailFeedback(...args),
}))

import { FeedbackFromEmail } from './FeedbackFromEmail'

function renderAt(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/avis/:token" element={<FeedbackFromEmail />} />
      </Routes>
    </MemoryRouter>,
  )
}

describe('FeedbackFromEmail', () => {
  beforeEach(() => {
    fetchEmailFeedbackState.mockReset().mockResolvedValue('valid')
    sendEmailFeedback.mockReset().mockResolvedValue(undefined)
  })
  afterEach(cleanup)

  it('?note=4 : quatrième étoile cochée, aucun envoi au chargement', async () => {
    renderAt('/avis/tok?note=4')
    const radios = await screen.findAllByRole('radio')
    expect(radios).toHaveLength(5)
    expect(radios[3]).toBeChecked()
    expect(sendEmailFeedback).not.toHaveBeenCalled()
  })

  it.each(['/avis/tok?note=9', '/avis/tok', '/avis/tok?note=abc', '/avis/tok?note=2.5', '/avis/tok?note=0'])(
    '%s : aucune étoile cochée',
    async (path) => {
      renderAt(path)
      const radios = await screen.findAllByRole('radio')
      for (const radio of radios) expect(radio).not.toBeChecked()
    },
  )

  it('« Envoyer » : sendEmailFeedback(token, …) puis remerciement', async () => {
    renderAt('/avis/tok?note=5')
    fireEvent.change(await screen.findByLabelText(/commentaire/i), { target: { value: 'Super' } })
    fireEvent.click(screen.getByRole('button', { name: 'Envoyer' }))
    await waitFor(() => expect(sendEmailFeedback).toHaveBeenCalledWith('tok', { rating: 5, comment: 'Super' }))
    expect(await screen.findByText(/Merci pour votre avis/)).toBeInTheDocument()
  })

  it('état used : avis déjà enregistré', async () => {
    fetchEmailFeedbackState.mockResolvedValue('used')
    renderAt('/avis/tok')
    expect(await screen.findByText('Votre avis a déjà été enregistré.')).toBeInTheDocument()
    expect(screen.queryByRole('radio')).toBeNull()
  })

  it("état expired : message et lien vers l'accueil", async () => {
    fetchEmailFeedbackState.mockResolvedValue('expired')
    renderAt('/avis/tok')
    expect(
      await screen.findByText('Ce lien a expiré. Vous pouvez donner votre avis depuis votre compte, après connexion.'),
    ).toBeInTheDocument()
    expect(screen.getByRole('link', { name: "Retour à l'accueil" })).toHaveAttribute('href', '/')
  })

  it('POST en 409 : bascule sur « déjà enregistré », plus de formulaire', async () => {
    sendEmailFeedback.mockRejectedValue(new ApiError(409, 'Votre avis a déjà été enregistré avec ce lien.'))
    renderAt('/avis/tok?note=4')
    fireEvent.click(await screen.findByRole('button', { name: 'Envoyer' }))
    expect(await screen.findByText('Votre avis a déjà été enregistré.')).toBeInTheDocument()
    expect(screen.queryByRole('radio')).toBeNull()
    expect(screen.queryByRole('button', { name: 'Envoyer' })).toBeNull()
  })

  it("POST en 410 : bascule sur « lien expiré », lien vers l'accueil, plus de formulaire", async () => {
    sendEmailFeedback.mockRejectedValue(new ApiError(410, 'Ce lien a expiré.'))
    renderAt('/avis/tok?note=4')
    fireEvent.click(await screen.findByRole('button', { name: 'Envoyer' }))
    expect(await screen.findByRole('link', { name: "Retour à l'accueil" })).toHaveAttribute('href', '/')
    expect(screen.queryByRole('radio')).toBeNull()
    expect(screen.queryByRole('button', { name: 'Envoyer' })).toBeNull()
  })

  it('POST en 429 : le message reste affiché sous le formulaire, qui reste utilisable', async () => {
    sendEmailFeedback.mockRejectedValue(new ApiError(429, 'Trop de demandes.'))
    renderAt('/avis/tok?note=4')
    fireEvent.click(await screen.findByRole('button', { name: 'Envoyer' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Trop de demandes.')
    expect(screen.getByRole('button', { name: 'Envoyer' })).toBeEnabled()
  })

  it('état unknown : lien introuvable', async () => {
    fetchEmailFeedbackState.mockResolvedValue('unknown')
    renderAt('/avis/tok')
    expect(await screen.findByText('Ce lien est introuvable.')).toBeInTheDocument()
  })

  it("le conteneur principal porte l'ancre de contenu", async () => {
    renderAt('/avis/tok')
    await screen.findAllByRole('radio')
    expect(screen.getByRole('main')).toHaveAttribute('id', 'contenu-principal')
  })
})
