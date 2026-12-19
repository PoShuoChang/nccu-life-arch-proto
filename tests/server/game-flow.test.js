import { describe, expect, it } from 'vitest'
import {
  createGame, getGame, makeTestApp, narrator, play, scriptedProvider, settlementReplies, startQuest
} from '../helpers.js'

/** 依結算請求的內容自動回一個合格的回覆：每回合 hp +1，需要摘要時附上摘要。 */
function autoSettle(messages) {
  const data = messages[1].content
  const reply = { options: [] }
  if (!data.includes('這是開局回合')) reply.effects = { hp: 1 }
  if (data.includes('階段的紀錄')) reply.summary = '第一章：主角打倒了狼，走進山洞，衝向魔王。'
  return reply
}

const lastEvent = (events) => events.at(-1)
const settledOf = (events) => events.find((e) => e.event === 'settled')?.data

describe('建立遊戲（有建角欄位的劇本包）', () => {
  it('角色資料不合法時回 400，列出錯誤的欄位', async () => {
    const { app } = makeTestApp()
    const res = await createGame(app, 'quest', { name: '一個太長太長太長的名字', class: 'thief' })
    expect(res.status).toBe(400)
    expect((await res.json()).fields.map((f) => f.path).sort()).toEqual(['class', 'name'])
  })

  it('補上預設值並存下角色資料', async () => {
    const { app } = makeTestApp()
    const { id } = await (await createGame(app, 'quest', { name: '阿明' })).json()
    const game = await getGame(app, id)
    expect(game.character).toEqual({ name: '阿明', class: 'knight' })
    expect(game.state.started).toBe(false)
  })
})

describe('開局回合', () => {
  it('玩家訊息由程式產生並標成隱藏；AI 提出第一個事件；不計入事件數', async () => {
    const provider = narrator('你醒來在森林裡。')
    const settlementProvider = settlementReplies({ options: [{ id: 'fight', label: '拔劍迎戰狼群', hint: '很痛' }, { label: '爬到樹上', hint: '' }] })
    const { app } = makeTestApp({ provider, settlementProvider })

    const { id, events } = await startQuest(app)

    expect(provider.calls[0].find((m) => m.role === 'user').content).toBe('（遊戲開始）我的角色——名字：阿明、職業：knight。')
    expect(settledOf(events).options.map((o) => [o.id, o.label, o.disabled])).toEqual([
      ['fight', '拔劍迎戰狼群', false],
      ['bribe', '丟金幣', true],
      ['run', '逃跑', false],
      ['ai-1', '爬到樹上', false]
    ])
    expect(lastEvent(events)).toEqual({ event: 'done', data: { messageId: expect.any(String), warnings: [], pending: false } })

    const game = await getGame(app, id)
    expect(game.messages).toEqual([
      { id: expect.any(String), role: 'user', content: expect.stringContaining('遊戲開始'), hidden: true },
      { id: expect.any(String), role: 'assistant', content: '你醒來在森林裡。', resolved: null, effects: {} }
    ])
    expect(game.state).toMatchObject({
      timeline: { stageIndex: 0, count: 0, label: '第一章' },
      event: { id: 'a', title: '森林的狼', category: 'fight' },
      settlement: 'settled'
    })
    // 結算請求用的是另一個 provider，而且開局不要求 effects
    expect(settlementProvider.calls).toHaveLength(1)
    expect(settlementProvider.calls[0][1].content).toContain('這是開局回合')
  })

  it('已經開局的遊戲不能再開局；還沒開局不能做決定', async () => {
    const { app } = makeTestApp({ provider: narrator(), settlementProvider: settlementReplies(autoSettle) })
    const { id: fresh } = await (await createGame(app, 'quest', { name: 'x' })).json()
    expect((await play(app, fresh, { choiceId: 'fight' })).status).toBe(409)

    const { id } = await startQuest(app)
    expect((await play(app, id, { start: true })).status).toBe(409)
  })
})

