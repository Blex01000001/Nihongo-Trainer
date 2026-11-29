import type { LocalSnapshot } from '../core/merge';
import { sanitizeSettings } from '../core/settings';
import type { CustomWord, Settings, StatsMap } from '../core/types';
import type { Repository, UserData } from './repository';

export const LOCAL_KEY = 'nihongo-trainer-v1';

interface Stored {
  settings: Partial<Settings>;
  stats: StatsMap;
  best: number;
  /** 登入時合併上傳的防重複 id；上傳成功前一直保留，重試才會用同一個 */
  mergeId?: string;
  /** 已匯入過的備份代號（防止同一份備份重複累加） */
  importedBackups?: string[];
}
type StorageLike = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

const empty = (): Stored => ({ settings: {}, stats: {}, best: 0 });

/** 未登入時的資料層：存在 localStorage（讀寫失敗時退回記憶體，不讓畫面壞掉） */
export class LocalRepository implements Repository {
  readonly supportsWords = false;
  private data: Stored;

  constructor(private storage: StorageLike | null = defaultStorage()) {
    this.data = this.read();
  }

  private read(): Stored {
    try {
      const raw = this.storage?.getItem(LOCAL_KEY);
      if (!raw) return empty();
      const o = JSON.parse(raw) as Partial<Stored>;
      const stats: StatsMap = {};
      for (const [k, v] of Object.entries(o.stats ?? {})) {
        if (v && Number.isFinite(v.right) && Number.isFinite(v.wrong)) {
          stats[k] = { right: Math.max(0, v.right), wrong: Math.max(0, v.wrong) };
        }
      }
      return {
        settings: o.settings ?? {},
        stats,
        best: Number.isFinite(o.best) ? Math.max(0, o.best as number) : 0,
        ...(typeof o.mergeId === 'string' ? { mergeId: o.mergeId } : {}),
        ...(Array.isArray(o.importedBackups) ? { importedBackups: o.importedBackups.filter((x): x is string => typeof x === 'string').slice(-50) } : {}),
      };
    } catch {
      return empty();
    }
  }

  private write(): void {
    try {
      this.storage?.setItem(LOCAL_KEY, JSON.stringify(this.data));
    } catch {
      /* 儲存空間滿或被停用：這次紀錄只留在記憶體 */
    }
  }

  async load(): Promise<UserData> {
    this.data = this.read();
    return {
      settings: sanitizeSettings(this.data.settings),
      stats: structuredClone(this.data.stats),
      best: this.data.best,
    };
  }

  async saveSettings(patch: Partial<Settings>): Promise<void> {
    this.data.settings = { ...this.data.settings, ...patch };
    this.write();
  }

  async recordAnswer(key: string, ok: boolean): Promise<void> {
    const cur = this.data.stats[key] ?? { right: 0, wrong: 0 };
    this.data.stats[key] = ok ? { ...cur, right: cur.right + 1 } : { ...cur, wrong: cur.wrong + 1 };
    this.write();
  }

  async reportBest(n: number): Promise<void> {
    if (n > this.data.best) {
      this.data.best = n;
      this.write();
    }
  }

  /** 目前本機暫存（給登入合併用）；設定只含使用者改過的欄位 */
  snapshot(): LocalSnapshot {
    this.data = this.read();
    return {
      stats: structuredClone(this.data.stats),
      best: this.data.best,
      settings: sanitizePartial(this.data.settings),
    };
  }

  /** 取得（必要時產生並保存）合併 id */
  ensureMergeId(make: () => string = () => crypto.randomUUID()): string {
    this.data = this.read();
    if (!this.data.mergeId) {
      this.data.mergeId = make();
      this.write();
    }
    return this.data.mergeId;
  }

  /** 上傳成功後清除全部本機暫存 */
  clearAll(): void {
    this.data = empty();
    try {
      this.storage?.removeItem(LOCAL_KEY);
    } catch {
      /* 忽略 */
    }
  }

  async listWords(): Promise<CustomWord[]> {
    return [];
  }
  async saveWord(): Promise<void> {
    throw new Error('登入後才能使用自訂單詞');
  }
  async deleteWord(): Promise<void> {
    throw new Error('登入後才能使用自訂單詞');
  }

  async importStats(backupId: string, stats: StatsMap, best: number): Promise<'applied' | 'already-applied'> {
    this.data = this.read();
    if (this.data.importedBackups?.includes(backupId)) return 'already-applied';
    for (const [k, v] of Object.entries(stats)) {
      const cur = this.data.stats[k] ?? { right: 0, wrong: 0 };
      this.data.stats[k] = { right: cur.right + v.right, wrong: cur.wrong + v.wrong };
    }
    if (best > this.data.best) this.data.best = best;
    this.data.importedBackups = [...(this.data.importedBackups ?? []), backupId].slice(-50);
    this.write();
    return 'applied';
  }

  async clearStats(): Promise<void> {
    this.data.stats = {};
    this.data.best = 0;
    this.write();
  }
}

/** 只留合法欄位（用 sanitizeSettings 驗證，再挑出原本就有的鍵） */
function sanitizePartial(raw: Partial<Settings>): Partial<Settings> {
  const clean = sanitizeSettings(raw);
  const out: Partial<Settings> = {};
  for (const k of Object.keys(raw ?? {}) as (keyof Settings)[]) {
    if (k in clean) (out as Record<string, unknown>)[k] = clean[k];
  }
  return out;
}

function defaultStorage(): StorageLike | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null; // 隱私模式等情況存取 localStorage 會丟例外
  }
}
