import { describe, expect, it, vi } from 'vitest';
import type { AuthService, AuthUser } from '../src/data/auth';
import { FirebaseRepository } from '../src/data/firebaseRepository';
import { LocalRepository } from '../src/data/localRepository';
import { Quiz } from '../src/state/quiz';
import { Session } from '../src/state/session';
import { WordsStore } from '../src/state/words';
import { FakeFirestore } from './fakeFirestore';
import { MemoryStorage } from './fakes';
import { bank, index, words as builtinWords } from './helpers';

const U1: AuthUser = { uid: 'u1', name: 'Tester', photoURL: null };
const tick = async () => { for (let i = 0; i < 20; i++) await new Promise((r) => setTimeout(r, 0)); };

class FakeAuth implements AuthService {
  cb: ((u: AuthUser | null) => void) | null = null;
  onChange(cb: (u: AuthUser | null) => void) { this.cb = cb; cb(null); return () => { this.cb = null; }; }
  async signIn() { this.cb?.(U1); }
  async signOut() { this.cb?.(null); }
  emit(u: AuthUser | null) { this.cb?.(u); }
}

async function setup(opts: { storage?: MemoryStorage; fs?: FakeFirestore } = {}) {
  const storage = opts.storage ?? new MemoryStorage();
  const fs = opts.fs ?? new FakeFirestore();
  const local = new LocalRepository(storage);
  const quiz = new Quiz({ repo: local, bank, data: await local.load(), rng: () => 0 });
  const auth = new FakeAuth();
  const remotes: FirebaseRepository[] = [];
  const session = new Session({
    auth, local, quiz,
    createRemote: (uid) => { const r = new FirebaseRepository({} as never, uid, 'devA', fs.api()); remotes.push(r); return r; },
  });
  session.start();
  await tick();
  return { storage, fs, local, quiz, auth, session, remotes };
}
const stat = (fs: FakeFirestore, key: string) => fs.docs.get(`users/u1/stats/${key}`);

describe('未登入', () => {
  it('作答寫在本機暫存，沒有 Firebase 時登入區也可隱藏', async () => {
    const { quiz, local } = await setup();
    quiz.skip();
    await tick();
    expect(Object.keys((await local.load()).stats)).toHaveLength(1);
    const noFb = new Session({ auth: null, local, quiz, createRemote: () => { throw new Error('x'); } });
    expect(noFb.getState().available).toBe(false);
  });
});

