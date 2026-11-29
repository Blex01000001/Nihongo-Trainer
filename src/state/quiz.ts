import { isCorrect } from '../core/answers';
import { selectPool, type QuestionBank } from '../core/questions';
import { mergeStats, questionLabel, weakList, type WeakItem } from '../core/stats';
import type { Question, Settings, StatsMap } from '../core/types';
import { pickQuestion } from '../core/weighting';
import type { Repository, UserData } from '../data/repository';

export interface QuizDeps {
  repo: Repository;
  bank: QuestionBank;
  data: UserData;
  rng?: () => number;
  /** 排程；回傳取消函式。測試時可注入假的。 */
  schedule?: (fn: () => void, ms: number) => () => void;
}

/** 畫面需要的全部資訊（唯讀快照） */
export interface QuizView {
  settings: Settings;
  /** 每換一題 +1；UI 據此清空輸入框、重新聚焦 */
  seq: number;
  cur: Question | null;
  revealed: boolean;
  result: 'good' | 'bad' | null;
  show: string;
  tag: string;
  meaning: string;
  answer: string;
  poolCount: number;
  streak: number;
  best: number;
  total: number;
  accuracy: string;
  weak: WeakItem[];
}

const defaultSchedule = (fn: () => void, ms: number) => {
  const id = setTimeout(fn, ms);
  return () => clearTimeout(id);
};

const MODIFIER_KEYS = ['Shift', 'Control', 'Alt', 'Meta', 'CapsLock', 'Tab'];

export class Quiz {
  private settings: Settings;
  private stats: StatsMap;
  private best: number;
  private streak = 0;
  private total = 0;
  private right = 0;
  private last = '';
  private seq = 0;
  private cur: Question | null = null;
  private revealed = false;
  private result: 'good' | 'bad' | null = null;
  private answer = '';
  private cancelTimer: (() => void) | null = null;
  private repo: Repository;
  private bank: QuestionBank;
  /** 已作答次數；Session 用來判斷重新載入期間有沒有新作答 */
  answered = 0;
  private listeners = new Set<() => void>();
  private rng: () => number;
  private schedule: (fn: () => void, ms: number) => () => void;

  constructor(deps: QuizDeps) {
    this.repo = deps.repo;
    this.bank = deps.bank;
    this.settings = { ...deps.data.settings, groups: [...deps.data.settings.groups] };
    this.stats = structuredClone(deps.data.stats);
    this.best = deps.data.best;
    this.rng = deps.rng ?? Math.random;
    this.schedule = deps.schedule ?? defaultSchedule;
    this.next();
  }

  subscribe(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }
  private emit() {
    this.listeners.forEach((f) => f());
  }
  /** 資料層寫入失敗不影響練習（UI 已樂觀更新） */
  private persist(p: Promise<unknown>) {
    p.catch((e) => console.error('資料寫入失敗', e));
  }

  private pool(): Question[] {
    return selectPool(this.bank, this.settings);
  }

  view(): QuizView {
    const { cur, settings } = this;
    const pool = this.pool();
    let meaning = '';
    if (cur && cur.kind !== 'kana') {
      if (this.revealed) meaning = (cur.kanji ? cur.kanji + '　' : '') + cur.zh;
      else if (settings.showZh) meaning = cur.zh;
    }
    let tag = '這個範圍沒有題目，請換一個範圍或文字';
    if (cur) {
      tag =
        (cur.kind === 'kanji'
          ? '單詞・漢字'
          : (cur.kind === 'word' ? '單詞・' : '') + (cur.s === 'hira' ? '平假名' : '片假名')) +
        (cur.custom ? '・自訂' : '');
    }
    return {
      settings: { ...settings, groups: [...settings.groups] },
      seq: this.seq,
      cur,
      revealed: this.revealed,
      result: this.result,
      show: cur ? cur.show : '—',
      tag,
      meaning,
      answer: this.answer,
      poolCount: pool.length,
      streak: this.streak,
      best: this.best,
      total: this.total,
      accuracy: this.total ? Math.round((this.right / this.total) * 100) + '%' : '-',
      weak: weakList(pool, this.stats),
    };
  }

  /** 出下一題（會取消尚未觸發的自動跳題） */
  next(): void {
    this.cancelTimer?.();
    this.cancelTimer = null;
    this.cur = pickQuestion(this.pool(), this.stats, this.last, this.rng);
    this.revealed = false;
    this.result = null;
    this.answer = '';
    this.seq++;
    if (this.cur) this.last = this.cur.key;
    this.emit();
  }

  /** 換資料層（登入／登出）：套用新的設定、統計、最高連續並換題；本次連續與題數保留 */
  attach(repo: Repository, data: UserData): void {
    this.repo = repo;
    this.settings = { ...data.settings, groups: [...data.settings.groups] };
    this.stats = structuredClone(data.stats);
    this.best = data.best;
    this.next();
  }

