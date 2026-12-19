/**
 * 片段要放到 prompt 的哪個位置。陣列的順序就是輸出的順序。
 * Object.freeze 防止其他程式不小心修改這個陣列。
 */
export const SLOTS = Object.freeze(['system', 'before-history', 'history', 'after-history'])

/**
 * @typedef {'system' | 'before-history' | 'history' | 'after-history'} Slot
 */

/**
 * @typedef {object} Segment
 * @property {'system' | 'user' | 'assistant'} role
 * @property {string} content
 * @property {Slot} slot
 */

/**
 * 送給 LLM 的一則訊息。
 * @typedef {object} ChatMessage
 * @property {'system' | 'user' | 'assistant'} role
 * @property {string} content
 */

/**
 * 模組在 beforeRequest / afterResponse 收到的 ctx。
 * @typedef {object} ModuleContext
 * @property {import('./pack.js').Pack} pack  目前的劇本包，用 pack.readText() 讀檔
 * @property {(ChatMessage & { snapshot?: any })[]} history  從頭到目前位置的訊息，舊的在前；AI 訊息可能帶著快照
 * @property {string} input  這回合玩家送出的內容
 * @property {import('./game/engine.js').RoundState} [state]  遊戲引擎在 assemble() 之前算好的狀態；
 *   只有劇本包有 game 區塊時才有。beforeRequest 是同時執行的，所以模組之間要共用的資料都從這裡讀
 */

/**
 * @typedef {object} Module
 * @property {string} id
 * @property {import('zod').ZodType} configSchema  驗證 pack.yaml 裡這個模組的設定
 * @property {(ctx: ModuleContext, config: any) => Promise<Segment[]>} [beforeRequest]
 * @property {(ctx: ModuleContext, config: any, output: string) => Promise<void>} [afterResponse]
 */

/**
 * @typedef {object} ModuleInstance
 * @property {Module} module
 * @property {unknown} config  已經驗證過的設定
 */

/**
 * 執行每個模組的 beforeRequest，組成要送給 LLM 的 messages。
 * 先依 slot 排序，同一個 slot 內再依模組順序。
 *
 * @param {ModuleInstance[]} instances
 * @param {ModuleContext} ctx
 * @returns {Promise<ChatMessage[]>}
 */
export async function assemble(instances, ctx) {
  const perModule = await Promise.all(
    instances.map(async ({ module, config }) => {
      const segments = (await module.beforeRequest?.(ctx, config)) ?? []
      for (const segment of segments) {
        if (!SLOTS.includes(segment.slot)) {
          throw new Error(
            `Module "${module.id}" returned a segment with unknown slot "${segment.slot}"`
          )
        }
      }
      return segments
    })
  )

  const segments = perModule.flat()

  return SLOTS.flatMap((slot) =>
    segments
      .filter((segment) => segment.slot === slot)
      .map(({ role, content }) => ({ role, content }))
  )
}

/**
 * @typedef {object} ModuleError
 * @property {string} moduleId
 * @property {string} message
 */

/**
 * 主回應結束後，依模組順序執行每個模組的 afterResponse。
 * 失敗的模組只會被記錄下來，不會中斷其他模組。
 *
 * @param {ModuleInstance[]} instances
 * @param {ModuleContext} ctx
 * @param {string} output  主回應的完整文字
 * @returns {Promise<ModuleError[]>}
 */
export async function runAfterResponse(instances, ctx, output) {
  const errors = []
  for (const { module, config } of instances) {
    if (!module.afterResponse) continue
    try {
      await module.afterResponse(ctx, config, output)
    } catch (error) {
      errors.push({
        moduleId: module.id,
        message: error instanceof Error ? error.message : String(error)
      })
    }
  }
  return errors
}
