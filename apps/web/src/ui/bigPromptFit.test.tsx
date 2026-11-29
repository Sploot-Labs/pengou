// @vitest-environment jsdom
import { act, cleanup, render } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { FIT_MIN, promptSizeTier, useFitToScreen } from './bigPromptFit'

describe('promptSizeTier', () => {
  it('garde la grande taille pour une question courte', () => {
    expect(promptSizeTier('Capitale du Pérou ?')).toBe('m')
    expect(promptSizeTier('a'.repeat(60))).toBe('m')
  })

  it('réduit par paliers selon le nombre de caractères', () => {
    expect(promptSizeTier('a'.repeat(61))).toBe('l')
    expect(promptSizeTier('a'.repeat(120))).toBe('l')
    expect(promptSizeTier('a'.repeat(121))).toBe('xl')
    expect(promptSizeTier('a'.repeat(250))).toBe('xl')
    expect(promptSizeTier('a'.repeat(251))).toBe('xxl')
    expect(promptSizeTier('a'.repeat(500))).toBe('xxl')
  })

  it('compte les caractères et non les unités UTF-16', () => {
    // 60 émojis font 120 unités UTF-16 mais 60 caractères à l'écran.
    expect(promptSizeTier('🐧'.repeat(60))).toBe('m')
  })

  it('ignore les espaces de début et de fin', () => {
    expect(promptSizeTier(`   ${'a'.repeat(60)}   `)).toBe('m')
  })
})

/** Simule une page dont la hauteur du contenu suit le facteur `--prompt-fit` posé sur l'élément. */
function simulateContent(height: () => number) {
  Object.defineProperty(document.documentElement, 'scrollHeight', { configurable: true, get: height })
}

function Probe({ fitKey }: { fitKey: string }) {
  const ref = useFitToScreen<HTMLDivElement>(fitKey)
  return <div data-testid="probe" ref={ref} />
}

function fitOf(el: HTMLElement): number {
  return Number(el.style.getPropertyValue('--prompt-fit'))
}

describe('useFitToScreen', () => {
  let contentAtFullSize = 0

  beforeEach(() => {
    Object.defineProperty(window, 'innerHeight', { configurable: true, value: 800 })
    contentAtFullSize = 0
    simulateContent(() => {
      const probe = document.querySelector<HTMLElement>('[data-testid="probe"]')
      const fit = probe ? Number(probe.style.getPropertyValue('--prompt-fit') || 1) : 1
      return Math.round(contentAtFullSize * fit)
    })
  })

  afterEach(() => {
    cleanup()
    Reflect.deleteProperty(document.documentElement, 'scrollHeight')
  })

  it('laisse la taille pleine quand tout tient', () => {
    contentAtFullSize = 700
    const { getByTestId } = render(<Probe fitKey="q1" />)
    expect(fitOf(getByTestId('probe'))).toBe(1)
  })

  it('réduit jusqu’à ce que le contenu tienne dans la hauteur de l’écran', () => {
    contentAtFullSize = 1200
    const { getByTestId } = render(<Probe fitKey="q1" />)
    const fit = fitOf(getByTestId('probe'))
    expect(contentAtFullSize * fit).toBeLessThanOrEqual(800)
    // Le plus grand palier qui tient : 0.7 donnerait 840 px.
    expect(fit).toBe(0.6)
  })

  it('ne descend pas sous le plancher, même si le contenu déborde encore', () => {
    contentAtFullSize = 5000
    const { getByTestId } = render(<Probe fitKey="q1" />)
    expect(fitOf(getByTestId('probe'))).toBe(FIT_MIN)
  })

  it('repart de la taille pleine à la question suivante', () => {
    contentAtFullSize = 1200
    const { getByTestId, rerender } = render(<Probe fitKey="q1" />)
    expect(fitOf(getByTestId('probe'))).toBe(0.6)
    contentAtFullSize = 700
    rerender(<Probe fitKey="q2" />)
    expect(fitOf(getByTestId('probe'))).toBe(1)
  })

  it('recalcule quand la fenêtre change de taille', async () => {
    contentAtFullSize = 700
    const { getByTestId } = render(<Probe fitKey="q1" />)
    expect(fitOf(getByTestId('probe'))).toBe(1)
    Object.defineProperty(window, 'innerHeight', { configurable: true, value: 500 })
    await act(async () => {
      window.dispatchEvent(new Event('resize'))
      await new Promise((resolve) => requestAnimationFrame(() => resolve(null)))
    })
    expect(700 * fitOf(getByTestId('probe'))).toBeLessThanOrEqual(500)
  })

  it('recalcule quand une image de la question finit de charger', async () => {
    contentAtFullSize = 700
    const { getByTestId } = render(<Probe fitKey="q1" />)
    const probe = getByTestId('probe')
    const img = document.createElement('img')
    probe.appendChild(img)
    contentAtFullSize = 1000
    await act(async () => {
      img.dispatchEvent(new Event('load'))
      await new Promise((resolve) => requestAnimationFrame(() => resolve(null)))
    })
    expect(1000 * fitOf(probe)).toBeLessThanOrEqual(800)
  })
})
