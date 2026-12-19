import { describe, expect, it } from 'vitest'
import { findSeeds } from '../../src/core/knowledge/graph.js'
import { loadKnowledgeGraph } from '../../src/core/modules/graphrag.js'
import { loadNccu } from './load.js'

// content/nccu-life 的內容檢查：作者改壞了檔案時，這裡會先失敗。
describe('content/nccu-life', async () => {
  const pack = await loadNccu()
  const def = pack.game
  const graph = await loadKnowledgeGraph(pack, 'knowledge')
  const allEvents = [...def.events.values()]

  it('通過載入器驗證：8 個學期、7 個期末大時間點', () => {
    expect(def.stages.map((s) => s.eventsBefore)).toEqual([3, 2, 3, 2, 3, 2, 3, 2])
    expect(def.stages.filter((s) => s.milestone)).toHaveLength(7)
  })

  it('不可重複的 MAIN 事件足夠應付每個階段的配額', () => {
    const quota = def.stages.reduce((sum, s) => sum + s.eventsBefore, 0)
    const mains = def.pool.filter((e) => e.type === 'main' && !e.repeatable)
    expect(mains.length).toBeGreaterThanOrEqual(quota)
    for (const stage of def.stages) {
      const eligible = mains.filter((e) => !e.stages || e.stages.includes(stage.id))
      expect(eligible.length, stage.id).toBeGreaterThanOrEqual(stage.eventsBefore)
    }
  })

  it('作者選項的參考效果都在預算內', () => {
    const over = []
    for (const event of allEvents) {
      const budget = event.type === 'advanced' ? def.effects.advancedBudget : def.effects.budget
      for (const choice of event.choices) {
        const values = Object.values(choice.effects)
        const total = values.reduce((sum, v) => sum + Math.abs(v), 0)
        if (total > budget || values.some((v) => Math.abs(v) > def.effects.perVariableLimit)) over.push(`${event.id}.${choice.id}`)
      }
    }
    expect(over).toEqual([])
  })

  it('108 筆知識條目都通過驗證', () => {
    expect(graph.entries.size).toBe(108)
  })

  it('每個事件至少有一個 tag 能對到知識圖的節點', () => {
    const unmatched = allEvents.filter((e) => !findSeeds(graph, { tags: e.tags }).length).map((e) => e.id)
    expect(unmatched).toEqual([])
  })
})
