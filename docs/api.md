# SERVER API LIST

## 劇本包

| 方法 | 路徑 | 用途 | 成功回應 |
| --- | --- | --- | --- |
| GET | `/api/health` | 確認後端能否正常回應 | `200` · `{"status":"ok","message":"Hono is running"}` |
| GET | `/api/packs` | 列出劇本包（格式錯誤的會被略過） | `200` · `[{"id","name","hasGame"}]` |
| GET | `/api/packs/:id` | 劇本包的公開資訊。**不會**回傳 prompt、事件或知識的內容 | `200` · `{"id","name","hasGame","character","variables","stages","categories"}`；不存在回 `404` |
| GET | `/api/packs/:id/assets/*` | 劇本包 `assets/` 裡的介面素材（svg、png、jpg、webp） | `200`；其他檔案一律 `404` |

`GET /api/packs/:id` 的欄位：
- `character`：建角欄位的描述，沒有時是 `null`。
- `variables`：可見變量的 `{ label, min, max }`。
- `stages`：`[{ id, label, eventsBefore }]`。
- `categories`：`[{ id, label, icon }]`，`icon` 是素材的網址。

純聊天的劇本包，`variables` 和 `stages` 是 `null`。

## 遊戲

| 方法 | 路徑 | 用途 | 成功回應 |
| --- | --- | --- | --- |
| POST | `/api/games` | 開新遊戲。body：`{"packId","character"?}` | `201` · `{"id","packId"}`；劇本包不存在回 `400`；角色資料不合法回 `400` · `{"error","fields":[{"path","message"}]}` |
| GET | `/api/games` | 列出遊戲，最近有動靜的在前 | `200` · `[{"id","packId","packName","characterName","stageLabel","ended","updatedAt"}]` |
| GET | `/api/games/:id` | 遊戲、目前路線上的訊息、遊戲狀態 | `200`（見下方）；不存在回 `404` |
| DELETE | `/api/games/:id` | 刪除遊戲和它所有的訊息 | `204`；不存在回 `404` |
| POST | `/api/games/:id/turns` | 送出一個回合（見下方） | `200` · SSE 串流 |
| POST | `/api/messages/:id/settle` | 重新結算一則待結算的 AI 訊息 | `200` · 遊戲狀態；結算再次失敗回 `502`；不是 head 或不是待結算回 `409` |

`/api` 底下不存在的路徑回 `404`。

### `GET /api/games/:id`

- **純聊天的劇本包**：`{"id","packId","messages":[{"id","role","content"}]}`。
- **有遊戲規則的劇本包**：多了 `character`、`endedAt` 和 `state`。
  - `messages` 裡，開局回合由程式產生的玩家訊息帶有 `"hidden": true`。
  - AI 訊息另外帶 `resolved`（這則訊息寫了哪個決定的後果）和 `effects`（實際的數值變化）。

`state`：

| 欄位 | 說明 |
| --- | --- |
| `started` | 開局回合跑完了沒有 |
| `variables` | 可見變量的目前數值 |
| `effects` | 最近一回合的數值變化 |
| `timeline` | `{ stageIndex, count, stageId, label, eventsBefore }` |
| `event` | 目前的事件 `{ id, type, category, title, description }`；自由發揮時 `type` 是 `free`；結局之後是 `null` |
| `options` | `[{ id, label, hint, origin: "authored" \| "ai", disabled, reason }]` |
| `resolved` | 最近一回合玩家的決定 `{ eventId, title, choiceId, label, custom }` |
| `settlement` | `settled` 或 `pending` |
| `ending` | `{ id, label, score, titles: [{ id, label }] }`，還沒結束時是 `null` |

隱藏的變量（`visible: false`）不會出現在任何回應裡。

### `POST /api/games/:id/turns`

body 依劇本包而定：
- **純聊天的劇本包**：`{"input":"..."}`，空白回 `400`。
- **有遊戲規則的劇本包**，三選一：
  - `{"start":true}`：開局回合，只能在還沒有任何訊息時送出，否則回 `409`。
  - `{"choiceId":"..."}`：選擇目前事件的選項。選項不存在或需求條件不成立時回 `400`。
  - `{"text":"..."}`：自訂決定，最多 280 字。

  還沒開局、上一回合是待結算，或遊戲已經結束時回 `409`。

SSE 事件：

| 事件 | data | 說明 |
| --- | --- | --- |
| `text` | `{"delta":"..."}` | 正文片段，會出現多次 |
| `settled` | 遊戲狀態（同 `state`） | 回合結算成功（只有有遊戲規則的劇本包才有） |
| `done` | `{"messageId","warnings":[{"moduleId","message"}],"pending"?}` | 這個回合已經寫入；`pending: true` 代表結算失敗，要重新結算 |
| `error` | `{"message":"..."}` | 回合失敗，沒有寫入任何資料 |

- 玩家中途斷線時，對 LLM 的請求會一起取消，這個回合不寫入任何資料，回合結算也不會執行。
- 如果在這個回合執行期間，同一局有另一個回合先寫入了，這個回合會收到 `error`，而且不會寫入。
