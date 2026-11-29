import './styles/main.css';
import kanaJson from '../data/kana.json';
import wordsJson from '../data/words.json';
import { buildKanaIndex } from './core/kana';
import { buildBank } from './core/questions';
import type { KanaData, WordEntry } from './core/types';
import { firebaseConfigured } from './data/config';
import { getDeviceId } from './data/deviceId';
import { LocalRepository } from './data/localRepository';
import { Quiz } from './state/quiz';
import { Session } from './state/session';
import { mountApp } from './ui/app';
import { mountHeader } from './ui/header';

async function start() {
  const index = buildKanaIndex(kanaJson as KanaData);
  const bank = buildBank(index, wordsJson as WordEntry[]);
  const local = new LocalRepository();
  const quiz = new Quiz({ repo: local, bank, data: await local.load() });
  mountApp(quiz);

  // Firebase 模組只在有設定時才載入；沒設定就是純本機版
  let boot: typeof import('./data/firebaseBoot') | null = null;
  if (firebaseConfigured) boot = await import('./data/firebaseBoot').catch(() => null);
  const fb = boot?.createFirebase(getDeviceId()) ?? null;

  const session = new Session({
    auth: fb?.auth ?? null,
    local,
    createRemote: fb?.createRemote ?? (() => { throw new Error('Firebase 未設定'); }),
    quiz,
  });
  mountHeader(session);
  session.start();
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') void session.refresh();
  });
}
void start();
