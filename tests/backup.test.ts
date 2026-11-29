import { describe, expect, it } from 'vitest';
import { buildBackup, parseBackup, planImport, type Backup, type ImportContext } from '../src/core/backup';
import type { CustomWord, StatsMap } from '../src/core/types';
import { bank, index, words } from './helpers';

const builtinKana = new Set(words.map((w) => w.kana));
const builtinKeys = new Set([...bank.kana, ...bank.word, ...bank.kanji].map((q) => q.key));
const ctx = (custom: CustomWord[] = [], canStoreWords = true): ImportContext => ({ index, builtinKana, builtinKeys, custom, canStoreWords });
const cat: CustomWord = { id: 'c1', kana: 'ねずみ', kanji: '鼠', zh: '老鼠', script: 'hira' };

describe('buildBackup', () => {
  const stats: StatsMap = {
    hiraあ: { right: 3, wrong: 1 },
    kataア: { right: 0, wrong: 0 },
    'c:c1': { right: 2, wrong: 0 },
    'ck:c1': { right: 0, wrong: 4 },
    'c:gone': { right: 9, wrong: 9 },
  };
  const b = buildBackup({ stats, best: 7, custom: [cat], backupId: 'bk1', now: new Date('2026-11-29T00:00:00Z') });
  it('內建統計留下（略過 0 次的）；自訂單詞的統計跟著單詞走，不輸出 id', () => {
    expect(b.stats).toEqual({ hiraあ: { right: 3, wrong: 1 } });
    expect(b.words).toEqual([{ kana: 'ねずみ', kanji: '鼠', zh: '老鼠', script: 'hira', stats: { word: { right: 2, wrong: 0 }, kanji: { right: 0, wrong: 4 } } }]);
    expect(JSON.stringify(b)).not.toContain('c1');
    expect(JSON.stringify(b)).not.toContain('gone');
  });
  it('標頭資訊', () => {
    expect(b).toMatchObject({ app: 'nihongo-trainer', version: 1, backupId: 'bk1', best: 7, exportedAt: '2026-11-29T00:00:00.000Z' });
  });
  it('沒統計的單詞不帶 stats 欄位', () => {
    expect(buildBackup({ stats: {}, best: 0, custom: [cat], backupId: 'x' }).words[0]).not.toHaveProperty('stats');
  });
});

describe('parseBackup', () => {
  const good = () => buildBackup({ stats: { hiraあ: { right: 1, wrong: 1 } }, best: 2, custom: [cat], backupId: 'bk1' });
  const parse = (o: unknown) => parseBackup(JSON.stringify(o));
  it('匯出再讀入，內容一致', () => {
    const r = parseBackup(JSON.stringify(good()));
    expect(r.ok && r.backup.words).toEqual(good().words);
    expect(r.ok && r.backup.stats).toEqual(good().stats);
  });
  it('不是 JSON、不是物件、不是本程式的檔案', () => {
    expect(parseBackup('{壞掉')).toEqual({ ok: false, error: '不是有效的 JSON 檔案' });
    expect(parse([1, 2])).toMatchObject({ ok: false, error: '這不是「假名練習」的備份檔' });
    expect(parse({ ...good(), app: 'other' })).toMatchObject({ ok: false });
    expect(parse(null)).toMatchObject({ ok: false });
  });
  it('版本不支援', () => {
    expect(parse({ ...good(), version: 2 })).toEqual({ ok: false, error: '不支援的備份版本（2）' });
  });
  it('備份代號必須有效（防止當成 Firestore 路徑出問題）', () => {
    for (const id of ['', 'a/b', 'a b', 5, 'x'.repeat(81)]) expect(parse({ ...good(), backupId: id }).ok).toBe(false);
  });
  it('數字必須是非負整數', () => {
    expect(parse({ ...good(), best: -1 }).ok).toBe(false);
    expect(parse({ ...good(), best: 1.5 }).ok).toBe(false);
    expect(parse({ ...good(), stats: { a: { right: -1, wrong: 0 } } }).ok).toBe(false);
    expect(parse({ ...good(), stats: { a: { right: '3', wrong: 0 } } }).ok).toBe(false);
    expect(parse({ ...good(), stats: { a: { right: 1e12, wrong: 0 } } }).ok).toBe(false);
  });
  it('統計 key 不可含斜線或過長', () => {
    expect(parse({ ...good(), stats: { 'a/b': { right: 1, wrong: 0 } } }).ok).toBe(false);
    expect(parse({ ...good(), stats: { ['k'.repeat(101)]: { right: 1, wrong: 0 } } }).ok).toBe(false);
  });
  it('單詞欄位型別錯誤 → 整份拒絕', () => {
    for (const w of [{ kana: 1, kanji: null, zh: 'x', script: 'hira' }, { kana: 'ね', kanji: 5, zh: 'x', script: 'hira' }, { kana: 'ね', kanji: null, zh: 'x', script: 'xx' }, 'str']) {
      expect(parse({ ...good(), words: [w] }).ok).toBe(false);
    }
    expect(parse({ ...good(), words: [{ kana: 'ね', kanji: null, zh: 'x', script: 'hira', stats: { word: { right: -1, wrong: 0 } } }] }).ok).toBe(false);
  });
  it('缺欄位', () => {
    const { words: _w, ...noWords } = good();
    expect(parse(noWords).ok).toBe(false);
  });
  it('數量與大小上限', () => {
    expect(parse({ ...good(), words: Array.from({ length: 2001 }, () => ({ kana: 'ね', kanji: null, zh: 'x', script: 'hira' })) }).ok).toBe(false);
    expect(parseBackup(' '.repeat(2_000_001))).toEqual({ ok: false, error: '檔案太大（上限約 2 MB）' });
  });
  it('未知欄位會被忽略（向後相容）', () => {
    const r = parse({ ...good(), extra: 1, words: [{ ...good().words[0], note: 'x' }] });
    expect(r.ok).toBe(true);
    expect(r.ok && Object.keys(r.backup.words[0]!)).not.toContain('note');
  });
});

