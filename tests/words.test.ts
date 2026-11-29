import { describe, expect, it, vi } from 'vitest';
import { buildBackup, parseBackup, type Backup } from '../src/core/backup';
import { buildBank } from '../src/core/questions';
import { DEFAULT_SETTINGS, type CustomWord, type Settings } from '../src/core/types';
import { LocalRepository } from '../src/data/localRepository';
import { Quiz } from '../src/state/quiz';
import { WordsStore } from '../src/state/words';
import { MemoryRepository, MemoryStorage } from './fakes';
import { bank, index, words } from './helpers';

const tick = async () => { for (let i = 0; i < 10; i++) await new Promise((r) => setTimeout(r, 0)); };

async function setup(settings: Partial<Settings> = { mode: 'word', script: 'both', groups: ['basic', 'dakuten', 'yoon'] }, opts: { local?: boolean } = {}) {
  const mem = new MemoryRepository({ settings: { ...DEFAULT_SETTINGS, ...settings }, stats: {}, best: 0 });
  const rng = { v: 0.5 };
  const quiz = new Quiz({ repo: mem, bank, data: structuredClone(mem.data), rng: () => rng.v });
  let n = 0;
  const store = new WordsStore({ index, builtin: words, quiz, newId: () => 'id' + ++n, importWaitMs: 50 });
  const repo = opts.local ? new LocalRepository(new MemoryStorage()) : mem;
  await store.attach(repo);
  return { mem, quiz, store, repo, rng };
}
/** 讓亂數指向池子最後一題（自訂單詞排在最後），並出到自訂題 */
function goCustom(t: { quiz: Quiz; rng: { v: number } }) {
  t.rng.v = 0.99999;
  for (let i = 0; i < 4 && !t.quiz.view().cur?.custom; i++) t.quiz.next();
}
const input = (kana: string, kanji = '', zh = '意思') => ({ kana, kanji, zh });

describe('WordsStore：新增、編輯、刪除', () => {
  it('新增 → 立刻進題庫（題數 +1）、寫入資料層、標示自訂', async () => {
    const { quiz, store, mem, rng } = await setup();
    const before = quiz.view().poolCount;
    expect(store.add(input('さる', '猿', '猴')).ok).toBe(true);
    expect(quiz.view().poolCount).toBe(before + 1);
    expect(store.getState().words.map((w) => w.kana)).toEqual(['さる']);
    expect(mem.calls).toContain('saveWord:さる:true');
    // 出到這一題時，標籤有「自訂」
    goCustom({ quiz, rng });
    expect(quiz.view().tag).toBe('單詞・平假名・自訂');
  });
  it('驗證失敗不會寫入，錯誤原樣回傳', async () => {
    const { store, mem } = await setup();
    const r = store.add(input('がっこう'));
    expect(r.ok).toBe(false);
    expect(!r.ok && r.errors[0]).toContain('促音');
    expect(store.add(input('いぬ')).ok).toBe(false); // 內建已有
    expect(store.getState().words).toHaveLength(0);
    expect(mem.calls.filter((c) => c.startsWith('saveWord'))).toHaveLength(0);
  });
  it('不能重複新增同一個假名', async () => {
    const { store } = await setup();
    store.add(input('さる'));
    const r = store.add(input('さる', '', '另一個'));
    expect(!r.ok && r.errors[0]).toContain('已經新增過');
  });
  it('編輯：更新清單與題庫；編輯的是目前題目時換題', async () => {
    const t = await setup();
    const { quiz, store, mem } = t;
    store.add(input('さる', '猿', '猴'));
    goCustom(t);
    expect(quiz.view().cur?.text).toBe('さる');
    const seq = quiz.view().seq;
    const id = store.getState().words[0]!.id;
    expect(store.update(id, input('さる', '猿', '猴子')).ok).toBe(true);
    expect(store.getState().words[0]!.zh).toBe('猴子');
    expect(quiz.view().seq).toBe(seq + 1); // 目前這題被改了 → 換題
    expect(mem.calls).toContain('saveWord:さる:false');
  });
  it('編輯成其他假名後，答案跟著改（由假名重新產生）', async () => {
    const t = await setup();
    const { store, quiz } = t;
    store.add(input('さる'));
    const id = store.getState().words[0]!.id;
    store.update(id, input('かめ', '亀', '烏龜'));
    goCustom(t);
    expect(quiz.view().cur!.ans).toContain('kame');
  });
  it('編輯不存在的 id → 失敗', async () => {
    const { store } = await setup();
    expect(store.update('nope', input('さる')).ok).toBe(false);
  });
  it('刪除：從題庫移除；刪的是目前題目時換題；資料層收到刪除', async () => {
    const t = await setup();
    const { quiz, store, mem } = t;
    store.add(input('さる'));
    goCustom(t);
    expect(quiz.view().cur?.custom).toBe(true);
    const seq = quiz.view().seq;
    const id = store.getState().words[0]!.id;
    store.remove(id);
    expect(store.getState().words).toHaveLength(0);
    expect(quiz.view().cur?.custom).toBeFalsy();
    expect(quiz.view().seq).toBe(seq + 1);
    expect(mem.calls).toContain('deleteWord:' + id);
  });
  it('自訂單詞依內容自動分類：不在目前範圍的不會進題目池，在範圍內的會', async () => {
    const { quiz, store } = await setup({ mode: 'word', script: 'kata', groups: ['yoon'] });
    expect(quiz.view().poolCount).toBe(5);
    store.add(input('キク', '', '菊')); // 清音 → 不在「拗音」範圍
    expect(quiz.view().poolCount).toBe(5);
    store.add(input('キャク', '', '客')); // 含拗音 → 在範圍內
    expect(quiz.view().poolCount).toBe(6);
  });
});

