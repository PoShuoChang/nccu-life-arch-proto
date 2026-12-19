import { describe, expect, it } from 'vitest'
import { createGame, getMessages, makeTestApp, parseSse, scriptedProvider, sendTurn } from '../helpers.js'

async function newGameId(app) {
  return (await (await createGame(app)).json()).id
}

describe('POST /api/games/:id/turns', () => {
  it('串流回傳回應，結束後寫入這個回合', async () => {
    const provider = scriptedProvider(async function* () {
      yield '你走進'
      yield '酒館。'
    })
    const { app } = makeTestApp({ provider })
    const gameId = await newGameId(app)

    const res = await sendTurn(app, gameId, '我推開門')

    expect(res.headers.get('content-type')).toMatch(/text\/event-stream/)
    const events = parseSse(await res.text())
    expect(events.filter((e) => e.event === 'text').map((e) => e.data.delta)).toEqual(['你走進', '酒館。'])
    expect(events.at(-1)).toEqual({
      event: 'done',
      data: { messageId: expect.any(String), warnings: [] }
    })
    expect(provider.calls[0]).toEqual([
      { role: 'system', content: 'You narrate.' },
      { role: 'user', content: '我推開門' }
    ])
    expect(await getMessages(app, gameId)).toEqual([
      { id: expect.any(String), role: 'user', content: '我推開門' },
      { id: events.at(-1).data.messageId, role: 'assistant', content: '你走進酒館。' }
    ])
  })

  it('下一回合會帶上之前的訊息', async () => {
    let n = 0
    const provider = scriptedProvider(async function* () {
      yield `reply ${++n}`
    })
    const { app } = makeTestApp({ provider })
    const gameId = await newGameId(app)

    await (await sendTurn(app, gameId, 'first')).text()
    await (await sendTurn(app, gameId, 'second')).text()

    expect(provider.calls[1]).toEqual([
      { role: 'system', content: 'You narrate.' },
      { role: 'user', content: 'first' },
      { role: 'assistant', content: 'reply 1' },
      { role: 'user', content: 'second' }
    ])
  })

  it('輸入是空白時回 400，遊戲不存在時回 404', async () => {
    const { app } = makeTestApp()
    const gameId = await newGameId(app)

    expect((await sendTurn(app, gameId, '   ')).status).toBe(400)
    expect((await sendTurn(app, 'nope', 'hi')).status).toBe(404)
  })

  it('provider 串流到一半失敗：送出 error 事件，什麼都不寫入', async () => {
    const provider = scriptedProvider(async function* () {
      yield 'partial'
      throw new Error('upstream died')
    })
    const { app } = makeTestApp({ provider })
    const gameId = await newGameId(app)

    const events = parseSse(await (await sendTurn(app, gameId, 'hi')).text())

    expect(events.at(-1)).toEqual({ event: 'error', data: { message: 'upstream died' } })
    expect(await getMessages(app, gameId)).toEqual([])
  })

  it('玩家中途斷線：通知 provider 停止，什麼都不寫入', async () => {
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
    const { app } = makeTestApp({ provider })
    const gameId = await newGameId(app)

    const res = await sendTurn(app, gameId, 'hi')
    const reader = res.body.getReader()
    await reader.read() // 收到第一段
    await reader.cancel() // 然後斷線

    await expect.poll(() => providerSawAbort).toBe(true)
    expect(await getMessages(app, gameId)).toEqual([])
  })

  it('同一局有另一個回合先寫入時，這個回合回報錯誤，不會蓋掉對方', async () => {
    let releaseSlow
    const slowGate = new Promise((resolve) => (releaseSlow = resolve))
    const provider = scriptedProvider(async function* (messages) {
      const input = messages.at(-1).content
      if (input === 'slow') await slowGate
      yield `reply to ${input}`
    })
    const { app } = makeTestApp({ provider })
    const gameId = await newGameId(app)

    const slow = sendTurn(app, gameId, 'slow') // 先開始，但卡住
    const fast = await sendTurn(app, gameId, 'fast') // 後開始，先完成
    await fast.text()
    releaseSlow()
    const slowEvents = parseSse(await (await slow).text())

    expect(slowEvents.at(-1)).toEqual({
      event: 'error',
      data: { message: 'The game moved on while this round was running' }
    })
    expect((await getMessages(app, gameId)).map((m) => m.content)).toEqual(['fast', 'reply to fast'])
  })
})
