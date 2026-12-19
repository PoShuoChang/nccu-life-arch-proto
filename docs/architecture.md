# 架構

RolePlayLab 是單人、在本機執行的劇本式角色扮演遊戲。玩家每送出一個行動，後端就依照**劇本包**的設定，用一串**模組**組出 prompt，把 OpenAI 相容 API 的回應串流回前端，再把這個**回合**寫進 SQLite。

用語以 [`GLOSSARY.md`](../GLOSSARY.md) 為準，重要決策的原因見 [`docs/adr/`](adr/)。本文只描述目前已經實作的部分。

## 分層

```
src/client  (Vue)         遊玩畫面，用 fetch 讀 SSE
    │ HTTP / SSE
src/server  (Hono)        路由、SQLite、從 .env 讀 LLM 設定。只負責收送和寫入
    │
src/core    (純 JS)       組裝管線、劇本包載入器、模組、provider
    │
content/<pack-id>/        劇本包（資料，不含程式碼）
```

依賴規則：

- `src/core` 不 import `hono` 或 `vue`（[tests/core/boundaries.test.js](../tests/core/boundaries.test.js) 會檢查）。core 需要的外部東西，例如 provider、劇本包目錄，都由呼叫端傳入。
- `src/server` 可以使用 core；core 不知道 server 的存在。
- 劇本專屬的內容（世界觀、system prompt……）只放在 `content/`，程式碼裡不寫死任何劇本內容（[ADR-0003](adr/0003-packs-are-data-injected-by-modules.md)）。
- `src/shared` 預留給前後端共用的純函式，目前是空的。

## 一個回合的流程

`POST /api/games/:id/turns` → [src/server/app.js](../src/server/app.js)：

```
1. 驗證 body（zod）、找到遊戲、載入劇本包
2. 從 head 往回走，取得目前這條路線上的訊息（store.pathToHead）
3. runRound()                                   src/core/round.js
   ├─ assemble()：執行每個模組的 beforeRequest，組成 messages
   ├─ provider.stream()：一段一段收到回應 → 每段送出 SSE `text`
   └─ runAfterResponse()：依序執行每個模組的 afterResponse
4. store.commitRound()：同一筆交易寫入玩家訊息、AI 訊息、移動 head
5. 送出 SSE `done`
```

寫入規則（[ADR-0002](adr/0002-sqlite-message-tree-with-snapshots.md)）：

| 情況 | 結果 |
| --- | --- |
| 正常完成 | 第 4 步寫入一次，送出 `done` |
| provider 失敗（HTTP 錯誤、串流中途出錯、`.env` 缺少設定） | 不寫入，送出 `error` |
| 玩家斷線或按停止（任何時候，包括 afterResponse 執行期間） | 不寫入、不送出任何事件，對 LLM 的請求也會一起取消 |
| 執行期間同一局有另一個回合先寫入了 | 不寫入，送出 `error`（樂觀鎖定，見下方「資料」） |
| 某個模組的 afterResponse 失敗 | 照樣寫入，錯誤放在 `done` 的 `warnings` 裡 |

中斷的傳遞路徑：前端 `AbortController.abort()` → 連線中斷 → Hono `stream.onAbort` → 後端的 `AbortController` → 傳給 `fetch` 的 `signal`。`runRound` 在每段文字之後、以及 afterResponse 結束後都會檢查 `signal.throwIfAborted()`，所以中斷之後不會執行到第 4 步。

LLM 回傳的錯誤內容可能附上遮罩過的 API key，所以 `ProviderError` 給前端的訊息只有狀態碼，原始內容放在 `detail`，只用 `console.error` 記錄在伺服器上。

## 模組

模組的形狀定義在 [src/core/assembly.js](../src/core/assembly.js) 的 JSDoc 裡：

```js
{
  id: 'history',
  configSchema: z.object({ ... }),            // 驗證 pack.yaml 裡這個模組的 config
  async beforeRequest(ctx, config) { ... },    // 選用：回傳片段陣列
  async afterResponse(ctx, config, output) {}  // 選用：收到完整回應之後執行
}
```

