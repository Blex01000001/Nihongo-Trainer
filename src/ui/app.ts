import { questionLabel } from '../core/stats';
import type { Group, Mode, Script, WordShow } from '../core/types';
import type { Quiz, QuizView } from '../state/quiz';

const $ = <T extends HTMLElement = HTMLElement>(id: string): T => {
  const el = document.getElementById(id);
  if (!el) throw new Error(`找不到 #${id}`);
  return el as T;
};
const all = <T extends HTMLInputElement>(sel: string) => [...document.querySelectorAll<T>(sel)];

/** 把 Quiz 的狀態畫到頁面上，並把使用者操作轉成 Quiz 的呼叫 */
export function mountApp(quiz: Quiz): void {
  const input = $<HTMLInputElement>('input');
  const submitBtn = $<HTMLButtonElement>('submitBtn');
  let lastSeq = -1;
  let wasRevealed = false;

  function render(v: QuizView) {
    const s = v.settings;
    // 選項狀態
    all('#modes input').forEach((i) => (i.checked = i.value === s.mode));
    all('input[name="wshow"]').forEach((i) => (i.checked = i.value === s.wshow));
    $<HTMLInputElement>('showZh').checked = s.showZh;
    all('#scripts input').forEach((i) => (i.checked = i.value === s.script));
    all('#groups input').forEach((i) => (i.checked = s.groups.includes(i.value as Group)));
    all('#pauses input').forEach((i) => (i.checked = Number(i.value) === s.pause));
    $('wordOpts').hidden = s.mode !== 'word';
    $('scriptOpts').hidden = s.mode === 'word' && s.wshow === 'kanji';

    // 卡片
    $('card').className =
      'card' +
      (v.result ? (v.result === 'good' ? ' flash-good' : ' flash-bad') : '') +
      (s.mode === 'word' ? ' wordmode' : '');
    $('tag').textContent = v.tag;
    $('kana').textContent = v.show;
    $('meaning').textContent = v.meaning;
    $('answer').className = 'answer' + (v.result ? ' ' + v.result : '');
    $('answer').textContent = v.answer;
    input.disabled = v.revealed || !v.cur;
    submitBtn.textContent = v.revealed ? '下一題' : '確認';
    if (v.seq !== lastSeq) {
      lastSeq = v.seq;
      input.value = '';
      if (!v.revealed) input.focus();
    }
    if (v.revealed && !wasRevealed) submitBtn.focus();
    wasRevealed = v.revealed;

    // 統計
    $('poolInfo').textContent = v.poolCount + (s.mode === 'word' ? ' 個單詞' : ' 個字');
    $('sStreak').textContent = String(v.streak);
    $('sBest').textContent = String(v.best);
    $('sCount').textContent = String(v.total);
    $('sAcc').textContent = v.accuracy;

    // 常錯的字
    const weak = $('weak');
    weak.replaceChildren();
    for (const x of v.weak) {
      const d = document.createElement('div');
      d.textContent = x.q.show;
      const sm = document.createElement('small');
      sm.textContent = `${questionLabel(x.q)} 錯${x.wrong}`;
      d.appendChild(sm);
      weak.appendChild(d);
    }
    $('weakEmpty').hidden = v.weak.length > 0;
  }

  quiz.subscribe(() => render(quiz.view()));

  // 設定
  all('#modes input').forEach((i) =>
    i.addEventListener('change', () => quiz.updateSettings({ mode: i.value as Mode })),
  );
  all('input[name="wshow"]').forEach((i) =>
    i.addEventListener('change', () => quiz.updateSettings({ wshow: i.value as WordShow })),
  );
  all('#scripts input').forEach((i) =>
    i.addEventListener('change', () => quiz.updateSettings({ script: i.value as Script | 'both' })),
  );
  all('#groups input').forEach((i) =>
    i.addEventListener('change', () =>
      quiz.updateSettings({ groups: all('#groups input:checked').map((x) => x.value as Group) }),
    ),
  );
  all('#pauses input').forEach((i) =>
    i.addEventListener('change', () => {
      quiz.updateSettingsQuiet({ pause: Number(i.value) });
      input.focus();
    }),
  );
  $<HTMLInputElement>('showZh').addEventListener('change', (e) => {
    quiz.updateSettingsQuiet({ showZh: (e.target as HTMLInputElement).checked });
    input.focus();
  });

  // 作答
  $('form').addEventListener('submit', (e) => {
    e.preventDefault();
    quiz.submit(input.value);
  });
  input.addEventListener('input', (e) => {
    if ((e as InputEvent).isComposing) return;
    quiz.typing(input.value);
  });
  $('skipBtn').addEventListener('click', () => quiz.skip());
  $('resetBtn').addEventListener('click', () => quiz.resetStats());
  document.addEventListener('keydown', (e) => {
    // 我的單詞、備份區的操作（輸入、Enter 送出）不屬於練習，不可被「按任意鍵繼續」吃掉
    if ((e.target as HTMLElement | null)?.closest?.('[data-no-quiz-keys]')) return;
    if (quiz.handleKey(e.key, { repeat: e.repeat, ctrl: e.ctrlKey, meta: e.metaKey, alt: e.altKey })) {
      e.preventDefault();
    }
  });

  render(quiz.view());
}
