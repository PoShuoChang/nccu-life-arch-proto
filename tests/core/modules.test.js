import { describe, expect, it } from 'vitest'
import { historyModule } from '../../src/core/modules/history.js'
import { systemModule } from '../../src/core/modules/system.js'

const fakePack = (files) => ({
  id: 'demo',
  name: 'Demo',
  modules: [],
  readText: async (file) => files[file]
})

const rounds = (n) =>
  Array.from({ length: n }, (_, i) => [
    { role: 'user', content: `u${i + 1}` },
    { role: 'assistant', content: `a${i + 1}` }
  ]).flat()

describe('system 模組', () => {
  it('把劇本包的 system.md（去掉頭尾空白）放進 system slot', async () => {
    const ctx = { pack: fakePack({ 'system.md': '\n你是敘事者。\n' }), history: [], input: 'hi' }
    const config = systemModule.configSchema.parse({})

    expect(await systemModule.beforeRequest(ctx, config)).toEqual([
      { role: 'system', content: '你是敘事者。', slot: 'system' }
    ])
  })

  it('可以改用別的檔案', async () => {
    const ctx = { pack: fakePack({ 'other.md': 'X' }), history: [], input: 'hi' }
    const config = systemModule.configSchema.parse({ file: 'other.md' })

    expect(await systemModule.beforeRequest(ctx, config)).toEqual([
      { role: 'system', content: 'X', slot: 'system' }
    ])
  })
})

describe('history 模組', () => {
  it('只放最近 maxRounds 回合，最後接上這回合的玩家輸入', async () => {
    const ctx = { pack: fakePack({}), history: rounds(3), input: 'now' }
    const config = historyModule.configSchema.parse({ maxRounds: 2 })

    const segments = await historyModule.beforeRequest(ctx, config)

    expect(segments.map((s) => s.content)).toEqual(['u2', 'a2', 'u3', 'a3', 'now'])
    expect(segments.every((s) => s.slot === 'history')).toBe(true)
    expect(segments.at(-1).role).toBe('user')
  })

  it('maxRounds 預設 20；設成 0 時只放玩家輸入', async () => {
    expect(historyModule.configSchema.parse({})).toEqual({ maxRounds: 20 })

    const ctx = { pack: fakePack({}), history: rounds(3), input: 'now' }
    const segments = await historyModule.beforeRequest(ctx, { maxRounds: 0 })
    expect(segments).toEqual([{ role: 'user', content: 'now', slot: 'history' }])
  })
})
