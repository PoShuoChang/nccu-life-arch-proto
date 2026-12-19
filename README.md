# RolePlayLab

> 這是一個實驗性專案，用來嘗試新的架構，不保證穩定。

單人、在本機執行的劇本式角色扮演遊戲。作者用**劇本包**定義世界和規則，後端依照劇本包的設定，用一串**模組**把 prompt 組好再送給模型。前端用 Vue 3，後端用 Hono。

> **目前狀態：** 已經打通最小的完整流程：在畫面上送出行動，模型的回應會串流顯示，每個回合寫入 SQLite。劇本包目前只有 `minimal`（system prompt + 最近的訊息）。後續工作記錄在本機的 `.scratch/prompt-builder/`（不進 git）。網頁標題暫時叫 `nccu-life`，專案的正式名稱還沒決定。

## 技術組成

| 部分 | 使用的技術 |
| --- | --- |
| 前端 | Vue 3、Vite |
| 後端 | Hono、`@hono/node-server`（Node.js） |
| 套件管理 | pnpm（版本記錄在 `package.json` 的 `packageManager`） |
| 語言 | JavaScript（ES Modules），重要的資料形狀用 JSDoc 描述（[ADR-0005](docs/adr/0005-stay-on-javascript.md)） |
| 資料庫 | `node:sqlite`（Node 內建） |
| 驗證 | zod |
| 測試 | Vitest |

## 環境需求

- Node.js 24 以上（使用內建的 `node:sqlite`）
- pnpm：執行 `corepack enable` 後，會自動使用 `package.json` 指定的版本

## 快速開始

```bash
pnpm install
cp .env.example .env   # 填入 LLM_BASE_URL、LLM_API_KEY、LLM_MODEL
pnpm dev
```

啟動後打開 <http://127.0.0.1:5173>，就可以直接開始玩。

## 指令

| 指令 | 作用 |
| --- | --- |
| `pnpm dev` | 開發模式，同時啟動前端和後端 |
| `pnpm dev:client` | 只啟動前端：Vite 在 `127.0.0.1:5173` 執行，`/api` 開頭的請求會轉給後端 |
| `pnpm dev:server` | 只啟動後端：在 `127.0.0.1:3000` 執行，改了程式碼會自動重啟 |
| `pnpm build` | 把前端打包到 `dist/client` |
| `pnpm start` | 正式模式：由後端同時提供 API 和 `dist/client` 裡的前端檔案（要先 `pnpm build`） |
| `pnpm test` | 執行一次所有測試 |
| `pnpm test:watch` | 監看模式，檔案一改就重跑測試 |

正式環境部署：

```bash
pnpm build
pnpm start
```

## 開發和正式環境怎麼運作

**開發模式（`pnpm dev`）**

```
瀏覽器 → Vite :5173 ──（/api/*）──→ Hono :3000
                └─（其他路徑）→ Vue 前端（支援熱更新）
```

**正式模式（`pnpm start`）**

```
瀏覽器 → Hono :3000 ─┬─ /api/*    → API
                     ├─ 靜態檔案   → dist/client
                     └─ 其他路徑   → dist/client/index.html（讓前端路由正常運作）
```

`/api` 底下不存在的路徑會回 404，不會被導到前端頁面。

## 設定

後端的設定可以用環境變數，或專案根目錄的 `.env` 檔。範本是 `.env.example`：

```bash
cp .env.example .env
```

| 變數 | 預設值 | 說明 |
| --- | --- | --- |
| `HOST` | `127.0.0.1` | 後端監聽的位址 |
| `PORT` | `3000` | 後端監聽的 port |
| `DATA_DIR` | `~/.roleplaylab` | SQLite 資料庫（`data.db`）所在的目錄 |
| `CONTENT_DIR` | `./content` | 劇本包所在的目錄 |
| `LLM_BASE_URL` | （必填） | OpenAI Chat Completions 相容 API 的位址，例如 `https://api.openai.com/v1` |
| `LLM_API_KEY` | （必填） | API key |
| `LLM_MODEL` | （必填） | 模型名稱 |
| `VARIABLE_LLM_BASE_URL`、`VARIABLE_LLM_API_KEY`、`VARIABLE_LLM_MODEL` | 沿用主模型 | 選填，回合結算（裁定數值變化、決定選項）用的模型，只會覆寫有填的欄位 |

`HOST`、`PORT` 這類設定統一由 `src/server/config.js` 讀取；後端和 Vite 開發伺服器的 proxy 共用這一份，所以只要改一個地方。LLM 設定則是每次送出回合時才讀取，缺少的話，回合會回傳錯誤並列出缺少哪些變數。key 不會經過任何 API 回傳給前端。

