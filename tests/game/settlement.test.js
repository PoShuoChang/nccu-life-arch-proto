import { describe, expect, it } from 'vitest'
import { prepareRound } from '../../src/core/game/engine.js'
import {
  applySettlement, buildSettlementMessages, extractJson, parseSettlement, runSettlement, settlementInput
} from '../../src/core/game/settlement.js'
import { scriptedProvider } from '../helpers.js'
import { loadQuest } from './load.js'

const def = (await loadQuest()).game
const zero = () => 0
const opening = prepareRound(def, null, null, null, zero).draft
// 第二回合：回應 a（選 fight），下一個事件是 b
const round2 = prepareRound(def, opening, { choiceId: 'fight' }, null, zero).draft
const input2 = settlementInput(def, round2, '你和狼打了一架。', [], '我選擇：戰鬥')

describe('extractJson', () => {
  it.each([
    ['{"a":1}', { a: 1 }],
    ['好的，結果如下：\n```json\n{"a":{"b":"}"}}\n```', { a: { b: '}' } }],
    ['{壞掉 {"a":2}', { a: 2 }],
    ['沒有 JSON', null]
  ])('%s', (text, expected) => {
    expect(extractJson(text)).toEqual(expected)
  })
})

describe('parseSettlement', () => {
  it('合併選項：作者選項只拿改寫的文字，遺漏的補回原文，AI 新增的有總數上限', () => {
    const result = parseSettlement(def, input2, JSON.stringify({
      effects: { hp: -2, gold: 1 },
      successful: true,
      options: [
        { id: 'enter', label: '鑽進山洞', hint: '黑漆漆的', requires: { flag: 'x' } },
        { label: '在洞口紮營', hint: '休息一下' },
        { label: '回頭', hint: '' },
        { label: '多出來的', hint: '' }
      ]
    }))
    expect(result.effects).toEqual({ hp: -2, gold: 1 })
    expect(result.options).toEqual([
      { id: 'enter', label: '鑽進山洞', hint: '黑漆漆的', origin: 'authored' },
      { id: 'leave', label: '離開', hint: '', origin: 'authored' },
      { id: 'ai-1', label: '在洞口紮營', hint: '休息一下', origin: 'ai' },
      { id: 'ai-2', label: '回頭', hint: '', origin: 'ai' }
    ])
  })

  it.each([
    ['不是 JSON', '我拒絕', 'no JSON'],
    ['單項超出上限', { effects: { hp: -6 } }, 'exceeds ±5'],
    ['總和超出預算', { effects: { hp: -5, gold: 4 } }, 'exceeds budget 8'],
    ['不存在的變量', { effects: { mana: 1 } }, 'unknown variable "mana"'],
    ['不是整數', { effects: { hp: 1.5 } }, 'effects.hp']
  ])('%s → 失敗', (_, reply, message) => {
    expect(() => parseSettlement(def, input2, typeof reply === 'string' ? reply : JSON.stringify(reply))).toThrow(message)
  })

  it('回應大時間點時一定要有 summary', () => {
    const atMilestone = prepareRound(def, { ...round2, timeline: { stageIndex: 0, count: 2 }, current: { eventId: 'm1', type: 'milestone', options: [] }, settlement: 'settled' }, { choiceId: 'charge' }, null, zero).draft
    const input = settlementInput(def, atMilestone, '你衝了。', [], '我選擇：衝鋒')
    expect(input.summarize).toMatchObject({ stageId: 's1', label: '第一章' })
    expect(() => parseSettlement(def, input, '{"effects":{}}')).toThrow('summary')
    expect(parseSettlement(def, input, '{"effects":{},"summary":"第一章結束了。"}').summary).toBe('第一章結束了。')
  })
})

