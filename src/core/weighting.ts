import type { Question, StatCount, StatsMap } from './types';

/** 題目權重：沒練過 2；其餘 1 + 4×錯誤率，錯多於對再 +2 */
export function weight(st: StatCount | undefined): number {
  if (!st) return 2;
  const { right, wrong } = st;
  if (right + wrong === 0) return 2;
  return 1 + 4 * (wrong / (right + wrong)) + (wrong > right ? 2 : 0);
}

/** 加權抽題；池子大於 1 題時不連續出同一題。rng 可注入（測試用）。 */
export function pickQuestion(
  pool: Question[],
  stats: StatsMap,
  lastKey: string,
  rng: () => number = Math.random,
): Question | null {
  if (!pool.length) return null;
  const cand = pool.length > 1 ? pool.filter((q) => q.key !== lastKey) : pool;
  const ws = cand.map((q) => weight(stats[q.key]));
  let x = rng() * ws.reduce((a, b) => a + b, 0);
  for (let i = 0; i < cand.length; i++) {
    x -= ws[i]!;
    if (x <= 0) return cand[i]!;
  }
  return cand[cand.length - 1]!;
}
