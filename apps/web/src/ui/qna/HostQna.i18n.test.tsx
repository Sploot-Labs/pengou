// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { setLang } from '../../i18n/lang'
import type { QnaHostView } from '../../realtime/contracts'
import { HostQna } from './HostQna'

function view(over: Partial<QnaHostView> = {}): QnaHostView {
  return {
    questionId: 'q1',
    step: 'collect',
    moderation: 'validated',
    anonymous: true,
    received: 2,
    voters: 0,
    total: 12,
    keptCount: 1,
    cursor: 0,
    items: [
      { id: 'a', text: 'Pourquoi ?', nickname: null, decision: 'pending' },
      { id: 'b', text: 'Comment ?', nickname: null, decision: 'kept' },
    ],
    ...over,
  }
}

describe('HostQna, traduction', () => {
  afterEach(() => {
    cleanup()
    setLang('fr')
    vi.restoreAllMocks()
  })

  it('saisie en anglais : compteur, états et commandes', () => {
    setLang('en')
    render(<HostQna view={view()} run={vi.fn()} />)
    expect(screen.getByText('2 submissions received')).toBeTruthy()
    expect(screen.getByText('Pending')).toBeTruthy()
    expect(screen.getByText('Kept')).toBeTruthy()
    expect(screen.getAllByRole('button', { name: 'Keep' })).toHaveLength(2)
    expect(screen.getAllByRole('button', { name: 'Remove' })).toHaveLength(2)
    expect(screen.getByRole('button', { name: 'Close submissions' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Skip' })).toBeTruthy()
  })

  it("préparation en anglais, avec la confirmation traduite quand rien n'est retenu", () => {
    setLang('en')
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false)
    const run = vi.fn()
    render(<HostQna view={view({ step: 'prepare', keptCount: 0 })} run={run} />)
    expect(screen.getByText('0 of 2 kept')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Keep all' })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Open the vote' }))
    expect(confirm).toHaveBeenCalledWith(
      'No submission is kept: the vote will be skipped and the submissions lost. Continue?',
    )
    expect(run).not.toHaveBeenCalled()
  })

  it('vote puis classement en anglais, puis retraduction en espagnol', () => {
    setLang('en')
    const { rerender } = render(<HostQna view={view({ step: 'vote', voters: 1 })} run={vi.fn()} />)
    expect(screen.getByText('1 voter out of 12')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Close the vote' })).toBeTruthy()
    rerender(
      <HostQna
        view={view({
          step: 'ranking',
          items: [
            { id: 'a', text: 'Pourquoi ?', nickname: null, decision: 'kept', votes: 3 },
            { id: 'b', text: 'Comment ?', nickname: null, decision: 'kept', votes: 1 },
          ],
        })}
        run={vi.fn()}
      />,
    )
    expect(screen.getByText('Submission 1 of 2')).toBeTruthy()
    expect(screen.getByText('3 votes')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Next' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Continue the quiz' })).toBeTruthy()
    act(() => setLang('es'))
    expect(screen.getByText('Propuesta 1 de 2')).toBeTruthy()
    expect(screen.getByText('3 votos')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Siguiente' })).toBeTruthy()
  })
})
