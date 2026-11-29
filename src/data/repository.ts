import type { CustomWord, Settings, StatsMap } from '../core/types';

export interface UserData {
  settings: Settings;
  stats: StatsMap;
  /** 最高連續（各裝置取最大值後的結果） */
  best: number;
  /** 雲端已有設定文件（登入合併時，雲端有設定就以雲端為準） */
  hasSettings?: boolean;
}

/**
 * 使用者資料的唯一出入口。UI 與狀態管理只依賴這個介面，
 * 未登入用 LocalRepository，登入後換成 Firestore 實作。
 * 寫入方法一律「增量」：不回傳需要等待的結果，UI 先樂觀更新。
 */
export interface Repository {
  load(): Promise<UserData>;
  /** 只寫有變動的欄位 */
  saveSettings(patch: Partial<Settings>): Promise<void>;
  /** 對單一題目累加一次答對／答錯 */
  recordAnswer(key: string, ok: boolean): Promise<void>;
  /** 回報目前最高連續；實作端負責「只增不減」 */
  reportBest(n: number): Promise<void>;
  clearStats(): Promise<void>;

  /** 能不能存自訂單詞（未登入的本機資料層不行） */
  readonly supportsWords: boolean;
  listWords(): Promise<CustomWord[]>;
  /** id 由呼叫端產生；isNew 時才寫建立時間 */
  saveWord(word: CustomWord, isNew: boolean): Promise<void>;
  /** 刪除單詞，連同它的練習統計 */
  deleteWord(id: string): Promise<void>;
  /**
   * 匯入備份的統計（累加）。同一個 backupId 只會生效一次，重複匯入回傳 already-applied。
   */
  importStats(backupId: string, stats: StatsMap, best: number): Promise<'applied' | 'already-applied'>;
}
