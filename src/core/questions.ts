import { buildAnswers } from './answers';
import { classifyWord } from './classify';
import { tokenize, toHira } from './kana';
import type { CustomWord, KanaIndex, Question, Settings, WordEntry } from './types';

export function buildKanaQuestions(index: KanaIndex): Question[] {
  const qs: Question[] = [];
  for (const it of index.items) {
    const base = { kind: 'kana' as const, kanji: null, zh: '', ans: it.ans, canon: it.ans[0]!, group: it.group };
    qs.push({ ...base, key: 'hira' + it.hira, s: 'hira', show: it.hira, text: it.hira });
    qs.push({ ...base, key: 'kata' + it.hira, s: 'kata', show: it.kata, text: it.kata });
  }
  return qs;
}

/** 單詞題；含不支援字元時回傳 null。自訂單詞以 id 當 key，統計與內建分開。 */
export function buildWordQuestion(
  w: WordEntry | CustomWord,
  index: KanaIndex,
): Question | null {
  const toks = tokenize(w.script === 'kata' ? toHira(w.kana) : w.kana, index);
  if (!toks) return null;
  const { ans, canon } = buildAnswers(toks, index);
  const id = 'id' in w ? w.id : undefined;
  return {
    key: id ? 'c:' + id : 'w:' + w.kana,
    kind: 'word',
    s: w.script,
    show: w.kana,
    text: w.kana,
    kanji: w.kanji,
    zh: w.zh,
    ans,
    canon,
    group: classifyWord(toks, index),
    ...(id ? { custom: true } : {}),
  };
}

export function buildWordQuestions(words: (WordEntry | CustomWord)[], index: KanaIndex): Question[] {
  const qs: Question[] = [];
  for (const w of words) {
    const q = buildWordQuestion(w, index);
    if (q) qs.push(q);
  }
  return qs;
}

/** 「顯示漢字」題：只收有漢字寫法的詞 */
export function buildKanjiQuestions(wordQs: Question[]): Question[] {
  return wordQs
    .filter((q) => q.kanji)
    .map((q) => ({
      ...q,
      key: q.custom ? 'ck:' + q.key.slice(2) : 'wk:' + q.text,
      kind: 'kanji' as const,
      show: q.kanji!,
    }));
}

export interface QuestionBank {
  kana: Question[];
  word: Question[];
  kanji: Question[];
}
export function buildBank(index: KanaIndex, words: (WordEntry | CustomWord)[]): QuestionBank {
  const word = buildWordQuestions(words, index);
  return { kana: buildKanaQuestions(index), word, kanji: buildKanjiQuestions(word) };
}

/** 依設定挑出目前的題目池 */
export function selectPool(bank: QuestionBank, s: Settings): Question[] {
  const inGroups = (q: Question) => s.groups.includes(q.group);
  const inScript = (q: Question) => s.script === 'both' || q.s === s.script;
  if (s.mode === 'kana') return bank.kana.filter((q) => inGroups(q) && inScript(q));
  if (s.wshow === 'kanji') return bank.kanji.filter(inGroups);
  return bank.word.filter((q) => inGroups(q) && inScript(q));
}
