import { z } from 'zod'
import { fieldsSchema } from '../fields.js'
import { conditionSchema } from './conditions.js'

/**
 * @typedef {import('./conditions.js').Condition} Condition
 *
 * @typedef {object} Choice  作者寫的選項
 * @property {string} id
 * @property {string} label
 * @property {string} [hint]
 * @property {Condition} [requires]  不成立時按鈕停用
 * @property {Record<string, number>} effects  給回合結算當參考，不會直接套用
 * @property {string[]} flags  玩家選了這個選項時由程式加上
 *
 * @typedef {object} GameEvent
 * @property {string} id
 * @property {'main' | 'advanced' | 'random' | 'milestone'} type
 * @property {string} [category]  介面用的類別 id
 * @property {string} title
 * @property {string} description
 * @property {string[]} tags
 * @property {string[]} [stages]  可以出現的階段 id；省略代表全部
 * @property {Condition} [when]
 * @property {number} probability
 * @property {boolean} repeatable
 * @property {Choice[]} choices
 *
 * @typedef {object} Stage
 * @property {string} id
 * @property {string} label
 * @property {number} eventsBefore  這個階段要先發生幾個一般事件
 * @property {GameEvent | null} milestone  階段結束時的大時間點事件；最後一個階段沒有
 *
 * @typedef {object} EndingsDef
 * @property {{ average?: { of: string[], weight: number }, terms: { variable: string, weight: number }[],
 *   penalties: { when: Condition, value: number }[], clamp?: [number, number] }} score
 * @property {{ id: string, label: string, when?: Condition, prompt: string }[]} endings
 * @property {{ id: string, label: string, when: Condition }[]} titles
 *
 * @typedef {object} GameDefinition  劇本包的遊戲規則（pack.yaml 的 game 區塊加上它引用的檔案）
 * @property {string} settlementPrompt  回合結算 prompt 的內容
 * @property {{ perVariableLimit: number, budget: number, advancedBudget: number, retries: number }} effects
 * @property {number} randomEventProbability
 * @property {Record<string, import('../fields.js').FieldDef>} variables
 * @property {Record<string, string>} variableLabels
 * @property {Stage[]} stages
 * @property {Map<string, GameEvent>} events  事件池和大時間點事件，以 id 為鍵
 * @property {GameEvent[]} pool
 * @property {EndingsDef} endings
 */

export const gameConfigSchema = z.object({
  settlementPrompt: z.string().default('settlement.md'),
  variables: z.string().default('variables.yaml'),
  timeline: z.string().default('timeline.yaml'),
  pool: z.string().default('events/pool'),
  endings: z.string().default('endings.yaml'),
  effects: z
    .object({
      perVariableLimit: z.number().int().positive().default(10),
      budget: z.number().int().positive().default(18),
      advancedBudget: z.number().int().positive().default(30),
      retries: z.number().int().min(0).default(1)
    })
    .default({}),
  randomEventProbability: z.number().min(0).max(1).default(0)
})

const choiceSchema = z.object({
  id: z.string().min(1),
  label: z.string().min(1),
  hint: z.string().optional(),
  requires: conditionSchema.optional(),
  effects: z.record(z.string(), z.number().int()).default({}),
  flags: z.array(z.string()).default([])
})

const eventSchema = z.object({
  id: z.string().min(1),
  type: z.enum(['main', 'advanced', 'random']).default('main'),
  category: z.string().optional(),
  title: z.string().min(1),
  description: z.string().min(1),
  tags: z.array(z.string()).default([]),
  stages: z.array(z.string()).optional(),
  when: conditionSchema.optional(),
  probability: z.number().min(0).max(1).default(1),
  repeatable: z.boolean().default(false),
  choices: z.array(choiceSchema).min(1).max(4)
})

const milestoneSchema = eventSchema.omit({ type: true, stages: true, probability: true, repeatable: true })

const timelineSchema = z.object({
  stages: z
    .array(
      z.object({
        id: z.string().min(1),
        label: z.string().min(1),
        eventsBefore: z.number().int().min(0),
        milestone: z.string().optional()
      })
    )
    .min(1)
})

const destinationTierSchema = z.object({
  id: z.string().min(1),
  label: z.string().min(1),
  when: conditionSchema.optional(),
  prompt: z.string().min(1),
  fallback: z.object({ title: z.string().min(1), detail: z.string().default('') }).optional()
})

