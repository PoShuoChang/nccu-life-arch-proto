import { describe, expect, it } from 'vitest'
import { compileFields, defaultValues, fieldsSchema } from '../../src/core/fields.js'

const fields = fieldsSchema.parse({
  hp: { type: 'number', min: 0, max: 20, default: 10 },
  score: { type: 'number' },
  name: { type: 'string', maxLength: 3 },
  title: { type: 'string', default: '無名' },
  cls: { type: 'enum', options: ['knight', 'mage'], default: 'knight' },
  side: { type: 'enum', options: ['left', 'right'] }
})
const schema = compileFields(fields)

describe('compileFields', () => {
  it('補上預設值', () => {
    expect(schema.parse({ score: 1, name: 'ab', side: 'left' })).toEqual({
      hp: 10, score: 1, name: 'ab', title: '無名', cls: 'knight', side: 'left'
    })
  })

  it.each([
    [{ hp: 21 }, 'hp'],
    [{ hp: -1 }, 'hp'],
    [{ score: 'x' }, 'score'],
    [{ name: 'abcd' }, 'name'],
    [{ name: '   ' }, 'name'],
    [{ cls: 'thief' }, 'cls'],
    [{ side: undefined }, 'side'],
    [{ extra: 1 }, '']
  ])('拒絕 %j（欄位 %s）', (override, path) => {
    const result = schema.safeParse({ score: 1, name: 'ab', side: 'left', ...override })
    expect(result.success).toBe(false)
    expect(result.error.issues.map((i) => i.path.join('.'))).toContain(path)
  })

  it('沒有預設值的 number 從 0 開始', () => {
    expect(defaultValues(fields)).toMatchObject({ hp: 10, score: 0 })
  })

  it('欄位名稱只能是英數字和底線', () => {
    expect(fieldsSchema.safeParse({ 'a-b': { type: 'number' } }).success).toBe(false)
  })
})
