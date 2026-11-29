import { initializeApp, type FirebaseApp } from 'firebase/app';
import { connectAuthEmulator, getAuth, GoogleAuthProvider, signInWithCredential, type Auth } from 'firebase/auth';
import {
  connectFirestoreEmulator,
  initializeFirestore,
  persistentLocalCache,
  persistentMultipleTabManager,
  type Firestore,
} from 'firebase/firestore';

export interface FirebaseHandles {
  app: FirebaseApp;
  auth: Auth;
  db: Firestore;
}

const env = import.meta.env;
const config = {
  apiKey: env.VITE_FIREBASE_API_KEY,
  authDomain: env.VITE_FIREBASE_AUTH_DOMAIN,
  projectId: env.VITE_FIREBASE_PROJECT_ID,
  storageBucket: env.VITE_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: env.VITE_FIREBASE_MESSAGING_SENDER_ID,
  appId: env.VITE_FIREBASE_APP_ID,
};

import { firebaseConfigured } from './config';

let handles: FirebaseHandles | null = null;
export function getFirebase(): FirebaseHandles | null {
  if (!firebaseConfigured) return null;
  if (!handles) {
    const app = initializeApp(config);
    const auth = getAuth(app);
    // 離線快取：沒網路也能讀寫，恢復連線後自動同步；多個分頁共用
    const db = initializeFirestore(app, {
      localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }),
    });
    // 本機端對端測試用：VITE_FIREBASE_EMULATOR=true 時連到 Firebase Emulator（正式建置不設定）
    if (env.VITE_FIREBASE_EMULATOR === 'true') {
      connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true });
      connectFirestoreEmulator(db, '127.0.0.1', 8080);
      // 端對端測試用：不經彈窗，直接用 Emulator 的模擬 Google 憑證登入
      (window as unknown as Record<string, unknown>).__e2eSignIn = (email: string) =>
        signInWithCredential(
          auth,
          GoogleAuthProvider.credential(JSON.stringify({ sub: email, email, email_verified: true, display_name: email.split('@')[0] })),
        );
    }
    handles = { app, auth, db };
  }
  return handles;
}