describe('planImport', () => {
  const mk = (words: Backup['words'], stats: StatsMap = {}, best = 0): Backup => ({ app: 'nihongo-trainer', version: 1, exportedAt: '', backupId: 'b', best, stats, words });
  const w = (kana: string, zh = '意', kanji: string | null = null, st?: Backup['words'][number]['stats']): Backup['words'][number] => ({ kana, kanji, zh, script: /^[ァ-ヶ]+$/.test(kana) ? 'kata' : 'hira', ...(st ? { stats: st } : {}) });

  it('新單詞 → 新增；統計只留認得的內建題目', () => {
    const p = planImport(mk([w('さる', '猴', '猿')], { hiraあ: { right: 2, wrong: 0 }, 'w:不存在': { right: 1, wrong: 0 } }, 9), ctx());
    expect(p.add.map((a) => a.word.kana)).toEqual(['さる']);
    expect(p.builtinStats).toEqual({ hiraあ: { right: 2, wrong: 0 } });
    expect(p.droppedStatKeys).toBe(1);
    expect(p.best).toBe(9);
  });
  it('內容完全相同 → 去重，統計累加到既有的 id', () => {
    const p = planImport(mk([w('ねずみ', '老鼠', '鼠', { word: { right: 5, wrong: 1 } })]), ctx([cat]));
    expect(p.add).toEqual([]);
    expect(p.existing).toEqual([{ id: 'c1', stats: { word: { right: 5, wrong: 1 } } }]);
  });
  it('同假名但內容不同 → 略過並說明原因（不覆蓋既有）', () => {
    const p = planImport(mk([w('ねずみ', '小老鼠', '鼠')]), ctx([cat]));
    expect(p.add).toEqual([]);
    expect(p.skipped).toEqual([{ label: 'ねずみ', reason: '你已經新增過「ねずみ」' }]);
  });
  it('與內建單詞假名重複、含不支援字元 → 略過', () => {
    const p = planImport(mk([w('いぬ', '狗'), w('がっこう', '學校'), w('ケーキ', '蛋糕'), w('すいか', '西瓜')]), ctx());
    expect(p.add.map((a) => a.word.kana)).toEqual(['すいか']);
    expect(p.skipped.map((s) => s.label)).toEqual(['いぬ', 'がっこう', 'ケーキ']);
    expect(p.skipped[1]!.reason).toContain('促音');
  });
  it('備份檔內自己重複：只新增一個，統計合併', () => {
    const p = planImport(mk([w('さる', '猴', null, { word: { right: 1, wrong: 0 } }), w('さる', '猴', null, { word: { right: 2, wrong: 3 } })]), ctx());
    expect(p.add).toHaveLength(1);
    expect(p.add[0]!.stats).toEqual({ word: { right: 3, wrong: 3 } });
  });
  it('備份檔內同假名不同內容：第二個略過', () => {
    const p = planImport(mk([w('さる', '猴'), w('さる', '申')]), ctx());
    expect(p.add).toHaveLength(1);
    expect(p.skipped).toHaveLength(1);
  });
  it('未登入（不能存單詞）：只匯入統計，單詞全部忽略並計數', () => {
    const p = planImport(mk([w('さる'), w('すいか')], { hiraあ: { right: 1, wrong: 0 } }), ctx([], false));
    expect(p.add).toEqual([]);
    expect(p.wordsIgnoredBecauseLoggedOut).toBe(2);
    expect(p.builtinStats).toEqual({ hiraあ: { right: 1, wrong: 0 } });
  });
  it('重複匯入同一份：第二次所有單詞都是「已存在」', () => {
    const b = mk([w('さる', '猴')]);
    const first = planImport(b, ctx());
    const saved: CustomWord[] = first.add.map((a, i) => ({ ...a.word, id: 'n' + i }));
    const second = planImport(b, ctx(saved));
    expect(second.add).toEqual([]);
    expect(second.existing).toHaveLength(1);
  });
});
