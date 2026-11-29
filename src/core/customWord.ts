import { tokenize } from './kana';
import type { CustomWord, KanaIndex, Script, WordEntry } from './types';

export const MAX_KANA = 30;
export const MAX_KANJI = 30;
export const MAX_ZH = 60;

const HIRA = /^[ぁ-ゖ]+$/;
const KATA = /^[ァ-ヶ]+$/;

/** 全平假名 → hira；全片假名 → kata；混用 → mixed；含其他字 → null */
export function detectScript(kana: string): Script | 'mixed' | null {
  if (HIRA.test(kana)) return 'hira';
  if (KATA.test(kana)) return 'kata';
  const chars = [...kana];
  if (chars.length && chars.every((c) => HIRA.test(c) || KATA.test(c))) return 'mixed';
  return null;
}

export interface CustomWordInput {
  kana: string;
  kanji: string;
  zh: string;
}
export type ValidationResult = { ok: true; word: WordEntry } | { ok: false; errors: string[] };

export interface ValidationContext {
  index: KanaIndex;
  /** 內建單詞的假名（自訂單詞不可與之重複） */
  builtinKana: ReadonlySet<string>;
  /** 目前已有的自訂單詞 */
  custom: readonly CustomWord[];
  /** 編輯中的單詞 id（比對重複時排除自己） */
  selfId?: string;
}

/** 說明單一不支援字元，盡量講清楚原因 */
function describeBadChar(c: string): string {
  if (c === 'っ' || c === 'ッ') return `「${c}」（促音）目前不支援`;
  if (c === 'ー') return '「ー」（長音）目前不支援';
  if (/\s/.test(c)) return '假名裡不能有空白';
  return `「${c}」不在支援的假名範圍（只支援清音、濁音・半濁音、拗音）`;
}

const hasControl = (s: string) => /[\u0000-\u001f\u007f]/.test(s);

/** 驗證並整理使用者輸入的自訂單詞；全部問題一次回報 */
export function validateCustomWord(input: CustomWordInput, ctx: ValidationContext): ValidationResult {
  const errors: string[] = [];
  const kana = input.kana.trim();
  const kanjiRaw = input.kanji.trim();
  const zh = input.zh.trim();
  let script: Script | null = null;

  if (!kana) errors.push('請輸入假名');
  else if (kana.length > MAX_KANA) errors.push(`假名最多 ${MAX_KANA} 個字`);
  else {
    // 先找出不支援的字元（片假名先換成平假名查表；ー、っ 另外處理）
    const bad = new Set<string>();
    for (const c of [...kana]) {
      const isHira = HIRA.test(c);
      const isKata = KATA.test(c);
      if (!isHira && !isKata) {
        bad.add(c);
        continue;
      }
      if (c === 'っ' || c === 'ッ') {
        bad.add(c);
        continue;
      }
      // 在假名範圍內，但不在支援的表裡（小寫母音、ゐ、ヴ⋯）：點名是哪個字。小「ゃゅょ」由後面的拆字判斷。
      const h = isKata ? String.fromCharCode(c.charCodeAt(0) - 0x60) : c;
      if (!ctx.index.map[h] && !'ゃゅょ'.includes(h)) bad.add(c);
    }
    if (bad.size) bad.forEach((c) => errors.push(describeBadChar(c)));
    else {
      const s = detectScript(kana);
      if (s === 'mixed') errors.push('假名請全部用平假名，或全部用片假名');
      else if (s) {
        const hira = s === 'kata' ? [...kana].map((c) => String.fromCharCode(c.charCodeAt(0) - 0x60)).join('') : kana;
        if (tokenize(hira, ctx.index)) script = s;
        else errors.push('含有無法組成的假名（例如單獨的小「ゃゅょ」或小寫母音）');
      }
    }
  }

  if (!zh) errors.push('請輸入中文意思');
  else if (zh.length > MAX_ZH) errors.push(`中文最多 ${MAX_ZH} 個字`);
  if (kanjiRaw.length > MAX_KANJI) errors.push(`漢字最多 ${MAX_KANJI} 個字`);
  if (hasControl(kana) || hasControl(kanjiRaw) || hasControl(zh)) errors.push('不可包含換行或控制字元');

  if (script) {
    if (ctx.builtinKana.has(kana)) errors.push(`內建單詞已經有「${kana}」`);
    else if (ctx.custom.some((w) => w.kana === kana && w.id !== ctx.selfId)) errors.push(`你已經新增過「${kana}」`);
  }

  if (errors.length || !script) return { ok: false, errors: errors.length ? errors : ['輸入不正確'] };
  return { ok: true, word: { kana, kanji: kanjiRaw || null, zh, script } };
}

/** 內容相同（文字類型＋假名＋漢字＋中文）才算同一個單詞；匯入去重用 */
export const contentKey = (w: Pick<WordEntry, 'script' | 'kana' | 'kanji' | 'zh'>): string =>
  [w.script, w.kana, w.kanji ?? '', w.zh].join('\u0001');
