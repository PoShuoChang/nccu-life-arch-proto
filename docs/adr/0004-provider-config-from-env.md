# 第一版的 LLM 設定從 .env 讀取，放在介面後面

原本的目標是讓玩家在 UI 上替換 API 位址和 key，並加密保存（AES-256-GCM，主金鑰放在 OS 鑰匙圈）。第一版先只從 `.env` 讀取（`LLM_BASE_URL`、`LLM_API_KEY`、`LLM_MODEL`，以及選填的 `VARIABLE_LLM_*`），以縮小範圍。core 只透過「provider 設定來源」介面取得設定，之後做 UI 和加密儲存時只要換掉這個實作。無論設定從哪裡來，key 都不能經過 API 回傳給前端。

LLM 呼叫先只支援 OpenAI Chat Completions 相容格式，同樣放在 provider 介面後面，之後加原生的 Anthropic 或 Gemini 時不用改組裝管線。
