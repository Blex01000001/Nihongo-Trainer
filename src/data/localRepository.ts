import { sanitizeSettings } from '../core/settings';
import type { Settings, StatsMap } from '../core/types';
import type { Repository, UserData } from './repository';

export const LOCAL_KEY = 'nihongo-trainer-v1';

interface Stored {
  settings: Partial<Settings>;
  stats: StatsMap;
  best: number;
}
type StorageLike = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

const empty = (): Stored => ({ settings: {}, stats: {}, best: 0 });

/** 未登入時的資料層：存在 localStorage（讀寫失敗時退回記憶體，不讓畫面壞掉） */
export class LocalRepository implements Repository {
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

  async clearStats(): Promise<void> {
    this.data.stats = {};
    this.data.best = 0;
    this.write();
  }
}

function defaultStorage(): StorageLike | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null; // 隱私模式等情況存取 localStorage 會丟例外
  }
}