describe('登入後合併本機暫存', () => {
  async function withLocal(set: (l: LocalRepository) => Promise<void>, fs = new FakeFirestore()) {
    const storage = new MemoryStorage();
    const l = new LocalRepository(storage);
    await set(l);
    return setup({ storage, fs });
  }
  const seed = async (l: LocalRepository) => {
    await l.recordAnswer('hiraあ', true); await l.recordAnswer('hiraあ', true); await l.recordAnswer('hiraい', false);
    await l.reportBest(5); await l.saveSettings({ pause: 300 });
  };

  it('累加上傳到雲端，成功後清除本機暫存', async () => {
    const { auth, fs, storage, quiz, session } = await withLocal(seed);
    await fs.api().setDoc({ path: 'users/u1/stats/hiraあ' } as never, { right: 10 }, { merge: true });
    auth.emit(U1);
    await tick();
    expect(stat(fs, 'hiraあ')).toMatchObject({ right: 12 });
    expect(stat(fs, 'hiraい')).toMatchObject({ wrong: 1 });
    expect(fs.docs.get('users/u1/settings/best')).toEqual({ byDevice: { devA: 5 } });
    expect(storage.getItem('nihongo-trainer-v1')).toBeNull();
    expect(quiz.view().best).toBe(5);
    expect(session.getState()).toMatchObject({ merging: false, error: '', loading: false });
  });
  it('登入後的作答直接寫雲端，本機不再累積', async () => {
    const { auth, fs, storage, quiz } = await withLocal(seed);
    auth.emit(U1); await tick();
    quiz.typing(quiz.view().cur!.canon);
    await tick();
    const total = [...fs.docs.entries()].filter(([k]) => k.includes('/stats/')).reduce((n, [, v]) => n + ((v.right as number) ?? 0), 0);
    expect(total).toBe(3); // 本機的 2 次答對 + 剛答對的 1 次
    expect(storage.getItem('nihongo-trainer-v1')).toBeNull();
  });
  it('雲端已有設定 → 以雲端為準，不上傳本機設定', async () => {
    const fs = new FakeFirestore();
    fs.docs.set('users/u1/settings/main', { pause: 2500, mode: 'word' });
    const { auth, quiz } = await withLocal(seed, fs);
    auth.emit(U1); await tick();
    expect(quiz.view().settings).toMatchObject({ pause: 2500, mode: 'word' });
    expect(fs.docs.get('users/u1/settings/main')).toEqual({ pause: 2500, mode: 'word' });
  });
  it('雲端沒有設定 → 上傳本機設定', async () => {
    const { auth, fs, quiz } = await withLocal(seed);
    auth.emit(U1); await tick();
    expect(quiz.view().settings.pause).toBe(300);
    expect(fs.docs.get('users/u1/settings/main')?.pause).toBe(300);
  });
  it('上傳失敗：本機暫存保留；下次登入用同一個 mergeId 重試，沒有重複累加', async () => {
    const fs = new FakeFirestore();
    const { auth, storage, session, quiz } = await withLocal(seed, fs);
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    fs.failNextCommit = Object.assign(new Error('net'), { code: 'unavailable' });
    auth.emit(U1); await tick();
    expect(session.getState().error).toContain('尚未上傳');
    expect(storage.getItem('nihongo-trainer-v1')).not.toBeNull();
    expect(quiz.view().weak.length).toBeGreaterThan(0); // 畫面仍顯示合併後的結果
    const id = JSON.parse(storage.getItem('nihongo-trainer-v1')!).mergeId;
    auth.emit(null); await tick();
    auth.emit(U1); await tick();
    expect(JSON.parse(storage.getItem('nihongo-trainer-v1') ?? '{}').mergeId ?? id).toBe(id);
    expect(stat(fs, 'hiraあ')).toMatchObject({ right: 2 });
    expect(stat(fs, 'hiraい')).toMatchObject({ wrong: 1 });
    expect(storage.getItem('nihongo-trainer-v1')).toBeNull();
    err.mockRestore();
  });
  it('上傳其實成功、只是清除前被中斷：再登入只清除，不會重複累加', async () => {
    const fs = new FakeFirestore();
    const { auth, storage, local } = await withLocal(seed, fs);
    auth.emit(U1); await tick();
    // 模擬「雲端已收到、本機沒清掉」：把剛剛的本機資料原樣寫回（同一個 mergeId）
    const mergeId = [...fs.docs.keys()].find((k) => k.includes('/imports/'))!.split('/').pop()!.replace(/-0$/, '');
    storage.setItem('nihongo-trainer-v1', JSON.stringify({ settings: { pause: 300 }, stats: { 'hiraあ': { right: 2, wrong: 0 }, 'hiraい': { right: 0, wrong: 1 } }, best: 5, mergeId }));
    auth.emit(null); await tick();
    auth.emit(U1); await tick();
    expect(stat(fs, 'hiraあ')).toMatchObject({ right: 2 });
    expect(storage.getItem('nihongo-trainer-v1')).toBeNull();
    void local;
  });
  it('本機沒有資料：直接使用雲端資料', async () => {
    const fs = new FakeFirestore();
    fs.docs.set('users/u1/stats/hiraう', { right: 4, wrong: 1 });
    fs.docs.set('users/u1/settings/best', { byDevice: { x: 8, y: 3 } });
    const { auth, quiz } = await setup({ fs });
    auth.emit(U1); await tick();
    expect(quiz.view().best).toBe(8);
    expect(fs.commits).toBe(0);
  });
});

