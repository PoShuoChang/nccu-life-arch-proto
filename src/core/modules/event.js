import { z } from 'zod'

/**
 * 告訴 LLM 這回合要寫什麼：直接寫出下一個事件的情境（不寫上一個事件的後果）。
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

    if (!state.resolving) {
      parts.push('## 開場', '這是故事的第一回合。依照玩家的角色寫出開場情境。')
    }

    if (state.ending) {
      const titles = state.ending.titles.map((t) => t.label).join('、') || '無'
      const dest = state.ending.destination
      const destLines = dest
        ? [
            `畢業去向層級：${dest.tierLabel}（${dest.focus === 'academic' ? '偏向學術／研究所' : '偏向職場／實務'}）`,
            dest.hints.length ? `該科系可參考的具體去向：${dest.hints.join('、')}` : `保底方向：${dest.title}`,
            `去向指引：${dest.prompt}`
          ]
        : []
      const peerLines = state.ending.peerEndings?.length
        ? [
            '同屆同學與伴侶的畢業去向（可在畢業典禮裡自然帶過一兩句形成對比）：',
            ...state.ending.peerEndings
              .slice(0, 3)
              .map((p) => `- ${p.name}（${p.department}、${p.score}分）：${p.destination?.title ?? p.endingLabel}`)
          ]
        : []
      parts.push(
        '## 結局',
        `結局：${state.ending.label}（分數 ${state.ending.score}，稱號：${titles}）`,
        ...destLines,
        ...peerLines,
        state.ending.prompt,
        '這是故事的最後一段，直接寫結局並自然點出畢業去向後停筆，不要再寫上一個決定的後果，也不要再提出新的抉擇。'
      )
    } else if (state.next) {
      const options = state.next.choices.map((c) => `- ${c.label}${c.hint ? `：${c.hint}` : ''}`).join('\n')
      const spot = state.spotlitPeer
      const isConfession = state.next.id.startsWith('peer-confession-')
      const peerHint = spot
        ? isConfession
          ? `這是一場 GalGame 告白事件！請用真誠自然的語氣描寫 ${spot.name}（${spot.gender}、${spot.department}）向你告白、問你願不願意交往的瞬間。`
          : `可在這個情境裡自然帶到同學「${spot.name}」（${spot.gender}、${spot.department}），點到為止即可，不要喧賓奪主。`
        : ''
      parts.push(
        '## 下一個事件',
        `${state.next.title}——${state.next.description}`,
        ...(peerHint ? [peerHint] : []),
        `作者準備的行動方向（只是參考，會另外顯示成按鈕）：\n${options}`,
        '直接寫出這個新事件的情境，停在玩家需要做決定的地方。篇幅精簡（約 50–100 字），不要寫上一個事件的後果，不要替玩家做決定，也不要在正文裡列出選項清單。'
      )
    } else {
      parts.push(
        '## 下一個情境',
        '直接依照世界觀和目前的狀態，自由寫出一個需要玩家做決定的日常情境，停在玩家需要做決定的地方。篇幅精簡（約 50–100 字），不要寫上一個事件的後果。'
      )
    }

    return [{ role: 'system', content: parts.join('\n'), slot: 'after-history' }]
  }
}
