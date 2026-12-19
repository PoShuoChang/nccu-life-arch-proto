import { join } from 'node:path'
import { serve } from '@hono/node-server'
import { createOpenAIProvider } from '../core/provider/openai.js'
import { createApp } from './app.js'
import { contentDir, dataDir, serverConfig, serverUrl } from './config.js'
import { envProviderConfig } from './provider-config.js'
import { openStore } from './store.js'

const isProduction = process.env.NODE_ENV === 'production'

// 在這裡把真正的依賴組裝起來；測試則會換成假的。
const app = createApp({
  store: openStore(join(dataDir, 'data.db')),
  provider: createOpenAIProvider(envProviderConfig()),
  // 回合結算用 VARIABLE_LLM_*，沒填的欄位沿用主模型（ADR-0004）
  settlementProvider: createOpenAIProvider(envProviderConfig(), { role: 'variable' }),
  contentDir,
  clientDir: isProduction ? './dist/client' : undefined
})

serve({
  fetch: app.fetch,
  hostname: serverConfig.host,
  port: serverConfig.port
})

console.log(`Backend: ${serverUrl}${isProduction ? ' (serving dist/client)' : ''}`)
