import type { FirestoreApi } from '../src/data/firebaseRepository';

interface Inc { __inc: number }
const isInc = (v: unknown): v is Inc => !!v && typeof v === 'object' && '__inc' in v;
const TS = { __ts: true };

/** 行為接近 Firestore 的記憶體假實作：路徑文件、merge 寫入、increment、batch，以及 imports 標記「只能新建」的規則 */
export class FakeFirestore {
  docs = new Map<string, Record<string, unknown>>();
  /** 模擬：下一次 commit 失敗（例如斷線中途） */
  failNextCommit: (Error & { code?: string }) | null = null;
  commits = 0;

  private apply(path: string, data: Record<string, unknown>, merge: boolean) {
    const cur = merge ? { ...(this.docs.get(path) ?? {}) } : {};
    for (const [k, v] of Object.entries(data)) {
      if (isInc(v)) cur[k] = ((cur[k] as number) ?? 0) + v.__inc;
      else if (v && typeof v === 'object' && !Array.isArray(v) && v !== TS && merge) {
        cur[k] = { ...((cur[k] as object) ?? {}), ...(v as object) };
      } else cur[k] = v === TS ? 'ts' : v;
    }
    this.docs.set(path, cur);
  }

  api(): FirestoreApi {
    const self = this;
    const ref = (path: string) => ({ path, id: path.split('/').pop()! });
    const snap = (path: string) => ({
      exists: () => self.docs.has(path),
      data: () => self.docs.get(path),
      id: path.split('/').pop()!,
      ref: ref(path),
    });
    return {
      doc: (_db: unknown, ...p: string[]) => ref(p.join('/')),
      collection: (_db: unknown, ...p: string[]) => ({ path: p.join('/') }),
      getDoc: async (r: { path: string }) => snap(r.path),
      getDocs: async (c: { path: string }) => ({
        docs: [...self.docs.keys()]
          .filter((k) => k.startsWith(c.path + '/') && !k.slice(c.path.length + 1).includes('/'))
          .map(snap),
      }),
      setDoc: async (r: { path: string }, data: Record<string, unknown>, opt?: { merge?: boolean }) => {
        self.apply(r.path, data, !!opt?.merge);
      },
      writeBatch: () => {
        const ops: (() => void)[] = [];
        const paths: string[] = [];
        return {
          set: (r: { path: string }, data: Record<string, unknown>, opt?: { merge?: boolean }) => {
            paths.push(r.path);
            ops.push(() => self.apply(r.path, data, !!opt?.merge));
          },
          delete: (r: { path: string }) => ops.push(() => void self.docs.delete(r.path)),
          commit: async () => {
            self.commits++;
            if (self.failNextCommit) {
              const e = self.failNextCommit;
              self.failNextCommit = null;
              throw e;
            }
            // 規則：imports 標記只能新建；已存在則整個 batch 被拒絕（原子）
            if (paths.some((p) => p.includes('/imports/') && self.docs.has(p))) {
              throw Object.assign(new Error('denied'), { code: 'permission-denied' });
            }
            ops.forEach((f) => f());
          },
        };
      },
      increment: (n: number) => ({ __inc: n }),
      serverTimestamp: () => TS,
    } as unknown as FirestoreApi;
  }
}
