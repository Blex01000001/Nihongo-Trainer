import { DEFAULT_SETTINGS, type Group, type Settings } from './types';

export const PAUSES = [0, 300, 650, 1000, 1500, 2500, -1] as const;
const GROUPS: Group[] = ['basic', 'dakuten', 'yoon'];

/** 把不可信的資料（localStorage／雲端）整理成合法設定，缺的欄位用預設值 */
export function sanitizeSettings(raw: unknown): Settings {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const d = DEFAULT_SETTINGS;
  return {
    mode: r.mode === 'word' || r.mode === 'kana' ? r.mode : d.mode,
    script: r.script === 'hira' || r.script === 'kata' || r.script === 'both' ? r.script : d.script,
    groups: Array.isArray(r.groups) ? GROUPS.filter((g) => (r.groups as unknown[]).includes(g)) : [...d.groups],
    pause: typeof r.pause === 'number' && (PAUSES as readonly number[]).includes(r.pause) ? r.pause : d.pause,
    wshow: r.wshow === 'kanji' || r.wshow === 'kana' ? r.wshow : d.wshow,
    showZh: typeof r.showZh === 'boolean' ? r.showZh : d.showZh,
  };
}
