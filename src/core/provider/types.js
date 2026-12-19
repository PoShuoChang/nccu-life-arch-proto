/**
 * provider 的共用定義。
 *
 * @typedef {object} ProviderConfig
 * @property {string} baseUrl  例如 https://api.openai.com/v1
 * @property {string} apiKey
 * @property {string} model
 */

/**
 * 'main' 是主模型；'variable' 是獨立更新變量用的模型（之後的功能）。
 * @typedef {'main' | 'variable'} ProviderRole
 */

/**
 * provider 設定從哪裡來。現在是 .env，之後可以換成設定 UI。
 *
 * @typedef {object} ProviderConfigSource
 * @property {(role: ProviderRole) => ProviderConfig} get
 */

/**
 * 能把 messages 送給 LLM、並以串流方式回傳文字的東西。
 *
 * @typedef {object} ChatProvider
 * @property {(messages: import('../assembly.js').ChatMessage[], options: { signal: AbortSignal }) => AsyncIterable<string>} stream
 */

/**
 * LLM 設定缺少、請求失敗，或串流中途出錯。
 * message 會顯示給玩家；detail 是上游回傳的原始內容，只記錄在伺服器上，
 * 因為有些服務會在錯誤內容裡附上（部分遮罩的）API key。
 */
export class ProviderError extends Error {
  /**
   * @param {string} message
   * @param {string} [detail]
   */
  constructor(message, detail) {
    super(message)
    this.detail = detail
  }
}
