import { z } from 'zod'

/**
 * 欄位描述：作者在 character.yaml、variables.yaml 裡寫的欄位定義。
 * 編譯成 zod 之後，用來驗證玩家送來的角色資料，或 LLM 更新後的變量。
 *
 * @typedef {{ type: 'number', label?: string, min?: number, max?: number, default?: number, visible?: boolean }
 *   | { type: 'string', label?: string, maxLength?: number, default?: string, visible?: boolean }
 *   | { type: 'enum', label?: string, options: string[], default?: string, visible?: boolean }} FieldDef
 */

const base = { label: z.string().optional(), visible: z.boolean().default(true) }

const fieldDefSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('number'),
    ...base,
    min: z.number().optional(),
    max: z.number().optional(),
    default: z.number().optional()
  }),
  z.object({
    type: z.literal('string'),
    ...base,
    maxLength: z.number().int().positive().optional(),
    default: z.string().optional()
  }),
  z.object({
    type: z.literal('enum'),
    ...base,
    options: z.array(z.string()).min(1),
    default: z.string().optional()
  })
])

/** 欄位名稱只能是英數字和底線，因為條件和 LLM 的輸出都會用到它。 */
export const fieldsSchema = z.record(z.string().regex(/^[A-Za-z_][A-Za-z0-9_]*$/), fieldDefSchema)

/**
 * 把欄位描述轉成一個 z.object。有預設值的欄位可以省略。
 *
 * @param {Record<string, FieldDef>} fields
 * @returns {import('zod').ZodObject<any>}
 */
export function compileFields(fields) {
  const shape = {}
  for (const [key, def] of Object.entries(fields)) {
    let schema
    if (def.type === 'number') {
      schema = z.number()
      if (def.min !== undefined) schema = schema.min(def.min)
      if (def.max !== undefined) schema = schema.max(def.max)
    } else if (def.type === 'string') {
      schema = z.string().trim().min(1)
      if (def.maxLength !== undefined) schema = schema.max(def.maxLength)
    } else {
      schema = z.enum(def.options)
    }
    shape[key] = def.default === undefined ? schema : schema.default(def.default)
  }
  return z.object(shape).strict()
}

/**
 * 依照欄位描述的預設值建立初始值。沒有預設值的 number 欄位是 0。
 *
 * @param {Record<string, FieldDef>} fields
 */
export function defaultValues(fields) {
  return Object.fromEntries(
    Object.entries(fields).map(([key, def]) => [key, def.default ?? (def.type === 'number' ? 0 : '')])
  )
}
