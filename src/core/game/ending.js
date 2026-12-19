import { evaluate } from './conditions.js'

/**
 * 依 endings.yaml 的 score 宣告計算衍生分數。
 * 平均值會先四捨五入成整數，再乘上權重；最後的分數也四捨五入，並依 clamp 夾值。
 *
 * @param {import('./definition.js').EndingsDef['score']} def
 * @param {Record<string, number>} variables
 * @returns {number}
 */
export function computeScore(def, variables) {
  let score = 0
  if (def.average) {
    const values = def.average.of.map((key) => Number(variables[key] ?? 0))
    const average = Math.round(values.reduce((sum, v) => sum + v, 0) / values.length)
    score += average * def.average.weight
  }
  for (const term of def.terms) score += Number(variables[term.variable] ?? 0) * term.weight
  // 只扣第一個符合的懲罰，所以作者要把較重的寫在前面。
  const penalty = def.penalties.find((p) => evaluate(p.when, { variables }))
  if (penalty) score -= penalty.value
  score = Math.round(score)
  if (def.clamp) score = Math.min(def.clamp[1], Math.max(def.clamp[0], score))
  return score
}

/**
 * @typedef {object} EndingResult
 * @property {string} id
 * @property {string} label
 * @property {string} prompt  給 LLM 的結局提示；不會存進快照
 * @property {number} score
 * @property {{ id: string, label: string }[]} titles
 */

/**
 * 算出衍生分數，依序挑出第一個符合的結局，並列出所有符合的稱號。
 * 條件裡的 `path: score` 指的是衍生分數。
 *
 * @param {import('./definition.js').EndingsDef} def
 * @param {Record<string, number>} variables
 * @returns {EndingResult}
 */
export function computeEnding(def, variables) {
  const score = computeScore(def.score, variables)
  const scope = { variables: { ...variables, score } }
  const ending = def.endings.find((e) => evaluate(e.when, scope)) ?? def.endings.at(-1)
  const titles = def.titles.filter((t) => evaluate(t.when, scope)).map(({ id, label }) => ({ id, label }))
  return { id: ending.id, label: ending.label, prompt: ending.prompt, score, titles }
}
