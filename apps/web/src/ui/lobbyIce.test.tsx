// @vitest-environment jsdom
import { cleanup, render } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { useLobbyIce } from './lobbyIce'

function Probe({ count }: { count: number }) {
  const { ref, level } = useLobbyIce(count)
  return (
    <div data-testid="lobby" ref={ref}>
      {level}
    </div>
  )
}

describe('useLobbyIce', () => {
  let content = 0
  const levels: (string | undefined)[] = []
  beforeEach(() => {
    levels.length = 0
    Object.defineProperty(window, 'innerHeight', { configurable: true, value: 720 })
    // La page est plus haute quand la banquise l'est : 36px d'écart entre les deux niveaux.
    Object.defineProperty(document.documentElement, 'scrollHeight', {
      configurable: true,
      get: () => {
        const level = document.querySelector<HTMLElement>('[data-testid="lobby"]')?.dataset.ice
        levels.push(level)
        return content + (level === 'high' ? 36 : 0)
      },
    })
  })
  afterEach(() => {
    cleanup()
    Reflect.deleteProperty(document.documentElement, 'scrollHeight')
  })

  it('haute quand tout tient, basse quand la liste déborde, haute à nouveau quand elle raccourcit', () => {
    content = 600
    const { getByTestId, rerender } = render(<Probe count={8} />)
    const lobby = getByTestId('lobby')
    expect([lobby.textContent, lobby.dataset.ice]).toEqual(['high', 'high'])
    content = 700 // tient au niveau bas, pas au niveau haut
    rerender(<Probe count={60} />)
    expect([lobby.textContent, lobby.dataset.ice]).toEqual(['low', 'low'])
    content = 600
    rerender(<Probe count={7} />)
    expect([lobby.textContent, lobby.dataset.ice]).toEqual(['high', 'high'])
  })

  it("mesure toujours au niveau haut, pour ne pas osciller d'un niveau à l'autre", () => {
    content = 700
    const { rerender } = render(<Probe count={60} />)
    rerender(<Probe count={61} />)
    expect(new Set(levels)).toEqual(new Set(['high']))
  })
})
