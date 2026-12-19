import { z } from 'zod'

/**
 * 告訴 LLM 這回合要寫什麼：先寫玩家剛才決定的後果，再提出下一個事件。
 * 結局回合改成寫結局。放在 after-history，緊接在玩家的訊息之後。
 *
 * @type {import('../assembly.js').Module}
 */
export const eventModule = {
  id: 'event',
  configSchema: z.object({}),
  async beforeRequest(ctx) {
    const state = ctx.state
    if (!state) return []
    const parts = ['# 這回合要寫的內容']

    if (state.resolving) {
      const { event, decision } = state.resolving
      parts.push(
        '## 1. 上一個事件的後果',
        event ? `事件：${event.title}——${event.description}` : '事件：（自由發揮的情境）',
        decision.custom ? `玩家自訂的決定：${decision.label}` : `玩家選擇：${decision.label}`,
        '先寫出這個決定帶來的具體後果。後果要合理，可以成功、部分成功或失敗。'
      )
    } else {
      parts.push('## 1. 開場', '這是故事的第一回合。依照玩家的角色寫出開場情境。')
    }

    if (state.ending) {
      const titles = state.ending.titles.map((t) => t.label).join('、') || '無'
      parts.push(
        '## 2. 結局',
        `結局：${state.ending.label}（分數 ${state.ending.score}，稱號：${titles}）`,
        state.ending.prompt,
        '這是故事的最後一段，寫完結局就停筆，不要再提出新的抉擇。'
      )
    } else if (state.next) {
      const options = state.next.choices.map((c) => `- ${c.label}${c.hint ? `：${c.hint}` : ''}`).join('\n')
      parts.push(
        '## 2. 下一個事件',
        `${state.next.title}——${state.next.description}`,
        `作者準備的行動方向（只是參考，會另外顯示成按鈕）：\n${options}`,
        '自然地帶出這個情境，停在玩家需要做決定的地方。不要替玩家做決定，也不要在正文裡列出選項清單。'
      )
    } else {
      parts.push(
        '## 2. 下一個情境',
        '依照世界觀和目前的狀態，自由寫出一個需要玩家做決定的日常情境，停在玩家需要做決定的地方。'
      )
    }

    return [{ role: 'system', content: parts.join('\n'), slot: 'after-history' }]
  }
}