describe('WordsStore：樂觀更新與失敗還原', () => {
  it('新增被拒絕 → 還原並顯示錯誤', async () => {
    const { store, mem, quiz } = await setup();
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    mem.failWords = true;
    const before = quiz.view().poolCount;
    expect(store.add(input('さる')).ok).toBe(true); // 先樂觀成功
    expect(quiz.view().poolCount).toBe(before + 1);
    await tick();
    expect(store.getState().words).toHaveLength(0);
    expect(quiz.view().poolCount).toBe(before);
    expect(store.getState().error).toContain('已還原新增');
    err.mockRestore();
  });
  it('刪除被拒絕 → 單詞回到原位置', async () => {
    const { store, mem } = await setup();
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    store.add(input('さる')); store.add(input('かめ')); store.add(input('とら'));
    await tick();
    mem.failWords = true;
    const order = store.getState().words.map((w) => w.kana);
    store.remove(store.getState().words[1]!.id);
    await tick();
    expect(store.getState().words.map((w) => w.kana)).toEqual(order);
    err.mockRestore();
  });
  it('編輯被拒絕 → 還原成舊內容', async () => {
    const { store, mem } = await setup();
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    store.add(input('さる', '猿', '猴'));
    await tick();
    mem.failWords = true;
    store.update(store.getState().words[0]!.id, input('さる', '猿', '改過'));
    await tick();
    expect(store.getState().words[0]!.zh).toBe('猴');
    err.mockRestore();
  });
});

