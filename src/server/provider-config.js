import { ProviderError } from '../core/provider/types.js'

// ProviderConfig 的欄位 → 環境變數名稱的後半段
const ENV_SUFFIX = { baseUrl: 'BASE_URL', apiKey: 'API_KEY', model: 'MODEL' }

/**
 * 從環境變數讀取 LLM 設定（ADR-0004）。
 * 每次呼叫 get 時才讀取，所以缺少設定不會讓伺服器啟動失敗，而是在送出回合時回報錯誤。
 *
 * @param {Record<string, string | undefined>} [env]  預設是 process.env；測試可以傳入假的
 * @returns {import('../core/provider/types.js').ProviderConfigSource}
 */
export function envProviderConfig(env = process.env) {
  /** 讀取某個前綴（LLM 或 VARIABLE_LLM）的設定，只留下有填的欄位 */
  const readPrefixed = (prefix) =>
    Object.fromEntries(
      Object.entries(ENV_SUFFIX)
        .map(([key, suffix]) => [key, env[`${prefix}_${suffix}`]])
        .filter(([, value]) => value)
    )

  return {
    get(role) {
      const config =
        role === 'variable'
          ? { ...readPrefixed('LLM'), ...readPrefixed('VARIABLE_LLM') }
          : readPrefixed('LLM')
      const missing = Object.keys(ENV_SUFFIX).filter((key) => !config[key])
      if (missing.length) {
        const names = missing.map((key) => `LLM_${ENV_SUFFIX[key]}`)
        throw new ProviderError(`LLM settings missing in .env: ${names.join(', ')}`)
      }
      return config
    }
  }
}
