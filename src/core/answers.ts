import type { KanaIndex, Question } from './types';

/** ん 後面接這些開頭的拼音時，必須寫 nn 或 n'，否則會與下一個音節混淆 */
const N_NEEDS_DOUBLE = /^[aiueoyn]/;

/**
 * 由假名序列自動產生單詞所有可接受的拼音（各假名拼音的笛卡兒積）。
 * canon 為標準答案（每個假名取第一種寫法）。
 */
export function buildAnswers(
  toks: string[],
  index: KanaIndex,
): { ans: string[]; canon: string } {
  let answers = [''];
  let canon = '';
  toks.forEach((t, i) => {
    let opts = index.map[t]!.ans;
    if (t === 'ん') {
      const nextTok = toks[i + 1];
      const nextAns = nextTok ? index.map[nextTok]!.ans[0]! : '';
      opts = N_NEEDS_DOUBLE.test(nextAns) ? ['nn', "n'"] : ['n', 'nn'];
    }
    canon += opts[0]!;
    answers = answers.flatMap((a) => opts.map((o) => a + o));
  });
  return { ans: [...new Set(answers)], canon };
}

export const normalizeInput = (s: string): string => s.trim().toLowerCase();

export function isCorrect(q: Pick<Question, 'ans'>, input: string): boolean {
  const v = normalizeInput(input);
  return v !== '' && q.ans.includes(v);
}
