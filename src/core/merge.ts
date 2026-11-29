import type { Settings, StatsMap } from './types';

/** Firestore 一個 batch 最多 500 個操作；留餘裕給標記文件、最高連續、設定 */
export const MERGE_CHUNK_SIZE = 400;

export interface LocalSnapshot {
  stats: StatsMap;
  best: number;
  /** 使用者在本機實際改過的設定（沒改過的欄位不在裡面） */
  settings: Partial<Settings>;
}

export interface MergeChunk {
  /** 防重複標記的文件 id；同一份本機暫存重試時必須相同 */
  id: string;
  stats: StatsMap;
  /** 只放在第一段 */
  best: number | null;
  settings: Partial<Settings> | null;
}
export interface MergePlan {
  mergeId: string;
  chunks: MergeChunk[];
}

export const snapshotIsEmpty = (s: LocalSnapshot): boolean =>
  Object.keys(s.stats).length === 0 && s.best <= 0 && Object.keys(s.settings).length === 0;

/**
 * 把本機暫存切成可各自原子寫入的段落。
 * @param uploadSettings 雲端還沒有設定時才為 true（雲端已有設定則以雲端為準）
 */
export function planMerge(mergeId: string, snap: LocalSnapshot, uploadSettings: boolean): MergePlan {
  const keys = Object.keys(snap.stats).filter((k) => snap.stats[k]!.right + snap.stats[k]!.wrong > 0).sort();
  const chunks: MergeChunk[] = [];
  const settings = uploadSettings && Object.keys(snap.settings).length ? snap.settings : null;
  const best = snap.best > 0 ? snap.best : null;
  for (let i = 0; i < Math.max(1, Math.ceil(keys.length / MERGE_CHUNK_SIZE)); i++) {
    const stats: StatsMap = {};
    for (const k of keys.slice(i * MERGE_CHUNK_SIZE, (i + 1) * MERGE_CHUNK_SIZE)) stats[k] = snap.stats[k]!;
    chunks.push({
      id: `${mergeId}-${i}`,
      stats,
      best: i === 0 ? best : null,
      settings: i === 0 ? settings : null,
    });
  }
  return { mergeId, chunks };
}
