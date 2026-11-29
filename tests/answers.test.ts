import { describe, expect, it } from 'vitest';
import { buildAnswers, isCorrect } from '../src/core/answers';
import { classifyWord } from '../src/core/classify';
import { findUnsupported, tokenize, toHira, toKata } from '../src/core/kana';
import { buildWordQuestion } from '../src/core/questions';
import { bank, index } from './helpers';

const word = (kana: string) => bank.word.find((q) => q.text === kana)!;

describe('拆字 tokenize', () => {
  it('拗音不拆開', () => {
    expect(tokenize('きょう', index)).toEqual(['きょ', 'う']);
    expect(tokenize('しゃしん', index)).toEqual(['しゃ', 'し', 'ん']);
  });
  it('一般序列', () => expect(tokenize('かな', index)).toEqual(['か', 'な']));
  it('不支援的字回傳 null', () => {
    expect(tokenize('がっこう', index)).toBeNull();
    expect(tokenize('らーめん', index)).toBeNull();
    expect(tokenize('秋', index)).toBeNull();
    expect(tokenize('ゃ', index)).toBeNull();
  });
  it('片假名換算', () => {
    expect(toKata('かめら')).toBe('カメラ');
    expect(toHira('カメラ')).toBe('かめら');
  });
  it('findUnsupported 指出不支援的字', () => {
    expect(findUnsupported('がっこう', index, 'hira')).toEqual(['っ']);
    expect(findUnsupported('ケーキ', index, 'kata')).toEqual(['ー']);
    expect(findUnsupported('かな', index, 'hira')).toEqual([]);
  });
});

describe('單個假名拼音寫法', () => {
  const a = (h: string) => index.map[h]!.ans;
  it('各種寫法', () => {
    expect(a('し')).toEqual(['shi', 'si']);
    expect(a('ち')).toEqual(['chi', 'ti']);
    expect(a('つ')).toEqual(['tsu', 'tu']);
    expect(a('ふ')).toEqual(['fu', 'hu']);
    expect(a('じ')).toEqual(['ji', 'zi']);
    expect(a('しゃ')).toEqual(['sha', 'sya']);
    expect(a('を')).toEqual(['wo', 'o']);
    expect(a('ん')).toEqual(['n', 'nn']);
  });
});

describe('單詞答案產生', () => {
  it('組合：しし → shishi / shisi / sishi / sisi', () => {
    const { ans, canon } = buildAnswers(['し', 'し'], index);
    expect(ans.sort()).toEqual(['shishi', 'shisi', 'sishi', 'sisi']);
    expect(canon).toBe('shishi');
  });
  it('ん 後接母音／y／n：要 nn 或 n\'', () => {
    // せんぱい：ん 後接 p（不在 aiueoyn 內），n 或 nn 皆可
    expect(word('せんぱい').ans).toEqual(expect.arrayContaining(['senpai', 'sennpai']));
    const a = word('こんにゃく').ans; // ん 後接 nya
    expect(a).toContain('konnnyaku');
    expect(a).toContain("kon'nyaku");
    expect(a).not.toContain('konnyaku');
  });
  it('ん 後接母音：れんあい式', () => {
    const q = buildWordQuestion({ kana: 'ほんや', kanji: null, zh: 'x', script: 'hira' }, index)!;
    expect(q.ans).toContain('honnya');
    expect(q.ans).toContain("hon'ya");
    expect(q.ans).not.toContain('honya');
    const e = buildWordQuestion({ kana: 'けんい', kanji: null, zh: 'x', script: 'hira' }, index)!;
    expect(e.ans).toContain('kenni');
    expect(e.ans).toContain("ken'i");
    expect(e.ans).not.toContain('keni');
  });
  it('ん 在其他位置：n 或 nn 皆可', () => {
    expect(word('さんぽ').ans).toEqual(expect.arrayContaining(['sanpo', 'sannpo']));
    expect(word('でんわ').ans).toEqual(expect.arrayContaining(['denwa', 'dennwa']));
    expect(word('えんぴつ').ans).toEqual(expect.arrayContaining(['enpitsu', 'ennpitu']));
  });
  it('ん 在結尾：n 或 nn', () => {
    expect(word('ほん').ans.sort()).toEqual(['hon', 'honn']);
  });
  it('拗音與片假名', () => {
    expect(word('きゅうり').ans).toContain('kyuuri');
    expect(word('カメラ').ans).toEqual(['kamera']);
    expect(word('チョコ').ans).toEqual(expect.arrayContaining(['choko', 'tyoko']));
  });
  it('答案去重、標準答案為第一種寫法', () => {
    for (const q of bank.word) {
      expect(new Set(q.ans).size).toBe(q.ans.length);
      expect(q.ans).toContain(q.canon);
    }
    expect(word('すし').canon).toBe('sushi');
  });
});

describe('單詞分類', () => {
  const cls = (k: string) => word(k).group;
  it('依所含假名判斷：yoon > dakuten > basic', () => {
    expect(cls('あき')).toBe('basic');
    expect(cls('ほん')).toBe('basic');
    expect(cls('かぜ')).toBe('dakuten');
    expect(cls('えんぴつ')).toBe('dakuten');
    expect(cls('きょう')).toBe('yoon');
    expect(cls('じゅぎょう')).toBe('yoon');
    expect(cls('ぎゅうにゅう')).toBe('yoon');
  });
  it('混合時以最高等級為準', () => {
    expect(classifyWord(['が', 'きゅ'], index)).toBe('yoon');
  });
});

describe('作答判斷 isCorrect', () => {
  const q = word('すし');
  it('接受各種寫法、忽略大小寫與前後空白', () => {
    expect(isCorrect(q, 'sushi')).toBe(true);
    expect(isCorrect(q, ' SUSI ')).toBe(true);
    expect(isCorrect(q, 'susi')).toBe(true);
  });
  it('空白、錯誤、未完成的輸入不算對', () => {
    expect(isCorrect(q, '')).toBe(false);
    expect(isCorrect(q, '  ')).toBe(false);
    expect(isCorrect(q, 'sush')).toBe(false);
  });
});
