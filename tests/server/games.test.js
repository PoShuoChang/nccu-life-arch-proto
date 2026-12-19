import { describe, expect, it } from 'vitest'
import { createGame, getMessages, makeTestApp } from '../helpers.js'

describe('POST /api/games', () => {
  it('用存在的劇本包開新遊戲，新遊戲沒有任何訊息', async () => {
    const { app } = makeTestApp()

    const res = await createGame(app, 'demo')

    expect(res.status).toBe(201)
    const game = await res.json()
    expect(game).toEqual({ id: expect.any(String), packId: 'demo' })
    expect(await getMessages(app, game.id)).toEqual([])
  })

  it('劇本包不存在或沒給 packId 時回 400', async () => {
    const { app } = makeTestApp()

    expect((await createGame(app, 'missing')).status).toBe(400)
    const res = await app.request('/api/games', { method: 'POST', body: 'not json' })
    expect(res.status).toBe(400)
  })
})

describe('GET /api/games/:id', () => {
  it('遊戲不存在時回 404', async () => {
    const { app } = makeTestApp()
    expect((await app.request('/api/games/nope')).status).toBe(404)
  })
})