describe('完整的一局', () => {
  it('時間軸推進、大時間點、旗標解鎖 ADVANCED、階段摘要、結局', async () => {
    const provider = narrator()
    const { app } = makeTestApp({ provider, settlementProvider: settlementReplies(autoSettle) })
    const { id } = await startQuest(app)
    const step = async (body) => {
      const { events } = await play(app, id, body)
      expect(lastEvent(events).event).toBe('done')
      return (await getGame(app, id)).state
    }

    let state = await step({ choiceId: 'fight' }) // a → 旗標 brave
    expect(state).toMatchObject({ timeline: { stageIndex: 0, count: 1 }, event: { id: 'b' }, effects: { hp: 1 }, variables: { hp: 11, gold: 5 } })
    expect(state.resolved).toEqual({ eventId: 'a', title: '森林的狼', choiceId: 'fight', label: '戰鬥', custom: false })

    state = await step({ text: '我小心地走進去' }) // b（自訂決定）
    expect(state).toMatchObject({ timeline: { stageIndex: 0, count: 2 }, event: { id: 'm1', type: 'milestone' } })

    state = await step({ choiceId: 'charge' }) // m1 → 進入第二章，有 brave 所以抽到 adv
    expect(state).toMatchObject({ timeline: { stageIndex: 1, count: 0, label: '第二章' }, event: { id: 'adv', type: 'advanced' } })

    // 跨過大時間點之後，prompt 裡有第一章的摘要，沒有第一章的原文
    state = await step({ choiceId: 'accept' }) // adv 不計數
    const prompt = provider.calls.at(-1).map((m) => m.content).join('\n')
    expect(prompt).toContain('第一章：主角打倒了狼')
    expect(prompt).not.toContain('我小心地走進去')
    expect(state).toMatchObject({ timeline: { stageIndex: 1, count: 0 }, event: { id: 'c' } })

    state = await step({ choiceId: 'knock' }) // c → 最後一個階段結束 → 結局
    // 結局用套用最後效果之前的數值計算：四回合各 +1 → hp 14
    expect(state.ending).toEqual({ id: 'good', label: '好結局', score: 14, titles: [] })
    expect(state.event).toBeNull()
    expect(state.variables.hp).toBe(15)
    expect(provider.calls.at(-1).map((m) => m.content).join('\n')).toContain('寫一個好結局。')

    const game = await getGame(app, id)
    expect(game.endedAt).toEqual(expect.any(String))
    expect((await play(app, id, { text: '再來' })).status).toBe(409)
  })

  it('requires 不成立的選項、不存在的選項回 400；自訂決定最多 280 字', async () => {
    const { app } = makeTestApp({ provider: narrator(), settlementProvider: settlementReplies(autoSettle) })
    const { id } = await startQuest(app)
    expect(await play(app, id, { choiceId: 'bribe' })).toEqual({ status: 400, body: { error: 'Choice not available: 金幣 ≥ 50' } })
    expect((await play(app, id, { choiceId: 'nope' })).status).toBe(400)
    expect((await play(app, id, { text: 'x'.repeat(281) })).status).toBe(400)
  })

  it('隱藏的變量不會出現在任何回應裡', async () => {
    const { app } = makeTestApp({ provider: narrator(), settlementProvider: settlementReplies(autoSettle) })
    const { id, events } = await startQuest(app)
    const turnEvents = (await play(app, id, { choiceId: 'fight' })).events
    const bodies = [
      JSON.stringify(events),
      JSON.stringify(turnEvents),
      JSON.stringify(await getGame(app, id)),
      await (await app.request('/api/packs/quest')).text()
    ]
    for (const body of bodies) expect(body).not.toContain('secret')
  })
})

