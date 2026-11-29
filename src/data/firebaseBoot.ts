import * as firestoreApi from 'firebase/firestore';
import { GoogleAuthService, type AuthService } from './auth';
import { getFirebase } from './firebase';
import { FirebaseRepository } from './firebaseRepository';

/** 把 Firebase 實體接成 Session 需要的 auth 與資料層工廠（只有這裡同時碰到 SDK 與應用程式） */
export function createFirebase(deviceId: string): {
  auth: AuthService;
  createRemote: (uid: string) => FirebaseRepository;
} | null {
  const h = getFirebase();
  if (!h) return null;
  return {
    auth: new GoogleAuthService(h.auth),
    createRemote: (uid) => new FirebaseRepository(h.db, uid, deviceId, firestoreApi),
  };
}
