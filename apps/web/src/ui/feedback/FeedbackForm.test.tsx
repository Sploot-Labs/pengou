// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import type { ComponentProps } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from '../../api/client'
import { FeedbackForm } from './FeedbackForm'

afterEach(cleanup)

function renderForm(props: Partial<ComponentProps<typeof FeedbackForm>> = {}) {
  const onSubmit = props.onSubmit ?? vi.fn(() => Promise.resolve())
  render(<FeedbackForm idPrefix="t" {...props} onSubmit={onSubmit} />)
  return onSubmit
}

describe('FeedbackForm', () => {
  it('étoiles en groupe de boutons radio, libellés « 1 sur 5 » à « 5 sur 5 », flèches du clavier', () => {
    renderForm()
    expect(screen.getByRole('radiogroup', { name: /note/i })).toBeInTheDocument()
    for (let n = 1; n <= 5; n++) expect(screen.getByRole('radio', { name: `${n} sur 5` })).toBeInTheDocument()
    const first = screen.getByRole('radio', { name: '1 sur 5' })
    first.focus()
    fireEvent.keyDown(first, { key: 'ArrowRight' })
    expect(screen.getByRole('radio', { name: '2 sur 5' })).toBeChecked()
    fireEvent.keyDown(screen.getByRole('radio', { name: '2 sur 5' }), { key: 'ArrowDown' })
    expect(screen.getByRole('radio', { name: '3 sur 5' })).toBeChecked()
    fireEvent.keyDown(screen.getByRole('radio', { name: '3 sur 5' }), { key: 'ArrowLeft' })
    expect(screen.getByRole('radio', { name: '2 sur 5' })).toBeChecked()
  })

  it('« Envoyer » désactivé sans note', () => {
    renderForm()
    expect(screen.getByRole('button', { name: 'Envoyer' })).toBeDisabled()
    fireEvent.click(screen.getByRole('radio', { name: '3 sur 5' }))
    expect(screen.getByRole('button', { name: 'Envoyer' })).toBeEnabled()
  })

  it('envoie la note et le commentaire, puis un remerciement remplace le formulaire', async () => {
    const onSubmit = renderForm()
    fireEvent.click(screen.getByRole('radio', { name: '5 sur 5' }))
    fireEvent.change(screen.getByLabelText(/commentaire/i), { target: { value: 'Super outil' } })
    fireEvent.click(screen.getByRole('button', { name: 'Envoyer' }))
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent(/merci/i))
    expect(onSubmit).toHaveBeenCalledWith({ rating: 5, comment: 'Super outil' })
    expect(screen.queryByRole('button', { name: 'Envoyer' })).toBeNull()
  })

  it('erreur du serveur (429) affichée, formulaire conservé', async () => {
    renderForm({ onSubmit: vi.fn(() => Promise.reject(new ApiError(429, "Trop d'avis aujourd'hui."))) })
    fireEvent.click(screen.getByRole('radio', { name: '2 sur 5' }))
    fireEvent.click(screen.getByRole('button', { name: 'Envoyer' }))
    expect(await screen.findByRole('alert')).toHaveTextContent("Trop d'avis aujourd'hui.")
    expect(screen.getByRole('radio', { name: '2 sur 5' })).toBeChecked()
    expect(screen.getByRole('button', { name: 'Envoyer' })).toBeEnabled()
  })

  it('initialRating = 4 : quatrième étoile cochée', () => {
    renderForm({ initialRating: 4 })
    expect(screen.getByRole('radio', { name: '4 sur 5' })).toBeChecked()
  })

  it("affiche l'action secondaire à côté d'« Envoyer »", () => {
    renderForm({ secondaryAction: <button type="button">Plus tard</button> })
    expect(screen.getByRole('button', { name: 'Plus tard' })).toBeInTheDocument()
  })
})
