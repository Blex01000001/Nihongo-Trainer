import { describe, expect, it } from 'vitest';
import { sanitizeSettings } from '../src/core/settings';
import { DEFAULT_SETTINGS } from '../src/core/types';
import { LOCAL_KEY, LocalRepository } from '../src/data/localRepository';
import { MemoryStorage } from './fakes';

describe('LocalRepository', () => {
  it('空的時候回傳預設設定', async () => {
    const d = await new LocalRepository(new MemoryStorage()).load();
    expect(d).toEqual({ settings: DEFAULT_SETTINGS, stats: {}, best: 0 });
  });
  it('寫入後重新建立仍讀得到（累加）', async () => {
    const st = new MemoryStorage();
    const a = new LocalRepository(st);
    await a.recordAnswer('hiraあ', true);
    await a.recordAnswer('hiraあ', false);
    await a.recordAnswer('hiraあ', true);
    await a.saveSettings({ mode: 'word' });
    await a.saveSettings({ pause: 1000 });
    await a.reportBest(5);
    await a.reportBest(3); // 只增不減
    const d = await new LocalRepository(st).load();
    expect(d.stats).toEqual({ hiraあ: { right: 2, wrong: 1 } });
    expect(d.settings.mode).toBe('word');
    expect(d.settings.pause).toBe(1000);
    expect(d.best).toBe(5);
  });
  it('清除紀錄只清統計與最高連續，不動設定', async () => {
    const r = new LocalRepository(new MemoryStorage());
    await r.saveSettings({ mode: 'word' });
    await r.recordAnswer('x', false);
    await r.reportBest(4);
    await r.clearStats();
    const d = await r.load();
    expect(d.stats).toEqual({});
    expect(d.best).toBe(0);
    expect(d.settings.mode).toBe('word');
  });
  it('資料損壞時不丟例外，回到預設', async () => {
    const st = new MemoryStorage();
    st.setItem(LOCAL_KEY, '{壞掉');
    expect((await new LocalRepository(st).load()).stats).toEqual({});
    st.setItem(LOCAL_KEY, JSON.stringify({ stats: { a: { right: 'x' }, b: { right: 1, wrong: -3 } }, best: 'z' }));
    const d = await new LocalRepository(st).load();
    expect(d.stats).toEqual({ b: { right: 1, wrong: 0 } });
    expect(d.best).toBe(0);
  });
  it('儲存空間不可用時仍可運作', async () => {
    const broken = { getItem: () => { throw new Error('x'); }, setItem: () => { throw new Error('x'); }, removeItem: () => {} };
    const r = new LocalRepository(broken);
    await r.recordAnswer('a', true);
    expect((await r.load()).stats).toEqual({});
    expect(await new LocalRepository(null).load()).toBeTruthy();
  });
});

describe('LocalRepository：單詞與匯入', () => {
  it('不支援自訂單詞：列表為空，寫入丟出明確錯誤', async () => {
    const r = new LocalRepository(new MemoryStorage());
    expect(r.supportsWords).toBe(false);
    expect(await r.listWords()).toEqual([]);
    await expect(r.saveWord()).rejects.toThrow('登入後');
    await expect(r.deleteWord()).rejects.toThrow('登入後');
  });
  it('importStats 累加、取最大最高連續；同一個 backupId 只生效一次（重新載入後仍記得）', async () => {
    const st = new MemoryStorage();
    const r = new LocalRepository(st);
    await r.recordAnswer('a', true);
    expect(await r.importStats('B1', { a: { right: 2, wrong: 1 }, b: { right: 0, wrong: 3 } }, 5)).toBe('applied');
    const r2 = new LocalRepository(st);
    expect(await r2.importStats('B1', { a: { right: 2, wrong: 1 } }, 9)).toBe('already-applied');
    const d = await r2.load();
    expect(d.stats).toEqual({ a: { right: 3, wrong: 1 }, b: { right: 0, wrong: 3 } });
    expect(d.best).toBe(5);
  });
  it('已匯入代號清單有上限，不會無限成長', async () => {
    const r = new LocalRepository(new MemoryStorage());
    for (let i = 0; i < 60; i++) await r.importStats('B' + i, {}, 0);
    expect(await r.importStats('B59', {}, 0)).toBe('already-applied');
    expect(await r.importStats('B0', {}, 0)).toBe('applied'); // 最舊的已被擠掉
  });
});

describe('sanitizeSettings', () => {
  it('不合法的值換成預設', () => {
    const s = sanitizeSettings({ mode: 'x', script: 5, groups: ['yoon', 'bad'], pause: 777, wshow: null, showZh: 'no' });
    expect(s).toEqual({ ...DEFAULT_SETTINGS, groups: ['yoon'] });
  });
  it('合法的值保留；null、非物件也安全', () => {
    expect(sanitizeSettings({ mode: 'word', pause: -1, showZh: false, groups: [] })).toEqual({
      ...DEFAULT_SETTINGS, mode: 'word', pause: -1, showZh: false, groups: [],
    });
    expect(sanitizeSettings(null)).toEqual(DEFAULT_SETTINGS);
  });
});
