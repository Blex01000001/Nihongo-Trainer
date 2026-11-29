import { describe, expect, it } from 'vitest';
import { buildBank, buildWordQuestion, selectPool } from '../src/core/questions';
import { DEFAULT_SETTINGS, type Settings } from '../src/core/types';
import { bank, index } from './helpers';

const S = (o: Partial<Settings>): Settings => ({ ...DEFAULT_SETTINGS, ...o });

describe('題目池篩選', () => {
  it('單個假名：清音 × 混合 = 92；平假名 46；片假名 46', () => {
    expect(selectPool(bank, S({ script: 'both' }))).toHaveLength(92);
    expect(selectPool(bank, S({ script: 'hira' }))).toHaveLength(46);
    expect(selectPool(bank, S({ script: 'kata' }))).toHaveLength(46);
  });
  it('單個假名：全部範圍 = 104 × 2', () => {
    expect(selectPool(bank, S({ groups: ['basic', 'dakuten', 'yoon'] }))).toHaveLength(208);
  });
  it('沒選任何範圍 → 空', () => {
    expect(selectPool(bank, S({ groups: [] }))).toHaveLength(0);
  });
  it('單詞模式：全範圍混合 = 163；平 103；片 60', () => {
    const all = ['basic', 'dakuten', 'yoon'] as const;
    const m = { mode: 'word' as const, groups: [...all] };
    expect(selectPool(bank, S(m))).toHaveLength(163);
    expect(selectPool(bank, S({ ...m, script: 'hira' }))).toHaveLength(103);
    expect(selectPool(bank, S({ ...m, script: 'kata' }))).toHaveLength(60);
  });
  it('顯示漢字：只出有漢字的詞，且不受「文字」影響', () => {
    const m = { mode: 'word' as const, wshow: 'kanji' as const, groups: ['basic', 'dakuten', 'yoon'] as Settings['groups'] };
    const a = selectPool(bank, S({ ...m, script: 'hira' }));
    const b = selectPool(bank, S({ ...m, script: 'kata' }));
    expect(a).toHaveLength(92);
    expect(b).toHaveLength(92);
    expect(a.every((q) => q.kind === 'kanji' && q.kanji && q.show === q.kanji)).toBe(true);
  });
  it('單詞的範圍以最高等級為準：只勾清音不會出含濁音的詞', () => {
    const pool = selectPool(bank, S({ mode: 'word', groups: ['basic'] }));
    expect(pool.every((q) => q.group === 'basic')).toBe(true);
    expect(pool.find((q) => q.text === 'かぜ')).toBeUndefined();
  });
});

describe('自訂單詞題目', () => {
  const custom = { id: 'abc', kana: 'ねこ', kanji: '猫', zh: '貓咪', script: 'hira' as const };
  it('key 以 id 區分，標示為自訂', () => {
    const q = buildWordQuestion(custom, index)!;
    expect(q.key).toBe('c:abc');
    expect(q.custom).toBe(true);
    expect(q.ans).toContain('neko');
  });
  it('不支援字元回傳 null，不會進題庫', () => {
    expect(buildWordQuestion({ ...custom, id: 'x', kana: 'ねっこ' }, index)).toBeNull();
    const b = buildBank(index, [custom, { ...custom, id: 'y', kana: 'らーめん' }]);
    expect(b.word.map((q) => q.key)).toEqual(['c:abc']);
    expect(b.kanji.map((q) => q.key)).toEqual(['ck:abc']);
  });
});
