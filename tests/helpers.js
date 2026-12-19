import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createApp } from '../src/server/app.js'
import { openStore } from '../src/server/store.js'

/**
 * 假的 provider：script(messages, signal) 是一個 async generator，決定要吐出什麼。
 * calls 記錄每次收到的 messages，用來檢查 prompt 組得對不對。
 */
export function scriptedProvider(script = async function* () {}) {
  const calls = []
  return {
    calls,
    stream(messages, { signal }) {
      calls.push(messages)
      return script(messages, signal)
    }
  }
}

/** 建立測試用的 app：記憶體資料庫，加上一個暫存的 demo 劇本包。 */
export function makeTestApp({ provider = scriptedProvider() } = {}) {
  const contentDir = mkdtempSync(join(tmpdir(), 'rpl-content-'))
  mkdirSync(join(contentDir, 'demo'))
  writeFileSync(
    join(contentDir, 'demo', 'pack.yaml'),
    'name: Demo\nmodules:\n  - id: system\n  - id: history\n'
  )
  writeFileSync(join(contentDir, 'demo', 'system.md'), 'You narrate.\n')

  const store = openStore(':memory:')
  const app = createApp({ store, provider, contentDir })
  return { app, store, provider }
}

const json = (body) => ({
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify(body)
})

export async function createGame(app, packId = 'demo') {
  return app.request('/api/games', json({ packId }))
}

export function sendTurn(app, gameId, input) {
  return app.request(`/api/games/${gameId}/turns`, json({ input }))
}

export async function getMessages(app, gameId) {
  const res = await app.request(`/api/games/${gameId}`)
  return (await res.json()).messages
}

/** 把 SSE 回應的文字解析成 [{ event, data }]，data 已經 JSON.parse。 */
export function parseSse(text) {
  return text
    .split('\n\n')
    .filter((block) => block.trim())
    .map((block) => {
      const lines = block.split('\n')
      const event = lines.find((l) => l.startsWith('event:'))?.slice(6).trim() ?? 'message'
      const data = lines
        .filter((l) => l.startsWith('data:'))
        .map((l) => l.slice(5).trim())
        .join('\n')
      return { event, data: JSON.parse(data) }
    })
}