- **ctx** = `{ pack, history, input }`：目前的劇本包（`pack.readText(file)` 讀檔）、目前路線上的訊息、這回合玩家的輸入。
- **片段** = `{ role, content, slot }`。`slot` 只能是 `system`、`before-history`、`history`、`after-history` 其中一個，寫錯會丟出錯誤，訊息會寫出是哪個模組。
- **排序**：先依 slot 的順序，同一個 slot 裡再依模組在 `pack.yaml` 中的順序，同一個模組回傳的片段維持原本的順序。送出前會拿掉 `slot` 欄位。
- `beforeRequest` 目前是所有模組**同時**執行（`Promise.all`），所以一個模組讀不到另一個模組在 `beforeRequest` 裡放進 ctx 的資料。
- `afterResponse` 依序執行；單一模組失敗只會被記錄下來，不影響其他模組。

目前內建的模組：

| id | 作用 | config |
| --- | --- | --- |
| `system` | 把劇本包的 system prompt 放進 `system` slot | `file`（預設 `system.md`） |
| `history` | 最近 N 回合的訊息，加上這回合玩家的輸入，放進 `history` slot | `maxRounds`（預設 20） |

**新增模組**：在 `src/core/modules/` 新增一個檔案、匯出模組物件，然後到 [src/core/modules/index.js](../src/core/modules/index.js) 登記。之後劇本包就能在 `pack.yaml` 裡用它的 id。

## 劇本包

```
content/<pack-id>/        id 只能是小寫英數字和連字號
├── pack.yaml
└── system.md             以及模組需要讀取的其他檔案
```

```yaml
name: 最小劇本包
modules:            # 順序就是同一個 slot 內片段的順序
  - id: system
  - id: history
    config:
      maxRounds: 20
```

[src/core/pack.js](../src/core/pack.js) 會用 zod 驗證 `pack.yaml`，並用每個模組自己的 `configSchema` 驗證 `config`（同時補上預設值）。有錯時，錯誤訊息會寫出檔案和欄位，例如 `minimal/pack.yaml: modules.1.config (history): maxRounds: …`。`pack.readText()` 會拒絕讀取劇本包資料夾以外的路徑。

## 資料

[src/server/store.js](../src/server/store.js)，使用 `node:sqlite`，資料庫在 `DATA_DIR/data.db`：

```
games    (id, pack_id, head_id → messages.id, created_at)
messages (id, game_id, parent_id → messages.id, role, content, snapshot JSON, created_at)
```

- 訊息組成一棵樹：每則訊息記錄它的父訊息，`games.head_id` 指向目前的位置。從 head 沿著 `parent_id` 往回走，就是目前這條路線上的訊息。
- AI 訊息的 `snapshot` 是當下的狀態快照，目前是 `{}`，之後會放入變量、時間軸等狀態。
- `commitRound` 用 `BEGIN IMMEDIATE` 交易寫入，移動 head 時加上條件 `WHERE head_id IS <回合開始時的 head>`。如果 head 已經被別的回合移動過，就丟出 `StaleHeadError` 並 rollback。這裡用 `IS` 而不是 `=`，因為新遊戲的 head 是 NULL。

## LLM provider

- [src/core/provider/openai.js](../src/core/provider/openai.js)：呼叫 OpenAI Chat Completions 相容 API（`stream: true`），用 async generator 一段一段地吐出文字。網路資料塊被切在一行中間、一個中文字中間，或是用 CRLF 換行，都能正確處理。
- [src/server/provider-config.js](../src/server/provider-config.js)：每次請求時才從環境變數讀取設定（[ADR-0004](adr/0004-provider-config-from-env.md)）。`VARIABLE_LLM_*` 只覆寫有填的欄位，其餘沿用主模型；這組設定是給之後的變量獨立更新用的，目前還沒有程式使用。API key 不會出現在任何 API 回應裡。

## 前端

[src/client/App.vue](../src/client/App.vue) 是唯一的畫面：
- 開啟時從 localStorage 取回上次的遊戲，沒有就用 `minimal` 劇本包開一局新的。
- 送出後用 [src/client/sse.js](../src/client/sse.js) 讀取串流。瀏覽器內建的 `EventSource` 只能發 GET，所以自己解析。
- 支援停止、重試和開新遊戲。按 Enter 送出時會判斷 `isComposing`，所以用輸入法選字時按 Enter 不會誤送出。

## 測試

[tests/helpers.js](../tests/helpers.js) 提供 `makeTestApp()`（記憶體資料庫加上暫存的 `demo` 劇本包）和 `scriptedProvider()`（照腳本吐文字、記錄收到的 messages 的假 provider）。HTTP 層的測試直接呼叫 `app.request()`，不開 port、不連網路。資料庫的行為只透過 API 驗證，不直接查資料表。
