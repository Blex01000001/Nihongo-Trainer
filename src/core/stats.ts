import type { Question, StatsMap } from './types';

/** 累加合併（不覆蓋）。回傳新物件，不改動輸入。 */
export function mergeStats(...sources: StatsMap[]): StatsMap {
  const out: StatsMap = {};
  for (const src of sources) {
    for (const [k, v] of Object.entries(src)) {
      const cur = out[k] ?? { right: 0, wrong: 0 };
      out[k] = { right: cur.right + v.right, wrong: cur.wrong + v.wrong };
    }
  }
  return out;
}

/** 各裝置的最高連續，取最大值 */
export function bestOfDevices(byDevice: Record<string, number> | undefined): number {
  const vals = Object.values(byDevice ?? {}).filter((n) => Number.isFinite(n));
  return vals.length ? Math.max(0, ...vals) : 0;
}

export interface WeakItem {
  q: Question;
  right: number;
  wrong: number;
}
/** 常錯清單：錯 ≥ 1 且 錯 ≥ 對×0.3；依錯誤次數大到小，同次數對少者優先；最多 limit 個 */
export function weakList(pool: Question[], stats: StatsMap, limit = 12): WeakItem[] {
  const out: WeakItem[] = [];
  for (const q of pool) {
    const st = stats[q.key];
    if (st && st.wrong > 0 && st.wrong >= st.right * 0.3) out.push({ q, right: st.right, wrong: st.wrong });
  }
  out.sort((a, b) => b.wrong - a.wrong || a.right - b.right);
  return out.slice(0, limit);
}

/** 單個題目的標籤：漢字題顯示「假名（拼音）」，其餘顯示標準拼音 */
export const questionLabel = (q: Question): string =>
  q.kind === 'kanji' ? `${q.text}（${q.canon}）` : q.canon;
