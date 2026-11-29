import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS, type Settings } from '../src/core/types';
import { Quiz } from '../src/state/quiz';
import { bank } from './helpers';
import { manualScheduler, MemoryRepository } from './fakes';

function setup(settings: Partial<Settings> = {}, stats = {}, best = 0, rng: () => number = () => 0) {
  const repo = new MemoryRepository({ settings: { ...DEFAULT_SETTINGS, ...settings }, stats, best });
  const sched = manualScheduler();
  const quiz = new Quiz({ repo, bank, data: await0(repo), rng, schedule: sched.schedule });
  return { repo, sched, quiz };
}
const await0 = (r: MemoryRepository) => structuredClone(r.data);
const ans = (q: Quiz) => q.view().cur!.canon;
const wrong = (q: Quiz) => (ans(q) === 'zzz' ? 'qqq' : 'zzz');

describe('作答流程', () => {
  it('即時判斷：輸入等於正確拼音就算答對，不必按 Enter', () => {
    const { quiz, repo } = setup();
    const key = quiz.view().cur!.key;
    quiz.typing(ans(quiz).slice(0, -1) || 'x'); // 未完成不算（單字母拼音例外）
    quiz.typing(ans(quiz));
    const v = quiz.view();
    expect(v.result).toBe('good');
    expect(v.answer).toMatch(/^答對 /);
    expect(repo.calls).toContain(`answer:${key}:true`);
  });
  it('接受別的寫法（し → si）', () => {
    let n = 0;
    const { quiz } = setup({ groups: ['basic'], script: 'hira' }, {}, 0, () => ((n = (n + 0.137) % 1)));
    let guard = 0;
    while (quiz.view().cur?.text !== 'し' && guard++ < 500) quiz.next();
    expect(quiz.view().cur?.text).toBe('し');
    quiz.typing('si');
    expect(quiz.view().result).toBe('good');
  });
  it('答錯：顯示正確答案；需按 Enter 才進下一題，輸入框鎖定', () => {
    const { quiz } = setup();
    const before = quiz.view().seq;
    quiz.submit(wrong(quiz));
    const v = quiz.view();
    expect(v.result).toBe('bad');
    expect(v.answer).toMatch(/^正確答案：/);
    expect(v.streak).toBe(0);
    expect(quiz.handleKey('a')).toBe(false); // 答錯時只認 Enter
    expect(quiz.view().seq).toBe(before);
    expect(quiz.handleKey('Enter')).toBe(true);
    expect(quiz.view().seq).toBe(before + 1);
  });
  it('「不會」= 答錯並顯示答案；空白送出不處理', () => {
    const { quiz } = setup();
    quiz.submit('   ');
    expect(quiz.view().revealed).toBe(false);
    quiz.skip();
    expect(quiz.view().result).toBe('bad');
  });
  it('已揭曉時再按確認 = 下一題', () => {
    const { quiz } = setup();
    quiz.skip();
    const seq = quiz.view().seq;
    quiz.submit('');
    expect(quiz.view().seq).toBe(seq + 1);
  });
});

describe('答對後停頓', () => {
  it('依設定時間自動跳題', () => {
    const { quiz, sched } = setup({ pause: 650 });
    quiz.typing(ans(quiz));
    expect(sched.pending().map((t) => t.ms)).toEqual([650]);
    const seq = quiz.view().seq;
    sched.runAll();
    expect(quiz.view().seq).toBe(seq + 1);
    expect(quiz.view().revealed).toBe(false);
  });
  it('提早按 Enter 後，舊的計時器不會跳過新題', () => {
    const { quiz, sched } = setup({ pause: 1000 });
    quiz.typing(ans(quiz));
    quiz.handleKey('Enter');
    quiz.typing(ans(quiz)); // 新題也答對
    const seq = quiz.view().seq;
    sched.runAll(); // 只有新題的計時器會生效
    expect(quiz.view().seq).toBe(seq + 1);
  });
  it('按任意鍵：任何非修飾鍵都繼續，並提示', () => {
    const { quiz, sched } = setup({ pause: -1 });
    quiz.typing(ans(quiz));
    expect(quiz.view().answer).toContain('按任意鍵繼續');
    expect(sched.pending()).toHaveLength(0);
    const seq = quiz.view().seq;
    for (const k of ['Shift', 'Control', 'Alt', 'Meta', 'CapsLock', 'Tab']) expect(quiz.handleKey(k)).toBe(false);
    expect(quiz.handleKey('a', { ctrl: true })).toBe(false);
    expect(quiz.handleKey('a', { repeat: true })).toBe(false);
    expect(quiz.view().seq).toBe(seq);
    expect(quiz.handleKey('x')).toBe(true);
    expect(quiz.view().seq).toBe(seq + 1);
  });
  it('按任意鍵只適用於答對；答錯仍要 Enter', () => {
    const { quiz } = setup({ pause: -1 });
    quiz.skip();
    expect(quiz.handleKey('x')).toBe(false);
    expect(quiz.handleKey('Enter')).toBe(true);
  });
});

