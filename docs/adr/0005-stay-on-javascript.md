# 維持 JavaScript，用 JSDoc 描述介面，靠 zod 做執行時驗證

專案維持使用 JavaScript（ES Modules），不改成 TypeScript，好讓開發者把心力放在學習和實作功能上，不必同時處理型別系統和工具鏈。模組介面、片段、ctx 這類重要的形狀用 JSDoc（`@typedef`、`@param`）寫下來，編輯器能據此提供提示，但不做型別檢查。所有從外部進來的資料（`pack.yaml`、HTTP body、LLM 輸出的變量變更）一律在邊界用 zod 驗證。這原本就是必要的，因為就算用 TypeScript，型別也只存在於編譯時期。

## Considered Options

- **TypeScript，用 Node 原生的 type stripping 執行**：曾經決定採用（原本的 ADR-0001），但在實作前改變主意。
- **JavaScript 加上 `// @ts-check` / `checkJs`**：可以用 JSDoc 得到型別檢查。之後覺得需要時可以逐檔開啟，不必改語言。
