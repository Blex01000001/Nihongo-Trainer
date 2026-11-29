// 一次性轉換：把 legacy/kana-quiz.html 的假名表與單詞庫轉成 data/*.json
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const html = fs.readFileSync(path.join(root, 'legacy/kana-quiz.html'), 'utf8');
const block = html.slice(html.indexOf('const DATA'), html.indexOf('const toKata'));
const { DATA, WORDS_HIRA, WORDS_KATA } = new Function(`${block}; return { DATA, WORDS_HIRA, WORDS_KATA };`)();

const groups = {};
for (const [g, str] of Object.entries(DATA)) {
  groups[g] = str.split('|').map((e) => {
    const [hira, r] = e.split(' ');
    return { hira, romaji: r.split('/') };
  });
}

const words = [];
for (const e of WORDS_HIRA) {
  const [kana, kanji, zh] = e.split(' ');
  words.push({ kana, kanji: kanji === '-' ? null : kanji, zh, script: 'hira' });
}
for (const e of WORDS_KATA) {
  const [kana, zh] = e.split(' ');
  words.push({ kana, kanji: null, zh, script: 'kata' });
}

fs.writeFileSync(path.join(root, 'data/kana.json'), JSON.stringify({ groups }, null, 2) + '\n');
fs.writeFileSync(
  path.join(root, 'data/words.json'),
  '[\n' + words.map((w) => '  ' + JSON.stringify(w)).join(',\n') + '\n]\n',
);
console.log('kana', Object.values(groups).flat().length, 'words', words.length);
