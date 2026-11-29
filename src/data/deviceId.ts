const KEY = 'nihongo-trainer-device';

/** 這台裝置的固定代號（最高連續每台各寫各的欄位用）；儲存不可用時退回本次執行有效的隨機值 */
export function getDeviceId(storage: Pick<Storage, 'getItem' | 'setItem'> | null = safeStorage()): string {
  try {
    const cur = storage?.getItem(KEY);
    if (cur) return cur;
    const id = crypto.randomUUID();
    storage?.setItem(KEY, id);
    return id;
  } catch {
    return crypto.randomUUID();
  }
}
function safeStorage() {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}
