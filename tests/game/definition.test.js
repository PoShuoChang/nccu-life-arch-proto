import { describe, expect, it } from 'vitest'
import { loadQuest } from './load.js'

describe('載入遊戲規則', () => {
  it('quest 測試劇本包可以載入', async () => {
    const pack = await loadQuest()
    expect(pack.game.stages.map((s) => [s.id, s.eventsBefore, s.milestone?.id ?? null])).toEqual([
      ['s1', 2, 'm1'],
      ['s2', 1, null]
    ])
    expect(pack.game.pool.map((e) => e.id)).toEqual(['a', 'b', 'c', 'adv', 'r'])
    expect(pack.character).toHaveProperty('name')
  })

  it.each([
    ['事件 id 重複', { 'events/pool/more.yaml': '- { id: a, title: t, description: d, choices: [{ id: x, label: x }] }\n' }, 'quest/events/pool/more.yaml: 0.id: duplicate event id "a"'],
    ['不存在的階段', { 'events/pool/more.yaml': '- { id: z, title: t, description: d, stages: [s9], choices: [{ id: x, label: x }] }\n' }, 'quest/events/pool/more.yaml: 0.stages: unknown stage "s9"'],
    ['條件裡打錯變量', { 'events/pool/more.yaml': "- { id: z, title: t, description: d, when: { path: hpp, op: '>', value: 1 }, choices: [{ id: x, label: x }] }\n" }, 'quest/events/pool/more.yaml: 0.when: unknown variable "hpp"'],
    ['效果裡打錯變量', { 'events/pool/more.yaml': '- { id: z, title: t, description: d, choices: [{ id: x, label: x, effects: { mana: 1 } }] }\n' }, 'quest/events/pool/more.yaml: 0.choices.0.effects: unknown variable "mana"'],
    ['不存在的類別', { 'events/pool/more.yaml': '- { id: z, category: magic, title: t, description: d, choices: [{ id: x, label: x }] }\n' }, 'quest/events/pool/more.yaml: 0.category: unknown category "magic"'],
    ['欄位格式錯誤', { 'events/pool/more.yaml': '- { id: z, title: t, choices: [] }\n' }, 'quest/events/pool/more.yaml: 0.description'],
    ['最後一個結局有條件', { 'endings.yaml': "endings:\n  - { id: a, label: A, when: { path: score, op: '>', value: 1 }, prompt: p }\n" }, 'quest/endings.yaml: endings.0.when: the last ending is the fallback'],
    ['中間的階段沒有大時間點', { 'timeline.yaml': 'stages:\n  - { id: s1, label: A, eventsBefore: 1 }\n  - { id: s2, label: B, eventsBefore: 1 }\n' }, 'quest/timeline.yaml: stages.0.milestone: required'],
    ['缺少 endings.yaml', { 'endings.yaml': null }, 'quest/endings.yaml: file not found']
  ])('%s', async (_, overrides, message) => {
    await expect(loadQuest(overrides)).rejects.toThrow(message)
  })
})