describe('WordsStore：登入前後', () => {
  it('未登入（本機資料層）：不能新增，清單為空', async () => {
    const { store } = await setup(undefined, { local: true });
    expect(store.getState().supported).toBe(false);
    const r = store.add(input('さる'));
    expect(!r.ok && r.errors[0]).toContain('登入後');
  });
  it('登入後載入雲端清單並進題庫；登出後清空', async () => {
    const { store, mem, quiz } = await setup();
    mem.words = [{ id: 'x', kana: 'さる', kanji: '猿', zh: '猴', script: 'hira' }];
    await store.attach(mem);
    expect(store.getState().words).toHaveLength(1);
    const withWord = quiz.view().poolCount;
    await store.attach(new LocalRepository(new MemoryStorage()));
    expect(store.getState().words).toEqual([]);
    expect(quiz.view().poolCount).toBe(withWord - 1);
  });
  it('載入失敗 → 顯示訊息，不當掉', async () => {
    const { store, mem } = await setup();
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    mem.listWords = async () => { throw new Error('x'); };
    await store.attach(mem);
    expect(store.getState().error).toContain('無法載入');
    err.mockRestore();
  });
  it('重新載入：套用其他裝置新增的單詞', async () => {
    const { store, mem } = await setup();
    mem.words = [{ id: 'y', kana: 'かめ', kanji: '亀', zh: '烏龜', script: 'hira' }];
    await store.refresh();
    expect(store.getState().words.map((w) => w.kana)).toEqual(['かめ']);
  });
  it('在載入期間又換了資料層：舊結果不套用', async () => {
    const { store, mem } = await setup();
    mem.words = [{ id: 'z', kana: 'さる', kanji: null, zh: '猴', script: 'hira' }];
    const p = store.attach(mem);
    await store.attach(null);
    await p;
    expect(store.getState().words).toEqual([]);
  });
});

