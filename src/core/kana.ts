import type { KanaData, KanaIndex, KanaItem } from './types';

const SHIFT = 0x60;
/** 平假名 → 片假名（逐字位移） */
export const toKata = (s: string): string =>
  [...s].map((c) => String.fromCharCode(c.charCodeAt(0) + SHIFT)).join('');
/** 片假名 → 平假名 */
export const toHira = (s: string): string =>
  [...s].map((c) => String.fromCharCode(c.charCodeAt(0) - SHIFT)).join('');

export function buildKanaIndex(data: KanaData): KanaIndex {
  const items: KanaItem[] = [];
  const map: Record<string, KanaItem> = {};
  for (const [group, entries] of Object.entries(data.groups)) {
    for (const e of entries) {
      const item: KanaItem = {
        group: group as KanaItem['group'],
        hira: e.hira,
        kata: toKata(e.hira),
        ans: e.romaji,
      };
      items.push(item);
      map[e.hira] = item;
    }
  }
  return { items, map };
}

const SMALL_YOON = 'ゃゅょ';

/**
 * 把平假名字串拆成「單一假名／拗音」的序列。
 * 例：きょう → ['きょ', 'う']。含不支援的字（っ、ー、漢字⋯）時回傳 null。
 */
export function tokenize(hira: string, index: KanaIndex): string[] | null {
  const chars = [...hira];
  const toks: string[] = [];
  for (let i = 0; i < chars.length; i++) {
    const c = chars[i]!;
    const next = chars[i + 1];
    const two = next ? c + next : '';
    if (next && SMALL_YOON.includes(next) && index.map[two]) {
      toks.push(two);
      i++;
    } else if (index.map[c]) toks.push(c);
    else return null;
  }
  return toks;
}

/** 找出字串中不支援的字元（給自訂單詞驗證提示用） */
export function findUnsupported(text: string, index: KanaIndex, script: 'hira' | 'kata'): string[] {
  const hira = script === 'kata' ? toHira(text) : text;
  const bad = new Set<string>();
  const chars = [...hira];
  const orig = [...text];
  chars.forEach((c, i) => {
    const isSmall = SMALL_YOON.includes(c);
    if (!index.map[c] && !isSmall) bad.add(orig[i]!);
  });
  if (!bad.size && tokenize(hira, index) === null) bad.add(text);
  return [...bad];
}
