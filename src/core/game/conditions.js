import { z } from 'zod'

/**
 * 條件：針對變量的比較，可以用 and/or 組合，或檢查旗標、角色欄位。
 *
 * @typedef {{ path: string, op: '<' | '<=' | '==' | '!=' | '>=' | '>', value: number | string | boolean }
 *   | { flag: string }
 *   | { character: string, in: string[] }
 *   | { and: Condition[] }
 *   | { or: Condition[] }} Condition
 */

const OPS = ['<', '<=', '==', '!=', '>=', '>']

/** @type {import('zod').ZodType<Condition>} */
export const conditionSchema = z.lazy(() =>
  z.union([
    z.object({ path: z.string(), op: z.enum(OPS), value: z.union([z.number(), z.string(), z.boolean()]) }).strict(),
    z.object({ flag: z.string() }).strict(),
    z.object({ character: z.string(), in: z.array(z.string()).min(1) }).strict(),
    z.object({ and: z.array(conditionSchema).min(1) }).strict(),
    z.object({ or: z.array(conditionSchema).min(1) }).strict()
  ])
)

/**
 * @typedef {object} ConditionScope
 * @property {Record<string, unknown>} variables  `path` 會在這裡找值（也可以放 score 這類衍生的值）
 * @property {string[]} [flags]
 * @property {Record<string, unknown> | null} [character]
 */

/**
 * 判斷條件是否成立。找不到的 path 一律不成立。
 *
 * @param {Condition | undefined} condition  沒有條件時永遠成立
 * @param {ConditionScope} scope
 * @returns {boolean}
 */
export function evaluate(condition, scope) {
  if (!condition) return true
  if ('and' in condition) return condition.and.every((c) => evaluate(c, scope))
  if ('or' in condition) return condition.or.some((c) => evaluate(c, scope))
  if ('flag' in condition) return (scope.flags ?? []).includes(condition.flag)
  if ('character' in condition) {
    const val = scope.character?.[condition.character]
    return val !== undefined && condition.in.includes(String(val))
  }

  const actual = scope.variables[condition.path]
  if (actual === undefined) return false
  const expected = condition.value
  switch (condition.op) {
    case '<': return actual < expected
    case '<=': return actual <= expected
    case '==': return actual === expected
    case '!=': return actual !== expected
    case '>=': return actual >= expected
    case '>': return actual > expected
  }
  return false
}

/**
 * 把條件寫成玩家看得懂的文字，例如「金錢 ≥ 1」，用來說明按鈕為什麼不能按。
 *
 * @param {Condition | undefined} condition
 * @param {Record<string, string>} [labels]  變量 id → 顯示名稱
 */
export function describeCondition(condition, labels = {}) {
  if (!condition) return ''
  if ('and' in condition) return condition.and.map((c) => describeCondition(c, labels)).join('，且 ')
  if ('or' in condition) return condition.or.map((c) => describeCondition(c, labels)).join('，或 ')
  if ('flag' in condition) return `需要經歷：${condition.flag}`
  if ('character' in condition) return `限 ${condition.in.join('／')}`
  const op = { '<': '<', '<=': '≤', '==': '=', '!=': '≠', '>=': '≥', '>': '>' }[condition.op]
  return `${labels[condition.path] ?? condition.path} ${op} ${condition.value}`
}
