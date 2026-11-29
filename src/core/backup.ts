import { contentKey, validateCustomWord } from './customWord';
import type { CustomWord, KanaIndex, Script, StatCount, StatsMap, WordEntry } from './types';

export const BACKUP_APP = 'nihongo-trainer';
export const BACKUP_VERSION = 1;
export const MAX_BACKUP_BYTES = 2_000_000;
const MAX_WORDS = 2000;
const MAX_STAT_KEYS = 5000;
const MAX_COUNT = 1_000_000_000;

/** 匯出檔中，單詞自己帶著它的統計（自訂單詞的題目 key 含 id，換帳號就不通用） */
export interface BackupWord extends WordEntry {
  stats?: { word?: StatCount; kanji?: StatCount };
}
export interface Backup {
  app: typeof BACKUP_APP;
  version: number;
  exportedAt: string;
  /** 防重複匯入用的唯一代號 */
  backupId: string;
  best: number;
  /** 內建題目的統計 */
  stats: StatsMap;
  words: BackupWord[];
}

const isCustomKey = (k: string) => k.startsWith('c:') || k.startsWith('ck:');

export function buildBackup(args: {
  stats: StatsMap;
  best: number;
  custom: readonly CustomWord[];
  backupId: string;
  now?: Date;
}): Backup {
  const stats: StatsMap = {};
  for (const [k, v] of Object.entries(args.stats)) {
    if (!isCustomKey(k) && v.right + v.wrong > 0) stats[k] = { right: v.right, wrong: v.wrong };
  }
  const words: BackupWord[] = args.custom.map((w) => {
    const b: BackupWord = { kana: w.kana, kanji: w.kanji, zh: w.zh, script: w.script };
    const sw = args.stats['c:' + w.id];
    const sk = args.stats['ck:' + w.id];
    const st: NonNullable<BackupWord['stats']> = {};
    if (sw && sw.right + sw.wrong > 0) st.word = { right: sw.right, wrong: sw.wrong };
    if (sk && sk.right + sk.wrong > 0) st.kanji = { right: sk.right, wrong: sk.wrong };
    if (st.word || st.kanji) b.stats = st;
    return b;
  });
  return {
    app: BACKUP_APP,
    version: BACKUP_VERSION,
    exportedAt: (args.now ?? new Date()).toISOString(),
    backupId: args.backupId,
    best: Math.max(0, args.best),
    stats,
    words,
  };
}

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const isCount = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= MAX_COUNT;

function parseCount(v: unknown): StatCount | null {
  if (!isObj(v) || !isCount(v.right) || !isCount(v.wrong)) return null;
  return { right: v.right, wrong: v.wrong };
}

export type ParseResult = { ok: true; backup: Backup } | { ok: false; error: string };

/** 讀入匯入檔的文字；整份檔案結構不對就整個拒絕，不做半套匯入 */
export function parseBackup(text: string): ParseResult {
  if (text.length > MAX_BACKUP_BYTES) return { ok: false, error: '檔案太大（上限約 2 MB）' };
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return { ok: false, error: '不是有效的 JSON 檔案' };
  }
  if (!isObj(raw) || raw.app !== BACKUP_APP) return { ok: false, error: '這不是「假名練習」的備份檔' };
  if (raw.version !== BACKUP_VERSION) return { ok: false, error: `不支援的備份版本（${String(raw.version)}）` };
  if (typeof raw.backupId !== 'string' || !raw.backupId || raw.backupId.length > 80 || /[/\s]/.test(raw.backupId)) {
    return { ok: false, error: '備份檔缺少有效的備份代號' };
  }
  if (!isCount(raw.best)) return { ok: false, error: '備份檔的最高連續格式不正確' };
  if (!isObj(raw.stats) || !Array.isArray(raw.words)) return { ok: false, error: '備份檔缺少統計或單詞資料' };
  if (Object.keys(raw.stats).length > MAX_STAT_KEYS) return { ok: false, error: '統計筆數過多' };
  if (raw.words.length > MAX_WORDS) return { ok: false, error: `單詞過多（上限 ${MAX_WORDS}）` };

  const stats: StatsMap = {};
  for (const [k, v] of Object.entries(raw.stats)) {
    const c = parseCount(v);
    if (!c) return { ok: false, error: `統計「${k.slice(0, 30)}」格式不正確` };
    if (k.length > 100 || k.includes('/')) return { ok: false, error: '統計的題目代號不正確' };
    stats[k] = c;
  }

  const words: BackupWord[] = [];
  for (const [i, w] of raw.words.entries()) {
    if (!isObj(w) || typeof w.kana !== 'string' || typeof w.zh !== 'string' || (w.kanji !== null && typeof w.kanji !== 'string') || (w.script !== 'hira' && w.script !== 'kata')) {
      return { ok: false, error: `第 ${i + 1} 個單詞格式不正確` };
    }
    const bw: BackupWord = { kana: w.kana, kanji: w.kanji as string | null, zh: w.zh, script: w.script as Script };
    if (w.stats !== undefined) {
      if (!isObj(w.stats)) return { ok: false, error: `第 ${i + 1} 個單詞的統計格式不正確` };
      const st: NonNullable<BackupWord['stats']> = {};
      for (const f of ['word', 'kanji'] as const) {
        if (w.stats[f] === undefined) continue;
        const c = parseCount(w.stats[f]);
        if (!c) return { ok: false, error: `第 ${i + 1} 個單詞的統計格式不正確` };
        st[f] = c;
      }
      bw.stats = st;
    }
    words.push(bw);
  }
  return {
    ok: true,
    backup: { app: BACKUP_APP, version: BACKUP_VERSION, exportedAt: typeof raw.exportedAt === 'string' ? raw.exportedAt : '', backupId: raw.backupId, best: raw.best, stats, words },
  };
}

