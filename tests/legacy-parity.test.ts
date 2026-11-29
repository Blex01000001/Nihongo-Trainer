import { describe, expect, it } from 'vitest';
import { bank, index } from './helpers';
import { loadLegacy } from './helpers';

const legacy = loadLegacy();

function compare(mine: typeof bank.kana, theirs: typeof legacy.KANA_Q) {
  expect(mine.length).toBe(theirs.length);
  theirs.forEach((l, i) => {
    const m = mine[i]!;
    expect({ key: m.key, kind: m.kind, s: m.s, show: m.show, text: m.text, canon: m.canon, group: m.group }).toEqual({
      key: l.key, kind: l.kind, s: l.s, show: l.show, text: l.text, canon: l.canon, group: l.group,
    });
    // 答案順序不重要，內容要一致
    expect([...m.ans].sort()).toEqual([...l.ans].sort());
    if (l.kind !== 'kana') {
      expect(m.kanji ?? null).toBe(l.kanji ?? null);
      expect(m.zh).toBe(l.zh);
    }
  });
}

describe('與 legacy 逐題一致', () => {
  it('假名項目數與拼音', () => {
    expect(index.items.length).toBe(legacy.ITEMS.length);
    legacy.ITEMS.forEach((l, i) => {
      expect(index.items[i]).toEqual(l);
    });
  });
  it('單個假名題（key、顯示、答案、分類）', () => compare(bank.kana, legacy.KANA_Q));
  it('單詞題（163 個）', () => compare(bank.word, legacy.WORD_Q));
  it('顯示漢字題（92 個）', () => compare(bank.kanji, legacy.KANJI_Q));
});
