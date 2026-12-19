import { describe, expect, it } from 'vitest'
import { envProviderConfig } from '../../src/server/provider-config.js'

const main = { LLM_BASE_URL: 'https://a/v1', LLM_API_KEY: 'k1', LLM_MODEL: 'big' }

describe('envProviderConfig', () => {
  it('讀取主模型的設定', () => {
    expect(envProviderConfig(main).get('main')).toEqual({
      baseUrl: 'https://a/v1',
      apiKey: 'k1',
      model: 'big'
    })
  })

  it('變量模型只覆寫有填的欄位，其餘沿用主模型', () => {
    const env = { ...main, VARIABLE_LLM_MODEL: 'small', VARIABLE_LLM_API_KEY: '' }
    expect(envProviderConfig(env).get('variable')).toEqual({
      baseUrl: 'https://a/v1',
      apiKey: 'k1',
      model: 'small'
    })
  })

  it('缺少設定時，錯誤訊息列出要填的環境變數名稱', () => {
    expect(() => envProviderConfig({ LLM_MODEL: 'm' }).get('main')).toThrow(
      'LLM settings missing in .env: LLM_BASE_URL, LLM_API_KEY'
    )
  })

  it('在呼叫 get 時才讀取，啟動後修改環境變數也會生效', () => {
    const env = {}
    const source = envProviderConfig(env)
    Object.assign(env, main)
    expect(source.get('main').model).toBe('big')
  })
})