describe('回合結算失敗', () => {
  it('重試後仍失敗：照樣寫入並標成 pending，下一回合回 409；重新結算成功後可以繼續', async () => {
    let fail = false
    const settlementProvider = settlementReplies((messages) => (fail ? '不是 JSON' : autoSettle(messages)))
    const { app } = makeTestApp({ provider: narrator('狼跑走了。'), settlementProvider })
    const { id } = await startQuest(app)

    fail = true
    const calls = settlementProvider.calls.length
    const { events } = await play(app, id, { choiceId: 'fight' })
    expect(settlementProvider.calls.length - calls).toBe(2) // 第一次加上重試 1 次
    expect(events.find((e) => e.event === 'settled')).toBeUndefined()
    expect(lastEvent(events).data).toMatchObject({
      pending: true,
      warnings: [{ moduleId: 'settlement', message: 'Settlement reply contains no JSON object' }]
    })

    let game = await getGame(app, id)
    expect(game.messages.at(-1).content).toBe('狼跑走了。')
    expect(game.state).toMatchObject({ settlement: 'pending', variables: { hp: 10 }, event: { id: 'b' } })
    expect(game.state.options.map((o) => o.label)).toEqual(['進去', '離開']) // 作者選項的原文
    expect((await play(app, id, { choiceId: 'enter' })).status).toBe(409)

    const messageId = game.messages.at(-1).id
    // 重新結算也失敗：502，快照不變
    const failed = await app.request(`/api/messages/${messageId}/settle`, { method: 'POST' })
    expect(failed.status).toBe(502)

    fail = false
    const res = await app.request(`/api/messages/${messageId}/settle`, { method: 'POST' })
    expect(res.status).toBe(200)
    expect(await res.json()).toMatchObject({ settlement: 'settled', variables: { hp: 11 }, effects: { hp: 1 } })
    // 已經結算過的訊息不能再結算
    expect((await app.request(`/api/messages/${messageId}/settle`, { method: 'POST' })).status).toBe(409)

    game = await getGame(app, id)
    expect(game.state.settlement).toBe('settled')
    expect((await play(app, id, { choiceId: 'enter' })).events.at(-1).event).toBe('done')
  })

  it('AI 想刪掉作者選項、或在作者選項上加需求條件：程式會修正回來', async () => {
    const settlementProvider = settlementReplies({ options: [{ id: 'run', label: '轉身就跑', requires: { flag: 'x' } }] })
    const { app } = makeTestApp({ provider: narrator(), settlementProvider })
    const { events } = await startQuest(app)
    expect(settledOf(events).options.map((o) => [o.id, o.label, o.disabled])).toEqual([
      ['fight', '戰鬥', false],
      ['bribe', '丟金幣', true],
      ['run', '轉身就跑', false]
    ])
  })

  it('主回應中斷時，不會發出結算請求，也不會寫入', async () => {
    let providerSawAbort = false
    const provider = scriptedProvider(async function* (messages, signal) {
      try {
        yield 'partial'
        yield 'more'
        yield 'and more'
      } finally {
        providerSawAbort = signal.aborted
      }
    })
    const settlementProvider = settlementReplies(autoSettle)
    const { app } = makeTestApp({ provider, settlementProvider })
    const { id } = await (await createGame(app, 'quest', { name: 'x' })).json()

    const res = await app.request(`/api/games/${id}/turns`, {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ start: true })
    })
    const reader = res.body.getReader()
    await reader.read()
    await reader.cancel()

    await expect.poll(() => providerSawAbort).toBe(true)
    expect(settlementProvider.calls).toHaveLength(0)
    expect((await getGame(app, id)).messages).toEqual([])
  })
})

describe('GraphRAG', () => {
  it('依事件的 tags 檢索知識條目，附上可信度標記', async () => {
    const provider = narrator()
    const { app } = makeTestApp({ provider, settlementProvider: settlementReplies(autoSettle) })
    await startQuest(app) // 第一個事件 a 的 tags 是「森林」

    const knowledge = provider.calls[0].find((m) => m.content.startsWith('# 相關的背景知識'))
    expect(knowledge.content).toContain('- [verified_source] 森林的狼（nature）：狼群在森林出沒。')
    expect(knowledge.content).toContain('- [personal_or_unverified] 狼的傳說')
    expect(knowledge.content).not.toContain('城門')
  })
})

describe('遊戲清單與刪除', () => {
  it('列出遊戲，刪除後就找不到了', async () => {
    const { app } = makeTestApp({ provider: narrator(), settlementProvider: settlementReplies(autoSettle) })
    const { id } = await startQuest(app, { name: '小美' })

    const list = await (await app.request('/api/games')).json()
    expect(list).toEqual([
      { id, packId: 'quest', packName: 'Quest', characterName: '小美', stageLabel: '第一章', ended: false, updatedAt: expect.any(String) }
    ])

    expect((await app.request(`/api/games/${id}`, { method: 'DELETE' })).status).toBe(204)
    expect((await app.request(`/api/games/${id}`)).status).toBe(404)
    expect(await (await app.request('/api/games')).json()).toEqual([])
    expect((await app.request(`/api/games/${id}`, { method: 'DELETE' })).status).toBe(404)
  })
})
