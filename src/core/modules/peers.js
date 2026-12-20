import { z } from 'zod'

const RELATION_LABEL = {
  partner: '交往對象（情侶）',
  close_friend: '好朋友',
  acquaintance: '認識的同學',
  stranger: '尚未認識的同屆同學'
}

/**
 * 把目前認識的同學、好朋友、交往對象，以及本回合登場的指定同學放進 prompt。
 *
 * @type {import('../assembly.js').Module}
 */
export const peersModule = {
  id: 'peers',
  configSchema: z.object({}),
  async beforeRequest(ctx) {
    const state = ctx.state
    if (!state?.peers?.length) return []

    const met = state.peers.filter((p) => p.met)
    const lines = ['# 同儕與人際關係']

    if (met.length) {
      lines.push('玩家目前認識的同學：')
      for (const p of met) {
        lines.push(`- ${p.name}（${p.gender}、${p.department}、${RELATION_LABEL[p.relation]}、好感度 ${p.affinity}/100）：${p.status}`)
      }
    } else {
      lines.push('玩家剛入學，目前還沒認識太多固定好友。')
    }

    const spot = state.spotlitPeer
    if (spot && !state.ending) {
      if (spot.met) {
        lines.push(
          `\n本回合可自然帶到的同學：${spot.name}（${spot.gender}、${spot.department}、${RELATION_LABEL[spot.relation]}、好感度 ${spot.affinity}/100）。` +
            '只在合乎情境時輕描淡寫地讓對方出現（例如同堂課討論、巧遇或剛好同行），不要刻意黏人或強行邀約。'
        )
      } else {
        lines.push(
          `\n本回合可自然初遇的同學：${spot.name}（${spot.gender}、${spot.department}）。` +
            '可在情境中自然地因課堂分組或巧遇認識對方，保持平淡自然的校園感，不要刻意推銷友誼。'
        )
      }
    }

    return [{ role: 'system', content: lines.join('\n'), slot: 'before-history' }]
  }
}
