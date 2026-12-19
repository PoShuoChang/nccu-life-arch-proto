import { z } from 'zod'

const configSchema = z.object({
  /** 保留最近幾回合的原文（一回合 = 玩家一則 + AI 一則） */
  maxRounds: z.number().int().min(0).default(20)
})

/**
 * 放入最近幾回合的訊息，最後接上這回合玩家的輸入。
 *
 * @type {import('../assembly.js').Module}
 */
export const historyModule = {
  id: 'history',
  configSchema,
  async beforeRequest(ctx, config) {
    // slice(-0) 會回傳整個陣列，所以 0 要特別處理。
    const recent = config.maxRounds === 0 ? [] : ctx.history.slice(-config.maxRounds * 2)
    return [...recent, { role: 'user', content: ctx.input }].map(({ role, content }) => ({
      role,
      content,
      slot: 'history'
    }))
  }
}