describe('登出、競態、重新載入', () => {
  it('登出後回到乾淨的本機狀態', async () => {
    const { auth, fs, quiz, storage } = await setup();
    fs.docs.set('users/u1/stats/hiraう', { right: 4, wrong: 1 });
    auth.emit(U1); await tick();
    auth.emit(null); await tick();
    expect(quiz.view().best).toBe(0);
    expect(quiz.view().weak).toHaveLength(0);
    quiz.skip(); await tick();
    expect(storage.getItem('nihongo-trainer-v1')).not.toBeNull();
    expect(fs.docs.get('users/u1/stats/hiraう')).toEqual({ right: 4, wrong: 1 }); // 雲端不受影響
  });
  it('載入中又登出：舊的載入結果不會被套用', async () => {
    const { auth, quiz, fs, session } = await setup();
    fs.docs.set('users/u1/settings/best', { byDevice: { x: 99 } });
    auth.emit(U1);
    auth.emit(null);
    await tick();
    expect(quiz.view().best).toBe(0);
    expect(session.getState().user).toBeNull();
  });
  it('雲端載入失敗：維持本機並顯示訊息', async () => {
    const { fs, quiz, session, auth } = await setup();
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    const api = fs.api();
    api.getDocs = async () => { throw new Error('boom'); };
    const s2 = new Session({ auth, local: new LocalRepository(new MemoryStorage()), quiz, createRemote: (uid) => new FirebaseRepository({} as never, uid, 'd', api) });
    s2.start(); await tick();
    auth.emit(U1); await tick();
    expect(s2.getState().error).toContain('無法載入');
    expect(s2.getState().loading).toBe(false);
    void session; err.mockRestore();
  });
  it('回到頁面時套用其他裝置的統計與最高連續', async () => {
    const { auth, fs, quiz, session } = await setup();
    auth.emit(U1); await tick();
    fs.docs.set('users/u1/stats/hiraう', { right: 1, wrong: 5 });
    fs.docs.set('users/u1/settings/best', { byDevice: { other: 12 } });
    await session.refresh();
    expect(quiz.view().best).toBe(12);
  });
  it('其他裝置改了設定 → 回到頁面時套用並換題；沒改就不打斷目前的題目', async () => {
    const { auth, fs, quiz, session } = await setup();
    auth.emit(U1); await tick();
    const seq = quiz.view().seq;
    await session.refresh();
    expect(quiz.view().seq).toBe(seq);
    fs.docs.set('users/u1/settings/main', { mode: 'word' });
    await session.refresh();
    expect(quiz.view().settings.mode).toBe('word');
    expect(quiz.view().seq).toBe(seq + 1);
  });
  it('重新載入期間有新作答就略過，不蓋掉剛作答的結果', async () => {
    const { auth, fs, quiz, session } = await setup();
    auth.emit(U1); await tick();
    fs.docs.set('users/u1/settings/best', { byDevice: { other: 50 } });
    const p = session.refresh();
    quiz.skip(); // 載入進行中作答
    await p;
    expect(quiz.view().best).toBe(0);
  });
  it('未登入時 refresh 什麼都不做', async () => {
    const { session, quiz } = await setup();
    const seq = quiz.view().seq;
    await session.refresh();
    expect(quiz.view().seq).toBe(seq);
  });
});

describe('登入與自訂單詞', () => {
  it('登入後載入雲端的自訂單詞並進題庫；登出後清空', async () => {
    const storage = new MemoryStorage();
    const fs = new FakeFirestore();
    fs.docs.set('users/u1/words/w1', { kana: 'さる', kanji: '猿', zh: '猴', script: 'hira' });
    const local = new LocalRepository(storage);
    const quiz = new Quiz({ repo: local, bank, data: await local.load(), rng: () => 0 });
    const store = new WordsStore({ index, builtin: builtinWords, quiz });
    await store.attach(local);
    const auth = new FakeAuth();
    const session = new Session({ auth, local, quiz, words: store, createRemote: (uid) => new FirebaseRepository({} as never, uid, 'd', fs.api()) });
    session.start(); await tick();
    expect(store.getState().supported).toBe(false);
    const base = quiz.view().poolCount;
    auth.emit(U1); await tick();
    expect(store.getState().supported).toBe(true);
    expect(store.getState().words.map((w) => w.kana)).toEqual(['さる']);
    // 新增一個，寫到雲端該使用者底下
    expect(store.add({ kana: 'かめ', kanji: '亀', zh: '烏龜' }).ok).toBe(true);
    await tick();
    expect(fs.docs.get([...fs.docs.keys()].find((k) => k.startsWith('users/u1/words/') && k !== 'users/u1/words/w1')!)).toMatchObject({ kana: 'かめ' });
    auth.emit(null); await tick();
    expect(store.getState().words).toEqual([]);
    expect(store.getState().supported).toBe(false);
    expect(quiz.view().poolCount).toBe(base);
    void session;
  });
});
