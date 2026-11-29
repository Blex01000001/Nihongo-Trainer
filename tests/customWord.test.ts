import { describe, expect, it } from 'vitest';
import { contentKey, detectScript, validateCustomWord, type ValidationContext } from '../src/core/customWord';
import type { CustomWord } from '../src/core/types';
import { index, words } from './helpers';

const builtinKana = new Set(words.map((w) => w.kana));
const ctx = (custom: CustomWord[] = [], selfId?: string): ValidationContext => ({ index, builtinKana, custom, ...(selfId ? { selfId } : {}) });
const v = (kana: string, kanji = '', zh = '意思', c = ctx()) => validateCustomWord({ kana, kanji, zh }, c);
const errs = (r: ReturnType<typeof v>) => (r.ok ? [] : r.errors);

describe('detectScript', () => {
  it('平假名、片假名、混用、其他', () => {
    expect(detectScript('ねこ')).toBe('hira');
    expect(detectScript('ネコ')).toBe('kata');
    expect(detectScript('ねコ')).toBe('mixed');
    expect(detectScript('猫')).toBeNull();
    expect(detectScript('ね1')).toBeNull();
    expect(detectScript('')).toBeNull();
  });
});

describe('validateCustomWord：可以存的', () => {
  it('平假名單詞、有漢字', () => {
    expect(v('さる', '猿', '猴')).toEqual({ ok: true, word: { kana: 'さる', kanji: '猿', zh: '猴', script: 'hira' } });
  });
  it('漢字留空 → null；前後空白會去掉；片假名自動判斷', () => {
    expect(v('  カメ  ', '   ', ' 烏龜 ')).toEqual({ ok: true, word: { kana: 'カメ', kanji: null, zh: '烏龜', script: 'kata' } });
  });
  it('拗音、濁音都可以', () => {
    expect(v('きょうと').ok).toBe(true);
    expect(v('ジャズ').ok).toBe(true);
  });
  it('漢字不限制是否為常用漢字', () => {
    expect(v('かんぼう', '感冒', '感冒').ok).toBe(true);
    expect(v('かめ', 'ABC', 'x').ok).toBe(true);
  });
});

describe('validateCustomWord：不支援字元要提示', () => {
  it('促音「っ」「ッ」', () => {
    expect(errs(v('がっこう'))).toEqual(['「っ」（促音）目前不支援']);
    expect(errs(v('ネッタイ'))).toEqual(['「ッ」（促音）目前不支援']);
  });
  it('長音「ー」', () => {
    expect(errs(v('ケーキ'))).toEqual(['「ー」（長音）目前不支援']);
  });
  it('同時有多種問題，一次全部列出', () => {
    const e = errs(v('らーめっん'));
    expect(e).toContain('「ー」（長音）目前不支援');
    expect(e).toContain('「っ」（促音）目前不支援');
  });
  it('漢字、英文、數字、空白、標點', () => {
    expect(errs(v('猫'))[0]).toContain('「猫」不在支援的假名範圍');
    expect(errs(v('ねこa'))[0]).toContain('「a」');
    expect(errs(v('ね こ'))[0]).toContain('空白');
    expect(errs(v('ねこ！'))[0]).toContain('「！」');
  });
  it('小寫母音等表裡沒有的假名', () => {
    expect(errs(v('ふぁいと'))[0]).toContain('「ぁ」');
    expect(errs(v('ヴァイオリン'))[0]).toContain('「ヴ」');
    expect(errs(v('ゐ'))[0]).toContain('「ゐ」');
  });
  it('單獨的小「ゃ」或前面無法組成拗音', () => {
    expect(errs(v('ゃま'))[0]).toContain('無法組成');
    expect(errs(v('あゃ'))[0]).toContain('無法組成');
  });
  it('平假名與片假名混用', () => {
    expect(errs(v('ねコ'))).toEqual(['假名請全部用平假名，或全部用片假名']);
  });
});

describe('validateCustomWord：必填與長度', () => {
  it('假名、中文必填', () => {
    expect(errs(v('', '', ''))).toEqual(['請輸入假名', '請輸入中文意思']);
    expect(errs(v('   ', '', '   '))).toEqual(['請輸入假名', '請輸入中文意思']);
  });
  it('長度上限', () => {
    expect(errs(v('あ'.repeat(31)))).toContain('假名最多 30 個字');
    expect(v('あ'.repeat(30)).ok).toBe(true);
    expect(errs(v('ねこ', '', '貓'.repeat(61)))).toContain('中文最多 60 個字');
    expect(errs(v('ねこ', '猫'.repeat(31)))).toContain('漢字最多 30 個字');
  });
  it('不可含換行或控制字元', () => {
    expect(errs(v('ねこ', '', '貓\n咪'))).toContain('不可包含換行或控制字元');
  });
});

describe('validateCustomWord：重複', () => {
  const mine: CustomWord[] = [{ id: 'a', kana: 'さる', kanji: '猿', zh: '猴', script: 'hira' }];
  it('與內建單詞的假名重複 → 拒絕', () => {
    expect(errs(v('いぬ'))).toEqual(['內建單詞已經有「いぬ」']);
    expect(errs(v('カメラ'))).toEqual(['內建單詞已經有「カメラ」']);
  });
  it('與自己已新增的重複 → 拒絕；編輯自己時不算重複', () => {
    expect(errs(v('さる', '', 'x', ctx(mine)))).toEqual(['你已經新增過「さる」']);
    expect(v('さる', '猿', '小猴', ctx(mine, 'a')).ok).toBe(true);
  });
  it('編輯成別人的假名 → 拒絕', () => {
    const two = [...mine, { id: 'b', kana: 'かめ', kanji: '亀', zh: '烏龜', script: 'hira' as const }];
    expect(errs(v('かめ', '', 'x', ctx(two, 'a')))).toEqual(['你已經新增過「かめ」']);
  });
  it('有格式問題時不重複報重複錯誤', () => {
    expect(errs(v('いぬっ'))).toEqual(['「っ」（促音）目前不支援']);
  });
});

describe('contentKey', () => {
  it('同內容同 key；任一欄位不同就不同', () => {
    const a = { script: 'hira' as const, kana: 'ねこ', kanji: '猫', zh: '貓' };
    expect(contentKey(a)).toBe(contentKey({ ...a }));
    expect(contentKey(a)).not.toBe(contentKey({ ...a, zh: '貓咪' }));
    expect(contentKey(a)).not.toBe(contentKey({ ...a, kanji: null }));
    expect(contentKey({ ...a, kanji: null })).toBe(contentKey({ ...a, kanji: null }));
  });
});
