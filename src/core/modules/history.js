import { z } from 'zod'
import { currentStageMessages } from '../game/engine.js'

const configSchema = z.object({
  /** 保留最近幾回合的原文（一回合 = 玩家一則 + AI 一則） */
  maxRounds: z.number().int().min(0).default(20)
})

/**
 * 放入最近幾回合的訊息，最後接上這回合玩家的輸入。
 * 有遊戲規則的劇本包：已經結束的階段只放階段摘要，不放原文。
 *
 * @type {import('../assembly.js').Module}
 */
export const historyModule = {
  id: 'history',
  configSchema,
  async beforeRequest(ctx, config) {
    const state = ctx.state
    const summaries = state?.summaries ?? []
    const messages = state ? currentStageMessages(ctx.history, summaries.length) : ctx.history

    // slice(-0) 會回傳整個陣列，所以 0 要特別處理。
    const recent = config.maxRounds === 0 ? [] : messages.slice(-config.maxRounds * 2)
    const segments = [...recent, { role: 'user', content: ctx.input }].map(({ role, content }) => ({
      role,
      content,
      slot: 'history'
    }))

    if (summaries.length) {
      const labels = Object.fromEntries(state.def.stages.map((s) => [s.id, s.label]))
      const text = summaries.map((s) => `## ${labels[s.stageId] ?? s.stageId}\n${s.text}`).join('\n\n')
      segments.unshift({ role: 'system', content: `# 之前的階段摘要\n${text}`, slot: 'before-history' })
    }
    return segments
  }
}
