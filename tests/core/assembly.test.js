import { describe, it, expect } from 'vitest'
import { assemble, runAfterResponse } from '../../src/core/assembly.js'

/** 測試用的假模組：beforeRequest 直接回傳固定的片段 */
const fakeModule = (id, segments) => ({
  id,
  configSchema: null,
  beforeRequest: async () => segments
})

const ctx = { history: [], input: 'hi' }

describe('assemble', () => {
  it('先依 slot 排序，同一個 slot 內再依模組順序', async () => {
    const a = fakeModule('a', [
      { role: 'system', content: 'A1', slot: 'after-history' },
      { role: 'system', content: 'A2', slot: 'system' }
    ])
    const b = fakeModule('b', [
      { role: 'user', content: 'B1', slot: 'history' },
      { role: 'system', content: 'B2', slot: 'system' },
      { role: 'system', content: 'B3', slot: 'before-history' }
    ])

    const messages = await assemble(
      [{ module: a, config: {} }, { module: b, config: {} }],
      ctx
    )

    expect(messages.map((m) => m.content)).toEqual(['A2', 'B2', 'B3', 'B1', 'A1'])
  })

  it('同一個模組在同一個 slot 的片段保持原本順序，輸出不含 slot', async () => {
    const m = fakeModule('m', [
      { role: 'user', content: '1', slot: 'history' },
      { role: 'assistant', content: '2', slot: 'history' }
    ])

    const messages = await assemble([{ module: m, config: {} }], ctx)

    expect(messages).toEqual([
      { role: 'user', content: '1' },
      { role: 'assistant', content: '2' }
    ])
  })

  it('跳過沒有 beforeRequest 的模組', async () => {
    const silent = { id: 'silent', configSchema: null }
    const m = fakeModule('m', [{ role: 'system', content: 'x', slot: 'system' }])

    const messages = await assemble(
      [{ module: silent, config: {} }, { module: m, config: {} }],
      ctx
    )

    expect(messages).toEqual([{ role: 'system', content: 'x' }])
  })

  it('每個模組收到同一個 ctx 和它自己的 config', async () => {
    const calls = []
    const spy = (id) => ({
      id,
      configSchema: null,
      beforeRequest: async (receivedCtx, config) => {
        calls.push({ id, receivedCtx, config })
        return []
      }
    })

    await assemble(
      [
        { module: spy('a'), config: { n: 1 } },
        { module: spy('b'), config: { n: 2 } }
      ],
      ctx
    )

    expect(calls).toEqual([
      { id: 'a', receivedCtx: ctx, config: { n: 1 } },
      { id: 'b', receivedCtx: ctx, config: { n: 2 } }
    ])
    expect(calls[0].receivedCtx).toBe(ctx) // 是同一個物件，不是複製品
  })

  it('slot 寫錯時丟出錯誤，訊息包含模組 id', async () => {
    const typo = fakeModule('typo', [{ role: 'system', content: 'x', slot: 'histroy' }])

    await expect(assemble([{ module: typo, config: {} }], ctx)).rejects.toThrow(
      'Module "typo" returned a segment with unknown slot "histroy"'
    )
  })
})
describe('runAfterResponse', () => {
  it('依模組順序執行，失敗的模組被記錄下來，其他模組照常執行', async () => {
    const ran = []
    const ok = (id) => ({
      id,
      configSchema: null,
      afterResponse: async (receivedCtx, config, output) => {
        ran.push({ id, config, output })
      }
    })
    const failing = {
      id: 'failing',
      configSchema: null,
      afterResponse: async () => {
        throw new Error('boom')
      }
    }

    const errors = await runAfterResponse(
      [
        { module: ok('first'), config: { n: 1 } },
        { module: failing, config: {} },
        { module: { id: 'silent', configSchema: null }, config: {} },
        { module: ok('last'), config: { n: 2 } }
      ],
      ctx,
      'the reply'
    )

    expect(errors).toEqual([{ moduleId: 'failing', message: 'boom' }])
    expect(ran).toEqual([
      { id: 'first', config: { n: 1 }, output: 'the reply' },
      { id: 'last', config: { n: 2 }, output: 'the reply' }
    ])
  })
})
