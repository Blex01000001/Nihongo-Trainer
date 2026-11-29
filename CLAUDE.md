# 假名練習（Nihongo-Trainer）

日語假名／單詞練習網頁。TypeScript + Vite，純前端、不用框架。
Firebase Auth（Google）+ Firestore 同步，部署在 GitHub Pages。

## 指令
- `npm run dev`      本機開發
- `npm run build`    型別檢查 + 建置
- `npm test`         Vitest（單次執行；Firestore 規則測試在沒有 emulator 時會略過）
- `npm run test:rules`  用 Firestore Emulator 測 `firestore.rules` 與 FirebaseRepository（需要 Java，首次會下載 emulator）
- 修改後一律先跑 `npm run build && npm test`，全過才算完成

## 結構
- `legacy/kana-quiz.html`  功能與版面的對照基準，**唯讀，不可修改**
- `data/`                  內建假名與單詞（JSON，由 `npm run convert:legacy` 自 legacy 轉出）
- `src/core/`              純函式，不得引用 DOM、Firebase、localStorage
- `src/data/`              資料層（Repository 介面與實作、Auth、migrate）
- `src/state/`             狀態管理
- `src/ui/`                畫面；不得直接呼叫 Firebase
- `tests/`                 與 src 同結構；`legacy-parity.test.ts` 逐題對照 legacy

## 版面規則（不可擅自重新設計）
- 版面、間距、膠囊按鈕、色彩變數、字型大小一律沿用 legacy 的 CSS 數值
- 單欄置中、最大寬度 560px、左右至少 16px；375px 不可水平捲動
- 淺色／深色跟隨系統，並支援 `data-theme`
- 遵守 `prefers-reduced-motion`；鍵盤焦點要有明顯外框
- 想改視覺或新增元件位置，先問使用者

## 行為規則
- 單詞答案由每個假名的拼音組合自動產生，不手寫
- 單詞分類由程式依所含假名判斷（yoon > dakuten > basic），不寫在資料裡
- 即時判斷：輸入等於可接受拼音就算答對
- 行為與 legacy 一致；有疑義先對照 legacy，不自行「修正」

## 單詞收錄原則
- 只收日常、口語常用的詞
- 不含促音「っ」與長音「ー」
- 很少用到的假名不必硬湊單詞
- 欄位：kana、kanji（可 null）、zh、script（hira／kata）；不放分類與答案

## 資料層規則
- 所有使用者資料讀寫只能經 `Repository`
- 統計用 `increment` 累加，不可讀後覆寫
- 最高連續：每台裝置寫自己的欄位，讀取取最大值
- 本機暫存合併上傳：累加、防重複（mergeId）、成功後才清除
- UI 一律樂觀更新，不等寫入完成
- Firebase 設定只從 `import.meta.env.VITE_*` 讀取，不寫死；改動後同步更新 `.env.example`
- Firestore 規則：只允許登入者存取自己 uid 底下；改資料結構要同步改 `firestore.rules` 與測試

## 自訂單詞與備份
- 自訂單詞只存在 Firestore（登入後才能用）；內建單詞假名不可重複新增
- 驗證集中在 `src/core/customWord.ts`：假名只能全平假名或全片假名、不含「っ」「ー」等不支援字元；漢字不限制
- 備份格式見 `src/core/backup.ts`（`version` 欄位）；改格式要升版本並保留舊版讀取
- 匯入：單詞依內容去重，統計累加；同一個 `backupId` 只生效一次（Firestore 用 `imports/bk-…` 標記）
- 「我的單詞」「備份」區在 `data-no-quiz-keys` 範圍內操作，不可被練習的鍵盤處理搶走

## 部署
- `.github/workflows/deploy.yml`：push 到 main 才發佈；PR 只測試建置。發佈前 `build`（測試＋建置）與 `rules`（Emulator 規則測試）都要通過
- 新增或刪除 Firebase 環境變數時，同步改：`.env.example`、`src/data/firebase.ts`、工作流程、README 的 Secrets 清單（`tests/deploy.test.ts` 會檢查一致性）
- `VITE_FIREBASE_EMULATOR` 只用於本機端對端測試，部署時不可設定；正式建置不得含 `__e2eSignIn`（工作流程有檢查）

## 驗證方式
- 純函式變更：補或更新 Vitest
- UI 變更：用 Playwright 在 375px 與桌面寬度截圖檢查，淺深色各一次
- 動到 Firestore 結構、規則或 FirebaseRepository：必須跑 `npm run test:rules`
- 無法驗證的事（例如需要真實 Firebase 專案）要明講，不可宣稱完成

## Git 與 PR
- 在指定的開發分支上工作，不直接推 main
- 完成後開 PR 就停止，**不要自行 merge**
- 不提交 `.env`、金鑰或任何機密
