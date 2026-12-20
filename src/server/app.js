import { extname } from 'node:path'
import { Hono } from 'hono'
import { serveStatic } from '@hono/node-server/serve-static'
import { streamSSE } from 'hono/streaming'
import { z } from 'zod'
import { compileFields } from '../core/fields.js'
import { availableOptions, checkDecision, resolveEvent } from '../core/game/engine.js'
import { playRound, resettle } from '../core/game/play.js'
import { builtinModules } from '../core/modules/index.js'
import { listPackIds, loadPack, PackError } from '../core/pack.js'
import { runRound } from '../core/round.js'
import { StaleHeadError } from './store.js'

const createGameBody = z.object({ packId: z.string(), character: z.unknown().optional() })
// 純聊天的劇本包
const chatTurnBody = z.object({ input: z.string().trim().min(1) })
// 有遊戲規則的劇本包：開局、選選項，或自訂決定
const gameTurnBody = z.union([
  z.object({ start: z.literal(true) }).strict(),
  z.object({ choiceId: z.string().min(1) }).strict(),
  z.object({ text: z.string().trim().min(1).max(280) }).strict()
])

const CONTENT_TYPES = { '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp' }
const ASSETS_DIR = 'assets'

/** @param {import('../core/pack.js').Pack} pack */
const visibleKeys = (pack) =>
  Object.entries(pack.game.variables).filter(([, d]) => d.visible).map(([k]) => k)

/** 只留下玩家看得到的變量。 */
const pickVisible = (pack, values) =>
  Object.fromEntries(visibleKeys(pack).filter((k) => k in values).map((k) => [k, values[k]]))

/**
 * 給前端的遊戲狀態。隱藏的變量不會出現在這裡。
 *
 * @param {import('../core/pack.js').Pack} pack
 * @param {import('../core/game/engine.js').Snapshot | null} snapshot  head 的快照；還沒開局時是 null
 */
const RELATION_RANK = { partner: 0, close_friend: 1, acquaintance: 2, stranger: 3 }

function visiblePeers(snapshot) {
  return (snapshot.peers ?? [])
    .filter((p) => p.met)
    .map(({ id, name, gender, department, relation, affinity, status, archetypeLabel }) => ({
      id,
      name,
      gender,
      department,
      relation,
      affinity,
      status,
      archetypeLabel
    }))
    .sort((a, b) => (RELATION_RANK[a.relation] ?? 9) - (RELATION_RANK[b.relation] ?? 9) || b.affinity - a.affinity)
}

function stateView(pack, snapshot, character = null) {
  const def = pack.game
  if (!snapshot) {
    return { started: false, variables: null, effects: {}, timeline: null, event: null, options: [], resolved: null, settlement: 'settled', ending: null, peers: [] }
  }
  const stage = def.stages[snapshot.timeline.stageIndex]
  const event = resolveEvent(def, snapshot.current?.eventId, snapshot.peers ?? [], character)
  return {
    started: true,
    variables: pickVisible(pack, snapshot.variables),
    effects: pickVisible(pack, snapshot.effects),
    timeline: { stageIndex: snapshot.timeline.stageIndex, count: snapshot.timeline.count, stageId: stage.id, label: stage.label, eventsBefore: stage.eventsBefore },
    event: snapshot.current
      ? event
        ? { id: event.id, type: event.type, category: event.category ?? null, title: event.title, description: event.description }
        : { id: null, type: 'free', category: null, title: '自由發揮', description: '' }
      : null,
    options: availableOptions(def, snapshot, character),
    resolved: snapshot.resolved,
    settlement: snapshot.settlement,
    ending: snapshot.ending,
    peers: visiblePeers(snapshot)
  }
}

/** 把 zod 錯誤轉成 [{ path, message }]。 */
const fieldErrors = (error) => error.issues.map((i) => ({ path: i.path.join('.'), message: i.message }))

/**
 * 建立 Hono app，但不啟動伺服器，所以測試可以直接呼叫 `app.request(...)`。
 * 資料庫、provider、劇本包目錄都從外部傳進來（依賴注入），測試時可以換成假的。
 *
 * @param {object} options
 * @param {import('./store.js').Store} options.store
 * @param {import('../core/provider/types.js').ChatProvider} options.provider  主回應用
 * @param {import('../core/provider/types.js').ChatProvider} [options.settlementProvider]  回合結算用，預設跟 provider 相同
 * @param {string} options.contentDir  放劇本包的目錄
 * @param {string} [options.clientDir]  正式環境時，從這個目錄提供打包好的前端
 * @param {() => number} [options.random]  抽事件用的亂數，測試時可以固定
 */
