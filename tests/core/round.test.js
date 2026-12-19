import { describe, expect, it } from 'vitest'
import { runRound } from '../../src/core/round.js'

const pack = (modules) => ({ id: 'demo', name: 'Demo', modules, readText: async () => '' })

describe('runRound', () => {
  it('afterResponse 執行期間玩家離開時丟出例外，讓呼叫端不要寫入', async () => {
    const controller = new AbortController()
    const leavesDuringAfterResponse = {
      id: 'slow',
      configSchema: null,
      afterResponse: async () => controller.abort()
    }
    const provider = {
      async *stream() {
        yield 'done talking'
      }
    }

    await expect(
      runRound({
        pack: pack([{ module: leavesDuringAfterResponse, config: {} }]),
        history: [],
        input: 'hi',
        provider,
        signal: controller.signal,
        onText: () => {}
      })
    ).rejects.toThrow()
  })
})
