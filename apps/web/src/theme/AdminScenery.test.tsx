// @vitest-environment jsdom
import { cleanup, render } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MotionProvider } from '../motion/index.js'
import { AdminScenery, adminAmbiance } from './AdminScenery'

describe('adminAmbiance', () => {
  it.each([
    ['home', ['/']],
    [
      'entry',
      [
        '/login',
        '/signup',
        '/forgot-password',
        '/reset-password',
        '/demo',
        '/oauth/consent',
        '/invitations/x',
        '/avis/x',
        '/desinscription/x',
        '/login/',
      ],
    ],
    ['work', ['/quizzes/x', '/library', '/sessions/x', '/workspace', '/account', '/access', '/credits', '/docs/api']],
    [null, ['/host/x', '/join', '/play', '/screen/x', '/adresse-inconnue', '/loginx']],
  ] as const)('%s', (expected, paths) => {
    for (const path of paths) expect(adminAmbiance(path), path).toBe(expected)
  })
})

describe('<AdminScenery />', () => {
  beforeEach(() => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
  })
  afterEach(() => {
    cleanup()
    vi.restoreAllMocks()
  })
  const at = (path: string) =>
    render(
      <MemoryRouter initialEntries={[path]}>
        <MotionProvider>
          <AdminScenery />
        </MotionProvider>
      </MemoryRouter>,
    ).container

  it('ne rend rien sur un écran de jeu, qui a son propre décor', () => {
    expect(at('/screen/x').querySelector('.scenery')).toBeNull()
  })

  it("pose une banquise sombre à l'accueil, aucune sur les écrans de travail", () => {
    expect(at('/').querySelector('.scenery__ice')).toHaveAttribute('data-ice', 'dark')
    cleanup()
    const work = at('/library')
    expect(work.querySelector('.scenery')).toHaveAttribute('data-ambiance', 'work')
    expect(work.querySelector('.scenery__ice')).toBeNull()
  })
})
