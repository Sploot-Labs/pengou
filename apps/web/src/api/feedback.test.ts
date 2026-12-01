import { afterEach, describe, expect, it, vi } from 'vitest'
import { setLang } from '../i18n/lang'
import {
  dismissFeedbackPrompt,
  fetchEmailFeedbackState,
  fetchFeedbackStatus,
  sendEmailFeedback,
  sendFeedback,
  unsubscribeEmails,
} from './feedback'

const fetchMock = vi.fn()
vi.stubGlobal('fetch', fetchMock)

function reply(status: number, body?: unknown) {
  fetchMock.mockResolvedValueOnce(new Response(body === undefined ? null : JSON.stringify(body), { status }))
}

afterEach(() => {
  fetchMock.mockReset()
  setLang('fr')
})

describe('api/feedback', () => {
  it('status, dismiss et envoi (avec la langue)', async () => {
    reply(200, { prompt: true })
    await expect(fetchFeedbackStatus()).resolves.toEqual({ prompt: true })
    expect(fetchMock.mock.calls[0][0]).toBe('/api/feedback/status')

    reply(204)
    await dismissFeedbackPrompt()
    expect(fetchMock.mock.calls[1][0]).toBe('/api/feedback/dismiss')
    expect(fetchMock.mock.calls[1][1].method).toBe('POST')

    setLang('es')
    reply(201, { ok: true })
    await sendFeedback({ rating: 4, comment: 'Bien', source: 'link' })
    expect(JSON.parse(fetchMock.mock.calls[2][1].body)).toEqual({
      rating: 4,
      comment: 'Bien',
      lang: 'es',
      source: 'link',
    })
  })

  it("état d'un jeton : 404 devient unknown, les autres erreurs remontent", async () => {
    reply(200, { state: 'used' })
    await expect(fetchEmailFeedbackState('a/b')).resolves.toBe('used')
    expect(fetchMock.mock.calls[0][0]).toBe('/api/feedback/email/a%2Fb')
    reply(404, { error: 'Introuvable.' })
    await expect(fetchEmailFeedbackState('x')).resolves.toBe('unknown')
    reply(500, { error: 'Oups' })
    await expect(fetchEmailFeedbackState('x')).rejects.toMatchObject({ status: 500 })
  })

  it('envoi par jeton et désinscription (jeton encodé en paramètre)', async () => {
    reply(201, { ok: true })
    await sendEmailFeedback('tok', { rating: 5, comment: '' })
    expect(fetchMock.mock.calls[0][0]).toBe('/api/feedback/email/tok')
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({ rating: 5, comment: '' })
    reply(204)
    await unsubscribeEmails('a+b/c=')
    expect(fetchMock.mock.calls[1][0]).toBe('/api/emails/unsubscribe?token=a%2Bb%2Fc%3D')
    expect(fetchMock.mock.calls[1][1].body).toBeUndefined()
  })
})
