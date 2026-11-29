import { buildBackup, planImport, type Backup, type ImportPlan } from '../core/backup';
import { validateCustomWord, type CustomWordInput, type ValidationResult } from '../core/customWord';
import { buildBank } from '../core/questions';
import type { CustomWord, KanaIndex, StatsMap, WordEntry } from '../core/types';
import type { Repository } from '../data/repository';
import type { Quiz } from './quiz';

export interface WordsState {
  /** 目前的資料層能不能存自訂單詞（登入後才行） */
  supported: boolean;
  words: CustomWord[];
  loading: boolean;
  error: string;
}

export interface ImportSummary {
  addedWords: number;
  existingWords: number;
  skipped: { label: string; reason: string }[];
  statKeys: number;
  droppedStatKeys: number;
  wordsIgnoredBecauseLoggedOut: number;
  /** 這份備份先前已匯入過，統計不再累加 */
  alreadyImported: boolean;
  /** 一段時間沒收到確認（可能離線）：已先套用在畫面，連線後會自動同步 */
  pending: boolean;
}

const IMPORT_WAIT_MS = 4000;
const lose = (words: CustomWord[], id: string) => words.filter((w) => w.id !== id);

/**
 * 自訂單詞的管理：新增、編輯、刪除、載入，以及備份的匯出入。
 * 一律樂觀更新（先改畫面與題庫，再背景寫入資料層；寫入被拒絕時還原並顯示錯誤）。
 */
export class WordsStore {
  private state: WordsState = { supported: false, words: [], loading: false, error: '' };
  private listeners = new Set<() => void>();
  private repo: Repository | null = null;
  private gen = 0;
  private builtinKana: Set<string>;
  private builtinKeys: Set<string>;
  private newId: () => string;

  constructor(
    private deps: {
      index: KanaIndex;
      builtin: WordEntry[];
      quiz: Quiz;
      newId?: () => string;
      /** 等待資料層確認的上限（毫秒）；測試可縮短 */
      importWaitMs?: number;
    },
  ) {
    this.builtinKana = new Set(deps.builtin.map((w) => w.kana));
    const b = buildBank(deps.index, deps.builtin);
    this.builtinKeys = new Set([...b.kana, ...b.word, ...b.kanji].map((q) => q.key));
    this.newId = deps.newId ?? (() => crypto.randomUUID());
  }

  getState(): WordsState {
    return this.state;
  }
  subscribe(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }
  private set(patch: Partial<WordsState>) {
    this.state = { ...this.state, ...patch };
    this.listeners.forEach((f) => f());
  }
  private rebuild(words: CustomWord[]) {
    this.deps.quiz.setBank(buildBank(this.deps.index, [...this.deps.builtin, ...words]));
  }
  /** 更新清單與題庫（只換有變的部分，避免無謂換題） */
  private apply(words: CustomWord[], patch: Partial<WordsState> = {}) {
    this.set({ words, ...patch });
    this.rebuild(words);
  }

  /** 換資料層（登入／登出）：能存單詞就載入雲端清單，否則清空 */
  async attach(repo: Repository | null): Promise<void> {
    const gen = ++this.gen;
    this.repo = repo;
    if (!repo?.supportsWords) {
      this.apply([], { supported: false, loading: false, error: '' });
      return;
    }
    this.set({ supported: true, loading: true, error: '' });
    try {
      const words = await repo.listWords();
      if (gen === this.gen) this.apply(words, { loading: false });
    } catch (e) {
      console.error(e);
      if (gen === this.gen) this.set({ loading: false, error: '無法載入自訂單詞' });
    }
  }

  /** 回到頁面時重新載入（其他裝置新增或修改的單詞） */
  async refresh(): Promise<void> {
    const repo = this.repo;
    if (!repo?.supportsWords) return;
    const gen = this.gen;
    try {
      const words = await repo.listWords();
      if (gen === this.gen && repo === this.repo) this.apply(words);
    } catch (e) {
      console.error(e);
    }
  }

  private context(selfId?: string) {
    return { index: this.deps.index, builtinKana: this.builtinKana, custom: this.state.words, ...(selfId ? { selfId } : {}) };
  }
  private background(p: Promise<unknown>, revert: () => void, message: string) {
    p.catch((e) => {
      console.error(e);
      revert();
      this.set({ error: message });
    });
  }

  add(input: CustomWordInput): ValidationResult {
    if (!this.repo?.supportsWords) return { ok: false, errors: ['登入後才能新增自訂單詞'] };
    const v = validateCustomWord(input, this.context());
    if (!v.ok) return v;
    const word: CustomWord = { ...v.word, id: this.newId() };
    const before = this.state.words;
    this.apply([word, ...before], { error: '' });
    this.background(this.repo.saveWord(word, true), () => this.apply(lose(this.state.words, word.id)), '儲存失敗，已還原新增');
    return v;
  }

