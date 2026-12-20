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
 * @typedef {object} DestinationPlan
 * @property {string} tierId
 * @property {string} tierLabel
 * @property {string} department
 * @property {'academic' | 'career'} focus
 * @property {string[]} hints  同科系、同層級的參考去向清單（供 AI 生成時參考）
 * @property {string} prompt  給 AI 的去向生成指引
 * @property {string} title  保底去向頭銜
 * @property {string} detail  保底去向說明
 *
 * @typedef {object} EndingResult
 * @property {string} id
 * @property {string} label
 * @property {string} prompt  給 LLM 的結局提示；不會存進快照
 * @property {number} score
 * @property {{ id: string, label: string }[]} titles
 * @property {DestinationPlan | null} destination
 */

/**
 * 依科系、分數與各項數值計算畢業去向的層級、方向與保底去向。
 *
 * @param {NonNullable<import('./definition.js').EndingsDef['destinations']>} dest
 * @param {Record<string, number>} variables
 * @param {number} score
 * @param {Record<string, unknown> | null} character
 * @returns {DestinationPlan}
 */
export function resolveDestination(dest, variables, score, character) {
  const scope = { variables: { ...variables, score }, character }
  const tier = dest.tiers.find((t) => evaluate(t.when, scope)) ?? dest.tiers.at(-1)
  const department = String(character?.[dest.departmentField] ?? '')
  const catalog = dest.byDepartment[department] ?? dest.defaultCatalog

  const academicVal = Number(variables[dest.academicVariable] ?? 0)
  const careerVal = Math.max(0, ...dest.careerVariables.map((k) => Number(variables[k] ?? 0)))
  const focus = academicVal >= careerVal ? 'academic' : 'career'

  let hints = []
  if (tier.id === 'apex') {
    hints = catalog.apex.length ? catalog.apex : dest.defaultCatalog.apex
  } else if (tier.id === 'elite') {
    const primary = focus === 'academic' ? catalog.academic : catalog.career
    const secondary = focus === 'academic' ? catalog.career : catalog.academic
    hints = [...primary, ...secondary]
    if (!hints.length) hints = focus === 'academic' ? dest.defaultCatalog.academic : dest.defaultCatalog.career
  } else if (tier.id === 'solid') {
    hints = catalog.solid.length ? catalog.solid : dest.defaultCatalog.solid
  }

  const title = tier.fallback?.title ?? hints[0] ?? `${department || '大學'}畢業生`
  const detail =
    tier.fallback?.detail ||
    (department ? `帶著在${department}累積的經歷，踏出畢業後的第一步。` : '帶著大學四年的累積，踏出畢業後的第一步。')

  return {
    tierId: tier.id,
    tierLabel: tier.label,
    department,
    focus,
    hints,
    prompt: tier.prompt,
    title,
    detail
  }
}

/**
 * 算出衍生分數，依序挑出第一個符合的結局，並列出所有符合的稱號與畢業去向。
 * 條件裡的 `path: score` 指的是衍生分數。
 *
 * @param {import('./definition.js').EndingsDef} def
 * @param {Record<string, number>} variables
 * @param {Record<string, unknown> | null} [character]
 * @returns {EndingResult}
 */
export function computeEnding(def, variables, character = null) {
  const score = computeScore(def.score, variables)
  const scope = { variables: { ...variables, score }, character }
  const ending = def.endings.find((e) => evaluate(e.when, scope)) ?? def.endings.at(-1)
  const titles = def.titles.filter((t) => evaluate(t.when, scope)).map(({ id, label }) => ({ id, label }))
  const destination = def.destinations ? resolveDestination(def.destinations, variables, score, character) : null
  return { id: ending.id, label: ending.label, prompt: ending.prompt, score, titles, destination }
}
