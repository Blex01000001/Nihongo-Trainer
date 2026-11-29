# Nihongo-Trainer（假名練習）

日語假名／單詞練習。開發規範見 [CLAUDE.md](CLAUDE.md)。

```
npm install
npm run dev      # 開發
npm run build    # 型別檢查 + 建置
npm test         # 單元測試
npm run test:rules   # Firestore 規則測試（Firestore Emulator，需要 Java）
```

進度：階段 1（骨架、資料 JSON、純函式）、階段 2（版面與練習）、階段 3（Firebase 登入與 Firestore 同步）完成。

## 設定 Firebase

複製 `.env.example` 成 `.env` 並填入 Web App 設定。沒有設定時網站以未登入（本機儲存）模式運作，標題列不會出現登入按鈕。
規則檔 `firestore.rules` 需手動貼到 Firebase Console → Firestore → 規則並發布。
