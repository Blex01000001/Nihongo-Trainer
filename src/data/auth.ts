import {
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  signInWithRedirect,
  signOut as fbSignOut,
  type Auth,
} from 'firebase/auth';

export interface AuthUser {
  uid: string;
  name: string;
  photoURL: string | null;
}

/** 登入服務介面；UI 與 Session 只依賴這個，測試可用假的 */
export interface AuthService {
  /** 訂閱登入狀態（立即以目前狀態呼叫一次，之後每次變化都呼叫） */
  onChange(cb: (user: AuthUser | null) => void): () => void;
  signIn(): Promise<void>;
  signOut(): Promise<void>;
}

export class GoogleAuthService implements AuthService {
  constructor(private auth: Auth) {}

  onChange(cb: (user: AuthUser | null) => void): () => void {
    return onAuthStateChanged(this.auth, (u) =>
      cb(u ? { uid: u.uid, name: u.displayName || u.email || '已登入', photoURL: u.photoURL } : null),
    );
  }

  async signIn(): Promise<void> {
    const provider = new GoogleAuthProvider();
    try {
      await signInWithPopup(this.auth, provider);
    } catch (e) {
      const code = (e as { code?: string }).code;
      // 彈窗被擋（常見於手機瀏覽器）→ 改用整頁轉址；結果由 onChange 收到
      if (code === 'auth/popup-blocked' || code === 'auth/operation-not-supported-in-this-environment') {
        await signInWithRedirect(this.auth, provider);
        return;
      }
      // 使用者自己關掉視窗不算錯誤
      if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') return;
      throw e;
    }
  }

  async signOut(): Promise<void> {
    await fbSignOut(this.auth);
  }
}
