# 架構

RolePlayLab 是單人、在本機執行的劇本式角色扮演遊戲。玩家每送出一個行動，後端就依照**劇本包**的規則推進遊戲，用一串**模組**組出 prompt，把 OpenAI 相容 API 的回應串流回前端，再做一次**回合結算**，最後把這個**回合**寫進 SQLite。

用語以 [`GLOSSARY.md`](../GLOSSARY.md) 為準，重要決策的原因見 [`docs/adr/`](adr/)。本文只描述目前已經實作的部分。

## 分層

```
src/client  (Vue)         開始畫面、卡片式遊玩畫面、純聊天畫面；用 fetch 讀 SSE
    │ HTTP / SSE
src/server  (Hono)        路由、SQLite、從 .env 讀 LLM 設定。只負責收送和寫入
    │
src/core    (純 JS)       遊戲引擎、組裝管線、劇本包載入器、模組、知識圖、provider
    │
content/<pack-id>/        劇本包（資料，不含程式碼）
```

依賴規則：

- `src/core` 不 import `hono` 或 `vue`（[tests/core/boundaries.test.js](../tests/core/boundaries.test.js) 會檢查）。core 需要的外部東西，例如 provider、劇本包目錄，都由呼叫端傳入。
- `src/server` 可以使用 core；core 不知道 server 的存在。
- 劇本專屬的內容（世界觀、prompt、事件、知識……）只放在 `content/`，程式碼裡不寫死任何劇本內容（[ADR-0003](adr/0003-packs-are-data-injected-by-modules.md)）。
- `src/shared` 預留給前後端共用的純函式，目前是空的。

劇本包分兩種：
- **純聊天**：`pack.yaml` 沒有 `game` 區塊，例如 `minimal`。
- **有遊戲規則**：有 `game` 區塊，例如 `nccu-life`。這種劇本包會啟用遊戲引擎。

## 一個回合的流程

`POST /api/games/:id/turns` → [src/server/app.js](../src/server/app.js)

**純聊天的劇本包**：

```
1. 驗證 body { input }、載入劇本包、取得目前路線上的訊息（store.pathToHead）
2. runRound()                                   src/core/round.js
   ├─ assemble()：所有模組的 beforeRequest 同時執行，組成 messages
   ├─ provider.stream()：每段文字送出 SSE `text`
   └─ runAfterResponse()：依序執行每個模組的 afterResponse
3. store.commitRound()，送出 SSE `done`
```

**有遊戲規則的劇本包**（[src/core/game/play.js](../src/core/game/play.js) 的 `playRound`）：

```
1. 驗證 body：{ start: true }（開局回合）、{ choiceId } 或 { text }（自訂決定，最多 280 字）
   head 是待結算 → 409；遊戲已經結束 → 409；選項不存在或需求條件不成立 → 400
2. 遊戲引擎 prepareRound()                       src/core/game/engine.js
   套用作者選項的旗標 → 推進時間軸 → 抽下一個事件（或算出結局）→ ctx.state
3. runRound()：同上，模組只讀 ctx.state
4. 回合結算 runSettlement()                      src/core/game/settlement.js
   用 VARIABLE_LLM_* 另外發一次請求，取得效果、下一個事件的選項、需要時的階段摘要
5. store.commitRound()（同一筆交易寫入玩家訊息、AI 訊息和快照，移動 head）
   結算成功 → SSE `settled`（新的遊戲狀態）→ `done`
   結算失敗 → 快照標成 pending → `done`（pending: true）
```

寫入規則（[ADR-0002](adr/0002-sqlite-message-tree-with-snapshots.md)）：

