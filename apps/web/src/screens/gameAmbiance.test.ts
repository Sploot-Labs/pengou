import { describe, expect, it } from 'vitest'
import { bigScreenAmbiance, HOST_SCENERY, JOIN_SCENERY, playerScenery } from './gameAmbiance'

describe('bigScreenAmbiance', () => {
  it('suit la phase de la partie', () => {
    expect(bigScreenAmbiance('lobby', null)).toBe('lobby')
    for (const phase of ['reading', 'question', 'scoreboard'] as const)
      expect(bigScreenAmbiance(phase, 'mcq')).toBe('question')
    expect(bigScreenAmbiance('podium', 'mcq')).toBe('podium')
  })

  it('réserve le ciel vert aux questions qui ont une bonne réponse', () => {
    for (const type of ['mcq', 'truefalse', 'text', 'slider'] as const)
      expect(bigScreenAmbiance('reveal', type)).toBe('reveal')
    for (const type of ['wordcloud', 'poll', 'qna', null] as const)
      expect(bigScreenAmbiance('reveal', type)).toBe('question')
  })
})

describe('playerScenery', () => {
  it("l'attente a déjà sa banquise : elle ne reçoit que le ciel", () => {
    expect(playerScenery('waiting')).toEqual({ ambiance: 'lobby', ice: 'none' })
  })

  it('pendant la partie, le ciel ne dit rien du résultat', () => {
    for (const phase of ['reading', 'question', 'answered', 'result'] as const)
      expect(playerScenery(phase)).toEqual({ ambiance: 'question', ice: 'light' })
    expect(playerScenery('podium')).toEqual({ ambiance: 'podium', ice: 'light' })
  })
})

it('« Rejoindre » annonce le salon, le pilotage reste un écran de travail', () => {
  expect(JOIN_SCENERY).toEqual({ ambiance: 'lobby', ice: 'dark' })
  expect(HOST_SCENERY).toEqual({ ambiance: 'question', ice: 'light', iceLevel: 'low' })
})
