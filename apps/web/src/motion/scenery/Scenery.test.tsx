// @vitest-environment jsdom
import { act, render } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MotionProvider } from '../MotionProvider.js'
import type { Ambiance } from './ambiances.js'
import { Scenery } from './Scenery.js'

const scene = (ambiance: Ambiance, props: Partial<Parameters<typeof Scenery>[0]> = {}) => (
  <MotionProvider>
    <Scenery ambiance={ambiance} ice="light" {...props} />
  </MotionProvider>
)
const skies = (root: HTMLElement) => [...root.querySelectorAll('canvas')].map((c) => c.dataset.ambiance)

describe('<Scenery />', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
  })
  afterEach(() => {
    vi.useRealTimers()
    vi.restoreAllMocks()
  })

  it("est décoratif, et s'affiche même sans canvas disponible", () => {
    const { container } = render(scene('lobby', { penguins: true }))
    const root = container.querySelector('.scenery')
    expect(root).toHaveAttribute('aria-hidden', 'true')
    expect(root?.textContent).toBe('')
    expect(skies(container)).toEqual(['lobby'])
    expect(container.querySelectorAll('.scenery__penguin')).toHaveLength(3)
  })

  it('peint le ciel une seule fois par ambiance', () => {
    const putImageData = vi.fn()
    const createImageData = (w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4) })
    vi.mocked(HTMLCanvasElement.prototype.getContext).mockReturnValue({ putImageData, createImageData } as never)
    const { rerender } = render(scene('question'))
    rerender(scene('question', { iceLevel: 'low' }))
    expect(putImageData).toHaveBeenCalledTimes(1)
    rerender(scene('reveal'))
    expect(putImageData).toHaveBeenCalledTimes(2)
  })

  it("après des phases enchaînées, il ne reste que l'aurore de la dernière", () => {
    const { container, rerender } = render(scene('lobby'))
    for (const next of ['question', 'reveal', 'podium'] as const) {
      act(() => vi.advanceTimersByTime(100))
      rerender(scene(next))
    }
    expect(skies(container)).toHaveLength(4)
    act(() => vi.advanceTimersByTime(1000))
    expect(skies(container)).toEqual(['podium'])
  })

  it('en mouvement réduit, change de ciel immédiatement', () => {
    vi.spyOn(window, 'matchMedia').mockImplementation(
      (query) =>
        ({ matches: query.includes('reduce'), addEventListener: vi.fn(), removeEventListener: vi.fn() }) as never,
    )
    const { container, rerender } = render(scene('lobby'))
    rerender(scene('question'))
    expect(skies(container)).toEqual(['question'])
  })

  it('sans banquise, ni glace ni manchots', () => {
    const { container } = render(scene('work', { ice: 'none', penguins: true }))
    expect(container.querySelector('.scenery__ice')).toBeNull()
    expect(container.querySelector('.scenery__penguin')).toBeNull()
  })
})
