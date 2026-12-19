import { describe, expect, it } from 'vitest'
import { computeEnding } from '../../src/core/game/ending.js'
import { loadNccu } from './load.js'

// 期望值用 .ref/nccu-life 的 evaluateGraduation 算出來，確認移植後的規則一致。
const cases = [
  [{ academic: 50, skills: 35, social: 30, stress: 25, money: 100, experience: 0 }, 44, 'experienced', []],
  [{ academic: 150, skills: 130, social: 130, stress: 60, money: 120, experience: 90 }, 126, 'honors', ['campus-organizer', 'double-major', 'well-rounded']],
  [{ academic: 40, skills: 30, social: 20, stress: 185, money: 10, experience: 5 }, 30, 'experienced', ['resilient-graduate']],
  [{ academic: 110, skills: 100, social: 127, stress: 155, money: 80, experience: 85 }, 102, 'distinction', ['campus-organizer', 'well-rounded']],
  [{ academic: 200, skills: 200, social: 200, stress: 0, money: 200, experience: 200 }, 179, 'honors', ['campus-organizer', 'double-major', 'well-rounded']]
]

describe('computeEnding（nccu-life 的畢業規則）', async () => {
  const pack = await loadNccu()

  it.each(cases)('%j → %i 分、%s', (variables, score, id, titles) => {
    const ending = computeEnding(pack.game.endings, variables)
    expect(ending.score).toBe(score)
    expect(ending.id).toBe(id)
    expect(ending.titles.map((t) => t.id)).toEqual(titles)
  })
})

describe('computeEnding', () => {
  const def = {
    score: { terms: [{ variable: 'hp', weight: 1 }], penalties: [] },
    endings: [
      { id: 'a', label: 'A', when: { path: 'score', op: '>=', value: 10 }, prompt: '' },
      { id: 'b', label: 'B', when: { path: 'score', op: '>=', value: 5 }, prompt: '' },
      { id: 'z', label: 'Z', prompt: '' }
    ],
    titles: [
      { id: 't1', label: 'T1', when: { path: 'score', op: '>=', value: 1 } },
      { id: 't2', label: 'T2', when: { path: 'hp', op: '>=', value: 7 } }
    ]
  }

  it('依序挑第一個符合的結局，都不符合時落到保底；稱號可以同時拿到好幾個', () => {
    expect(computeEnding(def, { hp: 12 })).toMatchObject({ id: 'a', titles: [{ id: 't1' }, { id: 't2' }] })
    expect(computeEnding(def, { hp: 7 })).toMatchObject({ id: 'b', titles: [{ id: 't1' }, { id: 't2' }] })
    expect(computeEnding(def, { hp: 0 })).toMatchObject({ id: 'z', titles: [] })
  })
})
