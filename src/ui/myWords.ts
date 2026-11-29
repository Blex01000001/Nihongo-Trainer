import type { CustomWord } from '../core/types';
import type { Session } from '../state/session';
import type { WordsStore } from '../state/words';

const $ = <T extends HTMLElement = HTMLElement>(id: string): T => document.getElementById(id) as T;

/** 「我的單詞」管理區：新增、編輯、刪除。只在網站有啟用登入時顯示。 */
export function mountMyWords(store: WordsStore, session: Session): void {
  const form = $<HTMLFormElement>('wordForm');
  const kana = $<HTMLInputElement>('wKana');
  const kanji = $<HTMLInputElement>('wKanji');
  const zh = $<HTMLInputElement>('wZh');
  const submitBtn = $('wordSubmit');
  const cancelBtn = $('wordCancel');
  const msg = $('wordMsg');
  const list = $('wordList');
  let editingId: string | null = null;
  /** 兩段式刪除：第一次按變成「確定刪除」，3 秒內再按才刪 */
  let armedId: string | null = null;
  let armTimer: ReturnType<typeof setTimeout> | null = null;

  const showErrors = (errors: string[]) => {
    msg.replaceChildren(...errors.map((e) => Object.assign(document.createElement('li'), { textContent: e })));
    msg.hidden = errors.length === 0;
  };
  const resetForm = () => {
    editingId = null;
    form.reset();
    showErrors([]);
    submitBtn.textContent = '新增';
    cancelBtn.hidden = true;
  };
  const disarm = () => {
    armedId = null;
    if (armTimer) clearTimeout(armTimer);
    armTimer = null;
  };

  function item(w: CustomWord): HTMLLIElement {
    const li = document.createElement('li');
    li.className = 'word-item' + (w.id === editingId ? ' editing' : '');
    const text = document.createElement('div');
    text.className = 'word-text';
    const k = Object.assign(document.createElement('span'), { className: 'word-kana', textContent: w.kana });
    k.lang = 'ja';
    text.append(k);
    if (w.kanji) {
      const kj = Object.assign(document.createElement('span'), { className: 'word-kanji', textContent: w.kanji });
      kj.lang = 'ja';
      text.append(kj);
    }
    text.append(Object.assign(document.createElement('span'), { className: 'word-zh', textContent: w.zh }));

    const btns = document.createElement('div');
    btns.className = 'word-btns';
    const edit = Object.assign(document.createElement('button'), { type: 'button', className: 'mini', textContent: '編輯' });
    edit.setAttribute('aria-label', `編輯 ${w.kana}`);
    edit.addEventListener('click', () => {
      disarm();
      editingId = w.id;
      kana.value = w.kana;
      kanji.value = w.kanji ?? '';
      zh.value = w.zh;
      showErrors([]);
      submitBtn.textContent = '儲存';
      cancelBtn.hidden = false;
      render();
      kana.focus();
      form.scrollIntoView({ block: 'nearest' });
    });
    const del = Object.assign(document.createElement('button'), {
      type: 'button',
      className: 'mini danger',
      textContent: armedId === w.id ? '確定刪除' : '刪除',
    });
    del.setAttribute('aria-label', `刪除 ${w.kana}`);
    del.addEventListener('click', () => {
      if (armedId !== w.id) {
        disarm();
        armedId = w.id;
        armTimer = setTimeout(() => {
          disarm();
          render();
        }, 3000);
        render();
        return;
      }
      disarm();
      if (editingId === w.id) resetForm();
      store.remove(w.id);
    });
    btns.append(edit, del);
    li.append(text, btns);
    return li;
  }

  function render() {
    const st = store.getState();
    const avail = session.getState().available;
    $('myWords').hidden = !avail;
    form.hidden = !st.supported;
    $('myWordsHint').hidden = st.supported;
    $('myWordsCount').textContent = st.supported ? `${st.words.length} 個` : '';
    list.replaceChildren(...st.words.map(item));
    if (st.error) showErrors([st.error]);
  }

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const input = { kana: kana.value, kanji: kanji.value, zh: zh.value };
    const r = editingId ? store.update(editingId, input) : store.add(input);
    if (!r.ok) return showErrors(r.errors);
    resetForm();
    kana.focus();
  });
  cancelBtn.addEventListener('click', () => {
    resetForm();
    render();
  });
  // 輸入時清掉舊的錯誤訊息
  for (const el of [kana, kanji, zh]) el.addEventListener('input', () => !msg.hidden && showErrors([]));

  store.subscribe(render);
  session.subscribe(render);
  render();
}
