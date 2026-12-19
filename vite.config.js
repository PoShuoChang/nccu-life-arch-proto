import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'
import { serverUrl } from './src/server/config.js'

export default defineConfig({
  plugins: [vue()],

  root: 'src/client',

  build: {
    outDir: '../../dist/client',
    emptyOutDir: true
  },

  server: {
    host: '127.0.0.1',
    port: 5173,
    strictPort: true,

    proxy: {
      // 結尾要有斜線：只轉送 /api/... 給後端，否則前端自己的 /api.js 也會被轉走
      '/api/': serverUrl
    }
  }
})