  /**
   * 套用重新載入的雲端資料（回到頁面時）。統計與最高連續一律更新；
   * 設定有變才套用並換題，沒變就不打斷目前的題目。
   */
  applyRemote(data: UserData): void {
    this.stats = structuredClone(data.stats);
    this.best = Math.max(this.best, data.best);
    if (JSON.stringify(data.settings) !== JSON.stringify(this.settings)) {
      this.settings = { ...data.settings, groups: [...data.settings.groups] };
      this.next();
    } else this.emit();
  }

  /** 目前的統計與最高連續（匯出備份用）；回傳複本 */
  snapshot(): { stats: StatsMap; best: number } {
    return { stats: structuredClone(this.stats), best: this.best };
  }

  /** 把匯入的統計累加進目前畫面（資料層已另外寫入）；最高連續取較大者 */
  addStats(stats: StatsMap, best: number): void {
    this.stats = mergeStats(this.stats, stats);
    this.best = Math.max(this.best, best);
    this.emit();
  }

  /**
   * 換題庫（自訂單詞新增／編輯／刪除、登入載入）。
   * 目前的題目若是被改掉或刪掉的自訂單詞就換題；原本沒有題目時重新出題。
   */
  setBank(bank: QuestionBank): void {
    this.bank = bank;
    const cur = this.cur;
    if (!cur) return this.next();
    if (cur.custom) {
      const q = [...bank.word, ...bank.kanji].find((x) => x.key === cur.key);
      if (!q || q.show !== cur.show || q.zh !== cur.zh || q.canon !== cur.canon) return this.next();
    }
    this.emit();
  }

  /** 設定變更：寫入資料層、重算題目池並換題 */
  updateSettings(patch: Partial<Settings>): void {
    this.settings = { ...this.settings, ...patch };
    this.persist(this.repo.saveSettings(patch));
    this.next();
  }
  /** 只改設定、不換題（停頓、中文提示） */
  updateSettingsQuiet(patch: Partial<Settings>): void {
    this.settings = { ...this.settings, ...patch };
    this.persist(this.repo.saveSettings(patch));
    this.emit();
  }

  private record(ok: boolean): void {
    const q = this.cur!;
    this.answered++;
    const st = this.stats[q.key] ?? { right: 0, wrong: 0 };
    this.stats[q.key] = ok ? { ...st, right: st.right + 1 } : { ...st, wrong: st.wrong + 1 };
    this.total++;
    if (ok) {
      this.right++;
      this.streak++;
      if (this.streak > this.best) {
        this.best = this.streak;
        this.persist(this.repo.reportBest(this.best));
      }
    } else this.streak = 0;
    this.persist(this.repo.recordAnswer(q.key, ok));
  }

  private reveal(ok: boolean): void {
    const q = this.cur!;
    this.revealed = true;
    this.result = ok ? 'good' : 'bad';
    this.answer = ok
      ? '答對 ' + questionLabel(q) + (this.settings.pause < 0 ? '　按任意鍵繼續' : '')
      : '正確答案：' + (q.kind === 'kana' ? q.ans.join(' / ') : questionLabel(q));
    if (ok && this.settings.pause >= 0) {
      this.cancelTimer = this.schedule(() => {
        if (this.cur === q && this.revealed && this.result === 'good') this.next();
      }, this.settings.pause);
    }
    this.emit();
  }

  /** 輸入內容改變：一旦等於正確拼音就立刻算對 */
  typing(value: string): void {
    if (!this.cur || this.revealed) return;
    if (isCorrect(this.cur, value)) {
      this.record(true);
      this.reveal(true);
    }
  }

  /** 按「確認」或 Enter：已揭曉就進下一題，否則判斷答案 */
  submit(value: string): void {
    if (!this.cur) return;
    if (this.revealed) return this.next();
    if (!value.trim()) return;
    const ok = isCorrect(this.cur, value);
    this.record(ok);
    this.reveal(ok);
  }

  skip(): void {
    if (!this.cur || this.revealed) return;
    this.record(false);
    this.reveal(false);
  }

  /**
   * 揭曉後的按鍵：答錯只認 Enter；答對且選了「按任意鍵」時，除修飾鍵外任何鍵都繼續。
   * 回傳 true 表示已處理（UI 應 preventDefault，避免該鍵輸入到下一題）。
   */
  handleKey(key: string, opts: { repeat?: boolean; ctrl?: boolean; meta?: boolean; alt?: boolean } = {}): boolean {
    if (!this.revealed || opts.repeat || opts.ctrl || opts.meta || opts.alt) return false;
    if (MODIFIER_KEYS.includes(key)) return false;
    if (key === 'Enter' || (this.result === 'good' && this.settings.pause < 0)) {
      this.next();
      return true;
    }
    return false;
  }

  resetStats(): void {
    this.stats = {};
    this.best = 0;
    this.streak = this.total = this.right = 0;
    this.persist(this.repo.clearStats());
    this.emit();
  }
}