`.env` 已經列在 gitignore 裡，不會被提交。

## 專案結構

```
.
├── src/
│   ├── client/          前端（Vue）。這裡同時是 Vite 的 root
│   │   ├── App.vue      在開始畫面和遊戲畫面之間切換
│   │   ├── components/  開始畫面、卡片式遊玩畫面、純聊天畫面
│   │   ├── styles/      設計 tokens 和共用樣式
│   │   ├── api.js       呼叫 API、讀取回合的 SSE
│   │   └── sse.js       解析 SSE 串流
│   ├── server/          後端（Hono），只負責收送和寫入
│   │   ├── app.js       用 createApp() 建立 app（依賴從外部傳入），不會啟動伺服器，方便測試
│   │   ├── store.js     SQLite：遊戲、訊息樹、每回合一次性寫入
│   │   ├── provider-config.js  從 .env 讀 LLM 設定
│   │   ├── config.js    讀取 HOST、PORT、DATA_DIR、CONTENT_DIR（後端和 Vite 共用）
│   │   └── main.js      進入點：組裝真正的依賴，然後啟動伺服器
│   ├── core/            遊戲引擎和組裝管線，不依賴 Hono 和 Vue
│   │   ├── assembly.js  模組的形狀、依 slot 排序組成 messages、afterResponse
│   │   ├── pack.js      載入劇本包（pack.yaml 和它引用的檔案）
│   │   ├── fields.js    欄位描述 → zod
│   │   ├── round.js     一個回合：組裝 → 串流 → afterResponse
│   │   ├── game/        遊戲引擎：時間軸、抽事件、條件、回合結算、結局
│   │   ├── knowledge/   知識圖（GraphRAG）
│   │   ├── modules/     內建模組（system、character、variables、timeline、event、graphrag、history）
│   │   └── provider/    provider 的形狀和 OpenAI 相容的實作
│   └── shared/          預留給前後端共用的程式碼（還沒有內容）
├── content/             劇本包：minimal（純聊天）、nccu-life（政大生活模擬器）
├── tests/
│   ├── core/            組裝、劇本包、模組、provider、依賴邊界
│   ├── game/            遊戲引擎、回合結算、知識圖、nccu-life 的內容檢查
│   ├── server/          透過 HTTP 測試 API
│   └── helpers.js       測試用的 app 和假 provider
├── docs/
│   ├── api.md           API 清單
│   ├── adr/             架構決策紀錄
│   ├── architecture.md  架構：分層、回合流程、模組、劇本包、資料
│   └── agents/          給 AI agent 看的工作規則
├── GLOSSARY.md          領域用語
├── AGENTS.md            給 AI agent 的程式碼約定和工作規則
├── .env.example
├── vite.config.js
├── vitest.config.js
└── package.json
```

下面這兩個目錄只存在本機，已經列在 `.gitignore` 裡：

- `.scratch/`：issue 和規格（本機的 issue tracker）
- `.agents/`、`.claude/`：AI agent 的 skill 和設定

## 架構

分層、一個回合的流程、模組怎麼排序、怎麼新增模組、劇本包格式、資料表，都寫在 [`docs/architecture.md`](docs/architecture.md)。

## API

完整清單和 SSE 事件格式見 [`docs/api.md`](docs/api.md)。

## 測試

用 Vitest，測試放在 `tests/`。後端的 app 和啟動程式是分開的，依賴（資料庫、provider、劇本包目錄）都從外部傳入，所以測試不用開 port，也不用真的呼叫 LLM：

```js
import { makeTestApp, scriptedProvider } from './tests/helpers.js'

const provider = scriptedProvider(async function* () { yield '你好' })
const { app } = makeTestApp({ provider })   // 記憶體資料庫 + 暫存的 demo、quest 劇本包
const res = await app.request('/api/health')
```

## 尚未決定的事

已經決定的事項（OpenAI 相容 API、SQLite 訊息樹、劇本包只是資料、維持 JavaScript）見 [`docs/adr/`](docs/adr/)。還沒決定的：

- 專案正式名稱：RolePlayLab 還是 Mimesis

## 給 AI agent

程式碼約定和工作規則（issue 怎麼追蹤、triage 標籤、領域文件放哪裡）寫在 [`AGENTS.md`](AGENTS.md)。

## 授權

ISC（見 `package.json`）

`content/nccu-life/assets/icons/` 的圖示來自 [Tabler Icons](https://tabler.io/icons)，MIT 授權，授權條款放在同一個資料夾的 `Tabler-LICENSE.txt`。
