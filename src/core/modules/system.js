import { z } from 'zod'

const configSchema = z.object({
  /** 劇本包裡 system prompt 的檔名 */
  file: z.string().default('system.md')
})

/**
 * 把劇本包的 system prompt 放進 prompt 的最前面。
 *
 * @type {import('../assembly.js').Module}
 */
export const systemModule = {
  id: 'system',
  configSchema,
  async beforeRequest(ctx, config) {
    const content = (await ctx.pack.readText(config.file)).trim()
    return [{ role: 'system', content, slot: 'system' }]
  }
}
