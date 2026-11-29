import { describe, expect, it } from 'vitest';
import { bank, index, kanaData, words } from './helpers';

describe('內建資料', () => {
  it('假名數量：清音 46、濁音・半濁音 25、拗音 33', () => {
    expect(kanaData.groups.basic).toHaveLength(46);
    expect(kanaData.groups.dakuten).toHaveLength(25);
    expect(kanaData.groups.yoon).toHaveLength(33);
  });
  it('單詞 163（平 103、片 60），92 個有漢字', () => {
    expect(words).toHaveLength(163);
    expect(words.filter((w) => w.script === 'hira')).toHaveLength(103);
    expect(words.filter((w) => w.script === 'kata')).toHaveLength(60);
    expect(bank.kanji).toHaveLength(92);
  });
  it('所有單詞都能轉成題目，沒有被丟掉', () => {
    expect(bank.word).toHaveLength(words.length);
  });
  it('不含促音「っ」與長音「ー」', () => {
    for (const w of words) expect(w.kana).not.toMatch(/[っッー]/);
  });
  it('欄位完整、假名不重複、文字類型與假名相符', () => {
    const seen = new Set<string>();
    for (const w of words) {
      expect(w.zh.length).toBeGreaterThan(0);
      expect(w.kanji === null || w.kanji.length > 0).toBe(true);
      expect(seen.has(w.kana)).toBe(false);
      seen.add(w.kana);
      const isKata = /^[ァ-ヶ]+$/.test(w.kana);
      expect(isKata).toBe(w.script === 'kata');
    }
  });
  it('JSON 裡沒有手寫分類或答案', () => {
    for (const w of words) expect(Object.keys(w).sort()).toEqual(['kana', 'kanji', 'script', 'zh']);
  });
  it('假名索引：片假名由平假名換算', () => {
    expect(index.map['あ']!.kata).toBe('ア');
    expect(index.map['きょ']!.kata).toBe('キョ');
  });
});
