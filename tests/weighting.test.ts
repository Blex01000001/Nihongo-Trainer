import { describe, expect, it } from 'vitest';
import { pickQuestion, weight } from '../src/core/weighting';
import type { Question, StatsMap } from '../src/core/types';

const mk = (key: string): Question => ({
  key, kind: 'kana', s: 'hira', show: key, text: key, kanji: null, zh: '', ans: [key], canon: key, group: 'basic',
});
const pool = ['a', 'b', 'c'].map(mk);

/** 可重現的簡易亂數 */
function seeded(seed: number) {
  let s = seed;
  return () => ((s = (s * 1664525 + 1013904223) % 4294967296) / 4294967296);
}

describe('權重', () => {
  it('沒練過 = 2', () => expect(weight(undefined)).toBe(2));
  it('全對 = 1；全錯 = 7', () => {
    expect(weight({ right: 5, wrong: 0 })).toBe(1);
    expect(weight({ right: 0, wrong: 3 })).toBe(7);
  });
  it('錯越多權重越高', () => {
    expect(weight({ right: 5, wrong: 1 })).toBeLessThan(weight({ right: 3, wrong: 3 }));
    expect(weight({ right: 3, wrong: 3 })).toBeLessThan(weight({ right: 1, wrong: 5 }));
  });
  it('錯多於對再加權', () => {
    expect(weight({ right: 1, wrong: 2 })).toBeCloseTo(1 + 4 * (2 / 3) + 2);
  });
  it('0/0 不會出現 NaN', () => expect(weight({ right: 0, wrong: 0 })).toBe(2));
});

describe('加權抽題', () => {
  it('空池回傳 null', () => expect(pickQuestion([], {}, '')).toBeNull());
  it('只有一題時照出，不卡死', () => {
    expect(pickQuestion([mk('a')], {}, 'a')?.key).toBe('a');
  });
  it('不連續出同一題', () => {
    const rng = seeded(1);
    let last = '';
    for (let i = 0; i < 500; i++) {
      const q = pickQuestion(pool, {}, last, rng)!;
      expect(q.key).not.toBe(last);
      last = q.key;
    }
  });
  it('rng 邊界值都能取到合法題目', () => {
    expect(pickQuestion(pool, {}, '', () => 0)?.key).toBe('a');
    expect(pickQuestion(pool, {}, '', () => 0.999999)?.key).toBe('c');
  });
  it('錯題出現頻率明顯較高', () => {
    const stats: StatsMap = {
      a: { right: 10, wrong: 0 },
      b: { right: 0, wrong: 10 },
      c: { right: 10, wrong: 0 },
    };
    const rng = seeded(7);
    const n = { a: 0, b: 0, c: 0 } as Record<string, number>;
    let last = '';
    for (let i = 0; i < 3000; i++) {
      const q = pickQuestion(pool, stats, last, rng)!;
      n[q.key]!++;
      last = q.key;
    }
    expect(n.b!).toBeGreaterThan(n.a! * 1.5); // 不連續出同題，b 佔比上限約一半
    expect(n.b!).toBeGreaterThan(n.c! * 1.5);
  });
  it('沒練過的比答對的稍微優先', () => {
    const stats: StatsMap = { a: { right: 10, wrong: 0 }, b: { right: 10, wrong: 0 } };
    const rng = seeded(3);
    const n = { a: 0, b: 0, c: 0 } as Record<string, number>;
    let last = '';
    for (let i = 0; i < 3000; i++) {
      const q = pickQuestion(pool, stats, last, rng)!;
      n[q.key]!++;
      last = q.key;
    }
    expect(n.c!).toBeGreaterThan(n.a!);
  });
});
