import { z } from 'zod'

/**
 * 把目前的變量數值放進 prompt，讓敘事反映角色的狀態。
 * 不要求 LLM 輸出任何格式；數值的變化由回合結算決定。
 *
 * @type {import('../assembly.js').Module}
 */
export const variablesModule = {
  id: 'variables',
  configSchema: z.object({}),
  async beforeRequest(ctx) {
    const state = ctx.state
    if (!state) return []
    const lines = Object.entries(state.def.variables).map(([key, def]) => {
      const range = def.min !== undefined && def.max !== undefined ? `（${def.min}~${def.max}）` : ''
      return `- ${def.label ?? key}：${state.variables[key]}${range}`
    })
    return [
      {
        role: 'system',
        content:
          `# 角色目前的狀態\n${lines.join('\n')}\n` +
          '這些數值只用來調整情境和情緒，不要在敘事裡直接寫出數字，也不要自行宣告數值變化。',
        slot: 'before-history'
      }
    ]
  }
}
