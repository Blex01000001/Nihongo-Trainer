import { loadEnv } from 'vite';
import { defineConfig } from 'vitest/config';

// GitHub Actions 會提供 GITHUB_REPOSITORY（owner/repo），base 由 repo 名稱決定。
const repo = process.env.GITHUB_REPOSITORY?.split('/')[1];

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), 'VITE_');
  return {
    build: { chunkSizeWarningLimit: 800 }, // Firebase SDK 另成一包、按需載入
    base: repo ? `/${repo}/` : '/',
    // 建置時就決定要不要連 Firebase Emulator（本機端對端測試專用）。
    // 沒開時這個常數是 false，整段 emulator／測試登入的程式碼會在建置時被移除，不會出現在發佈檔裡。
    define: { __USE_EMULATOR__: JSON.stringify(env.VITE_FIREBASE_EMULATOR === 'true') },
    test: { environment: 'node', include: ['tests/**/*.test.ts'] },
  };
});
