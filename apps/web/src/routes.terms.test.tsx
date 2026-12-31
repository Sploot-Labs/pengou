// @vitest-environment jsdom
import { act, cleanup, render, screen } from '@testing-library/react'
import { RouterProvider } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { router } from './routes'

const TERMS_REQUIRED = { error: "Acceptez les conditions d'utilisation.", code: 'TERMS_ACCEPTANCE_REQUIRED' }

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })

/** Serveur d'un hôte qui n'a pas accepté les CGU courantes : tout est refusé, sauf la session et le compte. */
async function pendingTermsServer(input: RequestInfo | URL): Promise<Response> {
  const path = new URL(String(input), 'http://localhost').pathname
  if (path === '/api/me') {
    return json(200, {
      user: { id: 'u1', name: 'Hôte', email: 'hote@example.org', emailVerified: true },
      termsAcceptanceRequired: true,
    })
  }
  if (path === '/api/account/deletion') {
    return json(200, {
      spaces: [],
      liveSessions: [],
      signupClosed: false,
      leftContent: { kept: { quizzes: 0, sessions: 0 }, deleted: { quizzes: 0, sessions: 0 } },
      hasPassword: true,
      singleSpace: false,
    })
  }
  return json(403, TERMS_REQUIRED)
}

// Les vraies routes, pas une copie : c'est la déclaration de `/account` qui est vérifiée ici.
describe('routes avec des CGU en attente', () => {
  beforeEach(() => {
    vi.stubGlobal('fetch', vi.fn(pendingTermsServer))
  })
  afterEach(() => {
    cleanup()
    vi.unstubAllGlobals()
  })

  async function open(path: string) {
    await act(() => router.navigate(path))
    render(<RouterProvider router={router} />)
  }

  it('« Mon compte » reste accessible, suppression comprise', async () => {
    await open('/account')
    expect(await screen.findByRole('heading', { level: 1, name: 'Mon compte' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Télécharger mes données' })).toBeInTheDocument()
    expect(await screen.findByRole('button', { name: 'Supprimer définitivement' })).toBeInTheDocument()
  })

  it.each(['/workspace', '/access'])("%s laisse place à l'écran d'acceptation", async (path) => {
    await open(path)
    expect(
      await screen.findByRole('heading', { level: 1, name: "Les conditions d'utilisation ont changé" }),
    ).toBeInTheDocument()
    expect(screen.queryByRole('navigation')).not.toBeInTheDocument()
  })
})
