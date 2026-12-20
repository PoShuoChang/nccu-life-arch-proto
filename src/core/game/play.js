import { runRound } from '../round.js'
import { decisionInput, openingInput, prepareRound } from './engine.js'
import { applySettlement, runSettlement, settlementInput } from './settlement.js'

/**
 * @typedef {object} PlayedRound
 * @property {string} input  要寫進紀錄的玩家訊息
 * @property {boolean} hidden  玩家訊息要不要對玩家隱藏（開局回合）
 * @property {string} output  主回應
 * @property {import('./engine.js').Snapshot} snapshot  要寫進 AI 訊息的快照
 * @property {{ moduleId: string, message: string }[]} warnings
 */

/**
 * 有遊戲規則的劇本包的一個回合：
 * 遊戲引擎推進狀態 → 組 prompt、串流主回應 → 回合結算。
 * 這裡不寫入任何資料；玩家離開或主回應失敗時丟出例外。結算失敗不丟例外，而是回傳 pending 的快照。
 *
 * @param {object} options
 * @param {import('../pack.js').Pack} options.pack  pack.game 不能是 null
 * @param {{ role: 'user' | 'assistant', content: string, snapshot?: any }[]} options.history
 * @param {Record<string, unknown> | null} options.character
 * @param {{ choiceId: string } | { text: string } | null} options.decision  開局回合是 null
 * @param {import('../provider/types.js').ChatProvider} options.provider  主回應用
 * @param {import('../provider/types.js').ChatProvider} options.settlementProvider  結算用
 * @param {AbortSignal} options.signal
 * @param {(delta: string) => void | Promise<void>} options.onText
 * @param {() => number} [options.random]
 * @returns {Promise<PlayedRound>}
 */
export async function playRound({
  pack, history, character, decision, provider, settlementProvider, signal, onText, random
}) {
  const def = pack.game
  const prev = history.findLast((m) => m.role === 'assistant')?.snapshot ?? null
  const prepared = prepareRound(def, prev, decision, character, random)
  const opening = decision === null
  const input = opening ? openingInput(pack.character, character) : decisionInput(prepared.draft.resolved)

  // 一般回合（非開局、非自由發揮、非結局）的敘事只寫新事件，與舊決定結算互不相依 → 並行執行加速一倍
  const canParallel = !opening && !prepared.state.free && !prepared.state.ending
  let output
  let warnings
  let settleInput
  let settled

  if (canParallel) {
    settleInput = settlementInput(def, prepared.draft, '', history, input, character)
    const settleAbort = new AbortController()
    const onParentAbort = () => settleAbort.abort()
    signal.addEventListener('abort', onParentAbort, { once: true })
    const settlePromise = runSettlement({ def, input: settleInput, provider: settlementProvider, signal: settleAbort.signal })
    try {
      const roundRes = await runRound({
        pack, history, input, provider, signal, onText, state: prepared.state
      })
      output = roundRes.output
      warnings = roundRes.warnings
      settled = await settlePromise
    } catch (error) {
      settleAbort.abort()
      await settlePromise.catch(() => {})
      throw error
    } finally {
      signal.removeEventListener('abort', onParentAbort)
    }
  } else {
    const roundRes = await runRound({
      pack, history, input, provider, signal, onText, state: prepared.state
    })
    output = roundRes.output
    warnings = roundRes.warnings
    settleInput = settlementInput(def, prepared.draft, output, history, input, character)
    settled = await runSettlement({ def, input: settleInput, provider: settlementProvider, signal })
  }

  const allWarnings = [...prepared.warnings.map((message) => ({ moduleId: 'game', message })), ...warnings]
  signal.throwIfAborted()

  let snapshot = prepared.draft
  if (settled.ok) snapshot = applySettlement(def, prepared.draft, settled.result, settleInput)
  else allWarnings.push({ moduleId: 'settlement', message: settled.error })

  return { input, hidden: opening, output, snapshot, warnings: allWarnings }
}

/**
 * 重新結算一則 pending 的 AI 訊息。
 *
 * @param {object} options
 * @param {import('../pack.js').Pack} options.pack
 * @param {{ role: 'user' | 'assistant', content: string, snapshot?: any }[]} options.path  從頭到這則 AI 訊息
 * @param {import('../provider/types.js').ChatProvider} options.settlementProvider
 * @param {AbortSignal} options.signal
 * @returns {Promise<{ ok: true, snapshot: import('./engine.js').Snapshot } | { ok: false, error: string }>}
 */
export async function resettle({ pack, path, character = null, settlementProvider, signal }) {
  const def = pack.game
  const assistant = path.at(-1)
  const user = path.at(-2)
  const settleInput = settlementInput(def, assistant.snapshot, assistant.content, path.slice(0, -2), user.content, character)
  const settled = await runSettlement({ def, input: settleInput, provider: settlementProvider, signal })
  if (!settled.ok) return settled
  return { ok: true, snapshot: applySettlement(def, assistant.snapshot, settled.result, settleInput) }
}
