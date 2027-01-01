// @vitest-environment jsdom
import { render } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { MotionProvider } from './motion/index.js'
import { SceneRoute } from './routes'

it('SceneRoute pose le décor demandé dans la scène, et aucun sans demande', () => {
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
  const { container, rerender } = render(
    <MotionProvider>
      <SceneRoute scenery={{ ambiance: 'lobby', ice: 'dark' }}>écran</SceneRoute>
    </MotionProvider>,
  )
  expect(container.querySelector('[data-theme="scene"] > .scenery')).toHaveAttribute('data-ambiance', 'lobby')
  rerender(
    <MotionProvider>
      <SceneRoute>écran</SceneRoute>
    </MotionProvider>,
  )
  expect(container.querySelector('.scenery')).toBeNull()
})