describe('匯出匯入', () => {
  async function withData() {
    const t = await setup();
    t.store.add(input('さる', '猿', '猴'));
    t.store.add(input('ケーキ'.replace('ー', 'キ'), '', '蛋糕')); // ケキキ 只是個合法的片假名測試詞
    await tick();
    // 作答產生統計：內建一題、自訂一題
    t.quiz.skip();
    return t;
  }
  it('匯出 → 解析 → 內容一致（含自訂單詞的統計，不含 id）', async () => {
    const t = await withData();
    const b = t.store.exportBackup(new Date('2026-01-01T00:00:00Z'));
    expect(b.words.map((w) => w.kana).sort()).toEqual(['さる', 'ケキキ']);
    const r = parseBackup(JSON.stringify(b));
    expect(r.ok).toBe(true);
    expect(JSON.stringify(b)).not.toContain('"id"');
    expect(b.backupId).toBeTruthy();
  });
  it('匯入到另一個帳號：單詞依內容新增、統計累加到新 id', async () => {
    const src = await setup();
    src.store.add(input('さる', '猿', '猴'));
    // 手動做出帶統計的備份
    const custom = src.store.getState().words;
    const backup = buildBackup({ stats: { hiraあ: { right: 3, wrong: 1 }, ['c:' + custom[0]!.id]: { right: 2, wrong: 5 } }, best: 8, custom, backupId: 'B1' });

    const dst = await setup();
    const plan = dst.store.planImport(backup);
    expect(plan.add).toHaveLength(1);
    const s = await dst.store.applyImport(backup, plan);
    expect(s).toMatchObject({ addedWords: 1, existingWords: 0, alreadyImported: false, pending: false });
    const newId = dst.store.getState().words[0]!.id;
    expect(dst.mem.data.stats).toEqual({ hiraあ: { right: 3, wrong: 1 }, ['c:' + newId]: { right: 2, wrong: 5 } });
    expect(dst.quiz.snapshot().stats['c:' + newId]).toEqual({ right: 2, wrong: 5 }); // 畫面也同步
    expect(dst.quiz.view().best).toBe(8);
  });
  it('同一份備份匯入兩次：單詞不重複、統計不重複累加', async () => {
    const src = await setup();
    src.store.add(input('さる'));
    const backup = buildBackup({ stats: { hiraあ: { right: 3, wrong: 1 } }, best: 2, custom: src.store.getState().words, backupId: 'B2' });
    const dst = await setup();
    await dst.store.applyImport(backup);
    const second = await dst.store.applyImport(backup);
    expect(second).toMatchObject({ addedWords: 0, existingWords: 1, alreadyImported: true, statKeys: 0 });
    expect(dst.store.getState().words).toHaveLength(1);
    expect(dst.mem.data.stats.hiraあ).toEqual({ right: 3, wrong: 1 });
    expect(dst.quiz.snapshot().stats.hiraあ).toEqual({ right: 3, wrong: 1 });
  });
  it('不同的備份（不同 backupId）各自累加', async () => {
    const dst = await setup();
    const mk = (id: string): Backup => ({ app: 'nihongo-trainer', version: 1, exportedAt: '', backupId: id, best: 0, stats: { hiraあ: { right: 1, wrong: 0 } }, words: [] });
    await dst.store.applyImport(mk('A'));
    await dst.store.applyImport(mk('B'));
    expect(dst.mem.data.stats.hiraあ).toEqual({ right: 2, wrong: 0 });
  });
  it('未登入：只匯入統計（本機），單詞被忽略；同一份也不會重複累加', async () => {
    const local = new LocalRepository(new MemoryStorage());
    const t = await setup(undefined, { local: true });
    await t.store.attach(local);
    const backup: Backup = { app: 'nihongo-trainer', version: 1, exportedAt: '', backupId: 'L1', best: 4, stats: { hiraあ: { right: 2, wrong: 1 } }, words: [{ kana: 'さる', kanji: null, zh: '猴', script: 'hira' }] };
    const plan = t.store.planImport(backup);
    expect(plan.wordsIgnoredBecauseLoggedOut).toBe(1);
    const s = await t.store.applyImport(backup, plan);
    expect(s.addedWords).toBe(0);
    expect((await local.load()).stats.hiraあ).toEqual({ right: 2, wrong: 1 });
    expect((await local.load()).best).toBe(4);
    const again = await t.store.applyImport(backup);
    expect(again.alreadyImported).toBe(true);
    expect((await local.load()).stats.hiraあ).toEqual({ right: 2, wrong: 1 });
  });
  it('資料層遲遲沒回應（離線）：先套用畫面並標示 pending，不卡住', async () => {
    const t = await setup();
    t.mem.importStats = () => new Promise(() => {});
    const backup: Backup = { app: 'nihongo-trainer', version: 1, exportedAt: '', backupId: 'P', best: 0, stats: { hiraあ: { right: 1, wrong: 0 } }, words: [] };
    const s = await t.store.applyImport(backup);
    expect(s.pending).toBe(true);
    expect(t.quiz.snapshot().stats.hiraあ).toEqual({ right: 1, wrong: 0 });
  });
  it('匯入失敗（資料層丟錯）會往外丟，讓畫面顯示失敗', async () => {
    const t = await setup();
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    t.mem.importStats = async () => { throw new Error('boom'); };
    const backup: Backup = { app: 'nihongo-trainer', version: 1, exportedAt: '', backupId: 'F', best: 0, stats: { hiraあ: { right: 1, wrong: 0 } }, words: [] };
    await expect(t.store.applyImport(backup)).rejects.toThrow('boom');
    err.mockRestore();
  });
  it('匯入 ≠ 覆蓋：既有統計保留', async () => {
    const t = await setup();
    await t.mem.recordAnswer('hiraあ', true);
    t.quiz.addStats({ hiraあ: { right: 1, wrong: 0 } }, 0);
    const backup: Backup = { app: 'nihongo-trainer', version: 1, exportedAt: '', backupId: 'K', best: 0, stats: { hiraあ: { right: 5, wrong: 0 } }, words: [] };
    await t.store.applyImport(backup);
    expect(t.mem.data.stats.hiraあ).toEqual({ right: 6, wrong: 0 });
  });
});

describe('Quiz.setBank', () => {
  it('原本沒有題目（池子空）→ 有題目後自動出題', async () => {
    const { quiz, store } = await setup({ mode: 'word', script: 'kata', groups: ['yoon'] });
    expect(quiz.view().cur).not.toBeNull(); // 內建就有 5 個
    void store;
    const q = new Quiz({ repo: new MemoryRepository({ settings: { ...DEFAULT_SETTINGS, groups: [] }, stats: {}, best: 0 }), bank: buildBank(index, []), data: { settings: { ...DEFAULT_SETTINGS, groups: [] }, stats: {}, best: 0 } });
    expect(q.view().cur).toBeNull();
    q.updateSettingsQuiet({ groups: ['basic'] });
    q.setBank(bank);
    expect(q.view().cur).not.toBeNull();
  });
});

const _unused: CustomWord | null = null; void _unused;
