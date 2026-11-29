// @vitest-environment jsdom
import { act, cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { setLang } from '../../i18n/lang'
import type { QnaScreenView } from '../../realtime/contracts'
import { BigQna } from './BigQna'

function view(over: Partial<QnaScreenView> = {}): QnaScreenView {
  return { questionId: 'q1', step: 'collect', received: 0, voters: 0, total: 0, cursor: 0, items: [], ...over }
}

const items = (n: number) =>
  Array.from({ length: n }, (_, i) => ({ id: `i${i}`, text: `Texte ${i + 1}`, nickname: null, votes: n - i }))

describe('BigQna, traduction', () => {
  afterEach(() => {
    cleanup()
    setLang('fr')
  })

  it('saisie en anglais : badge, adresse et compteur au pluriel de la langue', () => {
    setLang('en')
    const { rerender } = render(<BigQna prompt="Vos questions" view={view({ received: 0 })} pin="482913" />)
    expect(screen.getByText('Audience submissions')).toBeTruthy()
    expect(screen.getByText(`Go to ${window.location.host}, code 482913`)).toBeTruthy()
    // En anglais, 0 prend le pluriel (en français, le singulier).
    expect(screen.getByText('submissions received')).toBeTruthy()
    rerender(<BigQna prompt="Vos questions" view={view({ received: 1 })} pin="482913" />)
    expect(screen.getByText('submission received')).toBeTruthy()
  })

  it('saisie directe en anglais : « and N more » et compteur', () => {
    setLang('en')
    render(<BigQna prompt="Vos questions" view={view({ received: 7, items: items(7) })} pin="482913" />)
    expect(screen.getByText('and 2 more')).toBeTruthy()
    expect(screen.getByText('7 submissions received')).toBeTruthy()
  })

  it('vote puis classement en anglais, et retraduction en espagnol', () => {
    setLang('en')
    const { rerender } = render(
      <BigQna prompt="Vos questions" view={view({ step: 'vote', voters: 1, total: 9, items: items(8) })} pin="" />,
    )
    expect(screen.getByText('Page 1 of 2')).toBeTruthy()
    expect(screen.getByText('1 voter out of 9')).toBeTruthy()
    rerender(<BigQna prompt="Vos questions" view={view({ step: 'ranking', items: items(2) })} pin="" />)
    expect(screen.getByText('2 votes')).toBeTruthy()
    expect(screen.getByText('1 vote')).toBeTruthy()
    act(() => setLang('es'))
    expect(screen.getByText('2 votos')).toBeTruthy()
    rerender(<BigQna prompt="Vos questions" view={view({ step: 'prepare' })} pin="" />)
    expect(screen.getByText('El envío de propuestas ha terminado')).toBeTruthy()
    expect(screen.getByText('La votación empezará pronto')).toBeTruthy()
  })
})