const destinationCatalogSchema = z.object({
  apex: z.array(z.string().min(1)).default([]),
  academic: z.array(z.string().min(1)).default([]),
  career: z.array(z.string().min(1)).default([]),
  solid: z.array(z.string().min(1)).default([])
})

const destinationsSchema = z.object({
  departmentField: z.string().default('department'),
  academicVariable: z.string().default('academic'),
  careerVariables: z.array(z.string()).default(['skills', 'social', 'experience']),
  tiers: z.array(destinationTierSchema).min(1),
  byDepartment: z.record(z.string(), destinationCatalogSchema).default({}),
  defaultCatalog: destinationCatalogSchema.default({ apex: [], academic: [], career: [], solid: [] })
})

const endingsSchema = z.object({
  score: z
    .object({
      average: z.object({ of: z.array(z.string()).min(1), weight: z.number() }).optional(),
      terms: z.array(z.object({ variable: z.string(), weight: z.number() })).default([]),
      penalties: z.array(z.object({ when: conditionSchema, value: z.number() })).default([]),
      clamp: z.tuple([z.number(), z.number()]).optional()
    })
    .default({}),
  endings: z
    .array(z.object({ id: z.string(), label: z.string(), when: conditionSchema.optional(), prompt: z.string() }))
    .min(1),
  titles: z.array(z.object({ id: z.string(), label: z.string(), when: conditionSchema })).default([]),
  destinations: destinationsSchema.optional()
})

/** 劇本包的遊戲規則有問題。message 會寫出檔案和欄位。 */
export class GameDefinitionError extends Error {}

/**
 * @param {string} file
 * @param {import('zod').ZodType} schema
 * @param {unknown} data
 */
function parseWith(file, schema, data) {
  const result = schema.safeParse(data)
  if (!result.success) {
    const issues = result.error.issues
      .map((issue) => `${issue.path.join('.') || '(root)'}: ${issue.message}`)
      .join('; ')
    throw new GameDefinitionError(`${file}: ${issues}`)
  }
  return result.data
}

/** 找出條件裡用到的所有 path，用來檢查有沒有打錯變量名稱。 */
function conditionPaths(condition) {
  if (!condition) return []
  if ('and' in condition) return condition.and.flatMap(conditionPaths)
  if ('or' in condition) return condition.or.flatMap(conditionPaths)
  if ('path' in condition) return [condition.path]
  return []
}

/**
 * 讀取並驗證劇本包的遊戲規則。
 *
 * @param {object} io
 * @param {string} io.packId  只用在錯誤訊息
 * @param {(file: string) => Promise<unknown>} io.readYaml
 * @param {(file: string) => Promise<string>} io.readText
 * @param {(dir: string) => Promise<string[]>} io.listFiles  資料夾裡的檔名（不含子資料夾）
 * @param {z.infer<typeof gameConfigSchema>} config
 * @param {string[]} [categories]  介面類別的 id；有給的話，事件的 category 必須在裡面
 * @returns {Promise<GameDefinition>}
 */
