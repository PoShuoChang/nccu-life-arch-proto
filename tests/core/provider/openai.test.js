import { describe, expect, it } from 'vitest'
import { createOpenAIProvider } from '../../../src/core/provider/openai.js'

const source = {
  get: () => ({ baseUrl: 'https://llm.test/v1/', apiKey: 'sk-test', model: 'm' })
}

/** OpenAI 串流回應的 chunk 格式（chat.completion.chunk） */
const chunk = (delta, finish = null) =>
  `data: ${JSON.stringify({
    id: 'chatcmpl-1',
    object: 'chat.completion.chunk',
    created: 1,
    model: 'm',
    choices: [{ index: 0, delta, finish_reason: finish }]
  })}\n\n`

/** 把字串陣列包成串流回應；每個字串是網路上收到的一個資料塊。 */
function streamResponse(pieces, status = 200) {
  const encoder = new TextEncoder()
  return new Response(
    new ReadableStream({
      start(controller) {
        for (const piece of pieces) controller.enqueue(encoder.encode(piece))
        controller.close()
      }
    }),
    { status, headers: { 'content-type': 'text/event-stream' } }
  )
}

async function collect(iterable) {
  const out = []
  for await (const item of iterable) out.push(item)
  return out
}

const signal = () => new AbortController().signal

describe('createOpenAIProvider', () => {
  it('送出串流請求，逐段產生文字', async () => {
    let request
    const fetchImpl = async (url, init) => {
      request = { url, init }
      return streamResponse([
        chunk({ role: 'assistant', content: '' }),
        chunk({ content: '你' }),
        chunk({ content: '好' }),
        chunk({}, 'stop'),
        'data: [DONE]\n\n'
      ])
    }

    const provider = createOpenAIProvider(source, { fetch: fetchImpl })
    const deltas = await collect(provider.stream([{ role: 'user', content: 'hi' }], { signal: signal() }))

    expect(deltas).toEqual(['你', '好'])
    expect(request.url).toBe('https://llm.test/v1/chat/completions')
    expect(request.init.method).toBe('POST')
    expect(request.init.headers.authorization).toBe('Bearer sk-test')
    expect(JSON.parse(request.init.body)).toEqual({
      model: 'm',
      messages: [{ role: 'user', content: 'hi' }],
      stream: true
    })
  })

  it('資料塊切在一行中間、一個中文字中間，或使用 CRLF 換行，結果都一樣', async () => {
    const whole = chunk({ content: '你好' }).replace(/\n/g, '\r\n') + 'data: [DONE]\n\n'
    const encoder = new TextEncoder()
    const bytes = encoder.encode(whole)
    // 切在「你」這個字的 3 個 UTF-8 位元組中間
    const byteCut = encoder.encode(whole.slice(0, whole.indexOf('你'))).length + 1
    const fetchImpl = async () =>
      new Response(
        new ReadableStream({
          start(controller) {
            controller.enqueue(bytes.slice(0, byteCut))
            controller.enqueue(bytes.slice(byteCut))
            controller.close()
          }
        }),
        { status: 200 }
      )

    const provider = createOpenAIProvider(source, { fetch: fetchImpl })
    expect(await collect(provider.stream([], { signal: signal() }))).toEqual(['你好'])
  })

  it('HTTP 錯誤時：訊息只有狀態碼，上游內容放在 detail（可能含有遮罩過的 key）', async () => {
    const body = '{"error":{"message":"Incorrect API key provided: sk-ab***yz"}}'
    const fetchImpl = async () => new Response(body, { status: 401 })
    const provider = createOpenAIProvider(source, { fetch: fetchImpl })

    const error = await collect(provider.stream([], { signal: signal() })).catch((e) => e)

    expect(error.message).toBe('LLM request failed: 401')
    expect(error.detail).toBe(body)
  })

  it('串流中途收到 error 物件時丟出錯誤', async () => {
    const fetchImpl = async () =>
      streamResponse([chunk({ content: '半' }), 'data: {"error":{"message":"overloaded"}}\n\n'])
    const provider = createOpenAIProvider(source, { fetch: fetchImpl })

    await expect(collect(provider.stream([], { signal: signal() }))).rejects.toThrow('overloaded')
  })

  it('把 signal 傳給 fetch，讓中斷能取消請求', async () => {
    let received
    const fetchImpl = async (url, init) => {
      received = init.signal
      return streamResponse(['data: [DONE]\n\n'])
    }
    const controller = new AbortController()
    const provider = createOpenAIProvider(source, { fetch: fetchImpl })

    await collect(provider.stream([], { signal: controller.signal }))

    expect(received).toBe(controller.signal)
  })
})
