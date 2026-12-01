import { describe, expect, it } from 'vitest'
import { feedbackCsv } from './feedback-csv.js'

const base = {
  createdAt: new Date('2026-12-02T08:00:00Z'),
  rating: 4,
  comment: 'Super',
  lang: 'fr' as const,
  source: 'email' as const,
  authorName: 'Camille',
  authorEmail: 'c@ex.org',
}

describe('feedbackCsv', () => {
  it('écrit un en-tête date,note,commentaire,langue,origine,nom,email puis une ligne par avis', () => {
    const csv = feedbackCsv([base])
    expect(csv.trim().split(/\r?\n/)).toEqual([
      'date,note,commentaire,langue,origine,nom,email',
      '2026-12-02T08:00:00.000Z,4,Super,fr,email,Camille,c@ex.org',
    ])
  })

  it('neutralise un commentaire qui commence par = et garde la note numérique', () => {
    const csv = feedbackCsv([{ ...base, comment: '=1+1', rating: 5 }])
    expect(csv).toContain(`,5,"'=1+1",`)
  })

  it('laisse la cellule vide quand le commentaire est nul', () => {
    const csv = feedbackCsv([{ ...base, comment: null }])
    expect(csv).toContain('2026-12-02T08:00:00.000Z,4,,fr,')
  })

  it("n'écrit que l'en-tête sans avis", () => {
    expect(feedbackCsv([]).trim()).toBe('date,note,commentaire,langue,origine,nom,email')
  })
})
