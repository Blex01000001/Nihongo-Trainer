import { describe, expect, it } from 'vitest';
import { planMerge } from '../src/core/merge';
import { FirebaseRepository } from '../src/data/firebaseRepository';
import { FakeFirestore } from './fakeFirestore';

function repo(fs: FakeFirestore, uid = 'u1', device = 'devA') {
  return new FirebaseRepository({} as never, uid, device, fs.api());
}

describe('FirebaseRepository', () => {
  it('資料路徑以 uid 區隔', async () => {
    const fs = new FakeFirestore();
    const r = repo(fs);
    await r.recordAnswer('hiraあ', true);
    await r.saveSettings({ mode: 'word' });
    await r.reportBest(3);
    expect([...fs.docs.keys()].sort()).toEqual(['users/u1/settings/best', 'users/u1/settings/main', 'users/u1/stats/hiraあ']);
  });
  it('統計用 increment 累加：兩台裝置同時作答不會互相覆蓋', async () => {
    const fs = new FakeFirestore();
    const a = repo(fs, 'u1', 'devA'), b = repo(fs, 'u1', 'devB');
    await a.recordAnswer('hiraあ', true);
    await b.recordAnswer('hiraあ', true);
    await a.recordAnswer('hiraあ', false);
    await b.recordAnswer('hiraあ', true);
    expect((await a.load()).stats).toEqual({ hiraあ: { right: 3, wrong: 1 } });
  });
  it('最高連續：各裝置寫自己的欄位，讀取取最大值；只增不減', async () => {
    const fs = new FakeFirestore();
    const a = repo(fs, 'u1', 'devA'), b = repo(fs, 'u1', 'devB');
    await a.reportBest(5);
    await b.reportBest(9);
    await a.reportBest(7);
    await a.reportBest(2); // 小於自己的紀錄，不寫
    expect(fs.docs.get('users/u1/settings/best')).toEqual({ byDevice: { devA: 7, devB: 9 } });
    expect((await a.load()).best).toBe(9);
  });
  it('設定只寫變動欄位，load 時補預設值並標示雲端是否有設定', async () => {
    const fs = new FakeFirestore();
    const r = repo(fs);
    expect((await r.load()).hasSettings).toBe(false);
    await r.saveSettings({ pause: 1000 });
    await r.saveSettings({ mode: 'word' });
    const d = await r.load();
    expect(d.hasSettings).toBe(true);
    expect(d.settings.pause).toBe(1000);
    expect(d.settings.mode).toBe('word');
    expect(d.settings.showZh).toBe(true);
  });
  it('不同使用者的資料互不相干', async () => {
    const fs = new FakeFirestore();
    await repo(fs, 'u1').recordAnswer('x', true);
    expect((await repo(fs, 'u2').load()).stats).toEqual({});
  });
  it('清除紀錄：刪除全部統計與最高連續，不動設定', async () => {
    const fs = new FakeFirestore();
    const r = repo(fs);
    await r.saveSettings({ mode: 'word' });
    await r.recordAnswer('a', true); await r.recordAnswer('b', false); await r.reportBest(4);
    await r.clearStats();
    const d = await r.load();
    expect(d.stats).toEqual({});
    expect(d.best).toBe(0);
    expect(d.settings.mode).toBe('word');
    await r.reportBest(2); // 清除後可以重新累積
    expect((await r.load()).best).toBe(2);
  });
  it('壞資料（負數、非數字）不會讓 load 出錯', async () => {
    const fs = new FakeFirestore();
    fs.docs.set('users/u1/stats/x', { right: -5, wrong: 'a' });
    fs.docs.set('users/u1/stats/y', { right: 2 });
    expect((await repo(fs).load()).stats).toEqual({ y: { right: 2, wrong: 0 } });
  });
});

