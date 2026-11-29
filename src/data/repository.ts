import type { Settings, StatsMap } from '../core/types';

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
}
