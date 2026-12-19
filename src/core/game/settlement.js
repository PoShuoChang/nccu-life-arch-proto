import { z } from 'zod'
import { currentStageMessages } from './engine.js'

/**
 * 回合結算：主回應寫完之後，另外請 LLM 裁定數值效果、決定下一個事件的選項，
 * 需要時再寫階段摘要。
 *
 * @typedef {import('./definition.js').GameDefinition} GameDefinition
 * @typedef {import('./definition.js').GameEvent} GameEvent
 * @typedef {import('./engine.js').Snapshot} Snapshot
 * @typedef {import('./engine.js').Option} Option
 *
 * @typedef {object} SettlementInput
 * @property {Record<string, number>} variables  效果套用前的數值
 * @property {GameEvent | null} event  玩家回應的事件（自由發揮時是 null）
 * @property {import('./engine.js').Decision | null} decision  開局回合是 null
 * @property {string} narrative  這回合的主回應
 * @property {GameEvent | null} next  下一個事件；結局回合或自由發揮時是 null
 * @property {boolean} improvise  下一個情境是自由發揮（沒有作者選項），選項全部由 AI 提出
 * @property {{ stageId: string, label: string, messages: { role: string, content: string }[] } | null} summarize
 *   要寫摘要的階段（只有回應大時間點事件的那一回合才有）
 * @property {number} budget  這回合的效果預算
 *
 * @typedef {object} SettlementResult
 * @property {Record<string, number>} effects
 * @property {boolean | null} successful
 * @property {Option[] | null} options  合併後的最終選項
 * @property {string | null} summary
 */

/**
 * 從快照重建結算需要的輸入。回合剛結束時和「重新結算」時都用這個函式，
 * 所以兩者看到的內容完全一樣。
 *
 * @param {GameDefinition} def
 * @param {Snapshot} draft  這回合的快照（settlement 可能是 pending）
 * @param {string} narrative
 * @param {{ role: string, content: string, snapshot?: any }[]} historyBefore  這回合之前的訊息
 * @param {string} input  這回合的玩家訊息
 * @returns {SettlementInput}
 */
export function settlementInput(def, draft, narrative, historyBefore, input) {
  const event = draft.resolved?.eventId ? def.events.get(draft.resolved.eventId) ?? null : null
  const next = draft.current?.eventId ? def.events.get(draft.current.eventId) ?? null : null

  let summarize = null
  if (event?.type === 'milestone') {
    const stage = def.stages[draft.timeline.stageIndex - 1]
    const before = currentStageMessages(historyBefore, draft.summaries.length)
    summarize = {
      stageId: stage.id,
      label: stage.label,
      messages: [
        ...before.map(({ role, content }) => ({ role, content })),
        { role: 'user', content: input },
        { role: 'assistant', content: narrative }
      ]
    }
  }

  return {
    variables: draft.variables,
    event,
    decision: draft.resolved,
    narrative,
    next,
    improvise: draft.current?.type === 'free',
    summarize,
    budget: event?.type === 'advanced' ? def.effects.advancedBudget : def.effects.budget
  }
}

/** 給 LLM 看的事件描述，包含作者選項。 */
function describeEvent(event, withEffects) {
  const lines = [`標題：${event.title}`, `描述：${event.description}`, '作者寫的選項：']
  for (const c of event.choices) {
    const effects = withEffects && Object.keys(c.effects).length ? `（參考效果：${JSON.stringify(c.effects)}）` : ''
    lines.push(`- id: ${c.id}｜${c.label}${c.hint ? `：${c.hint}` : ''}${effects}`)
  }
  return lines.join('\n')
}

/**
 * 組出結算請求的 messages：作者的 settlement prompt，加上程式依變量結構產生的格式說明。
 *
 * @param {GameDefinition} def
 * @param {SettlementInput} input
 * @returns {import('../assembly.js').ChatMessage[]}
 */
