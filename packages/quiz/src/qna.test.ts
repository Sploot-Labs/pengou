import { describe, it, expect } from 'vitest'
import { qna, parseQnaText, parseQnaVote, qnaTextKey } from './qna.js'

describe('qna', () => {
  it('payload par défaut : validé et anonyme', () => {
    expect(qna.validatePayload({})).toEqual({ moderation: 'validated', anonymous: true, voteTimeLimit: 60 })
  })
  it('refuse une durée de vote hors bornes', () => {
    expect(() => qna.validatePayload({ voteTimeLimit: 9 })).toThrow()
    expect(() => qna.validatePayload({ voteTimeLimit: 601 })).toThrow()
  })
  it('playerView ne diffuse pas le mode de modération', () => {
    expect(qna.playerView({ moderation: 'direct', anonymous: false, voteTimeLimit: 60 })).toEqual({ anonymous: false })
  })
  it('parseQnaText réduit les espaces et borne à 200 caractères', () => {
    expect(parseQnaText('  Une   question  ')).toBe('Une question')
    expect(() => parseQnaText('   ')).toThrow()
    expect(() => parseQnaText(42)).toThrow()
    expect(parseQnaText('x'.repeat(200))).toHaveLength(200)
    expect(() => parseQnaText('x'.repeat(201))).toThrow()
  })
  it('parseQnaVote refuse les doublons et plus de 3 choix', () => {
    expect(parseQnaVote(['a', 'b', 'c'])).toEqual(['a', 'b', 'c'])
    expect(() => parseQnaVote(['a', 'a'])).toThrow()
    expect(() => parseQnaVote(['a', 'b', 'c', 'd'])).toThrow()
    expect(() => parseQnaVote([])).toThrow()
  })
  it('qnaTextKey replie casse et accents', () => {
    expect(qnaTextKey('Équipe  Lyon')).toBe(qnaTextKey('equipe lyon'))
  })
  it("validateAnswer lève toujours : l'étape n'utilise pas player:answer", () => {
    expect(() => qna.validateAnswer({})).toThrow()
  })
})
