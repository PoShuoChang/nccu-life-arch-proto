import { describe, expect, it } from 'vitest'
import { prepareRound } from '../../src/core/game/engine.js'
import {
  applyPeerUpdates,
  computePeerEndings,
  CONFESSION_PREFIX,
  evolvePeers,
  findConfessionCandidate,
  generatePeers
} from '../../src/core/game/peers.js'
import { loadNccu } from './load.js'

/** 簡易可重現亂數產生器 */
function seeded(seed = 42) {
  let s = seed
  return () => {
    s = (s * 1664525 + 1013904223) % 4294967296
    return s / 4294967296
  }
}

describe('同僚與 GalGame 戀愛系統', async () => {
  const pack = await loadNccu()
  const def = pack.game

  it('開局隨機產生 5 位不同姓名、隨機性別與科系的同學，含至少一位已認識的同系同學', () => {
    const peers = generatePeers(def.departments, { name: '林小明', gender: '男', department: '資訊科學系' }, seeded(7))
    expect(peers).toHaveLength(5)
    expect(new Set(peers.map((p) => p.name)).size).toBe(5)
    expect(peers.every((p) => ['男', '女'].includes(p.gender))).toBe(true)
    expect(peers.every((p) => def.departments.includes(p.department))).toBe(true)
    expect(peers.some((p) => p.department === '資訊科學系' && p.met)).toBe(true)
    expect(new Set(peers.map((p) => p.archetype))).toEqual(new Set(['overachiever', 'go-getter', 'steady', 'chill', 'slacker']))
  })

  it('透過互動加深好感度，達 50 自動升級為好朋友', () => {
    const peers = generatePeers(def.departments, { name: '小明', gender: '男', department: '中國文學系' }, seeded(1))
    const met = peers.find((p) => p.met)
    expect(met.relation).toBe('acquaintance')
    expect(met.affinity).toBe(25)

    const after1 = applyPeerUpdates(peers, [{ id: met.id, affinityDelta: 15, status: '剛約你喝咖啡' }])
    expect(after1.find((p) => p.id === met.id)).toMatchObject({ affinity: 40, relation: 'acquaintance', status: '剛約你喝咖啡' })

    const after2 = applyPeerUpdates(after1, [{ id: met.id, affinityDelta: 15 }])
    expect(after2.find((p) => p.id === met.id)).toMatchObject({ affinity: 55, relation: 'close_friend' })
  })

  it('好感度達 65 觸發 GalGame 告白事件；答應成為伴侶並加上 has_partner 旗標，婉拒則維持好朋友', () => {
    const character = { name: '小明', gender: '男', department: '新聞學系' }
    const opening = prepareRound(def, null, null, character, seeded(3))
    const target = opening.draft.peers.find((p) => p.met)
    const highAffinitySnap = {
      ...opening.draft,
      settlement: 'settled',
      peers: opening.draft.peers.map((p) =>
        p.id === target.id ? { ...p, gender: '女', met: true, affinity: 72, relation: 'close_friend' } : p
      )
    }

    expect(findConfessionCandidate(highAffinitySnap.peers, () => 0.1, '男')?.id).toBe(target.id)

    // 觸發告白事件
    const confessRound = prepareRound(def, highAffinitySnap, { text: '跟大家聊天' }, character, () => 0.1)
    expect(confessRound.state.next?.id).toBe(`${CONFESSION_PREFIX}${target.id}`)
    expect(confessRound.draft.current.options.map((o) => o.id)).toEqual(['accept-confession', 'reject-confession'])

    // 答應告白 → 成為伴侶
    const accepted = prepareRound(def, { ...confessRound.draft, settlement: 'settled' }, { choiceId: 'accept-confession' }, character, () => 0.5)
    expect(accepted.draft.flags).toContain('has_partner')
    expect(accepted.draft.peers.find((p) => p.id === target.id).relation).toBe('partner')

    // 婉拒告白 → 維持好朋友且標記已告白過
    const rejected = prepareRound(def, { ...confessRound.draft, settlement: 'settled' }, { choiceId: 'reject-confession' }, character, () => 0.5)
    expect(rejected.draft.flags).not.toContain('has_partner')
    expect(rejected.draft.peers.find((p) => p.id === target.id)).toMatchObject({ relation: 'close_friend', confessed: true })
  })

  it('告白機率：異性 45%，同性 1%；有異性候選人時不受同性候選人影響', () => {
    const peer = (id, gender, affinity) => ({ id, gender, met: true, confessed: false, affinity, relation: 'close_friend' })
    const same = peer('peer-1', '男', 90)
    const opposite = peer('peer-2', '女', 70)
    const pickWith = (peers, roll, gender = '男') => findConfessionCandidate(peers, () => roll, gender)?.id ?? null

    // 只有同性候選人：1% 內才告白
    expect(pickWith([same], 0.009)).toBe('peer-1')
    expect(pickWith([same], 0.01)).toBe(null)
    expect(pickWith([same], 0.3)).toBe(null)

    // 只有異性候選人：維持 45%
    expect(pickWith([opposite], 0.44)).toBe('peer-2')
    expect(pickWith([opposite], 0.45)).toBe(null)

    // 同性好感比較高：1% 內同性告白，其餘 45% 內由異性告白
    expect(pickWith([same, opposite], 0.005)).toBe('peer-1')
    expect(pickWith([same, opposite], 0.2)).toBe('peer-2')
    expect(pickWith([same, opposite], 0.5)).toBe(null)

    // 玩家性別不明：所有人都當成異性
    expect(pickWith([same], 0.3, null)).toBe('peer-1')
  })

  it('畢業攀比榜會算出各同學的真實去向（卷王上頂尖名校、擺爛去 7-11）並與玩家分數對比', () => {
    let peers = generatePeers(def.departments, { name: '小明', gender: '男', department: '中國文學系' }, seeded(99))
    const rng = seeded(100)
    // 模擬經過 24 回合演化
    for (let i = 0; i < 24; i++) {
      peers = evolvePeers(peers, { stageIndex: Math.min(7, Math.floor(i / 3)) }, rng)
    }
    peers = peers.map((p) => ({ ...p, met: true }))

    // 假設玩家分數很低（35 分，去 7-11），跟同學對比
    const board = computePeerEndings(def, peers, 35)
    expect(board).toHaveLength(5)
    // 由高分排到低分
    expect(board[0].score).toBeGreaterThanOrEqual(board.at(-1).score)
    // 卷王學霸遠高於玩家，出現攀比評語
    const top = board.find((p) => p.archetypeLabel === '卷王學霸')
    expect(top.score).toBeGreaterThanOrEqual(135)
    expect(top.destination.tier).toBe('世界頂尖出路')
    expect(top.comparison).toContain('甩開')

    // 擺爛邊緣人落入 7-11 打工
    const slacker = board.find((p) => p.archetypeLabel === '擺爛邊緣人')
    expect(slacker.destination.title).toContain('7-11')
    expect(slacker.comparison).toContain('7-11')
  })
})