| 情況 | 結果 |
| --- | --- |
| 正常完成 | 寫入一次，送出 `done` |
| provider 失敗（HTTP 錯誤、串流中途出錯、`.env` 缺少設定） | 不寫入，送出 `error` |
| 玩家斷線或按停止（任何時候，包括 afterResponse 和回合結算期間） | 不寫入、不送出任何事件，對 LLM 的請求也會一起取消 |
| 執行期間同一局有另一個回合先寫入了 | 不寫入，送出 `error`（樂觀鎖定，見下方「資料」） |
| 某個模組的 afterResponse 失敗 | 照樣寫入，錯誤放在 `done` 的 `warnings` 裡 |
| 回合結算重試後仍失敗 | 照樣寫入，快照標成 pending，`done` 帶 `pending: true` 和 warning |

中斷的傳遞路徑：前端 `AbortController.abort()` → 連線中斷 → Hono `stream.onAbort` → 後端的 `AbortController` → 傳給 `fetch` 的 `signal`。`runRound` 在每段文字之後、afterResponse 結束後都會檢查 `signal.throwIfAborted()`，回合結算前後也會檢查，所以中斷之後不會寫入。

LLM 回傳的錯誤內容可能附上遮罩過的 API key，所以 `ProviderError` 給前端的訊息只有狀態碼，原始內容放在 `detail`，只用 `console.error` 記錄在伺服器上。

## 遊戲引擎

[src/core/game/](../src/core/game/) 全部是純函式，規則的參數都來自劇本包（[ADR-0003](adr/0003-packs-are-data-injected-by-modules.md) 的補充）。

| 檔案 | 作用 |
| --- | --- |
| `definition.js` | 讀取並驗證 `variables.yaml`、`timeline.yaml`、事件、`endings.yaml`，檢查事件 id 重複、條件裡的變量名稱、階段 id |
| `conditions.js` | 條件判斷：比較運算、`{ flag }`、and/or；也能把條件寫成玩家看得懂的文字 |
| `engine.js` | `prepareRound`：套用旗標、推進時間軸、`pickNext` 抽下一個事件、產生結算前的快照 |
| `settlement.js` | 回合結算：組 prompt、取出 JSON、zod 驗證、檢查效果上限和預算、合併選項、套用到快照 |
| `ending.js` | 衍生分數、結局、稱號 |
| `play.js` | 把上面串成一個回合（`playRound`），以及重新結算（`resettle`） |

**抽下一個事件**（`pickNext`），第一個符合的就是：

1. 目前階段的一般事件數達到 `eventsBefore`：有大時間點就是大時間點；最後一個階段就是結局。
2. ADVANCED：符合 `stages`、`when`、還沒抽過的事件，依各自的 `probability` 判定。
3. RANDOM：以 `randomEventProbability` 判定，再從符合的事件裡抽一個。
4. MAIN：從符合的事件裡平均抽一個；一個都沒有就是**自由發揮**（AI 自己寫情境，選項全部由 AI 提出）。

只有 MAIN 和自由發揮會計入進度。玩家回應大時間點之後進入下一個階段，計數歸零。亂數來源可以注入（`createApp({ random })`）。

**回合結算**的規則：
- 每項效果是整數，絕對值不超過 `perVariableLimit`，總和不超過預算（ADVANCED 用 `advancedBudget`），違反就算失敗、重試。
- 套用效果後，依變量的 min/max 夾值，快照記下實際的變化。
- 選項的合併方式：
  - 作者寫的選項只採用 AI 改寫的 `label` 和 `hint`，被 AI 漏掉的補回原文；`requires`、`flags` 一律以事件定義為準。
  - AI 新增的選項 id 是 `ai-1`、`ai-2`……，總數最多 4 個。
- 旗標只在玩家選了作者寫的選項時，才由程式加上。
- 結局用最後一回合效果套用**之前**的數值計算，這樣 AI 寫結局時看到的評級和最後的結果一致。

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

- **ctx** = `{ pack, history, input, state }`：
  - `pack`：目前的劇本包，用 `pack.readText(file)` 讀檔。
  - `history`：目前路線上的訊息，AI 訊息帶著快照。
  - `input`：這回合的玩家訊息。
  - `state`：遊戲引擎算好的 `RoundState`，純聊天的劇本包沒有這個欄位。