  update(id: string, input: CustomWordInput): ValidationResult {
    const old = this.state.words.find((w) => w.id === id);
    if (!this.repo?.supportsWords || !old) return { ok: false, errors: ['找不到這個單詞'] };
    const v = validateCustomWord(input, this.context(id));
    if (!v.ok) return v;
    const word: CustomWord = { ...v.word, id };
    this.apply(this.state.words.map((w) => (w.id === id ? word : w)), { error: '' });
    this.background(
      this.repo.saveWord(word, false),
      () => this.apply(this.state.words.map((w) => (w.id === id ? old : w))),
      '儲存失敗，已還原修改',
    );
    return v;
  }

  remove(id: string): void {
    const old = this.state.words.find((w) => w.id === id);
    if (!this.repo?.supportsWords || !old) return;
    const index = this.state.words.indexOf(old);
    this.apply(lose(this.state.words, id), { error: '' });
    this.background(
      this.repo.deleteWord(id),
      () => {
        const next = [...this.state.words];
        next.splice(Math.min(index, next.length), 0, old);
        this.apply(next);
      },
      '刪除失敗，已還原',
    );
  }

  // ── 備份 ──

  /** 以目前的統計與自訂單詞產生備份物件 */
  exportBackup(now = new Date()): Backup {
    const { stats, best } = this.deps.quiz.snapshot();
    return buildBackup({ stats, best, custom: this.state.words, backupId: this.newId(), now });
  }

  /** 預覽：這份備份匯入後會發生什麼（不寫任何資料） */
  planImport(backup: Backup): ImportPlan {
    return planImport(backup, {
      index: this.deps.index,
      builtinKana: this.builtinKana,
      builtinKeys: this.builtinKeys,
      custom: this.state.words,
      canStoreWords: !!this.repo?.supportsWords,
    });
  }

  /** 套用匯入：先加單詞（依內容去重，重複匯入也安全），再累加統計（backupId 防重複） */
  async applyImport(backup: Backup, plan: ImportPlan = this.planImport(backup)): Promise<ImportSummary> {
    const repo = this.repo;
    if (!repo) throw new Error('資料層尚未就緒');
    const stats: StatsMap = { ...plan.builtinStats };
    const addStat = (key: string, s?: { right: number; wrong: number }) => {
      if (!s || s.right + s.wrong === 0) return;
      const cur = stats[key] ?? { right: 0, wrong: 0 };
      stats[key] = { right: cur.right + s.right, wrong: cur.wrong + s.wrong };
    };

    const added: CustomWord[] = [];
    for (const a of plan.add) {
      const w: CustomWord = { ...a.word, id: this.newId() };
      added.push(w);
      addStat('c:' + w.id, a.stats?.word);
      addStat('ck:' + w.id, a.stats?.kanji);
    }
    for (const e of plan.existing) {
      addStat('c:' + e.id, e.stats?.word);
      addStat('ck:' + e.id, e.stats?.kanji);
    }

    if (added.length) {
      this.apply([...added, ...this.state.words], { error: '' });
      for (const w of added) {
        this.background(repo.saveWord(w, true), () => this.apply(lose(this.state.words, w.id)), `「${w.kana}」儲存失敗，已還原`);
      }
    }

    let alreadyImported = false;
    let pending = false;
    const hasStats = Object.keys(stats).length > 0 || plan.best > 0;
    if (hasStats) {
      const wait = new Promise<'pending'>((r) => setTimeout(() => r('pending'), this.deps.importWaitMs ?? IMPORT_WAIT_MS));
      const imp = repo.importStats(backup.backupId, stats, plan.best);
      imp.catch((e) => console.error(e)); // 超過等待時間後才失敗的情況不要變成未處理的 rejection
      const result = await Promise.race([imp, wait]);
      if (result === 'already-applied') alreadyImported = true;
      else {
        pending = result === 'pending';
        this.deps.quiz.addStats(stats, plan.best);
      }
    }
    return {
      addedWords: added.length,
      existingWords: plan.existing.length,
      skipped: plan.skipped,
      statKeys: alreadyImported ? 0 : Object.keys(stats).length,
      droppedStatKeys: plan.droppedStatKeys,
      wordsIgnoredBecauseLoggedOut: plan.wordsIgnoredBecauseLoggedOut,
      alreadyImported,
      pending,
    };
  }
}
