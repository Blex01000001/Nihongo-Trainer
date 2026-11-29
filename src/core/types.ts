export type Group = 'basic' | 'dakuten' | 'yoon';
export type Script = 'hira' | 'kata';
export type Mode = 'kana' | 'word';
export type WordShow = 'kana' | 'kanji';

export interface KanaEntry {
  hira: string;
  romaji: string[];
}
export interface KanaData {
  groups: Record<Group, KanaEntry[]>;
}
export interface WordEntry {
  kana: string;
  kanji: string | null;
  zh: string;
  script: Script;
}
/** 自訂單詞：多一個 id（Firestore 文件 id） */
export interface CustomWord extends WordEntry {
  id: string;
}

export interface KanaItem {
  group: Group;
  hira: string;
  kata: string;
  ans: string[];
}
export interface KanaIndex {
  items: KanaItem[];
  /** 平假名（含單一假名）→ 項目 */
  map: Record<string, KanaItem>;
}

export type QuestionKind = 'kana' | 'word' | 'kanji';
export interface Question {
  key: string;
  kind: QuestionKind;
  s: Script;
  /** 畫面上顯示的題目 */
  show: string;
  /** 假名寫法 */
  text: string;
  kanji: string | null;
  zh: string;
  /** 所有可接受的拼音 */
  ans: string[];
  /** 標準答案（顯示用） */
  canon: string;
  group: Group;
  custom?: boolean;
}

export interface Settings {
  mode: Mode;
  script: Script | 'both';
  groups: Group[];
  /** 答對後停頓毫秒；-1 = 按任意鍵 */
  pause: number;
  wshow: WordShow;
  showZh: boolean;
}
export const DEFAULT_SETTINGS: Settings = {
  mode: 'kana',
  script: 'both',
  groups: ['basic'],
  pause: 650,
  wshow: 'kana',
  showZh: true,
};

export interface StatCount {
  right: number;
  wrong: number;
}
export type StatsMap = Record<string, StatCount>;
