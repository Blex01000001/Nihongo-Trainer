import { describe, expect, it } from 'vitest';
import { bestOfDevices, mergeStats, questionLabel, weakList } from '../src/core/stats';
import type { Question, StatsMap } from '../src/core/types';

const mk = (key: string, kind: Question['kind'] = 'kana'): Question => ({
  key, kind, s: 'hira', show: key, text: key, kanji: null, zh: '', ans: [key], canon: key + '!', group: 'basic',
});

describe('統計合併（累加）', () => {
  it('本機與雲端相加，不覆蓋', () => {
    const cloud: StatsMap = { a: { right: 5, wrong: 1 }, b: { right: 2, wrong: 0 } };
    const local: StatsMap = { a: { right: 3, wrong: 2 }, c: { right: 0, wrong: 4 } };
    expect(mergeStats(cloud, local)).toEqual({
      a: { right: 8, wrong: 3 },
      b: { right: 2, wrong: 0 },
      c: { right: 0, wrong: 4 },
    });
  });
  it('不改動輸入', () => {
    const a: StatsMap = { a: { right: 1, wrong: 1 } };
    const b: StatsMap = { a: { right: 1, wrong: 1 } };
    mergeStats(a, b);
    expect(a).toEqual({ a: { right: 1, wrong: 1 } });
  });
  it('合併兩次 = 各自加兩次（交給 migrate 的防重複處理）', () => {
    const l: StatsMap = { a: { right: 1, wrong: 0 } };
    expect(mergeStats(l, l).a).toEqual({ right: 2, wrong: 0 });
  });
  it('空輸入', () => expect(mergeStats()).toEqual({}));
});

describe('最高連續', () => {
  it('取各裝置最大值', () => expect(bestOfDevices({ d1: 5, d2: 12, d3: 7 })).toBe(12));
  it('沒有資料 = 0', () => {
    expect(bestOfDevices(undefined)).toBe(0);
    expect(bestOfDevices({})).toBe(0);
  });
});

describe('常錯清單', () => {
  const pool = ['a', 'b', 'c', 'd', 'e'].map((k) => mk(k));
  it('門檻、排序', () => {
    const stats: StatsMap = {
      a: { right: 10, wrong: 2 }, // 2 < 3 → 不入列
      b: { right: 10, wrong: 3 }, // 3 >= 3 → 入列
      c: { right: 0, wrong: 5 },
      d: { right: 1, wrong: 5 }, // 與 c 同次數，對較少的 c 在前
      e: { right: 4, wrong: 0 }, // 沒錯過
    };
    expect(weakList(pool, stats).map((x) => x.q.key)).toEqual(['c', 'd', 'b']);
  });
  it('最多 12 個', () => {
    const big = Array.from({ length: 20 }, (_, i) => mk('k' + i));
    const stats = Object.fromEntries(big.map((q) => [q.key, { right: 0, wrong: 1 }]));
    expect(weakList(big, stats)).toHaveLength(12);
  });
  it('只看目前題目池內的題目', () => {
    expect(weakList([mk('a')], { z: { right: 0, wrong: 9 } })).toEqual([]);
  });
});

describe('題目標籤', () => {
  it('漢字題顯示「假名（拼音）」', () => {
    expect(questionLabel({ ...mk('x', 'kanji'), text: 'あき' })).toBe('あき（x!）');
    expect(questionLabel(mk('x'))).toBe('x!');
  });
});
