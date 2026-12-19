import { assemble, runAfterResponse } from './assembly.js'

/**
 * @typedef {object} TurnResult
 * @property {string} output  主回應的完整文字
 * @property {import('./assembly.js').ModuleError[]} warnings  afterResponse 失敗的模組
 */

/**
 * 執行一個回合：組裝 prompt → 串流取得回應 → 執行 afterResponse。
 * 這裡不寫入任何資料；provider 出錯或被中斷時直接丟出例外，由呼叫端決定怎麼處理。
 *
 * @param {object} options
 * @param {import('./pack.js').Pack} options.pack
 * @param {{ role: string, content: string }[]} options.history  已寫入的對話，舊的在前
 * @param {string} options.input  這回合玩家送出的內容
 * @param {import('./provider/types.js').ChatProvider} options.provider
 * @param {AbortSignal} options.signal
 * @param {(delta: string) => void | Promise<void>} options.onText  每收到一段文字就呼叫一次
 * @returns {Promise<TurnResult>}
 */
export async function runTurn({ pack, history, input, provider, signal, onText }) {
  const ctx = { pack, history, input }
  const messages = await assemble(pack.modules, ctx)

  let output = ''
  for await (const delta of provider.stream(messages, { signal })) {
    output += delta
    await onText(delta)
    // 玩家已經離開的話，就不要再向 provider 拉下一段。
    signal.throwIfAborted()
  }

  const warnings = await runAfterResponse(pack.modules, ctx, output)
  return { output, warnings }
}
