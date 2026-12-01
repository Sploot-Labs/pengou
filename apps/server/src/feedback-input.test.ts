import { describe, expect, it } from 'vitest'
import { parseFeedbackInput } from './feedback-input.js'

const full = { withLangAndSource: true }

describe('parseFeedbackInput', () => {
  it.each([0, 6, 2.5, '4', null, undefined])('note %s refusée', (rating) => {
    expect(parseFeedbackInput({ rating, lang: 'fr', source: 'prompt' }, full)).toEqual({
      ok: false,
      error: 'Choisissez une note de 1 à 5.',
    })
  })

  it("un corps qui n'est pas un objet est refusé", () => {
    expect(parseFeedbackInput(null, full)).toEqual({ ok: false, error: 'Choisissez une note de 1 à 5.' })
  })

  it('commentaire : bords retirés, vide ou blanc devient null', () => {
    const ok = (comment: unknown) => parseFeedbackInput({ rating: 4, comment, lang: 'fr', source: 'prompt' }, full)
    expect(ok('  Très bien \n')).toMatchObject({ ok: true, value: { rating: 4, comment: 'Très bien' } })
    expect(ok('   ')).toMatchObject({ ok: true, value: { comment: null } })
    expect(ok('')).toMatchObject({ ok: true, value: { comment: null } })
    expect(ok(undefined)).toMatchObject({ ok: true, value: { comment: null } })
    expect(ok(null)).toMatchObject({ ok: true, value: { comment: null } })
  })

  it("un commentaire qui n'est pas du texte est refusé", () => {
    expect(parseFeedbackInput({ rating: 4, comment: 12, lang: 'fr', source: 'prompt' }, full)).toEqual({
      ok: false,
      error: 'La demande est invalide.',
    })
  })

  it('un commentaire contenant un caractère nul est refusé (PostgreSQL le rejetterait)', () => {
    for (const comment of ['\u0000', 'avant\u0000après', '  \u0000  ']) {
      expect(parseFeedbackInput({ rating: 4, comment, lang: 'fr', source: 'prompt' }, full)).toEqual({
        ok: false,
        error: 'La demande est invalide.',
      })
    }
  })

  it('2 000 émojis acceptés, 2 001 caractères refusés', () => {
    const emojis = '😀'.repeat(2000)
    expect(parseFeedbackInput({ rating: 5, comment: emojis, lang: 'fr', source: 'link' }, full)).toMatchObject({
      ok: true,
      value: { comment: emojis },
    })
    expect(parseFeedbackInput({ rating: 5, comment: 'a'.repeat(2001), lang: 'fr', source: 'link' }, full)).toEqual({
      ok: false,
      error: 'Le commentaire dépasse 2 000 caractères.',
    })
    expect(parseFeedbackInput({ rating: 5, comment: '😀'.repeat(2001), lang: 'fr', source: 'link' }, full).ok).toBe(
      false,
    )
  })

  it('langue hors LANGS ou origine email refusées', () => {
    const invalid = { ok: false, error: 'La demande est invalide.' }
    expect(parseFeedbackInput({ rating: 3, lang: 'de', source: 'prompt' }, full)).toEqual(invalid)
    expect(parseFeedbackInput({ rating: 3, lang: 'fr', source: 'email' }, full)).toEqual(invalid)
    expect(parseFeedbackInput({ rating: 3, source: 'prompt' }, full)).toEqual(invalid)
  })

  it('sans langue ni origine attendues, seuls la note et le commentaire sont rendus', () => {
    expect(
      parseFeedbackInput({ rating: 2, comment: 'x', lang: 'de', source: 'email' }, { withLangAndSource: false }),
    ).toEqual({ ok: true, value: { rating: 2, comment: 'x' } })
  })
})
