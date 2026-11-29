import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import kanaJson from '../data/kana.json';
import wordsJson from '../data/words.json';
import { buildKanaIndex } from '../src/core/kana';
import { buildBank } from '../src/core/questions';
import type { KanaData, WordEntry } from '../src/core/types';

export const kanaData = kanaJson as KanaData;
export const words = wordsJson as WordEntry[];
export const index = buildKanaIndex(kanaData);
export const bank = buildBank(index, words);

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/** 執行 legacy 檔裡的資料與題庫建構程式碼，取得對照基準 */
export function loadLegacy() {
  const html = fs.readFileSync(path.join(root, 'legacy/kana-quiz.html'), 'utf8');
  const block = html.slice(html.indexOf('const DATA'), html.indexOf('const KEY'));
  return new Function(
    `${block}; return { ITEMS, KANA_Q, WORD_Q, KANJI_Q };`,
  )() as {
    ITEMS: { group: string; hira: string; kata: string; ans: string[] }[];
    KANA_Q: LegacyQ[];
    WORD_Q: LegacyQ[];
    KANJI_Q: LegacyQ[];
  };
}
export interface LegacyQ {
  key: string;
  kind: string;
  s: string;
  show: string;
  text: string;
  ans: string[];
  canon: string;
  group: string;
  kanji?: string | null;
  zh?: string;
}
