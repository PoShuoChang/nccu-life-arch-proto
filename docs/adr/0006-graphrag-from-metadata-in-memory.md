# GraphRAG：用知識條目的 metadata 建圖，放在記憶體，不用 embedding

劇本包可以附上一組**知識條目**（例如 nccu-life 的 108 筆校園知識），讓敘事有在地感。我們用條目本身的 metadata 建一張圖：每個條目連到它的分類、標籤和地點。每回合用玩家回應的事件和下一個事件的 `tags`，加上玩家輸入裡出現的節點名稱（含別名），找出起點，往外擴展兩跳，依「每個起點貢獻 1 / 跳數」加總排序，取前幾筆放進 prompt。圖在載入劇本包時建在記憶體裡，不放進 SQLite，也不呼叫任何 embedding API。

這張圖只有「條目 ↔ 屬性」兩層，所以「一跳」是以條目為單位：第 1 跳是直接連到起點的條目，第 2 跳是跟第 1 跳的條目共用某個屬性的條目。

## Considered Options

- **向量搜尋（nccu-life 原本的做法，pgvector）**：需要另外一組 embedding API 設定、要先跑一次向量化，而且結果不固定，很難寫測試。在 SQLite 上還得另外裝 sqlite-vec 或自己算相似度。
- **離線用 LLM 抽實體和關係**：圖會比較豐富（人物、地點、傳說之間的關係），比較接近一般說的 GraphRAG，但要先決定抽取流程和審閱方式。邊的形狀已經預留了 `source: 'metadata' | 'llm'`，之後可以把抽取的結果當成另一個檔案加進來。
- **把圖存進 SQLite**：知識是劇本包的資料，不是遊戲狀態；只有一百多筆，放在記憶體綽綽有餘，也符合「劇本包只是資料」（ADR-0003）。

## Consequences

- 完全在本機執行、結果固定，可以用小型的假資料測試排序。
- 找起點靠的是字面比對，所以事件的 `tags` 要對得上知識圖的節點名稱，對不上的寫進 `knowledge/aliases.yaml`。`tests/game/nccu-content.test.js` 會檢查每個事件至少有一個 tag 找得到節點。
- 每筆條目都帶可信度標記（`verified_source`、`personal_or_unverified`、`unverified`），敘事 prompt 要求未查證的內容只能寫成傳聞。
- 之後要加 embedding 或 LLM 抽取時，再寫新的 ADR。
