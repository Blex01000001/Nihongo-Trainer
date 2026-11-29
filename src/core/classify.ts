import type { Group, KanaIndex } from './types';

/** 單詞分類：含拗音 → yoon；否則含濁音／半濁音 → dakuten；否則 basic */
export function classifyWord(toks: string[], index: KanaIndex): Group {
  if (toks.some((t) => [...t].length === 2)) return 'yoon';
  if (toks.some((t) => index.map[t]!.group === 'dakuten')) return 'dakuten';
  return 'basic';
}
