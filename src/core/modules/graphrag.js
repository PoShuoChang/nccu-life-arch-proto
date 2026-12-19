import { z } from 'zod'
import { aliasesSchema, buildGraph, findSeeds, knowledgeEntrySchema, rankEntries, trustLabel } from '../knowledge/graph.js'

const configSchema = z.object({
  /** 從種子往外擴展幾跳（條目層級） */
  hops: z.number().int().min(1).max(4).default(2),
  /** 最多放幾筆知識條目 */
  topK: z.number().int().min(1).max(20).default(5),
  /** 知識條目所在的資料夾 */
  knowledgeDir: z.string().default('knowledge')
})

/** 每個劇本包物件只建一次圖。 */
const cache = new WeakMap()

/**
 * 讀取劇本包裡的知識條目和別名，建出知識圖。
 *
 * @param {import('../pack.js').Pack} pack
 * @param {string} dir
 * @returns {Promise<import('../knowledge/graph.js').KnowledgeGraph>}
 */
export async function loadKnowledgeGraph(pack, dir) {
  const files = (await pack.listFiles(dir)).filter((f) => f.endsWith('.json')).sort()
  const entries = []
  for (const file of files) {
    const parsed = z.array(knowledgeEntrySchema).safeParse(JSON.parse(await pack.readText(`${dir}/${file}`)))
    if (!parsed.success) {
      const issue = parsed.error.issues[0]
      throw new Error(`${pack.id}/${dir}/${file}: ${issue.path.join('.')}: ${issue.message}`)
    }
    entries.push(...parsed.data)
  }
  const aliasFile = (await pack.listFiles(dir)).includes('aliases.yaml')
    ? aliasesSchema.parse(await pack.readYaml(`${dir}/aliases.yaml`))
    : {}
  return buildGraph(entries, aliasFile)
}

/**
 * 從知識圖檢索跟這回合有關的知識條目，附上可信度標記後放進 prompt。
 * 種子：玩家回應的事件和下一個事件的 tags，加上玩家輸入裡出現的節點名稱。
 *
 * @type {import('../assembly.js').Module}
 */
export const graphragModule = {
  id: 'graphrag',
  configSchema,
  async beforeRequest(ctx, config) {
    const state = ctx.state
    if (!state) return []

    let graphs = cache.get(ctx.pack)
    if (!graphs) cache.set(ctx.pack, (graphs = new Map()))
    if (!graphs.has(config.knowledgeDir)) graphs.set(config.knowledgeDir, loadKnowledgeGraph(ctx.pack, config.knowledgeDir))
    const graph = await graphs.get(config.knowledgeDir)

    const tags = [...(state.resolving?.event?.tags ?? []), ...(state.next?.tags ?? [])]
    const seeds = findSeeds(graph, { tags, text: ctx.input })
    if (!seeds.length) return []
    const ranked = rankEntries(graph, seeds, config)
    if (!ranked.length) return []

    const lines = ranked.map(({ entry }) => {
      const source = entry.source_url ? `（來源：${entry.source_url}）` : ''
      return `- [${trustLabel(entry)}] ${entry.title}（${entry.category}）：${entry.content}${source}`
    })
    return [
      {
        role: 'system',
        content:
          '# 相關的背景知識\n' +
          '以下資料只在相關時自然融入，不要寫成百科。標記 verified_source 的可以當成事實；' +
          'personal_or_unverified 和 unverified 只能寫成「聽說」「傳說」或個人經驗，不能當成已證實的事。\n' +
          lines.join('\n'),
        slot: 'before-history'
      }
    ]
  }
}
