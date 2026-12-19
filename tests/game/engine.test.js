import { describe, expect, it } from 'vitest'
import {
  availableOptions, checkDecision, currentStageMessages, initialSnapshot, pickNext, prepareRound
} from '../../src/core/game/engine.js'
import { loadQuest } from './load.js'

const def = (await loadQuest()).game
const zero = () => 0
const state = (over = {}) => ({
  variables: { hp: 10, gold: 5, secret: 1 },
  flags: [],
  timeline: { stageIndex: 0, count: 0 },
  drawn: [],
  ...over
})
const pickedId = (r) => (r.kind === 'event' ? r.event.id : r.kind)

describe('pickNext', () => {
  it.each([
    ['第一章的第一個事件：第一個符合的 main', state(), zero, 'a'],
    ['抽過的事件不會再出現', state({ drawn: ['a'] }), zero, 'b'],
    ['main 用完了：自由發揮', state({ drawn: ['a', 'b'] }), zero, 'free'],
    ['達到 eventsBefore：大時間點', state({ timeline: { stageIndex: 0, count: 2 } }), zero, 'm1'],
    ['最後一個階段達到 eventsBefore：結局', state({ timeline: { stageIndex: 1, count: 1 } }), zero, 'ending'],
    ['stages 限制：c 只在第二章', state({ timeline: { stageIndex: 1, count: 0 }, drawn: ['a', 'b'] }), zero, 'c'],
    ['advanced 要有旗標才出現', state({ timeline: { stageIndex: 1, count: 0 }, flags: ['brave'] }), zero, 'adv'],
  ])('%s', (_, s, random, expected) => {
    expect(pickedId(pickNext(def, s, random))).toBe(expected)
  })

  it('advanced 的機率判定沒過：退回 main', () => {
    const halfChance = { ...def, pool: def.pool.map((e) => (e.id === 'adv' ? { ...e, probability: 0.5 } : e)) }
    const s = state({ timeline: { stageIndex: 1, count: 0 }, flags: ['brave'], drawn: ['a', 'b'] })
    expect(pickedId(pickNext(halfChance, s, () => 0.4))).toBe('adv')
    expect(pickedId(pickNext(halfChance, s, () => 0.6))).toBe('c')
  })

  it('random 事件依 randomEventProbability 判定', () => {
    const withRandom = { ...def, randomEventProbability: 0.5 }
    expect(pickedId(pickNext(withRandom, state(), () => 0.1))).toBe('r')
    expect(pickedId(pickNext(withRandom, state(), () => 0.9))).toBe('b') // 0.9 × 2 個 main → 第二個
  })

  it('不符合 when 的事件不會出現', () => {
    const guarded = { ...def, pool: def.pool.map((e) => (e.id === 'a' ? { ...e, when: { path: 'hp', op: '>', value: 99 } } : e)) }
    expect(pickedId(pickNext(guarded, state(), zero))).toBe('b')
  })
})

describe('prepareRound', () => {
  it('開局回合：抽第一個事件，不計數，選項是作者寫的原文', () => {
    const { draft, state: s } = prepareRound(def, null, null, { name: 'x' }, zero)
    expect(draft.timeline).toEqual({ stageIndex: 0, count: 0 })
    expect(draft.current).toEqual({
      eventId: 'a', type: 'main',
      options: [
        { id: 'fight', label: '戰鬥', hint: '很痛', origin: 'authored' },
        { id: 'bribe', label: '丟金幣', hint: '', origin: 'authored' },
        { id: 'run', label: '逃跑', hint: '', origin: 'authored' }
      ]
    })
    expect(draft.resolved).toBeNull()
    expect(draft.settlement).toBe('pending')
    expect(s.resolving).toBeNull()
    expect(s.next.id).toBe('a')
  })

  it('回應 main 事件：計數加 1，選作者選項會加上旗標', () => {
    const opening = prepareRound(def, null, null, null, zero).draft
    const { draft } = prepareRound(def, opening, { choiceId: 'fight' }, null, zero)
    expect(draft.timeline).toEqual({ stageIndex: 0, count: 1 })
    expect(draft.flags).toEqual(['brave'])
    expect(draft.resolved).toEqual({ eventId: 'a', title: '森林的狼', choiceId: 'fight', label: '戰鬥', custom: false })
    expect(draft.current.eventId).toBe('b')
  })

  it('自訂決定不會帶來旗標', () => {
    const opening = prepareRound(def, null, null, null, zero).draft
    const { draft } = prepareRound(def, opening, { text: '我爬上樹' }, null, zero)
    expect(draft.flags).toEqual([])
    expect(draft.resolved).toMatchObject({ choiceId: null, label: '我爬上樹', custom: true })
  })

  it('回應大時間點：進入下一個階段，計數歸零', () => {
    const atMilestone = { ...initialSnapshot(def), timeline: { stageIndex: 0, count: 2 }, drawn: ['a', 'b', 'm1'], current: { eventId: 'm1', type: 'milestone', options: [] } }
    const { draft } = prepareRound(def, atMilestone, { text: '我衝上去' }, null, zero)
    expect(draft.timeline).toEqual({ stageIndex: 1, count: 0 })
    expect(draft.current.eventId).toBe('c')
  })

  it('最後一個階段結束：算出結局，沒有下一個事件', () => {
    const last = { ...initialSnapshot(def), variables: { hp: 12, gold: 9, secret: 1 }, timeline: { stageIndex: 1, count: 0 }, current: { eventId: 'c', type: 'main', options: [] } }
    const { draft, state: s } = prepareRound(def, last, { text: '敲門' }, null, zero)
    expect(draft.current).toBeNull()
    expect(draft.ending).toEqual({ id: 'good', label: '好結局', score: 12, titles: [{ id: 'rich', label: '富翁' }] })
    expect(s.ending.prompt).toBe('寫一個好結局。')
  })

  it('不會改動傳入的快照', () => {
    const opening = prepareRound(def, null, null, null, zero).draft
    const copy = structuredClone(opening)
    prepareRound(def, opening, { choiceId: 'fight' }, null, zero)
    expect(opening).toEqual(copy)
  })
})

describe('availableOptions / checkDecision', () => {
  const opening = prepareRound(def, null, null, null, zero).draft

  it('requires 不成立的選項會停用，並寫出原因', () => {
    expect(availableOptions(def, opening).find((o) => o.id === 'bribe')).toMatchObject({ disabled: true, reason: '金幣 ≥ 50' })
  })

  it.each([
    [{ choiceId: 'fight' }, null],
    [{ text: '隨便' }, null],
    [{ choiceId: 'bribe' }, 'Choice not available: 金幣 ≥ 50'],
    [{ choiceId: 'nope' }, 'Unknown choice: nope']
  ])('%j → %s', (decision, expected) => {
    expect(checkDecision(def, opening, decision)).toBe(expected)
  })

  it('遊戲結束後不能再做決定', () => {
    expect(checkDecision(def, { ...opening, current: null }, { text: 'x' })).toBe('The game has ended')
  })
})

describe('currentStageMessages', () => {
  const m = (role, summaries) => ({ role, content: '', snapshot: role === 'assistant' ? { summaries: Array(summaries).fill({}) } : null })
  const history = [m('user'), m('assistant', 0), m('user'), m('assistant', 1), m('user'), m('assistant', 1)]

  it('沒有摘要時是全部訊息；有摘要時從產生摘要的那一回合開始', () => {
    expect(currentStageMessages(history, 0)).toHaveLength(6)
    expect(currentStageMessages(history, 1)).toEqual(history.slice(2))
  })
})