describe('統計', () => {
  it('連續答對、最高連續、正確率、題數', () => {
    const { quiz, repo } = setup();
    expect(quiz.view().accuracy).toBe('-');
    quiz.typing(ans(quiz)); quiz.next();
    quiz.typing(ans(quiz)); quiz.next();
    quiz.skip(); quiz.next();
    quiz.typing(ans(quiz));
    const v = quiz.view();
    expect({ streak: v.streak, best: v.best, total: v.total, accuracy: v.accuracy }).toEqual({
      streak: 1, best: 2, total: 4, accuracy: '75%',
    });
    expect(repo.calls.filter((c) => c.startsWith('best:'))).toEqual(['best:1', 'best:2']);
  });
  it('從已存的紀錄開始，最高連續保留', () => {
    const { quiz } = setup({}, {}, 9);
    expect(quiz.view().best).toBe(9);
    expect(quiz.view().streak).toBe(0);
  });
  it('常錯清單與清除紀錄', () => {
    const { quiz, repo } = setup();
    quiz.skip();
    expect(quiz.view().weak).toHaveLength(1);
    quiz.resetStats();
    const v = quiz.view();
    expect(v.weak).toHaveLength(0);
    expect(v.best).toBe(0);
    expect(v.total).toBe(0);
    expect(repo.calls).toContain('clear');
  });
});

describe('設定', () => {
  it('變更範圍會重算題目池並換題、寫入資料層', () => {
    const { quiz, repo } = setup();
    expect(quiz.view().poolCount).toBe(92);
    const seq = quiz.view().seq;
    quiz.updateSettings({ groups: ['basic', 'yoon'] });
    expect(quiz.view().poolCount).toBe((46 + 33) * 2);
    expect(quiz.view().seq).toBe(seq + 1);
    expect(repo.calls.some((c) => c.startsWith('settings:'))).toBe(true);
  });
  it('單詞模式：標籤、中文提示、作答後顯示漢字與中文', () => {
    const { quiz } = setup({ mode: 'word', script: 'hira', showZh: true });
    let v = quiz.view();
    expect(v.tag).toBe('單詞・平假名');
    expect(v.meaning).toBe(v.cur!.zh);
    quiz.updateSettingsQuiet({ showZh: false });
    expect(quiz.view().meaning).toBe('');
    quiz.typing(v.cur!.canon);
    v = quiz.view();
    expect(v.meaning).toBe((v.cur!.kanji ? v.cur!.kanji + '　' : '') + v.cur!.zh); // 即使關閉提示，作答後仍顯示
  });
  it('顯示漢字模式', () => {
    const { quiz } = setup({ mode: 'word', wshow: 'kanji' });
    const v = quiz.view();
    expect(v.tag).toBe('單詞・漢字');
    expect(v.show).toBe(v.cur!.kanji);
  });
  it('範圍沒有題目時顯示提示、不會當掉', () => {
    const { quiz } = setup({ groups: [] });
    const v = quiz.view();
    expect(v.cur).toBeNull();
    expect(v.show).toBe('—');
    expect(v.tag).toContain('沒有題目');
    quiz.typing('a'); quiz.submit('a'); quiz.skip();
    expect(quiz.handleKey('Enter')).toBe(false);
  });
  it('不連續出同一題', () => {
    const { quiz } = setup();
    let last = quiz.view().cur!.key;
    for (let i = 0; i < 50; i++) { quiz.next(); const k = quiz.view().cur!.key; expect(k).not.toBe(last); last = k; }
  });
});