describe('本機暫存合併上傳（applyMerge）', () => {
  const snap = { stats: { a: { right: 3, wrong: 1 }, b: { right: 0, wrong: 2 } }, best: 6, settings: { pause: 300 } as const };

  it('累加到雲端既有統計，不是覆蓋', async () => {
    const fs = new FakeFirestore();
    const r = repo(fs);
    await r.recordAnswer('a', true); await r.recordAnswer('a', true);
    expect(await r.applyMerge(planMerge('m1', snap, true))).toBe('applied');
    expect((await r.load()).stats).toEqual({ a: { right: 5, wrong: 1 }, b: { right: 0, wrong: 2 } });
    expect((await r.load()).best).toBe(6);
  });
  it('同一個 mergeId 重送不會重複累加', async () => {
    const fs = new FakeFirestore();
    const r = repo(fs);
    const plan = planMerge('m1', snap, true);
    expect(await r.applyMerge(plan)).toBe('applied');
    expect(await r.applyMerge(plan)).toBe('already-applied');
    expect((await r.load()).stats.a).toEqual({ right: 3, wrong: 1 });
    expect(await r.isMerged('m1')).toBe(true);
    expect(await r.isMerged('other')).toBe(false);
  });
  it('雲端已有設定時不覆蓋設定（uploadSettings=false）；沒有時才上傳', async () => {
    const fs = new FakeFirestore();
    const r = repo(fs);
    await r.applyMerge(planMerge('m1', snap, false));
    expect(fs.docs.has('users/u1/settings/main')).toBe(false);
    await r.applyMerge(planMerge('m2', snap, true));
    expect(fs.docs.get('users/u1/settings/main')?.pause).toBe(300);
  });
  it('最高連續只在比雲端大時才寫入自己的欄位', async () => {
    const fs = new FakeFirestore();
    const r = repo(fs);
    await r.reportBest(10);
    await r.applyMerge(planMerge('m1', snap, true)); // 本機 6 < 10
    expect(fs.docs.get('users/u1/settings/best')).toEqual({ byDevice: { devA: 10 } });
  });
  it('真正的錯誤（非標記已存在）會丟出，之後可以用同一個 id 重試', async () => {
    const fs = new FakeFirestore();
    const r = repo(fs);
    const plan = planMerge('m1', snap, true);
    fs.failNextCommit = Object.assign(new Error('network'), { code: 'unavailable' });
    await expect(r.applyMerge(plan)).rejects.toThrow('network');
    expect((await r.load()).stats).toEqual({});
    expect(await r.applyMerge(plan)).toBe('applied');
    expect((await r.load()).stats.a).toEqual({ right: 3, wrong: 1 });
  });
  it('permission-denied 但標記不存在 = 真的沒權限，要丟出錯誤', async () => {
    const fs = new FakeFirestore();
    fs.failNextCommit = Object.assign(new Error('denied'), { code: 'permission-denied' });
    await expect(repo(fs).applyMerge(planMerge('m1', snap, true))).rejects.toThrow('denied');
  });
  it('超過一個 batch 的量會分段，每段各有標記，部分成功後重試只補未完成的段', async () => {
    const fs = new FakeFirestore();
    const big = { stats: Object.fromEntries(Array.from({ length: 900 }, (_, i) => [`k${i}`, { right: 1, wrong: 0 }])), best: 0, settings: {} };
    const plan = planMerge('big', big, false);
    expect(plan.chunks).toHaveLength(3);
    const r = repo(fs);
    // 第一段成功、第二段失敗
    const api = fs.api();
    let n = 0;
    const orig = api.writeBatch;
    (api as { writeBatch: unknown }).writeBatch = (...a: Parameters<typeof orig>) => {
      const b = orig(...a);
      const c = b.commit.bind(b);
      b.commit = async () => { if (++n === 2) throw Object.assign(new Error('net'), { code: 'unavailable' }); return c(); };
      return b;
    };
    const flaky = new FirebaseRepository({} as never, 'u1', 'devA', api);
    await expect(flaky.applyMerge(plan)).rejects.toThrow('net');
    expect(Object.keys((await r.load()).stats)).toHaveLength(400);
    expect(await r.applyMerge(plan)).toBe('applied'); // 第一段已存在標記→略過，其餘補上
    const stats = (await r.load()).stats;
    expect(Object.keys(stats)).toHaveLength(900);
    expect(Object.values(stats).every((s) => s.right === 1)).toBe(true); // 沒有任何一題被加兩次
  });
});