export function createApp({ store, provider, settlementProvider = provider, contentDir, clientDir, random = Math.random }) {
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

  // ── 劇本包 ──────────────────────────────────────────────

  app.get('/api/packs', async (c) => {
    const packs = []
    for (const id of await listPackIds(contentDir)) {
      const loaded = await tryLoadPack(id)
      if ('error' in loaded) {
        console.warn('Skipping broken pack:', loaded.error)
        continue
      }
      packs.push({ id, name: loaded.pack.name, hasGame: loaded.pack.game !== null })
    }
    return c.json(packs)
  })

  // 只回傳公開資訊：不能回傳 prompt、事件或知識的內容。
  app.get('/api/packs/:id', async (c) => {
    const loaded = await tryLoadPack(c.req.param('id'))
    if ('error' in loaded) return c.json({ error: loaded.error }, 404)
    const { pack } = loaded
    const id = pack.id
    return c.json({
      id,
      name: pack.name,
      hasGame: pack.game !== null,
      character: pack.character,
      variables: pack.game
        ? Object.fromEntries(
            visibleKeys(pack).map((k) => {
              const d = pack.game.variables[k]
              return [k, { label: d.label ?? k, min: d.min ?? null, max: d.max ?? null }]
            })
          )
        : null,
      stages: pack.game ? pack.game.stages.map((s) => ({ id: s.id, label: s.label, eventsBefore: s.eventsBefore })) : null,
      categories: pack.ui.categories.map((cat) => ({
        id: cat.id,
        label: cat.label,
        icon: cat.icon ? `/api/packs/${id}/${ASSETS_DIR}/${cat.icon}` : null
      }))
    })
  })

  // 劇本包的介面素材（例如類別圖示），只提供 assets/ 資料夾裡的檔案。
  app.get('/api/packs/:id/assets/*', async (c) => {
    const loaded = await tryLoadPack(c.req.param('id'))
    if ('error' in loaded) return c.json({ error: loaded.error }, 404)
    const prefix = `/api/packs/${loaded.pack.id}/${ASSETS_DIR}/`
    const file = decodeURIComponent(c.req.path.slice(prefix.length))
    const type = CONTENT_TYPES[extname(file).toLowerCase()]
    if (!type || file.includes('..')) return c.json({ error: 'Not found' }, 404)
    try {
      const bytes = await loaded.pack.readBytes(`${ASSETS_DIR}/${file}`)
      return c.body(bytes, 200, { 'content-type': type, 'cache-control': 'max-age=3600' })
    } catch {
      return c.json({ error: 'Not found' }, 404)
    }
  })

  // ── 遊戲 ────────────────────────────────────────────────

  app.post('/api/games', async (c) => {
    const body = createGameBody.safeParse(await c.req.json().catch(() => null))
    if (!body.success) return c.json({ error: 'packId is required' }, 400)

    // 玩家選了不存在的劇本包 → 請求有誤（400）
    const loaded = await tryLoadPack(body.data.packId)
    if ('error' in loaded) return c.json({ error: loaded.error }, 400)
    const { pack } = loaded

    let character = null
    if (pack.character) {
      const parsed = compileFields(pack.character).safeParse(body.data.character ?? {})
      if (!parsed.success) {
        return c.json({ error: 'Invalid character', fields: fieldErrors(parsed.error) }, 400)
      }
      character = parsed.data
    }

    const game = store.createGame(pack.id, character)
    return c.json({ id: game.id, packId: game.packId }, 201)
  })

  app.get('/api/games', async (c) => {
    const packs = new Map()
    const games = []
    for (const row of store.listGames()) {
      if (!packs.has(row.packId)) {
        const loaded = await tryLoadPack(row.packId)
        packs.set(row.packId, 'error' in loaded ? null : loaded.pack)
      }
      const pack = packs.get(row.packId)
      const stageIndex = row.headSnapshot?.timeline?.stageIndex
      games.push({
        id: row.id,
        packId: row.packId,
        packName: pack?.name ?? row.packId,
        characterName: row.character ? String(row.character.name ?? Object.values(row.character)[0] ?? '') : null,
        stageLabel: pack?.game && stageIndex !== undefined ? pack.game.stages[stageIndex]?.label ?? null : null,
        ended: row.endedAt !== null,
        updatedAt: row.updatedAt
      })
    }
    return c.json(games)
  })

  app.get('/api/games/:id', async (c) => {
    const game = store.getGame(c.req.param('id'))
    if (!game) return c.json({ error: 'Game not found' }, 404)
    const path = store.pathToHead(game)
    const base = { id: game.id, packId: game.packId }

    const loaded = await tryLoadPack(game.packId)
    const pack = 'error' in loaded ? null : loaded.pack
    if (!pack?.game) {
      const messages = path.map(({ id, role, content }) => ({ id, role, content }))
      return c.json({ ...base, messages })
    }

    const messages = path.map((m) => {
      const view = { id: m.id, role: m.role, content: m.content }
      if (m.hidden) view.hidden = true
      if (m.role === 'assistant' && m.snapshot) {
        view.resolved = m.snapshot.resolved
        view.effects = pickVisible(pack, m.snapshot.effects ?? {})
      }
      return view
    })
    const head = path.at(-1)?.snapshot ?? null
    return c.json({
      ...base,
      character: game.character,
      endedAt: game.endedAt,
      messages,
      state: stateView(pack, head, game.character)
    })
  })

  app.delete('/api/games/:id', (c) => {
    if (!store.deleteGame(c.req.param('id'))) return c.json({ error: 'Game not found' }, 404)
    return c.body(null, 204)
  })

  /**
   * 串流執行一個回合，結束後寫入。
   * @param {any} c
   * @param {(signal: AbortSignal, onText: (delta: string) => Promise<void>) => Promise<{ input: string, output: string, snapshot: any, hidden?: boolean, warnings: any[] }>} run
   * @param {object} game
   * @param {import('../core/pack.js').Pack} pack
   */
  function streamRound(c, game, pack, run) {
    return streamSSE(c, async (stream) => {
      // 玩家斷線時（關掉頁面、按停止），Hono 會觸發 onAbort。
      // 把它轉成 AbortSignal 一路傳下去，連對 LLM 的請求也一起取消。
      const abort = new AbortController()
      stream.onAbort(() => abort.abort())

      try {
        const round = await run(abort.signal, (delta) =>
          stream.writeSSE({ event: 'text', data: JSON.stringify({ delta }) })
        )
        // 每回合只寫入一次，而且要等所有 afterResponse 和回合結算都跑完。
        const { assistantId } = store.commitRound(game.id, game.headId, {
          input: round.input,
          output: round.output,
          snapshot: round.snapshot,
          hidden: round.hidden,
          ended: Boolean(round.snapshot?.ending)
        })
        const pending = round.snapshot?.settlement === 'pending'
        if (pack.game && !pending) {
          await stream.writeSSE({ event: 'settled', data: JSON.stringify(stateView(pack, round.snapshot, game.character)) })
        }
        const done = { messageId: assistantId, warnings: round.warnings }
        if (pack.game) done.pending = pending
        await stream.writeSSE({ event: 'done', data: JSON.stringify(done) })
      } catch (error) {
        if (abort.signal.aborted) return // 玩家已經離開，沒有人會收到錯誤訊息
        if (!(error instanceof StaleHeadError)) console.error('Round failed:', error, error?.detail ?? '')
        await stream.writeSSE({
          event: 'error',
          data: JSON.stringify({ message: error instanceof Error ? error.message : 'Turn failed' })
        })
      }
    })
  }

  app.post('/api/games/:id/turns', async (c) => {
    const game = store.getGame(c.req.param('id'))
    if (!game) return c.json({ error: 'Game not found' }, 404)

    // 遊戲建立後劇本包才壞掉（作者改壞了檔案）→ 伺服器端的問題（500）
    const loaded = await tryLoadPack(game.packId)
    if ('error' in loaded) return c.json({ error: loaded.error }, 500)
    const { pack } = loaded
    const path = store.pathToHead(game)
    const raw = await c.req.json().catch(() => null)

    if (!pack.game) {
      const body = chatTurnBody.safeParse(raw)
      if (!body.success) return c.json({ error: 'input is required' }, 400)
      const history = path.map(({ role, content }) => ({ role, content }))
      return streamRound(c, game, pack, async (signal, onText) => {
        const { output, warnings } = await runRound({ pack, history, input: body.data.input, provider, signal, onText })
        return { input: body.data.input, output, snapshot: {}, warnings }
      })
    }

    const body = gameTurnBody.safeParse(raw)
    if (!body.success) return c.json({ error: 'Expected { start: true }, { choiceId } or { text } (up to 280 characters)' }, 400)
    const head = path.at(-1)?.snapshot ?? null

    let decision = null
    if ('start' in body.data) {
      if (path.length) return c.json({ error: 'The game has already started' }, 409)
    } else {
      if (!head) return c.json({ error: 'The game has not started yet' }, 409)
      if (head.settlement === 'pending') return c.json({ error: 'The last round is not settled yet' }, 409)
      if (game.endedAt || head.ending) return c.json({ error: 'The game has ended' }, 409)
      decision = body.data
      const problem = checkDecision(pack.game, head, decision, game.character)
      if (problem) return c.json({ error: problem }, 400)
    }

    const history = path.map(({ role, content, snapshot }) => ({ role, content, snapshot }))
    return streamRound(c, game, pack, (signal, onText) =>
      playRound({
        pack, history, character: game.character, decision, provider, settlementProvider, signal, onText, random
      })
    )
  })

  // 只重跑一則待結算 AI 訊息的回合結算。
  app.post('/api/messages/:id/settle', async (c) => {
    const message = store.getMessage(c.req.param('id'))
    if (!message) return c.json({ error: 'Message not found' }, 404)
    const game = store.getGame(message.gameId)
    if (game.headId !== message.id || message.snapshot?.settlement !== 'pending') {
      return c.json({ error: 'Only the latest round can be settled, and only while it is pending' }, 409)
    }
    const loaded = await tryLoadPack(game.packId)
    if ('error' in loaded) return c.json({ error: loaded.error }, 500)
    const { pack } = loaded

    const path = store.pathToHead(game)
    const result = await resettle({ pack, path, character: game.character, settlementProvider, signal: c.req.raw.signal })
    if (!result.ok) return c.json({ error: result.error }, 502)
    if (!store.settleMessage(game.id, message.id, result.snapshot)) {
      return c.json({ error: 'The round was settled or moved on in the meantime' }, 409)
    }
    return c.json(stateView(pack, result.snapshot, game.character))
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