export async function loadGameDefinition({ packId, readYaml, readText, listFiles }, config, categories, options = {}) {
  const where = (file) => `${packId}/${file}`

  const variables = parseWith(where(config.variables), fieldsSchema, await readYaml(config.variables))
  for (const [key, def] of Object.entries(variables)) {
    if (def.type !== 'number') {
      throw new GameDefinitionError(`${where(config.variables)}: ${key}: only number variables are supported`)
    }
  }
  const variableIds = Object.keys(variables)

  const checkCondition = (file, at, condition, extra = []) => {
    for (const path of conditionPaths(condition)) {
      if (!variableIds.includes(path) && !extra.includes(path)) {
        throw new GameDefinitionError(`${where(file)}: ${at}: unknown variable "${path}"`)
      }
    }
  }

  const checkEvent = (file, at, event) => {
    checkCondition(file, `${at}.when`, event.when)
    if (categories && event.category && !categories.includes(event.category)) {
      throw new GameDefinitionError(`${where(file)}: ${at}.category: unknown category "${event.category}"`)
    }
    const choiceIds = new Set()
    event.choices.forEach((choice, i) => {
      if (choiceIds.has(choice.id)) {
        throw new GameDefinitionError(`${where(file)}: ${at}.choices.${i}.id: duplicate choice id "${choice.id}"`)
      }
      choiceIds.add(choice.id)
      checkCondition(file, `${at}.choices.${i}.requires`, choice.requires)
      for (const key of Object.keys(choice.effects)) {
        if (!variableIds.includes(key)) {
          throw new GameDefinitionError(`${where(file)}: ${at}.choices.${i}.effects: unknown variable "${key}"`)
        }
      }
    })
  }

  /** @type {Map<string, GameEvent>} */
  const events = new Map()
  const addEvent = (file, at, event) => {
    if (events.has(event.id)) throw new GameDefinitionError(`${where(file)}: ${at}.id: duplicate event id "${event.id}"`)
    events.set(event.id, event)
  }

  const timeline = parseWith(where(config.timeline), timelineSchema, await readYaml(config.timeline))
  const stageIds = timeline.stages.map((s) => s.id)
  const stages = []
  for (const [i, stage] of timeline.stages.entries()) {
    const isLast = i === timeline.stages.length - 1
    if (isLast && stage.milestone) {
      throw new GameDefinitionError(`${where(config.timeline)}: stages.${i}.milestone: the last stage ends with the ending, not a milestone`)
    }
    if (!isLast && !stage.milestone) {
      throw new GameDefinitionError(`${where(config.timeline)}: stages.${i}.milestone: required (only the last stage may omit it)`)
    }
    let milestone = null
    if (stage.milestone) {
      const raw = parseWith(where(stage.milestone), milestoneSchema, await readYaml(stage.milestone))
      milestone = { ...raw, type: 'milestone', probability: 1, repeatable: false }
      checkEvent(stage.milestone, '(root)', milestone)
      addEvent(stage.milestone, '(root)', milestone)
    }
    stages.push({ id: stage.id, label: stage.label, eventsBefore: stage.eventsBefore, milestone })
  }

  const pool = []
  for (const name of (await listFiles(config.pool)).filter((f) => /\.ya?ml$/.test(f)).sort()) {
    const file = `${config.pool}/${name}`
    const list = parseWith(where(file), z.array(eventSchema), (await readYaml(file)) ?? [])
    list.forEach((event, i) => {
      checkEvent(file, String(i), event)
      for (const stageId of event.stages ?? []) {
        if (!stageIds.includes(stageId)) {
          throw new GameDefinitionError(`${where(file)}: ${i}.stages: unknown stage "${stageId}"`)
        }
      }
      addEvent(file, String(i), event)
      pool.push(event)
    })
  }

  const endings = parseWith(where(config.endings), endingsSchema, await readYaml(config.endings))
  if (endings.endings.at(-1).when) {
    throw new GameDefinitionError(`${where(config.endings)}: endings.${endings.endings.length - 1}.when: the last ending is the fallback and must not have a condition`)
  }
  endings.endings.forEach((e, i) => checkCondition(config.endings, `endings.${i}.when`, e.when, ['score']))
  endings.titles.forEach((t, i) => checkCondition(config.endings, `titles.${i}.when`, t.when, ['score']))
  endings.score.penalties.forEach((p, i) => checkCondition(config.endings, `score.penalties.${i}.when`, p.when))
  if (endings.destinations) {
    const tiers = endings.destinations.tiers
    if (tiers.at(-1).when) {
      throw new GameDefinitionError(`${where(config.endings)}: destinations.tiers.${tiers.length - 1}.when: the last tier is the fallback and must not have a condition`)
    }
    tiers.forEach((t, i) => checkCondition(config.endings, `destinations.tiers.${i}.when`, t.when, ['score']))
  }
  for (const v of [...(endings.score.average?.of ?? []), ...endings.score.terms.map((t) => t.variable)]) {
    if (!variableIds.includes(v)) throw new GameDefinitionError(`${where(config.endings)}: score: unknown variable "${v}"`)
  }

  const rawDepts = options.character?.department?.type === 'enum' ? options.character.department.options : []
  const departments = rawDepts.filter((d) => d !== '其他')

  return {
    settlementPrompt: (await readText(config.settlementPrompt)).trim(),
    effects: config.effects,
    randomEventProbability: config.randomEventProbability,
    variables,
    variableLabels: Object.fromEntries(Object.entries(variables).map(([k, d]) => [k, d.label ?? k])),
    stages,
    events,
    pool,
    endings,
    departments,
    peersEnabled: Boolean(options.peersEnabled && departments.length)
  }
}
