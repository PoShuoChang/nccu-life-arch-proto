# SERVER API LIST

| 方法 | 路徑 | 用途 | 成功回應 |
| --- | --- | --- | --- |
| GET | `/api/health` | 確認後端能否正常回應 | `200` · `{"status":"ok","message":"Hono is running"}` |
| POST | `/api/games` | 開新遊戲。body：`{"packId":"minimal"}` | `201` · `{"id","packId"}`；劇本包不存在或格式錯誤時回 `400` |
| GET | `/api/games/:id` | 取得遊戲，以及從開頭到目前位置的訊息 | `200` · `{"id","packId","messages":[{"id","role","content"}]}`；不存在回 `404` |
| POST | `/api/games/:id/turns` | 送出玩家輸入。body：`{"input":"..."}` | `200` · SSE 串流（見下方）；輸入空白回 `400`，遊戲不存在回 `404` |

`/api` 底下不存在的路徑回 `404`。

## `POST /api/games/:id/turns` 的 SSE 事件

| 事件 | data | 說明 |
| --- | --- | --- |
| `text` | `{"delta":"..."}` | 正文片段，會出現多次 |
| `done` | `{"messageId","warnings":[{"moduleId","message"}]}` | 這個回合已經寫入 |
| `error` | `{"message":"..."}` | 回合失敗，沒有寫入任何資料 |

- 玩家中途斷線時，對 LLM 的請求會一起取消，這個回合不寫入任何資料。
- 如果在這個回合執行期間，同一局有另一個回合先寫入了，這個回合會收到 `error`，而且不會寫入。
