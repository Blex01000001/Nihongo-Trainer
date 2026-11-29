# Nihongo-Trainer（假名練習）

日語假名／單詞練習。開發規範見 [CLAUDE.md](CLAUDE.md)。

```
npm install
npm run dev      # 開發
npm run build    # 型別檢查 + 建置
npm test         # 單元測試
npm run test:rules   # Firestore 規則測試（Firestore Emulator，需要 Java）
```

進度：階段 1～5 完成（骨架與純函式、版面與練習、Firebase 登入與同步、我的單詞與備份、GitHub Actions 部署）。

## 部署（GitHub Pages）

`.github/workflows/deploy.yml`：

- **push 到 `main`**：`npm ci` → 單元測試 → 建置，同時用 Firebase Emulator 跑規則測試；兩項都通過才發佈到 GitHub Pages。
- **Pull request**：只跑測試與建置，不發佈。
- Vite 的 `base` 由 `GITHUB_REPOSITORY` 的 repo 名稱決定，所以網址是 `https://<帳號>.github.io/<repo 名稱>/`（repo 名稱大小寫要一致）。
- Firebase 設定值從 GitHub Secrets 注入（見下方）。沒設定時網站仍會發佈，但是以未登入（本機儲存）模式運作，Actions 會顯示警告。

### 一次性的手動設定

1. **開啟 Pages**：repo → Settings → Pages → Build and deployment → Source 選 **GitHub Actions**。
2. **設定 Secrets**：repo → Settings → Secrets and variables → Actions → New repository secret，建立 6 個（值來自 Firebase Console → 專案設定 → 你的應用程式 → Web）：
   `VITE_FIREBASE_API_KEY`、`VITE_FIREBASE_AUTH_DOMAIN`、`VITE_FIREBASE_PROJECT_ID`、`VITE_FIREBASE_STORAGE_BUCKET`、`VITE_FIREBASE_MESSAGING_SENDER_ID`、`VITE_FIREBASE_APP_ID`
3. **Firebase 授權網域**：Firebase Console → Authentication → Settings → 授權網域，加入 `<帳號>.github.io`（只要網域，不要路徑）。
4. **Firestore 規則**：把 `firestore.rules` 貼到 Firebase Console → Firestore Database → 規則並發布。
5. 把開發分支合併到 `main`（`push` 才會觸發發佈）。第一次發佈後，到 Actions 分頁確認三個 job（build、rules、deploy）都是綠燈，deploy 的輸出會顯示網站網址。

這 6 個值是 Firebase 的 **Web 設定，本來就會出現在前端程式碼裡，不是機密**；放 Secrets 只是不寫進 repo。真正的保護是 Firestore 規則與授權網域。

### 本機模擬 CI

```
npm ci && npm test && npm run build && npm run test:rules
```

## 設定 Firebase

複製 `.env.example` 成 `.env` 並填入 Web App 設定。沒有設定時網站以未登入（本機儲存）模式運作，標題列不會出現登入按鈕。
規則檔 `firestore.rules` 需手動貼到 Firebase Console → Firestore → 規則並發布。
