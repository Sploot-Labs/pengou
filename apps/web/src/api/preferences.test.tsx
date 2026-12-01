// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { getLang, setLang } from '../i18n/lang'
import type { User } from './auth'
import { browserTimeZone, usePreferencesSync } from './preferences'

const fetchMock = vi.fn()

function user(extra: Partial<User> = {}): User {
  return { id: 'u', email: 'a@b.fr', emailVerified: true, ...extra }
}

function patchCalls() {
  return fetchMock.mock.calls.filter(([, init]) => init?.method === 'PATCH')
}

describe('browserTimeZone', () => {
  it('renvoie le fuseau du navigateur', () => {
    expect(browserTimeZone()).toBe(Intl.DateTimeFormat().resolvedOptions().timeZone)
  })

  it('renvoie null si Intl est indisponible', () => {
    const spy = vi.spyOn(Intl, 'DateTimeFormat').mockImplementation(() => {
      throw new Error('indisponible')
    })
    expect(browserTimeZone()).toBeNull()
    spy.mockRestore()
  })
})

describe('usePreferencesSync', () => {
  beforeEach(() => {
    fetchMock.mockReset()
    fetchMock.mockResolvedValue(new Response(null, { status: 204 }))
    vi.stubGlobal('fetch', fetchMock)
    setLang('fr')
  })
  afterEach(() => {
    cleanup()
    vi.unstubAllGlobals()
  })

  it('connecté avec des valeurs identiques : aucun appel', async () => {
    renderHook(() => usePreferencesSync(user({ lang: getLang(), timeZone: browserTimeZone() }), false))
    await Promise.resolve()
    expect(patchCalls()).toHaveLength(0)
  })

  it('langue ou fuseau différents : un PATCH avec les deux valeurs', async () => {
    renderHook(() => usePreferencesSync(user({ lang: 'en', timeZone: browserTimeZone() }), false))
    await waitFor(() => expect(patchCalls()).toHaveLength(1))
    const [url, init] = patchCalls()[0]
    expect(url).toBe('/api/me/preferences')
    expect(JSON.parse(init.body as string)).toEqual({ lang: 'fr', timeZone: browserTimeZone() })
  })

  it('compte sans valeur enregistrée : un PATCH', async () => {
    renderHook(() => usePreferencesSync(user({ lang: null, timeZone: null }), false))
    await waitFor(() => expect(patchCalls()).toHaveLength(1))
  })

  it('compte anonyme, ou CGU à revalider : aucun appel', async () => {
    renderHook(() => usePreferencesSync(user({ isAnonymous: true }), false))
    renderHook(() => usePreferencesSync(user(), true))
    renderHook(() => usePreferencesSync(null, false))
    await Promise.resolve()
    act(() => setLang('es'))
    expect(patchCalls()).toHaveLength(0)
  })

  it('setLang pendant la session : PATCH { lang }', async () => {
    renderHook(() => usePreferencesSync(user({ lang: 'fr', timeZone: browserTimeZone() }), false))
    expect(patchCalls()).toHaveLength(0)
    act(() => setLang('en'))
    await waitFor(() => expect(patchCalls()).toHaveLength(1))
    expect(JSON.parse(patchCalls()[0][1].body as string)).toEqual({ lang: 'en' })
  })

  it('échec du PATCH : avalé, aucune erreur rendue', async () => {
    fetchMock.mockResolvedValue(new Response('{"error":"boom"}', { status: 500 }))
    const unhandled = vi.fn()
    process.on('unhandledRejection', unhandled)
    renderHook(() => usePreferencesSync(user({ lang: 'en', timeZone: null }), false))
    await waitFor(() => expect(patchCalls()).toHaveLength(1))
    await new Promise((r) => setTimeout(r, 10))
    process.off('unhandledRejection', unhandled)
    expect(unhandled).not.toHaveBeenCalled()
  })
})
