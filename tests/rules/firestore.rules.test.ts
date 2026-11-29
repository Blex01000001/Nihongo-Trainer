import { assertFails, assertSucceeds, initializeTestEnvironment, type RulesTestEnvironment } from '@firebase/rules-unit-testing';
import * as fs from 'firebase/firestore';
import fsSync from 'node:fs';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { planMerge } from '../../src/core/merge';
import { FirebaseRepository } from '../../src/data/firebaseRepository';

/** 需要 Firestore emulator：npm run test:rules（沒有 emulator 時整組略過） */
const hostPort = process.env.FIRESTORE_EMULATOR_HOST;
const d = describe.skipIf(!hostPort);

d('firestore.rules（emulator）', () => {
  let env: RulesTestEnvironment;
  beforeAll(async () => {
    const [host, port] = hostPort!.split(':');
    env = await initializeTestEnvironment({
      projectId: 'demo-nihongo',
      firestore: { rules: fsSync.readFileSync('firestore.rules', 'utf8'), host, port: Number(port) },
    });
  });
  afterAll(() => env?.cleanup());
  beforeEach(() => env.clearFirestore());

  const me = () => env.authenticatedContext('u1').firestore() as unknown as fs.Firestore;
  const other = () => env.authenticatedContext('u2').firestore() as unknown as fs.Firestore;
  const anon = () => env.unauthenticatedContext().firestore() as unknown as fs.Firestore;
  const ref = (db: fs.Firestore, ...p: string[]) => fs.doc(db, 'users', 'u1', ...p);

  describe('存取權限', () => {
    it('本人可讀寫自己的資料', async () => {
      await assertSucceeds(fs.setDoc(ref(me(), 'settings', 'main'), { mode: 'word', pause: 650 }));
      await assertSucceeds(fs.getDoc(ref(me(), 'settings', 'main')));
      await assertSucceeds(fs.setDoc(ref(me(), 'stats', 'hiraあ'), { right: fs.increment(1) }, { merge: true }));
      await assertSucceeds(fs.getDocs(fs.collection(me(), 'users', 'u1', 'stats')));
    });
    it('別人與未登入者讀寫都被拒', async () => {
      await assertSucceeds(fs.setDoc(ref(me(), 'stats', 'a'), { right: 1 }));
      for (const db of [other(), anon()]) {
        await assertFails(fs.getDoc(ref(db, 'stats', 'a')));
        await assertFails(fs.setDoc(ref(db, 'stats', 'a'), { right: 99 }));
        await assertFails(fs.deleteDoc(ref(db, 'stats', 'a')));
        await assertFails(fs.getDocs(fs.collection(db, 'users', 'u1', 'stats')));
      }
    });
    it('其他路徑一律拒絕', async () => {
      await assertFails(fs.setDoc(fs.doc(me(), 'users', 'u1', 'foo', 'bar'), { a: 1 }));
      await assertFails(fs.setDoc(fs.doc(me(), 'public', 'x'), { a: 1 }));
      await assertFails(fs.setDoc(fs.doc(me(), 'users', 'u1'), { a: 1 }));
    });
  });

  describe('資料驗證', () => {
    it('統計：非負整數；不允許多餘欄位、負數、小數、超長 key', async () => {
      await assertSucceeds(fs.setDoc(ref(me(), 'stats', 'a'), { right: 3, wrong: 0 }));
      await assertFails(fs.setDoc(ref(me(), 'stats', 'b'), { right: -1 }));
      await assertFails(fs.setDoc(ref(me(), 'stats', 'c'), { right: 1.5 }));
      await assertFails(fs.setDoc(ref(me(), 'stats', 'd'), { right: 1, evil: 'x' }));
      await assertFails(fs.setDoc(ref(me(), 'stats', 'k'.repeat(101)), { right: 1 }));
    });
    it('increment 累加後的結果也要通過驗證', async () => {
      await assertSucceeds(fs.setDoc(ref(me(), 'stats', 'a'), { right: 1 }));
      await assertSucceeds(fs.setDoc(ref(me(), 'stats', 'a'), { right: fs.increment(5) }, { merge: true }));
      expect((await fs.getDoc(ref(me(), 'stats', 'a'))).data()?.right).toBe(6);
      await assertFails(fs.setDoc(ref(me(), 'stats', 'a'), { right: fs.increment(-100) }, { merge: true }));
    });
    it('設定：只接受合法值', async () => {
      await assertSucceeds(fs.setDoc(ref(me(), 'settings', 'main'), { mode: 'kana', script: 'both', groups: ['basic'], pause: -1, wshow: 'kanji', showZh: false }));
      await assertFails(fs.setDoc(ref(me(), 'settings', 'main'), { mode: 'x' }));
      await assertFails(fs.setDoc(ref(me(), 'settings', 'main'), { pause: 777 }));
      await assertFails(fs.setDoc(ref(me(), 'settings', 'main'), { showZh: 'yes' }));
      await assertFails(fs.setDoc(ref(me(), 'settings', 'main'), { hack: 1 }));
    });
    it('最高連續：byDevice 必須是 map', async () => {
      await assertSucceeds(fs.setDoc(ref(me(), 'settings', 'best'), { byDevice: { a: 3 } }, { merge: true }));
      await assertSucceeds(fs.setDoc(ref(me(), 'settings', 'best'), { byDevice: { b: 9 } }, { merge: true }));
      await assertFails(fs.setDoc(ref(me(), 'settings', 'best'), { byDevice: 5 }));
    });
    it('自訂單詞：欄位與長度', async () => {
      const ok = { kana: 'ねこ', kanji: '猫', zh: '貓', script: 'hira' };
      await assertSucceeds(fs.setDoc(ref(me(), 'words', 'w1'), ok));
      await assertSucceeds(fs.setDoc(ref(me(), 'words', 'w2'), { ...ok, kanji: null }));
      await assertFails(fs.setDoc(ref(me(), 'words', 'w3'), { ...ok, kana: '' }));
      await assertFails(fs.setDoc(ref(me(), 'words', 'w4'), { ...ok, kana: 'あ'.repeat(31) }));
      await assertFails(fs.setDoc(ref(me(), 'words', 'w5'), { ...ok, script: 'x' }));
      await assertFails(fs.setDoc(ref(me(), 'words', 'w6'), { ...ok, extra: 1 }));
      await assertFails(fs.setDoc(ref(me(), 'words', 'w7'), { kana: 'ねこ', zh: '貓', script: 'hira' }));
    });
  });

  describe('合併上傳標記', () => {
    it('只能新建，不能覆寫、不能刪', async () => {
      await assertSucceeds(fs.setDoc(ref(me(), 'imports', 'm-0'), { at: fs.serverTimestamp(), count: 1 }));
      await assertFails(fs.setDoc(ref(me(), 'imports', 'm-0'), { at: fs.serverTimestamp(), count: 1 }));
      await assertFails(fs.deleteDoc(ref(me(), 'imports', 'm-0')));
      await assertFails(fs.setDoc(ref(me(), 'imports', 'x'), { at: 1, count: 1, extra: true }));
    });
    it('標記已存在時整個 batch 被拒：統計完全不會重複累加（原子）', async () => {
      const db = me();
      const mk = () => {
        const b = fs.writeBatch(db);
        b.set(ref(db, 'stats', 'a'), { right: fs.increment(5) }, { merge: true });
        b.set(ref(db, 'imports', 'm-0'), { at: fs.serverTimestamp(), count: 1 });
        return b;
      };
      await assertSucceeds(mk().commit());
      await assertFails(mk().commit());
      expect((await fs.getDoc(ref(db, 'stats', 'a'))).data()?.right).toBe(5);
    });
  });

  describe('FirebaseRepository 對真實規則', () => {
    const repo = (db: fs.Firestore, device = 'devA') => new FirebaseRepository(db, 'u1', device, fs);
    it('作答、設定、最高連續、載入', async () => {
      const r = repo(me());
      await r.recordAnswer('hiraあ', true);
      await r.recordAnswer('hiraあ', true);
      await r.recordAnswer('hiraあ', false);
      await r.saveSettings({ mode: 'word', pause: 1000 });
      await r.reportBest(7);
      await repo(me(), 'devB').reportBest(11);
      const d = await r.load();
      expect(d.stats).toEqual({ hiraあ: { right: 2, wrong: 1 } });
      expect(d.settings).toMatchObject({ mode: 'word', pause: 1000 });
      expect(d.best).toBe(11);
      expect(d.hasSettings).toBe(true);
    });
    it('applyMerge：累加、重送回 already-applied（驗證真實錯誤碼）', async () => {
      const r = repo(me());
      await r.recordAnswer('a', true);
      const plan = planMerge('m1', { stats: { a: { right: 4, wrong: 1 }, b: { right: 0, wrong: 2 } }, best: 6, settings: { pause: 300 } }, true);
      expect(await r.applyMerge(plan)).toBe('applied');
      expect(await r.applyMerge(plan)).toBe('already-applied');
      const d = await r.load();
      expect(d.stats).toEqual({ a: { right: 5, wrong: 1 }, b: { right: 0, wrong: 2 } });
      expect(d.best).toBe(6);
      expect(d.settings.pause).toBe(300);
      expect(await r.isMerged('m1')).toBe(true);
    });
    it('clearStats 清除統計與最高連續', async () => {
      const r = repo(me());
      await r.recordAnswer('a', true); await r.reportBest(3);
      await r.clearStats();
      const d = await r.load();
      expect(d.stats).toEqual({});
      expect(d.best).toBe(0);
    });
    it('自訂單詞：新增、編輯（含漢字改回 null）、列出、刪除（連同統計）', async () => {
      const r = repo(me());
      const w = { id: 'w1', kana: 'さる', kanji: '猿', zh: '猴', script: 'hira' as const };
      await r.saveWord(w, true);
      await r.saveWord({ id: 'w2', kana: 'カメ', kanji: null, zh: '烏龜', script: 'kata' }, true);
      await r.saveWord({ ...w, zh: '猴子', kanji: null }, false);
      expect((await r.listWords()).map((x) => [x.id, x.zh, x.kanji]).sort()).toEqual([['w1', '猴子', null], ['w2', '烏龜', null]]);
      await r.recordAnswer('c:w1', true);
      await r.recordAnswer('ck:w1', false);
      await r.recordAnswer('c:w2', true);
      await r.deleteWord('w1');
      expect((await r.listWords()).map((x) => x.id)).toEqual(['w2']);
      expect(Object.keys((await r.load()).stats)).toEqual(['c:w2']);
    });
    it('importStats：真實規則下重複匯入同一份不會重複累加', async () => {
      const r = repo(me());
      expect(await r.importStats('B1', { 'hiraあ': { right: 3, wrong: 1 } }, 5)).toBe('applied');
      expect(await r.importStats('B1', { 'hiraあ': { right: 3, wrong: 1 } }, 5)).toBe('already-applied');
      const d = await r.load();
      expect(d.stats).toEqual({ hiraあ: { right: 3, wrong: 1 } });
      expect(d.best).toBe(5);
    });
    it('規則擋下不合法的單詞（直接寫入）', async () => {
      await assertFails(repo(me()).saveWord({ id: 'bad', kana: 'あ'.repeat(31), kanji: null, zh: 'x', script: 'hira' }, true));
      await assertFails(repo(me()).saveWord({ id: 'bad2', kana: 'あ', kanji: null, zh: '', script: 'hira' }, true));
    });
    it('別人的 uid 完全讀不到', async () => {
      await repo(me()).recordAnswer('a', true);
      await expect(repo(other()).load()).rejects.toThrow();
    });
  });
});
