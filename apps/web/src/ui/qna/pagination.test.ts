import { describe, expect, it } from 'vitest'
import { clampPage, pageCount, pageForCursor, QNA_PAGE_ROTATION_MS, QNA_PAGE_SIZE } from './pagination'

describe('pagination des propositions', () => {
  it('fixe 5 lignes par page et 8 s de rotation', () => {
    expect(QNA_PAGE_SIZE).toBe(5)
    expect(QNA_PAGE_ROTATION_MS).toBe(8000)
  })

  it('pageForCursor renvoie la page qui contient la ligne en cours', () => {
    expect(pageForCursor(0, 8)).toBe(0)
    expect(pageForCursor(7, 8)).toBe(0)
    expect(pageForCursor(8, 8)).toBe(1)
    expect(pageForCursor(9, 8)).toBe(1)
    expect(pageForCursor(-3, 8)).toBe(0)
  })

  it('pageCount vaut 0 pour une liste vide', () => {
    expect(pageCount(0)).toBe(0)
    expect(pageCount(1)).toBe(1)
    expect(pageCount(5)).toBe(1)
    expect(pageCount(6)).toBe(2)
  })

  it('clampPage ne sort jamais de la liste', () => {
    expect(clampPage(2, 9)).toBe(1)
    expect(clampPage(-1, 9)).toBe(0)
    expect(clampPage(5, 0)).toBe(0)
  })
})