export function buildSettlementMessages(def, input) {
  const needEffects = input.decision !== null
  const variableList = Object.entries(def.variables)
    .map(([key, d]) => `${key}（${d.label ?? key}，目前 ${input.variables[key]}${d.min !== undefined ? `，範圍 ${d.min}~${d.max}` : ''}）`)
    .join('、')

  const format = ['# 輸出格式', '只輸出一個 JSON 物件，不要有其他文字或 Markdown。欄位：']
  if (needEffects) {
    format.push(
      `- "effects"：物件，鍵是變量 id，值是整數。變量：${variableList}。` +
        `每項介於 -${def.effects.perVariableLimit} 到 ${def.effects.perVariableLimit}，所有值的絕對值總和不超過 ${input.budget}。不相關的變量可以省略。`,
      '- "successful"：布林值，玩家是否達成這個事件的直接目標。'
    )
  }
  if (input.next) {
    format.push(
      '- "options"：陣列，下一個事件最終要給玩家的選項，每個是 { "id"?, "label", "hint" }。' +
        '作者寫的選項都要保留，可以改寫 label 和 hint 讓它貼合剛寫好的敘事，但 id 不能改；' +
        `也可以新增沒有 id 的選項，總數最多 4 個。`
    )
  }
  if (input.improvise) {
    format.push(
      '- "options"：陣列，2~4 個選項，每個是 { "label", "hint" }。下一個情境沒有作者準備的選項，' +
        '請依剛寫好的敘事提出合理、各有代價的行動。'
    )
  }
  if (input.summarize) {
    format.push(`- "summary"：字串，用 150~300 字摘要「${input.summarize.label}」這個階段發生的事，之後會取代這個階段的原文。`)
  }

  const data = []
  if (input.decision) {
    data.push(
      '## 玩家回應的事件',
      input.event ? describeEvent(input.event, true) : '（沒有事件，由敘事者自由發揮）',
      '## 玩家的決定',
      input.decision.custom ? `自訂：${input.decision.label}` : `選項 ${input.decision.choiceId}：${input.decision.label}`
    )
  } else {
    data.push('## 這是開局回合，不需要 effects。')
  }
  data.push('## 本回合的敘事', input.narrative)
  if (input.next) data.push('## 下一個事件', describeEvent(input.next, false))
  if (input.improvise) data.push('## 下一個情境', '（自由發揮：敘事最後提出的情境，沒有作者選項）')
  if (input.summarize) {
    data.push(
      `## 「${input.summarize.label}」階段的紀錄`,
      input.summarize.messages.map((m) => `${m.role === 'user' ? '玩家' : '敘事'}：${m.content}`).join('\n\n')
    )
  }

  return [
    { role: 'system', content: `${def.settlementPrompt}\n\n${format.join('\n')}` },
    { role: 'user', content: data.join('\n\n') }
  ]
}

/**
 * 從文字裡取出第一個完整的 JSON 物件（略過字串裡的大括號）。找不到時回傳 null。
 *
 * @param {string} text
 * @returns {unknown | null}
 */
export function extractJson(text) {
  for (let start = text.indexOf('{'); start !== -1; start = text.indexOf('{', start + 1)) {
    let depth = 0
    let inString = false
    let escaped = false
    for (let i = start; i < text.length; i++) {
      const ch = text[i]
      if (inString) {
        if (escaped) escaped = false
        else if (ch === '\\') escaped = true
        else if (ch === '"') inString = false
      } else if (ch === '"') inString = true
      else if (ch === '{') depth++
      else if (ch === '}' && --depth === 0) {
        try {
          return JSON.parse(text.slice(start, i + 1))
        } catch {
          break // 這個起點不是合法的 JSON，換下一個 {
        }
      }
    }
  }
  return null
}

/** 結算的回應不合格。 */
export class SettlementError extends Error {}

/**
 * 驗證 LLM 的結算回應，並合併選項。不合格時丟出 SettlementError。
 *
 * @param {GameDefinition} def
 * @param {SettlementInput} input
 * @param {string} text  LLM 的原始回應
 * @returns {SettlementResult}
 */
