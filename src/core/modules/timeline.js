import { z } from 'zod'

/**
 * 把目前的階段和進度放進 prompt。時間軸由程式推進，LLM 不能修改。
 *
 * @type {import('../assembly.js').Module}
 */
export const timelineModule = {
  id: 'timeline',
  configSchema: z.object({}),
  async beforeRequest(ctx) {
    const state = ctx.state
    if (!state) return []
    const { stages } = state.def
    const { stage, stageIndex, count } = state.timeline
    const progress = stage.milestone
      ? `這個階段已經發生 ${count} / ${stage.eventsBefore} 個一般事件，之後是「${stage.milestone.title}」。`
      : `這是最後一個階段，已經發生 ${count} / ${stage.eventsBefore} 個一般事件，之後故事就會結束。`
    return [
      {
        role: 'system',
        content: `# 時間\n目前是第 ${stageIndex + 1} / ${stages.length} 個階段：${stage.label}。${progress}`,
        slot: 'before-history'
      }
    ]
  }
}
