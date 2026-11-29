const env = import.meta.env;
/** 必要的 Firebase 設定都有才啟用；沒設定時網站以未登入模式運作 */
export const firebaseConfigured = Boolean(
  env.VITE_FIREBASE_API_KEY && env.VITE_FIREBASE_AUTH_DOMAIN && env.VITE_FIREBASE_PROJECT_ID && env.VITE_FIREBASE_APP_ID,
);
