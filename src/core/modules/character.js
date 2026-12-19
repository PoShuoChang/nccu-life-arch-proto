import { z } from 'zod'

/**
 * 把玩家建立的角色資料放進 prompt。沒有角色資料時不產生片段。
 *
 * @type {import('../assembly.js').Module}
 */
export const characterModule = {
  id: 'character',
  configSchema: z.object({}),
  async beforeRequest(ctx) {
    const character = ctx.state?.character
    if (!character || !Object.keys(character).length) return []
    const fields = ctx.pack.character ?? {}
    const lines = Object.entries(character).map(([key, value]) => `- ${fields[key]?.label ?? key}：${value}`)
    return [{ role: 'system', content: `# 玩家的角色\n${lines.join('\n')}`, slot: 'before-history' }]
  }
}
