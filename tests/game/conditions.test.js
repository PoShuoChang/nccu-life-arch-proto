import { describe, expect, it } from 'vitest'
import { describeCondition, evaluate } from '../../src/core/game/conditions.js'

const scope = { variables: { hp: 10, gold: 0, name: 'x' }, flags: ['brave'], character: { department: '資訊科學系' } }

describe('evaluate', () => {
  it.each([
    [{ path: 'hp', op: '>=', value: 10 }, true],
    [{ path: 'hp', op: '>', value: 10 }, false],
    [{ path: 'hp', op: '<', value: 11 }, true],
    [{ path: 'hp', op: '<=', value: 9 }, false],
    [{ path: 'hp', op: '==', value: 10 }, true],
    [{ path: 'hp', op: '!=', value: 10 }, false],
    [{ path: 'missing', op: '>=', value: 0 }, false],
    [{ flag: 'brave' }, true],
    [{ flag: 'coward' }, false],
    [{ character: 'department', in: ['資訊科學系'] }, true],
    [{ character: 'department', in: ['中國文學系', '法律學系'] }, false],
    [{ and: [{ path: 'hp', op: '>=', value: 5 }, { flag: 'brave' }] }, true],
    [{ and: [{ path: 'hp', op: '>=', value: 5 }, { flag: 'coward' }] }, false],
    [{ or: [{ path: 'gold', op: '>', value: 0 }, { flag: 'brave' }] }, true],
    [{ or: [{ path: 'gold', op: '>', value: 0 }, { flag: 'coward' }] }, false],
    [undefined, true]
  ])('%j → %s', (condition, expected) => {
    expect(evaluate(condition, scope)).toBe(expected)
  })
})

describe('describeCondition', () => {
  it('用變量的顯示名稱寫出條件', () => {
    expect(
      describeCondition({ and: [{ path: 'gold', op: '>=', value: 3 }, { path: 'hp', op: '<', value: 2 }] }, { gold: '金幣' })
    ).toBe('金幣 ≥ 3，且 hp < 2')
  })
})
