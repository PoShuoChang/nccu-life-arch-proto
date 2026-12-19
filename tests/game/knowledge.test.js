import { describe, expect, it } from 'vitest'
import { buildGraph, findSeeds, knowledgeEntrySchema, rankEntries, trustLabel } from '../../src/core/knowledge/graph.js'

const entry = (id, tags, extra = {}) =>
  knowledgeEntrySchema.parse({ id, category: 'c', title: id, content: id, tags, ...extra })

// A —狼— B —山— C；D 單獨連到「湖」
const graph = buildGraph(
  [entry('A', ['狼']), entry('B', ['狼', '山']), entry('C', ['山']), entry('D', ['湖'], { category: 'other' })],
  { 狼: ['野狼'] }
)

describe('buildGraph', () => {
  it('每個條目連到它的分類和標籤，邊帶 source', () => {
    expect(graph.edges).toContainEqual({ from: 'entry:A', to: 'tag:狼', kind: 'tag', source: 'metadata' })
    expect(graph.edges).toContainEqual({ from: 'entry:A', to: 'category:c', kind: 'category', source: 'metadata' })
  })
})

describe('findSeeds', () => {
  it('tags 完全符合名稱或別名；文字用子字串比對', () => {
    expect(findSeeds(graph, { tags: ['野狼'] })).toEqual(['tag:狼'])
    expect(findSeeds(graph, { tags: ['狼群'] })).toEqual([])
    expect(findSeeds(graph, { text: '我看到一隻野狼在湖邊' })).toEqual(['tag:狼'])
  })
})

describe('rankEntries', () => {
  it('第 1 跳 1 分、第 2 跳 0.5 分；多個種子的分數相加', () => {
    // 只用「狼」：A、B 第 1 跳；C 透過 B 的「山」是第 2 跳
    expect(rankEntries(graph, ['tag:狼'], { hops: 1, topK: 9 }).map((r) => [r.entry.id, r.score])).toEqual([
      ['A', 1], ['B', 1]
    ])
    const two = rankEntries(graph, ['tag:狼'], { hops: 2, topK: 9 }).map((r) => [r.entry.id, r.score])
    expect(two.slice(0, 2)).toEqual([['A', 1], ['B', 1]])
    expect(two).toContainEqual(['C', 0.5])
    expect(rankEntries(graph, ['tag:狼', 'tag:山'], { hops: 1, topK: 1 }).map((r) => [r.entry.id, r.score])).toEqual([['B', 2]])
  })

  it('同分時依 id 排序，取前 topK 筆', () => {
    expect(rankEntries(graph, ['tag:狼'], { hops: 1, topK: 1 }).map((r) => r.entry.id)).toEqual(['A'])
  })
})

describe('trustLabel', () => {
  it.each([
    [{ verified: true, source_type: 'rumor' }, 'verified_source'],
    [{ verified: false, source_type: 'urban_legend' }, 'personal_or_unverified'],
    [{ verified: false, source_type: 'news' }, 'unverified']
  ])('%j → %s', (fields, expected) => {
    expect(trustLabel(entry('X', [], fields))).toBe(expected)
  })

  it('舊資料沒有 safe_as_fact 時跟 verified 一樣', () => {
    expect(entry('X', [], { verified: true }).safe_as_fact).toBe(true)
    expect(entry('X', [], { verified: true, safe_as_fact: false }).safe_as_fact).toBe(false)
  })
})
