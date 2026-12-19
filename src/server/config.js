// 伺服器設定的唯一來源。
// 後端本身和 vite.config.js（開發模式的 proxy 目標）都讀這個檔案。
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'

try {
  process.loadEnvFile()
} catch {
  // No .env file: fall back to the defaults below.
}

export const serverConfig = {
  host: process.env.HOST ?? '127.0.0.1',
  port: Number(process.env.PORT ?? 3000)
}

export const serverUrl = `http://${serverConfig.host}:${serverConfig.port}`

/** SQLite 資料庫所在的目錄 */
export const dataDir = resolve(process.env.DATA_DIR ?? join(homedir(), '.roleplaylab'))

/** 劇本包所在的目錄 */
export const contentDir = resolve(process.env.CONTENT_DIR ?? 'content')