// ── 匯入計畫（純函式，不寫任何資料）──

export interface ImportContext {
  index: KanaIndex;
  builtinKana: ReadonlySet<string>;
  /** 內建題目的 key；備份裡不認得的 key 會略過 */
  builtinKeys: ReadonlySet<string>;
  custom: readonly CustomWord[];
  /** 是否能存自訂單詞（未登入時只匯入統計） */
  canStoreWords: boolean;
}
export interface PlannedAdd {
  word: WordEntry;
  stats?: BackupWord['stats'];
}
export interface ImportPlan {
  add: PlannedAdd[];
  /** 內容相同、已存在的自訂單詞：不新增，只把統計累加到既有的 id */
  existing: { id: string; stats?: BackupWord['stats'] }[];
  skipped: { label: string; reason: string }[];
  builtinStats: StatsMap;
  droppedStatKeys: number;
  best: number;
  wordsIgnoredBecauseLoggedOut: number;
}

export function planImport(backup: Backup, ctx: ImportContext): ImportPlan {
  const plan: ImportPlan = {
    add: [], existing: [], skipped: [], builtinStats: {}, droppedStatKeys: 0, best: backup.best, wordsIgnoredBecauseLoggedOut: 0,
  };
  for (const [k, v] of Object.entries(backup.stats)) {
    if (ctx.builtinKeys.has(k) && v.right + v.wrong > 0) plan.builtinStats[k] = v;
    else if (!ctx.builtinKeys.has(k)) plan.droppedStatKeys++;
  }

  if (!ctx.canStoreWords) {
    plan.wordsIgnoredBecauseLoggedOut = backup.words.length;
    return plan;
  }

  const byContent = new Map(ctx.custom.map((w) => [contentKey(w), w.id]));
  const planned: CustomWord[] = []; // 本次準備新增的（用暫時 id 參與重複檢查）
  const plannedByContent = new Map<string, PlannedAdd>();
  for (const bw of backup.words) {
    const label = bw.kana.slice(0, 30);
    const key = contentKey({ ...bw, kana: bw.kana.trim(), kanji: bw.kanji?.trim() || null, zh: bw.zh.trim() });
    const existingId = byContent.get(key);
    if (existingId) {
      plan.existing.push({ id: existingId, stats: bw.stats });
      continue;
    }
    const dupInBackup = plannedByContent.get(key);
    if (dupInBackup) {
      // 備份檔內自己重複：統計合併到第一筆
      for (const f of ['word', 'kanji'] as const) {
        const s = bw.stats?.[f];
        if (!s) continue;
        const cur = (dupInBackup.stats ??= {})[f] ?? { right: 0, wrong: 0 };
        dupInBackup.stats[f] = { right: cur.right + s.right, wrong: cur.wrong + s.wrong };
      }
      continue;
    }
    const v = validateCustomWord(
      { kana: bw.kana, kanji: bw.kanji ?? '', zh: bw.zh },
      { index: ctx.index, builtinKana: ctx.builtinKana, custom: [...ctx.custom, ...planned] },
    );
    if (!v.ok) {
      plan.skipped.push({ label, reason: v.errors[0]! });
      continue;
    }
    const add: PlannedAdd = { word: v.word, ...(bw.stats ? { stats: structuredClone(bw.stats) } : {}) };
    plan.add.push(add);
    planned.push({ ...v.word, id: `planned-${planned.length}` });
    plannedByContent.set(contentKey(v.word), add);
  }
  return plan;
}
