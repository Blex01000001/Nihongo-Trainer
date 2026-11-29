import { defineConfig } from 'vitest/config';

// GitHub Actions 會提供 GITHUB_REPOSITORY（owner/repo），base 由 repo 名稱決定。
const repo = process.env.GITHUB_REPOSITORY?.split('/')[1];
export default defineConfig({
  build: { chunkSizeWarningLimit: 800 }, // Firebase SDK 另成一包、按需載入
  base: repo ? `/${repo}/` : '/',
  test: { environment: 'node', include: ['tests/**/*.test.ts'] },
});
