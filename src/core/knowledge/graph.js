import { z } from 'zod'

/**
 * 知識圖：從知識條目的 metadata（分類、標籤、地點）建出來，放在記憶體裡。
 * 每回合用事件的 tags 和玩家輸入找種子節點，往外擴展，挑出最相關的知識條目。
 */

/** 知識條目。較舊的資料沒有 credibility / safe_as_fact，safe_as_fact 預設跟 verified 一樣。 */
export const knowledgeEntrySchema = z
  .object({
    id: z.string().min(1),
    category: z.string().min(1),
    title: z.string().min(1),
    content: z.string().min(1),
    tags: z.array(z.string()).default([]),
    locations: z.array(z.string()).default([]),
    source_type: z.string().default('unknown'),
    source_url: z.string().nullish(),
    verified: z.boolean().default(false),
    credibility: z.enum(['high', 'medium', 'low']).nullish(),
    safe_as_fact: z.boolean().optional()
  })
  .transform((e) => ({ ...e, safe_as_fact: e.safe_as_fact ?? e.verified }))

/** @typedef {z.infer<typeof knowledgeEntrySchema>} KnowledgeEntry */

/** 別名檔：節點名稱 → 其他寫法 */
export const aliasesSchema = z.record(z.string(), z.array(z.string())).default({})

/**
 * @typedef {'entry' | 'category' | 'tag' | 'location'} NodeKind
 * @typedef {{ from: string, to: string, kind: Exclude<NodeKind, 'entry'>, source: 'metadata' | 'llm' }} Edge
 *
 * @typedef {object} KnowledgeGraph
 * @property {Map<string, KnowledgeEntry>} entries  以條目 id 為鍵
 * @property {Edge[]} edges
 * @property {Map<string, Set<string>>} adjacency  節點 key → 相鄰節點 key（無向）
 * @property {Map<string, string[]>} byName  名稱或別名 → 符合的非條目節點 key
 */

const PERSONAL_SOURCES = ['anecdote', 'student_experience', 'student_anecdote', 'rumor', 'urban_legend']

/**
 * 可信度標記，規則和 nccu-life 的 trustedCampusContext 相同。
 * @param {KnowledgeEntry} entry
 * @returns {'verified_source' | 'personal_or_unverified' | 'unverified'}
 */
export function trustLabel(entry) {
  if (entry.verified) return 'verified_source'
  return PERSONAL_SOURCES.includes(entry.source_type) ? 'personal_or_unverified' : 'unverified'
}

/**
 * @param {KnowledgeEntry[]} entries
 * @param {Record<string, string[]>} [aliases]
 * @returns {KnowledgeGraph}
 */
export function buildGraph(entries, aliases = {}) {
  const graph = { entries: new Map(), edges: [], adjacency: new Map(), byName: new Map() }
  const link = (a, b) => {
    if (!graph.adjacency.has(a)) graph.adjacency.set(a, new Set())
    if (!graph.adjacency.has(b)) graph.adjacency.set(b, new Set())
    graph.adjacency.get(a).add(b)
    graph.adjacency.get(b).add(a)
  }
  const nameIndex = (name, key) => {
    const list = graph.byName.get(name) ?? []
    if (!list.includes(key)) list.push(key)
    graph.byName.set(name, list)
  }

  for (const entry of entries) {
    graph.entries.set(entry.id, entry)
    const from = `entry:${entry.id}`
    const attributes = [
      ['category', entry.category],
      ...entry.tags.map((t) => ['tag', t]),
      ...entry.locations.map((l) => ['location', l])
    ]
    for (const [kind, name] of attributes) {
      const to = `${kind}:${name}`
      graph.edges.push({ from, to, kind, source: 'metadata' })
      link(from, to)
      nameIndex(name, to)
    }
  }

  for (const [name, alternatives] of Object.entries(aliases)) {
    const keys = graph.byName.get(name) ?? []
    for (const alt of alternatives) for (const key of keys) nameIndex(alt, key)
  }
  return graph
}

/**
 * 找種子節點：tags 要完全符合節點名稱或別名；玩家輸入則是子字串比對（至少 2 個字，避免誤中）。
 *
 * @param {KnowledgeGraph} graph
 * @param {{ tags?: string[], text?: string }} query
 * @returns {string[]}  種子節點 key，已排序、不重複
 */
export function findSeeds(graph, { tags = [], text = '' }) {
  const seeds = new Set()
  for (const tag of tags) for (const key of graph.byName.get(tag) ?? []) seeds.add(key)
  if (text) {
    for (const [name, keys] of graph.byName) {
      if (name.length >= 2 && text.includes(name)) for (const key of keys) seeds.add(key)
    }
  }
  return [...seeds].sort()
}

/**
 * 從種子往外擴展，替知識條目打分數。
 * 圖只有「條目 ↔ 屬性」兩層，所以這裡的「一跳」是條目層級的：
 * 第 1 跳是直接連到種子的條目，第 2 跳是跟第 1 跳的條目共用某個屬性的條目，以此類推。
 * 每個種子對每個條目貢獻 1 / 跳數，分數加總；同分時依條目 id 排序。
 *
 * @param {KnowledgeGraph} graph
 * @param {string[]} seeds
 * @param {{ hops: number, topK: number }} options
 * @returns {{ entry: KnowledgeEntry, score: number }[]}
 */
export function rankEntries(graph, seeds, { hops, topK }) {
  const scores = new Map()
  for (const seed of seeds) {
    // BFS：節點距離 d（從屬性出發）對應條目的跳數 (d + 1) / 2
    const distance = new Map([[seed, 0]])
    let frontier = [seed]
    const maxDistance = hops * 2 - 1
    for (let d = 1; d <= maxDistance && frontier.length; d++) {
      const next = []
      for (const node of frontier) {
        for (const neighbor of graph.adjacency.get(node) ?? []) {
          if (distance.has(neighbor)) continue
          distance.set(neighbor, d)
          next.push(neighbor)
        }
      }
      frontier = next
    }
    for (const [node, d] of distance) {
      if (!node.startsWith('entry:')) continue
      const id = node.slice('entry:'.length)
      scores.set(id, (scores.get(id) ?? 0) + 1 / ((d + 1) / 2))
    }
  }
  return [...scores]
    .sort(([a, sa], [b, sb]) => sb - sa || (a < b ? -1 : a > b ? 1 : 0))
    .slice(0, topK)
    .map(([id, score]) => ({ entry: graph.entries.get(id), score }))
}
