import type * as FS from 'firebase/firestore';
import { bestOfDevices } from '../core/stats';
import type { MergePlan } from '../core/merge';
import { sanitizeSettings } from '../core/settings';
import type { Settings, StatsMap } from '../core/types';
import type { Repository, UserData } from './repository';

/** 用到的 Firestore 函式；正式用 firebase/firestore，測試可注入假的 */
export type FirestoreApi = Pick<
  typeof FS,
  'doc' | 'collection' | 'getDoc' | 'getDocs' | 'setDoc' | 'writeBatch' | 'increment' | 'serverTimestamp'
>;

export type MergeResult = 'applied' | 'already-applied';

const hasCode = (e: unknown, code: string) => (e as { code?: string } | null)?.code === code;

/**
 * 登入後的資料層。所有資料在 users/{uid}/ 底下：
 *  settings/main          設定（整份一筆）
 *  settings/best          { byDevice: { [deviceId]: 最高連續 } }，讀取時取最大值
 *  stats/{題目key}        { right, wrong }，一律用 increment 累加
 *  imports/{mergeId-n}    本機暫存合併上傳的防重複標記（規則只允許新建）
 */
export class FirebaseRepository implements Repository {
  private myBest = 0;

  constructor(
    private db: FS.Firestore,
    private uid: string,
    private deviceId: string,
    private api: FirestoreApi,
  ) {}

  private doc(...path: string[]) {
    return this.api.doc(this.db, 'users', this.uid, ...path);
  }
  private stats() {
    return this.api.collection(this.db, 'users', this.uid, 'stats');
  }

  async load(): Promise<UserData> {
    const [settingsSnap, bestSnap, statsSnap] = await Promise.all([
      this.api.getDoc(this.doc('settings', 'main')),
      this.api.getDoc(this.doc('settings', 'best')),
      this.api.getDocs(this.stats()),
    ]);
    const stats: StatsMap = {};
    statsSnap.docs.forEach((d) => {
      const v = d.data() as { right?: number; wrong?: number };
      const right = Math.max(0, Number(v.right) || 0);
      const wrong = Math.max(0, Number(v.wrong) || 0);
      if (right + wrong > 0) stats[d.id] = { right, wrong };
    });
    const byDevice = (bestSnap.exists() ? (bestSnap.data() as { byDevice?: Record<string, number> }).byDevice : undefined) ?? {};
    this.myBest = Number(byDevice[this.deviceId]) || 0;
    return {
      settings: sanitizeSettings(settingsSnap.exists() ? settingsSnap.data() : {}),
      stats,
      best: bestOfDevices(byDevice),
      hasSettings: settingsSnap.exists(),
    };
  }

  async saveSettings(patch: Partial<Settings>): Promise<void> {
    await this.api.setDoc(this.doc('settings', 'main'), { ...patch, updatedAt: this.api.serverTimestamp() }, { merge: true });
  }

  async recordAnswer(key: string, ok: boolean): Promise<void> {
    await this.api.setDoc(
      this.doc('stats', key),
      { [ok ? 'right' : 'wrong']: this.api.increment(1), updatedAt: this.api.serverTimestamp() },
      { merge: true },
    );
  }

  /** 只寫自己裝置的欄位，所以多台裝置同時寫也不會互相覆蓋 */
  async reportBest(n: number): Promise<void> {
    if (n <= this.myBest) return;
    this.myBest = n;
    await this.api.setDoc(this.doc('settings', 'best'), { byDevice: { [this.deviceId]: n } }, { merge: true });
  }

  async clearStats(): Promise<void> {
    const snap = await this.api.getDocs(this.stats());
    for (let i = 0; i < snap.docs.length; i += 400) {
      const batch = this.api.writeBatch(this.db);
      snap.docs.slice(i, i + 400).forEach((d) => batch.delete(d.ref));
      await batch.commit();
    }
    // 最高連續（所有裝置）一併清掉
    const batch = this.api.writeBatch(this.db);
    batch.delete(this.doc('settings', 'best'));
    await batch.commit();
    this.myBest = 0;
  }

  /** 這份本機暫存是否已經上傳過（標記文件存在，包含離線排隊中的寫入） */
  async isMerged(mergeId: string): Promise<boolean> {
    return (await this.api.getDoc(this.doc('imports', `${mergeId}-0`))).exists();
  }

  /**
   * 把本機暫存累加上傳。每段是一個 batch：該段的 increment 加上標記文件。
   * 標記只能新建；重送時標記已存在會被規則拒絕，整段不會重複累加。
   */
  async applyMerge(plan: MergePlan): Promise<MergeResult> {
    let applied = false;
    for (const chunk of plan.chunks) {
      const batch = this.api.writeBatch(this.db);
      for (const [key, v] of Object.entries(chunk.stats)) {
        const inc: Record<string, unknown> = { updatedAt: this.api.serverTimestamp() };
        if (v.right > 0) inc.right = this.api.increment(v.right);
        if (v.wrong > 0) inc.wrong = this.api.increment(v.wrong);
        batch.set(this.doc('stats', key), inc, { merge: true });
      }
      if (chunk.best && chunk.best > this.myBest) {
        batch.set(this.doc('settings', 'best'), { byDevice: { [this.deviceId]: chunk.best } }, { merge: true });
      }
      if (chunk.settings) {
        batch.set(this.doc('settings', 'main'), { ...chunk.settings, updatedAt: this.api.serverTimestamp() }, { merge: true });
      }
      batch.set(this.doc('imports', chunk.id), { at: this.api.serverTimestamp(), count: Object.keys(chunk.stats).length });
      try {
        await batch.commit();
        applied = true;
        if (chunk.best && chunk.best > this.myBest) this.myBest = chunk.best;
      } catch (e) {
        // 標記已存在 → 這段先前已成功上傳；否則是真正的錯誤
        if (hasCode(e, 'permission-denied') && (await this.api.getDoc(this.doc('imports', chunk.id))).exists()) continue;
        throw e;
      }
    }
    return applied ? 'applied' : 'already-applied';
  }
}
