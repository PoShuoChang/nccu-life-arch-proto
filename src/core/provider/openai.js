import { ProviderError } from './types.js'

/**
 * 建立一個 OpenAI Chat Completions 相容的串流 provider。
 * OpenAI、OpenRouter、DeepSeek、Ollama、LM Studio 等都用這個格式。
 *
 * @param {import('./types.js').ProviderConfigSource} source  設定來源，每次請求時才讀取
 * @param {{ role?: import('./types.js').ProviderRole, fetch?: typeof fetch }} [options]
 *   role 選擇用哪組設定；fetch 讓測試可以換成假的
 * @returns {import('./types.js').ChatProvider}
 */
export function createOpenAIProvider(source, { role = 'main', fetch: fetchImpl = fetch } = {}) {
  return {
    async *stream(messages, { signal }) {
      const config = source.get(role)
      const url = `${config.baseUrl.replace(/\/+$/, '')}/chat/completions`

      const response = await fetchImpl(url, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          authorization: `Bearer ${config.apiKey}`
        },
        body: JSON.stringify({ model: config.model, messages, stream: true }),
        signal
      })

      if (!response.ok || !response.body) {
        const detail = await response.text().catch(() => '')
        throw new ProviderError(`LLM request failed: ${response.status} ${detail}`.trim())
      }

      for await (const data of readSseData(response.body)) {
        if (data === '[DONE]') return

        let chunk
        try {
          chunk = JSON.parse(data)
        } catch {
          continue // 忽略不是 JSON 的行（有些服務會送註解或心跳）
        }

        if (chunk.error) throw new ProviderError(chunk.error.message ?? 'LLM stream error')
        const delta = chunk.choices?.[0]?.delta?.content
        if (delta) yield delta
      }
    }
  }
}

/**
 * 從 SSE 串流裡逐一取出每個 `data:` 行的內容。
 * 網路資料塊可能切在一行中間或一個字中間，所以先累積到 buffer，遇到換行才切出一行。
 *
 * @param {ReadableStream<Uint8Array>} body
 * @returns {AsyncGenerator<string>}
 */
async function* readSseData(body) {
  const decoder = new TextDecoder()
  let buffer = ''

  for await (const bytes of body) {
    // stream: true：多位元組的字被切成兩半時，先保留前半段，等下一塊再一起解碼
    buffer += decoder.decode(bytes, { stream: true })

    let newline
    while ((newline = buffer.indexOf('\n')) !== -1) {
      const line = buffer.slice(0, newline).replace(/\r$/, '')
      buffer = buffer.slice(newline + 1)
      if (line.startsWith('data:')) yield line.slice(5).trim()
    }
  }

  const rest = (buffer + decoder.decode()).trim()
  if (rest.startsWith('data:')) yield rest.slice(5).trim()
}
