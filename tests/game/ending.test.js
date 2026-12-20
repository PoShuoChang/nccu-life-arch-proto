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

  it('依科系、分數與數值偏向決定畢業去向（頂尖→哈佛／名校、優秀分學術／職場、失敗→7-11打工）', () => {
    const topChinese = computeEnding(
      pack.game.endings,
      { academic: 190, skills: 170, social: 150, stress: 40, money: 140, experience: 150 },
      { department: '中國文學系' }
    )
    expect(topChinese.destination.tierId).toBe('apex')
    expect(topChinese.destination.hints.join(' ')).toContain('哈佛')

    const academicChinese = computeEnding(
      pack.game.endings,
      { academic: 130, skills: 95, social: 95, stress: 50, money: 100, experience: 90 },
      { department: '中國文學系' }
    )
    expect(academicChinese.destination.tierId).toBe('elite')
    expect(academicChinese.destination.focus).toBe('academic')
    expect(academicChinese.destination.title).toContain('助教')

    const careerJournalism = computeEnding(
      pack.game.endings,
      { academic: 95, skills: 130, social: 130, stress: 50, money: 100, experience: 100 },
      { department: '新聞學系' }
    )
    expect(careerJournalism.destination.tierId).toBe('elite')
    expect(careerJournalism.destination.focus).toBe('career')
    expect(careerJournalism.destination.title).toContain('三立新聞')

    const academicCs = computeEnding(
      pack.game.endings,
      { academic: 130, skills: 100, social: 90, stress: 50, money: 100, experience: 90 },
      { department: '資訊科學系' }
    )
    expect(academicCs.destination.tierId).toBe('elite')
    expect(academicCs.destination.title).toContain('資工所')

    const failed = computeEnding(
      pack.game.endings,
      { academic: 40, skills: 30, social: 20, stress: 185, money: 10, experience: 5 },
      { department: '資訊科學系' }
    )
    expect(failed.destination.tierId).toBe('rock-bottom')
    expect(failed.destination.title).toContain('7-11')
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