describe('自由發揮的情境', () => {
  it('沒有作者選項時，選項全部由 AI 提出，至少 2 個、最多 4 個', () => {
    const exhausted = { ...round2, timeline: { stageIndex: 0, count: 0 }, current: { eventId: 'b', type: 'main', options: [] }, drawn: ['a', 'b'], settlement: 'settled' }
    const draft = prepareRound(def, exhausted, { choiceId: 'enter' }, null, zero).draft
    expect(draft.current).toEqual({ eventId: null, type: 'free', options: [] })
    const input = settlementInput(def, draft, '你在路邊遇到一隻貓。', [], '我選擇：進去')
    expect(buildSettlementMessages(def, input)[0].content).toContain('2~4 個選項')
    expect(() => parseSettlement(def, input, '{"effects":{},"options":[{"label":"摸貓"}]}')).toThrow('options')
    const result = parseSettlement(def, input, JSON.stringify({ effects: {}, options: ['摸貓', '走開', '拍照', '餵食', '多的'].map((label) => ({ label })) }))
    expect(result.options.map((o) => [o.id, o.label, o.origin])).toEqual([
      ['ai-1', '摸貓', 'ai'], ['ai-2', '走開', 'ai'], ['ai-3', '拍照', 'ai'], ['ai-4', '餵食', 'ai']
    ])
  })
})

describe('applySettlement', () => {
  it('效果依 min/max 夾值，記錄實際的變化', () => {
    const result = { effects: { hp: 5, gold: -5 }, successful: null, options: null, summary: null }
    const low = { ...round2, variables: { hp: 18, gold: 2, secret: 1 } }
    const snapshot = applySettlement(def, low, result, input2)
    expect(snapshot.variables).toEqual({ hp: 20, gold: 0, secret: 1 })
    expect(snapshot.effects).toEqual({ hp: 2, gold: -2 })
    expect(snapshot.settlement).toBe('settled')
  })
})

describe('buildSettlementMessages', () => {
  it('包含作者的 prompt、格式說明、作者選項的參考效果', () => {
    const [system, user] = buildSettlementMessages(def, input2)
    expect(system.content).toMatch(/^You settle rounds\./)
    expect(system.content).toContain('不超過 8')
    expect(user.content).toContain('id: fight｜戰鬥：很痛（參考效果：{"hp":-2}）')
    expect(user.content).toContain('你和狼打了一架。')
  })
})

describe('runSettlement', () => {
  it('不合格就重試，重試後仍失敗就回報錯誤', async () => {
    const provider = scriptedProvider(async function* () {
      yield '{"effects":{"hp":-9}}'
    })
    const result = await runSettlement({ def, input: input2, provider, signal: new AbortController().signal })
    expect(provider.calls).toHaveLength(2)
    expect(result).toEqual({ ok: false, error: expect.stringContaining('exceeds ±5') })
  })

  it('第二次成功就採用', async () => {
    let n = 0
    const provider = scriptedProvider(async function* () {
      yield n++ === 0 ? 'oops' : '{"effects":{"hp":1},"options":[]}'
    })
    const result = await runSettlement({ def, input: input2, provider, signal: new AbortController().signal })
    expect(result.ok).toBe(true)
    expect(result.result.effects).toEqual({ hp: 1 })
  })

  it('結局回合有 destinationPlan 時，會採用 AI 生成的畢業去向；AI 未提供時退回保底', () => {
    const destinationPlan = {
      tierId: 'elite',
      tierLabel: '優秀進階出路',
      department: '新聞學系',
      focus: 'career',
      hints: ['三立新聞採訪記者'],
      prompt: '依科系給出具體媒體職位',
      title: '三立新聞採訪記者',
      detail: '保底說明'
    }
    const endingInput = { ...input2, next: null, destinationPlan }
    const draft = {
      variables: { hp: 10, gold: 5 },
      flags: [],
      timeline: { stageIndex: 0, count: 1 },
      drawn: [],
      summaries: [],
      current: null,
      resolved: input2.decision,
      effects: {},
      settlement: 'pending',
      ending: { id: 'good', label: '優良畢業', score: 105, titles: [] }
    }

    const parsed = parseSettlement(
      def,
      endingInput,
      '{"effects":{"hp":1},"destination":{"title":"三立新聞政治線記者","detail":"四年採訪經驗讓你一畢業就進駐主跑線路。"}}'
    )
    const applied = applySettlement(def, draft, parsed, endingInput)
    expect(applied.ending.destination).toEqual({
      tier: '優秀進階出路',
      title: '三立新聞政治線記者',
      detail: '四年採訪經驗讓你一畢業就進駐主跑線路。'
    })

    const fallbackParsed = parseSettlement(def, endingInput, '{"effects":{"hp":1}}')
    const fallbackApplied = applySettlement(def, draft, fallbackParsed, endingInput)
    expect(fallbackApplied.ending.destination).toEqual({
      tier: '優秀進階出路',
      title: '三立新聞採訪記者',
      detail: '保底說明'
    })
  })
})