- **片段** = `{ role, content, slot }`。`slot` 只能是 `system`、`before-history`、`history`、`after-history` 其中一個，寫錯會丟出錯誤，訊息會寫出是哪個模組。
- **排序**：先依 slot 的順序，同一個 slot 裡再依模組在 `pack.yaml` 中的順序，同一個模組回傳的片段維持原本的順序。送出前會拿掉 `slot` 欄位。
- `beforeRequest` 是所有模組**同時**執行（`Promise.all`）。模組之間要共用的資料都從 `ctx.state` 讀，不要依賴其他模組。
- `afterResponse` 依序執行；單一模組失敗只會被記錄下來，不影響其他模組。

目前內建的模組（沒有 `ctx.state` 時，除了 `system` 和 `history` 以外都不產生片段）：

| id | 作用 | slot | config |
| --- | --- | --- | --- |
| `system` | 劇本包的 system prompt | `system` | `file`（預設 `system.md`） |
| `character` | 玩家的角色資料 | `before-history` | — |
| `variables` | 目前的變量數值（只用來調整語氣，不要求 LLM 輸出格式） | `before-history` | — |
| `timeline` | 目前的階段和進度 | `before-history` | — |
| `graphrag` | 從知識圖檢索的知識條目，附可信度標記（[ADR-0006](adr/0006-graphrag-from-metadata-in-memory.md)） | `before-history` | `hops`（預設 2）、`topK`（預設 5）、`knowledgeDir`（預設 `knowledge`） |
| `history` | 已結束的階段只放階段摘要；目前階段放最近 N 回合的原文和這回合的輸入 | `before-history`、`history` | `maxRounds`（預設 20） |
| `event` | 這回合要寫什麼：上一個事件的後果，加上下一個事件（或結局） | `after-history` | — |

**新增模組**：在 `src/core/modules/` 新增一個檔案、匯出模組物件，然後到 [src/core/modules/index.js](../src/core/modules/index.js) 登記。之後劇本包就能在 `pack.yaml` 裡用它的 id。

## 劇本包

```
content/<pack-id>/        id 只能是小寫英數字和連字號
├── pack.yaml             名稱、game 規則、ui、模組和順序
├── system.md             敘事 prompt
├── character.yaml        選填：建角欄位
│   以下只有 game 劇本包才需要
├── settlement.md         回合結算 prompt
├── variables.yaml        變量（目前只支援 number）
├── timeline.yaml         階段：label、eventsBefore、milestone
├── events/milestones/*.yaml   大時間點事件
├── events/pool/*.yaml         事件池，每個檔案是一個事件陣列
├── endings.yaml          衍生分數、結局、稱號
├── knowledge/*.json      選填：知識條目；aliases.yaml 是節點別名
└── assets/               選填：介面素材（例如類別圖示），由 /api/packs/:id/assets/* 提供
```

[src/core/pack.js](../src/core/pack.js) 會用 zod 驗證 `pack.yaml`，並用每個模組自己的 `configSchema` 驗證 `config`（同時補上預設值）。有 `game` 區塊時，再交給 [definition.js](../src/core/game/definition.js) 驗證規則檔。錯誤訊息會寫出檔案和欄位，例如 `nccu-life/events/pool/study.yaml: 3.choices.0.requires: …`。`pack.readText()` 會拒絕讀取劇本包資料夾以外的路徑。

完整的格式範例見 `content/nccu-life/`，以及 [tests/helpers.js](../tests/helpers.js) 裡的小型測試劇本包 `quest`。

## 資料

[src/server/store.js](../src/server/store.js)，使用 `node:sqlite`，資料庫在 `DATA_DIR/data.db`：

```
games    (id, pack_id, head_id → messages.id, character JSON, ended_at, created_at)
messages (id, game_id, parent_id → messages.id, role, content, hidden, snapshot JSON, created_at)
```