export function parseSettlement(def, input, text) {
  const json = extractJson(text)
  if (json === null) throw new SettlementError('Settlement reply contains no JSON object')

  const needEffects = input.decision !== null
  const schema = z.object({
    effects: needEffects ? z.record(z.string(), z.number().int()).default({}) : z.unknown().optional(),
    successful: z.boolean().nullish(),
    options: input.next
      ? z.array(z.object({ id: z.string().nullish(), label: z.string().trim().min(1), hint: z.string().nullish() })).default([])
      : input.improvise
        ? z.array(z.object({ label: z.string().trim().min(1), hint: z.string().nullish() }).passthrough()).min(2)
        : z.unknown().optional(),
    summary: input.summarize ? z.string().trim().min(1) : z.unknown().optional()
  })
  const parsed = schema.safeParse(json)
  if (!parsed.success) {
    throw new SettlementError(
      `Settlement reply is invalid: ${parsed.error.issues.map((i) => `${i.path.join('.') || '(root)'}: ${i.message}`).join('; ')}`
    )
  }
  const data = parsed.data

  /** @type {Record<string, number>} */
  const effects = {}
  if (needEffects) {
    let total = 0
    for (const [key, value] of Object.entries(data.effects)) {
      if (!(key in def.variables)) throw new SettlementError(`Settlement effect on unknown variable "${key}"`)
      if (Math.abs(value) > def.effects.perVariableLimit) {
        throw new SettlementError(`Settlement effect ${key}=${value} exceeds ±${def.effects.perVariableLimit}`)
      }
      total += Math.abs(value)
      if (value !== 0) effects[key] = value
    }
    if (total > input.budget) throw new SettlementError(`Settlement effects total ${total} exceeds budget ${input.budget}`)
  }

  let options = null
  if (input.next) {
    const authored = input.next.choices
    const authoredIds = authored.map((c) => c.id)
    const given = data.options
    // 作者選項：只拿 AI 改寫的文字；id、需求條件、旗標都由程式從事件定義補回來。
    options = authored.map((c) => {
      const rewrite = given.find((o) => o.id === c.id)
      return { id: c.id, label: rewrite?.label ?? c.label, hint: rewrite?.hint ?? c.hint ?? '', origin: 'authored' }
    })
    const added = given
      .filter((o) => !o.id || !authoredIds.includes(o.id))
      .slice(0, Math.max(0, 4 - authored.length))
      .map((o, i) => ({ id: `ai-${i + 1}`, label: o.label, hint: o.hint ?? '', origin: 'ai' }))
    options.push(...added)
  } else if (input.improvise) {
    options = data.options.slice(0, 4).map((o, i) => ({ id: `ai-${i + 1}`, label: o.label, hint: o.hint ?? '', origin: 'ai' }))
  }

  return {
    effects,
    successful: data.successful ?? null,
    options,
    summary: input.summarize ? data.summary : null
  }
}

/**
 * 發出結算請求，不合格就重試，最多 retries 次。
 * 玩家中途離開時會丟出例外（不會被當成失敗吞掉），呼叫端就不會寫入。
 *
 * @param {object} options
 * @param {GameDefinition} options.def
 * @param {SettlementInput} options.input
 * @param {import('../provider/types.js').ChatProvider} options.provider
 * @param {AbortSignal} options.signal
 * @returns {Promise<{ ok: true, result: SettlementResult } | { ok: false, error: string }>}
 */
export async function runSettlement({ def, input, provider, signal }) {
  const messages = buildSettlementMessages(def, input)
  let lastError = 'Settlement failed'
  for (let attempt = 0; attempt <= def.effects.retries; attempt++) {
    signal.throwIfAborted()
    try {
      let text = ''
      for await (const delta of provider.stream(messages, { signal })) text += delta
      return { ok: true, result: parseSettlement(def, input, text) }
    } catch (error) {
      if (signal.aborted) throw error
      lastError = error instanceof Error ? error.message : String(error)
      if (error?.detail) console.error('Settlement provider error:', error.detail)
    }
  }
  return { ok: false, error: lastError }
}

/**
 * 把結算結果套進快照：效果依變量的 min/max 夾值，選項換成最終版本，需要時加上階段摘要。
 *
 * @param {GameDefinition} def
 * @param {Snapshot} draft
 * @param {SettlementResult} result
 * @param {SettlementInput} input
 * @returns {Snapshot}
 */
export function applySettlement(def, draft, result, input) {
  const variables = { ...draft.variables }
  const applied = {}
  for (const [key, delta] of Object.entries(result.effects)) {
    const { min = -Infinity, max = Infinity } = def.variables[key]
    const value = Math.min(max, Math.max(min, variables[key] + delta))
    if (value !== variables[key]) applied[key] = value - variables[key]
    variables[key] = value
  }
  return {
    ...draft,
    variables,
    effects: applied,
    current: draft.current && result.options ? { ...draft.current, options: result.options } : draft.current,
    summaries: input.summarize
      ? [...draft.summaries, { stageId: input.summarize.stageId, text: result.summary }]
      : draft.summaries,
    settlement: 'settled'
  }
}
