import { readSse } from './sse.js'

/** 送出 JSON 請求；失敗時丟出帶有伺服器錯誤訊息的 Error。 */
export async function request(path, { method = 'GET', body } = {}) {
  const res = await fetch(path, {
    method,
    headers: body === undefined ? {} : { 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body)
  })
  if (res.status === 204) return null
  const data = await res.json().catch(() => ({}))
  if (!res.ok) {
    const error = new Error(data.error ?? `HTTP ${res.status}`)
    error.status = res.status
    error.fields = data.fields
    throw error
  }
  return data
}

/**
 * 送出一個回合並讀取 SSE。handlers 依事件名稱呼叫：text、settled、done。
 * 收到 error 事件或 HTTP 錯誤時丟出 Error；中斷時丟出 AbortError。
 *
 * @param {string} gameId
 * @param {object} body
 * @param {{ signal: AbortSignal, onText?: (delta: string) => void, onSettled?: (state: any) => void, onDone?: (done: any) => void }} options
 */
export async function streamTurn(gameId, body, { signal, onText, onSettled, onDone }) {
  const res = await fetch(`/api/games/${gameId}/turns`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
    signal
  })
  if (!res.ok || !res.body) {
    const data = await res.json().catch(() => ({}))
    const error = new Error(data.error ?? `HTTP ${res.status}`)
    error.status = res.status
    throw error
  }
  for await (const { event, data } of readSse(res.body)) {
    const payload = JSON.parse(data)
    if (event === 'text') onText?.(payload.delta)
    else if (event === 'settled') onSettled?.(payload)
    else if (event === 'done') onDone?.(payload)
    else if (event === 'error') throw new Error(payload.message)
  }
}
