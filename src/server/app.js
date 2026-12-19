import { Hono } from 'hono'
import { serveStatic } from '@hono/node-server/serve-static'
import { streamSSE } from 'hono/streaming'
import { z } from 'zod'
import { builtinModules } from '../core/modules/index.js'
import { loadPack, PackError } from '../core/pack.js'
import { runRound } from '../core/round.js'

const createGameBody = z.object({ packId: z.string() })
const turnBody = z.object({ input: z.string().trim().min(1) })

/**
 * 建立 Hono app，但不啟動伺服器，所以測試可以直接呼叫 `app.request(...)`。
 * 資料庫、provider、劇本包目錄都從外部傳進來（依賴注入），測試時可以換成假的。
 *
 * @param {object} options
 * @param {import('./store.js').Store} options.store
 * @param {import('../core/provider/types.js').ChatProvider} options.provider
 * @param {string} options.contentDir  放劇本包的目錄
 * @param {string} [options.clientDir]  正式環境時，從這個目錄提供打包好的前端
 */
export function createApp({ store, provider, contentDir, clientDir }) {
  const app = new Hono()

  /**
   * 載入劇本包；劇本包有問題時回傳 { error }，讓路由決定回應的狀態碼。
   * @returns {Promise<{ pack: import('../core/pack.js').Pack } | { error: string }>}
   */
  async function tryLoadPack(packId) {
    try {
      return { pack: await loadPack(contentDir, packId, builtinModules) }
    } catch (error) {
      if (error instanceof PackError) return { error: error.message }
      throw error
    }
  }

  app.get('/api/health', (c) => {
    return c.json({
      status: 'ok',
      message: 'Hono is running'
    })
  })

  app.post('/api/games', async (c) => {
    const body = createGameBody.safeParse(await c.req.json().catch(() => null))
    if (!body.success) return c.json({ error: 'packId is required' }, 400)

    // 玩家選了不存在的劇本包 → 請求有誤（400）
    const loaded = await tryLoadPack(body.data.packId)
    if ('error' in loaded) return c.json({ error: loaded.error }, 400)

    const game = store.createGame(body.data.packId)
    return c.json({ id: game.id, packId: game.packId }, 201)
  })

  app.get('/api/games/:id', (c) => {
    const game = store.getGame(c.req.param('id'))
    if (!game) return c.json({ error: 'Game not found' }, 404)
    const messages = store.pathToHead(game).map(({ id, role, content }) => ({ id, role, content }))
    return c.json({ id: game.id, packId: game.packId, messages })
  })

  app.post('/api/games/:id/turns', async (c) => {
    const game = store.getGame(c.req.param('id'))
    if (!game) return c.json({ error: 'Game not found' }, 404)
    const body = turnBody.safeParse(await c.req.json().catch(() => null))
    if (!body.success) return c.json({ error: 'input is required' }, 400)

    // 遊戲建立後劇本包才壞掉（作者改壞了檔案）→ 伺服器端的問題（500）
    const loaded = await tryLoadPack(game.packId)
    if ('error' in loaded) return c.json({ error: loaded.error }, 500)
    const { pack } = loaded
    const history = store.pathToHead(game).map(({ role, content }) => ({ role, content }))

    return streamSSE(c, async (stream) => {
      // 玩家斷線時（關掉頁面、按停止），Hono 會觸發 onAbort。
      // 把它轉成 AbortSignal 一路傳下去，連對 LLM 的請求也一起取消。
      const abort = new AbortController()
      stream.onAbort(() => abort.abort())

      try {
        const { output, warnings } = await runRound({
          pack,
          history,
          input: body.data.input,
          provider,
          signal: abort.signal,
          onText: (delta) => stream.writeSSE({ event: 'text', data: JSON.stringify({ delta }) })
        })
        // 每回合只寫入一次，而且要等所有 afterResponse 都跑完。
        const { assistantId } = store.commitRound(game.id, game.headId, {
          input: body.data.input,
          output,
          snapshot: {}
        })
        await stream.writeSSE({
          event: 'done',
          data: JSON.stringify({ messageId: assistantId, warnings })
        })
      } catch (error) {
        if (abort.signal.aborted) return // 玩家已經離開，沒有人會收到錯誤訊息
        console.error('Round failed:', error, error?.detail ?? '')
        await stream.writeSSE({
          event: 'error',
          data: JSON.stringify({ message: error instanceof Error ? error.message : 'Turn failed' })
        })
      }
    })
  })

  if (clientDir) {
    app.use('*', serveStatic({ root: clientDir }))
    // SPA fallback: unknown non-API paths get index.html.
    app.get('*', (c, next) =>
      c.req.path.startsWith('/api/')
        ? next()
        : serveStatic({ path: `${clientDir}/index.html` })(c, next)
    )
  }

  return app
}
