import fs from 'node:fs';
import { describe, expect, it } from 'vitest';

const read = (p: string) => fs.readFileSync(p, 'utf8');
const workflow = read('.github/workflows/deploy.yml');
const envExample = read('.env.example');
const firebaseSrc = read('src/data/firebase.ts') + read('src/data/config.ts');
const viteConfig = read('vite.config.ts');

/** .env.example 裡有設定的（沒被註解掉的）變數名稱 */
const envVars = [...envExample.matchAll(/^(VITE_FIREBASE_[A-Z_]+)=/gm)].map((m) => m[1]!);

describe('部署設定一致性', () => {
  it('.env.example 列出全部 6 個 Firebase 設定值', () => {
    expect(envVars.sort()).toEqual([
      'VITE_FIREBASE_API_KEY', 'VITE_FIREBASE_APP_ID', 'VITE_FIREBASE_AUTH_DOMAIN',
      'VITE_FIREBASE_MESSAGING_SENDER_ID', 'VITE_FIREBASE_PROJECT_ID', 'VITE_FIREBASE_STORAGE_BUCKET',
    ]);
  });
  it('每個變數：.env.example、程式碼讀取、工作流程注入（同名 Secret）三者都有', () => {
    for (const v of envVars) {
      expect(firebaseSrc, `程式碼沒有讀取 ${v}`).toContain(v);
      expect(workflow, `工作流程沒有注入 ${v}`).toContain(`${v}: \${{ secrets.${v} }}`);
    }
  });
  it('不會在部署時開啟 emulator', () => {
    expect(workflow).not.toMatch(/VITE_FIREBASE_EMULATOR\s*:/);
  });
  it('push 到 main 才發佈；PR 只測試建置', () => {
    expect(workflow).toMatch(/push:\s*\n\s*branches:\s*\[main\]/);
    expect(workflow).toMatch(/pull_request:/);
    const deploy = workflow.slice(workflow.indexOf('\n  deploy:'));
    expect(deploy).toContain("github.event_name != 'pull_request'");
    expect(deploy).toContain("github.ref == 'refs/heads/main'");
    expect(deploy).toMatch(/needs:\s*\[build, rules\]/);
  });
  it('權限最小化：頂層只有 contents: read；pages/id-token 寫入只在 deploy', () => {
    const top = workflow.slice(0, workflow.indexOf('\njobs:'));
    expect(top).toMatch(/permissions:\s*\n\s*contents: read/);
    expect(top).not.toContain('pages: write');
    const beforeDeploy = workflow.slice(0, workflow.indexOf('\n  deploy:'));
    expect(beforeDeploy).not.toContain('pages: write');
    expect(beforeDeploy).not.toContain('id-token: write');
    expect(workflow.slice(workflow.indexOf('\n  deploy:'))).toContain('pages: write');
  });
  it('發佈用官方 Pages actions，且不會同時發佈兩次', () => {
    expect(workflow).toMatch(/actions\/upload-pages-artifact@v\d/);
    expect(workflow).toMatch(/actions\/deploy-pages@v\d/);
    expect(workflow).toMatch(/group: pages\s*\n\s*cancel-in-progress: false/);
  });
  it('測試與建置都在發佈前：build 與 rules 兩個 job', () => {
    expect(workflow).toContain('npm ci');
    expect(workflow).toContain('npm test');
    expect(workflow).toContain('npm run build');
    expect(workflow).toContain('npm run test:rules');
  });
  it('Vite 的 base 取自 GITHUB_REPOSITORY（對應 repo 名稱）', () => {
    expect(viteConfig).toContain('GITHUB_REPOSITORY');
    expect(viteConfig).toMatch(/base: repo \? `\/\$\{repo\}\/` : '\/'/);
  });
  it('正式建置會移除 emulator／測試登入（由建置時常數控制）', () => {
    expect(firebaseSrc).toContain('if (__USE_EMULATOR__)');
    expect(viteConfig).toContain('__USE_EMULATOR__');
  });
  it('.env 不會被提交', () => {
    expect(read('.gitignore')).toMatch(/^\.env$/m);
  });
});

describe('瀏覽器分頁圖示', () => {
  const html = read('index.html');
  it('index.html 引用的圖示檔都存在於 public/', () => {
    const hrefs = [...html.matchAll(/<link rel="(?:icon|apple-touch-icon)"[^>]*href="\/([^"]+)"/g)].map((m) => m[1]!);
    expect(hrefs.sort()).toEqual(['apple-touch-icon.png', 'favicon.ico', 'favicon.svg']);
    for (const h of hrefs) expect(fs.existsSync(`public/${h}`), `public/${h} 不存在`).toBe(true);
  });
  it('PNG 與 ICO 檔案格式正確、apple-touch-icon 為 180×180', () => {
    const png = fs.readFileSync('public/apple-touch-icon.png');
    expect(png.subarray(1, 4).toString()).toBe('PNG');
    expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([180, 180]);
    const ico = fs.readFileSync('public/favicon.ico');
    expect([ico.readUInt16LE(0), ico.readUInt16LE(2), ico.readUInt16LE(4)]).toEqual([0, 1, 3]); // 保留、ICO、3 個尺寸
  });
  it('SVG 圖示不含外部字型依賴（字形已轉成路徑）', () => {
    const svg = read('public/favicon.svg');
    expect(svg).toContain('<path');
    expect(svg).not.toMatch(/<text|font-family/);
  });
});

describe('瀏覽器分頁標題', () => {
  it('<title> 是 Nihongo Trainer', () => {
    expect(read('index.html')).toMatch(/<title>Nihongo Trainer<\/title>/);
  });
});
