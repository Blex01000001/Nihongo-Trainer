import './styles/main.css';
import kanaJson from '../data/kana.json';
import wordsJson from '../data/words.json';
import { buildKanaIndex } from './core/kana';
import { buildBank } from './core/questions';
import type { KanaData, WordEntry } from './core/types';
import { LocalRepository } from './data/localRepository';
import { Quiz } from './state/quiz';
import { mountApp } from './ui/app';

async function start() {
  const index = buildKanaIndex(kanaJson as KanaData);
  const bank = buildBank(index, wordsJson as WordEntry[]);
  const repo = new LocalRepository();
  const data = await repo.load();
  mountApp(new Quiz({ repo, bank, data }));
}
void start();