- 訊息組成一棵樹：每則訊息記錄它的父訊息，`games.head_id` 指向目前的位置。從 head 沿著 `parent_id` 往回走，就是目前這條路線上的訊息。
- `hidden` 標記不顯示給玩家的訊息（開局回合由程式產生的玩家訊息）。
- AI 訊息的 `snapshot` 是當下的狀態快照，形狀見 [engine.js](../src/core/game/engine.js) 的 `Snapshot`：變量、旗標、時間軸位置、抽過的事件、目前事件和最終選項、這回合回應的決定、實際的數值變化、階段摘要、結算狀態、結局。純聊天的劇本包是 `{}`。
- `commitRound` 用 `BEGIN IMMEDIATE` 交易寫入，移動 head 時加上條件 `WHERE head_id IS <回合開始時的 head>`。如果 head 已經被別的回合移動過，就丟出 `StaleHeadError` 並 rollback。這裡用 `IS` 而不是 `=`，因為新遊戲的 head 是 NULL。
- `settleMessage` 是快照唯一的變更：只有訊息還是 head、而且還是 pending 時，才把它改成已結算（[ADR-0002](adr/0002-sqlite-message-tree-with-snapshots.md) 的補充）。
- 舊的資料庫缺少的欄位，開啟時會用 `ALTER TABLE` 補上。

## LLM provider

- [src/core/provider/openai.js](../src/core/provider/openai.js)：呼叫 OpenAI Chat Completions 相容 API（`stream: true`），用 async generator 一段一段地吐出文字。網路資料塊被切在一行中間、一個中文字中間，或是用 CRLF 換行，都能正確處理。
- [src/server/provider-config.js](../src/server/provider-config.js)：每次請求時才從環境變數讀取設定（[ADR-0004](adr/0004-provider-config-from-env.md)）。主回應用 `LLM_*`；回合結算用 `VARIABLE_LLM_*`，只覆寫有填的欄位，其餘沿用主模型。API key 不會出現在任何 API 回應裡。
- 回合結算不依賴 `response_format`：prompt 要求 JSON，程式取出回應裡第一個完整的 JSON 物件再用 zod 驗證。

## 前端

[src/client/](../src/client/)，用網址的 hash（`#/games/<id>`）記住目前的遊戲：

- `StartScreen`：選劇本包，依建角欄位動態產生表單；「繼續遊戲」清單可以繼續或刪除。
- `GameScreen`（有遊戲規則的劇本包）：卡片式介面，視覺沿用 nccu-life（[styles/tokens.css](../src/client/styles/tokens.css)）。一個回合的畫面流程：
  1. 敘事串流進事件卡；
  2. 結果蓋章卡列出數值變化；
  3. 轉盤動畫抽出下一個事件的類別，類別和圖示來自劇本包的 `ui.categories`；
  4. 新的事件卡和選項按鈕。

  另外有：
  - 自訂決定彈窗、故事紀錄彈窗、畢業結算卡。
  - 停止和重試按鈕；待結算時顯示「重新結算」按鈕。
  - `prefers-reduced-motion` 時跳過動畫。
- `ChatScreen`（純聊天的劇本包）：簡單的對話畫面。
- 按 Enter 送出時會判斷 `isComposing`，所以用輸入法選字時按 Enter 不會誤送出。瀏覽器內建的 `EventSource` 只能發 GET，所以 [sse.js](../src/client/sse.js) 自己解析串流。

## 測試

[tests/helpers.js](../tests/helpers.js) 提供：
- `makeTestApp()`：記憶體資料庫，加上暫存的 `demo`（純聊天）和 `quest`（有遊戲規則）劇本包，亂數固定回 0。
- `scriptedProvider()`：照腳本吐文字、記錄收到的 messages 的假 provider。
- `settlementReplies()`：依序回覆結算請求的假 provider。

HTTP 層的測試直接呼叫 `app.request()`，不開 port、不連網路。資料庫的行為只透過 API 驗證，不直接查資料表。遊戲引擎、結算、知識圖另外有表格式的單元測試（`tests/game/`），`content/nccu-life` 的內容也有檢查（`tests/game/nccu-content.test.js`）。