describe('自訂單詞與匯入統計', () => {
  const w = (id: string, kana: string, kanji: string | null = null) => ({ id, kana, kanji, zh: '意', script: 'hira' as const });

  it('新增、列出、編輯（建立時間只在新增時寫）', async () => {
    const fs = new FakeFirestore();
    const r = repo(fs);
    expect(r.supportsWords).toBe(true);
    await r.saveWord(w('a', 'さる', '猿'), true);
    await r.saveWord(w('b', 'かめ'), true);
    expect(fs.docs.get('users/u1/words/a')).toMatchObject({ kana: 'さる', kanji: '猿', zh: '意', script: 'hira', createdAt: 'ts' });
    await r.saveWord({ ...w('a', 'さる', '猿'), zh: '猴' }, false);
    const row = fs.docs.get('users/u1/words/a')!;
    expect(row.zh).toBe('猴');
    expect(row.createdAt).toBe('ts');
    const list = await r.listWords();
    expect(list.map((x) => x.id).sort()).toEqual(['a', 'b']);
    expect(list.find((x) => x.id === 'b')!.kanji).toBeNull();
  });
  it('漢字改回空白：存成 null（merge 也要覆蓋舊值）', async () => {
    const fs = new FakeFirestore();
    const r = repo(fs);
    await r.saveWord(w('a', 'さる', '猿'), true);
    await r.saveWord(w('a', 'さる', null), false);
    expect(fs.docs.get('users/u1/words/a')!.kanji).toBeNull();
  });
  it('刪除單詞：連它的兩種統計一起刪，不影響別的', async () => {
    const fs = new FakeFirestore();
    const r = repo(fs);
    await r.saveWord(w('a', 'さる'), true);
    await r.saveWord(w('b', 'かめ'), true);
    for (const k of ['c:a', 'ck:a', 'c:b', 'hiraあ']) await r.recordAnswer(k, true);
    await r.deleteWord('a');
    expect([...fs.docs.keys()].filter((k) => k.includes('/words/') || k.includes('/stats/')).sort()).toEqual([
      'users/u1/stats/c:b', 'users/u1/stats/hiraあ', 'users/u1/words/b',
    ]);
  });
  it('列表忽略格式不對的文件，不會讓載入失敗', async () => {
    const fs = new FakeFirestore();
    fs.docs.set('users/u1/words/bad1', { kana: 5, zh: 'x', script: 'hira' });
    fs.docs.set('users/u1/words/bad2', { kana: 'ね', zh: 'x', script: 'zz' });
    fs.docs.set('users/u1/words/ok', { kana: 'ね', zh: 'x', script: 'hira' });
    expect((await repo(fs).listWords()).map((x) => x.id)).toEqual(['ok']);
  });
  it('不同使用者的單詞互不相干', async () => {
    const fs = new FakeFirestore();
    await repo(fs, 'u1').saveWord(w('a', 'さる'), true);
    expect(await repo(fs, 'u2').listWords()).toEqual([]);
  });
  it('importStats：累加；同一個 backupId 再匯入 → already-applied，不重複', async () => {
    const fs = new FakeFirestore();
    const r = repo(fs);
    await r.recordAnswer('hiraあ', true);
    expect(await r.importStats('B1', { hiraあ: { right: 4, wrong: 2 } }, 6)).toBe('applied');
    expect(await r.importStats('B1', { hiraあ: { right: 4, wrong: 2 } }, 6)).toBe('already-applied');
    expect((await r.load()).stats.hiraあ).toEqual({ right: 5, wrong: 2 });
    expect((await r.load()).best).toBe(6);
    expect(await r.importStats('B2', { hiraあ: { right: 1, wrong: 0 } }, 0)).toBe('applied');
    expect((await r.load()).stats.hiraあ).toEqual({ right: 6, wrong: 2 });
  });
  it('importStats 的標記與「登入合併」的標記分開，不會互相誤判', async () => {
    const fs = new FakeFirestore();
    const r = repo(fs);
    await r.applyMerge(planMerge('same', { stats: { a: { right: 1, wrong: 0 } }, best: 0, settings: {} }, false));
    expect(await r.importStats('same', { a: { right: 1, wrong: 0 } }, 0)).toBe('applied');
    expect((await r.load()).stats.a).toEqual({ right: 2, wrong: 0 });
  });
});
