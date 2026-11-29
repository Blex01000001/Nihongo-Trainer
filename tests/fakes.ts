import type { CustomWord, Settings, StatsMap } from '../src/core/types';
import type { Repository, UserData } from '../src/data/repository';

/** 記憶體版 Repository：記錄呼叫，測試用 */
export class MemoryRepository implements Repository {
  calls: string[] = [];
  supportsWords = true;
  words: CustomWord[] = [];
  imported = new Set<string>();
  failWords = false;
  constructor(public data: UserData) {}
  async listWords() { return structuredClone(this.words); }
  async saveWord(w: CustomWord, isNew: boolean) {
    this.calls.push(`saveWord:${w.kana}:${isNew}`);
    if (this.failWords) throw new Error('rules');
    this.words = [w, ...this.words.filter((x) => x.id !== w.id)];
  }
  async deleteWord(id: string) {
    this.calls.push('deleteWord:' + id);
    if (this.failWords) throw new Error('rules');
    this.words = this.words.filter((x) => x.id !== id);
  }
  async importStats(id: string, stats: StatsMap, best: number) {
    this.calls.push('importStats:' + id);
    if (this.imported.has(id)) return 'already-applied' as const;
    this.imported.add(id);
    for (const [k, v] of Object.entries(stats)) { const c = this.data.stats[k] ?? { right: 0, wrong: 0 }; this.data.stats[k] = { right: c.right + v.right, wrong: c.wrong + v.wrong }; }
    this.data.best = Math.max(this.data.best, best);
    return 'applied' as const;
  }
  async load() { return structuredClone(this.data); }
  async saveSettings(p: Partial<Settings>) { this.calls.push('settings:' + JSON.stringify(p)); Object.assign(this.data.settings, p); }
  async recordAnswer(key: string, ok: boolean) {
    this.calls.push(`answer:${key}:${ok}`);
    const c = this.data.stats[key] ?? { right: 0, wrong: 0 };
    this.data.stats[key] = ok ? { ...c, right: c.right + 1 } : { ...c, wrong: c.wrong + 1 };
  }
  async reportBest(n: number) { this.calls.push('best:' + n); this.data.best = Math.max(this.data.best, n); }
  async clearStats() { this.calls.push('clear'); this.data.stats = {} as StatsMap; this.data.best = 0; }
}

export class MemoryStorage {
  m = new Map<string, string>();
  getItem(k: string) { return this.m.get(k) ?? null; }
  setItem(k: string, v: string) { this.m.set(k, v); }
  removeItem(k: string) { this.m.delete(k); }
}

/** 手動觸發的排程器 */
export function manualScheduler() {
  const q: { fn: () => void; ms: number; live: boolean }[] = [];
  return {
    schedule: (fn: () => void, ms: number) => {
      const t = { fn, ms, live: true };
      q.push(t);
      return () => { t.live = false; };
    },
    pending: () => q.filter((t) => t.live),
    runAll: () => q.filter((t) => t.live).forEach((t) => { t.live = false; t.fn(); }),
  };
}
