// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { setLang } from '../i18n/lang'
import { PlayerQna } from './PlayerQna'

function renderQna(props: Partial<Parameters<typeof PlayerQna>[0]> = {}) {
  return render(
    <PlayerQna
      anonymous
      stepView={null}
      me={null}
      submit={vi.fn(async () => ({ accepted: true }))}
      vote={vi.fn(async () => ({ accepted: true }))}
      {...props}
    />,
  )
}

describe('PlayerQna, traduction', () => {
  afterEach(() => {
    cleanup()
    setLang('fr')
  })

  it('saisie en anglais : anonymat, champ, aide et envois', () => {
    setLang('en')
    renderQna({ me: { questionId: 'q1', mine: ['Une idée'], voted: false } })
    expect(screen.getByText('Your submission is anonymous')).toBeTruthy()
    expect(screen.getByLabelText('Your submission')).toBeTruthy()
    expect(screen.getByText('Up to 3 submissions')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Send' })).toBeTruthy()
    expect(screen.getByRole('heading', { name: 'Your submissions' })).toBeTruthy()
  })

  it('affiche telle quelle la raison du refus, déjà traduite par le serveur', async () => {
    setLang('en')
    const submit = vi.fn(async () => ({ accepted: false, reason: 'submission already sent' }))
    renderQna({ anonymous: false, submit })
    expect(screen.getByText('Your nickname will be shown with your submission')).toBeTruthy()
    fireEvent.change(screen.getByLabelText('Your submission'), { target: { value: 'Encore' } })
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Send' }))
    })
    expect(screen.getByRole('alert').textContent).toBe('submission already sent')
  })

  it('vote et attente en anglais, puis retraduction en espagnol', () => {
    setLang('en')
    const { rerender } = renderQna({
      stepView: { questionId: 'q1', step: 'vote', items: [{ id: 'a', text: 'Texte' }], maxVotes: 3 },
    })
    expect(screen.getByText('Pick up to 3 submissions')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Submit' })).toBeTruthy()
    rerender(
      <PlayerQna
        anonymous
        stepView={{ questionId: 'q1', step: 'prepare', items: [], maxVotes: 3 }}
        me={null}
        submit={vi.fn()}
        vote={vi.fn()}
      />,
    )
    expect(screen.getByText('Voting is about to start, keep your phone handy.')).toBeTruthy()
    act(() => setLang('es'))
    expect(screen.getByRole('heading', { name: '¡Gracias!' })).toBeTruthy()
    expect(screen.getByText('La votación va a empezar, ten el móvil a mano.')).toBeTruthy()
  })
})
