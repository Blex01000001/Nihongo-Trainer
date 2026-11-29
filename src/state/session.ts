import { planMerge, snapshotIsEmpty } from '../core/merge';
import { sanitizeSettings } from '../core/settings';
import { mergeStats } from '../core/stats';
import type { AuthService, AuthUser } from '../data/auth';
import type { FirebaseRepository } from '../data/firebaseRepository';
import type { LocalRepository } from '../data/localRepository';
import type { Repository, UserData } from '../data/repository';
import type { Quiz } from './quiz';
import type { WordsStore } from './words';

export type RemoteRepository = Repository & Pick<FirebaseRepository, 'isMerged' | 'applyMerge'>;

export interface SessionState {
  /** 這個網站有沒有設定 Firebase（沒有就不顯示登入區） */
  available: boolean;
  user: AuthUser | null;
  /** 登入後正在載入雲端資料 */
  loading: boolean;
  /** 本機紀錄正在合併上傳 */
  merging: boolean;
  /** 給使用者看的錯誤訊息 */
  error: string;
}

/**
 * 登入狀態與資料層切換：
 * 未登入 → LocalRepository；登入 → 載入雲端資料，把本機暫存累加上傳，之後讀寫都走雲端。
 */
export class Session {
  private state: SessionState;
  private listeners = new Set<() => void>();
  private gen = 0;
  private remote: RemoteRepository | null = null;
  private unsub: (() => void) | null = null;

  constructor(
    private deps: {
      auth: AuthService | null;
      local: LocalRepository;
      createRemote: (uid: string) => RemoteRepository;
      quiz: Quiz;
      /** 自訂單詞管理（沒有的話略過，單元測試用） */
      words?: WordsStore;
    },
  ) {
    this.state = { available: !!deps.auth, user: null, loading: false, merging: false, error: '' };
  }

  getState(): SessionState {
    return this.state;
  }
  subscribe(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }
  private set(patch: Partial<SessionState>) {
    this.state = { ...this.state, ...patch };
    this.listeners.forEach((f) => f());
  }

  start(): void {
    this.unsub = this.deps.auth?.onChange((u) => void this.handle(u)) ?? null;
  }
  stop(): void {
    this.unsub?.();
  }

  async signIn(): Promise<void> {
    this.set({ error: '' });
    try {
      await this.deps.auth?.signIn();
    } catch (e) {
      console.error(e);
      this.set({ error: '登入失敗，請稍後再試' });
    }
  }
  async signOut(): Promise<void> {
    try {
      await this.deps.auth?.signOut();
    } catch (e) {
      console.error(e);
      this.set({ error: '登出失敗，請稍後再試' });
    }
  }

  private async handle(user: AuthUser | null): Promise<void> {
    const gen = ++this.gen;
    const { local, quiz } = this.deps;
    if (!user) {
      this.remote = null;
      quiz.attach(local, await local.load());
      void this.deps.words?.attach(local);
      this.set({ user: null, loading: false, merging: false });
      return;
    }
    this.set({ user, loading: true, error: '' });
    const remote = this.deps.createRemote(user.uid);
    let data: UserData;
    try {
      data = await remote.load();
    } catch (e) {
      console.error(e);
      if (gen === this.gen) this.set({ loading: false, error: '無法載入雲端資料，目前使用本機暫存' });
      return;
    }
    if (gen !== this.gen) return; // 期間又登入／登出了

    let display = data;
    const snap = local.snapshot();
    let upload: (() => Promise<void>) | null = null;
    if (!snapshotIsEmpty(snap)) {
      const mergeId = local.ensureMergeId();
      if (await remote.isMerged(mergeId)) {
        local.clearAll(); // 上次已上傳成功，只是清除前被中斷
      } else {
        const plan = planMerge(mergeId, snap, !data.hasSettings);
        // 畫面先顯示「雲端 + 本機」的結果，作答立即走雲端；上傳在背景完成
        display = {
          ...data,
          stats: mergeStats(data.stats, snap.stats),
          best: Math.max(data.best, snap.best),
          settings: data.hasSettings ? data.settings : sanitizeSettings({ ...data.settings, ...snap.settings }),
        };
        upload = async () => {
          this.set({ merging: true });
          try {
            await remote.applyMerge(plan);
            local.clearAll();
            if (gen === this.gen) this.set({ merging: false });
          } catch (e) {
            console.error(e);
            // 本機暫存保留，下次登入或重新整理會用同一個 mergeId 重試
            if (gen === this.gen) this.set({ merging: false, error: '本機紀錄尚未上傳，稍後會自動重試' });
          }
        };
      }
    }
    this.remote = remote;
    quiz.attach(remote, display);
    void this.deps.words?.attach(remote);
    this.set({ loading: false });
    if (upload) void upload();
  }

  /** 回到頁面時重新載入雲端資料（其他裝置的作答、設定變更）。載入期間若有新作答就略過。 */
  async refresh(): Promise<void> {
    const remote = this.remote;
    if (!remote || this.state.merging) return;
    void this.deps.words?.refresh();
    const gen = this.gen;
    const before = this.deps.quiz.answered;
    try {
      const data = await remote.load();
      if (gen === this.gen && remote === this.remote && this.deps.quiz.answered === before) {
        this.deps.quiz.applyRemote(data);
      }
    } catch (e) {
      console.error(e);
    }
  }
}
