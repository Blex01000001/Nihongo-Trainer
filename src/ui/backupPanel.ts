import { MAX_BACKUP_BYTES, parseBackup, type Backup, type ImportPlan } from '../core/backup';
import type { ImportSummary, WordsStore } from '../state/words';

const $ = <T extends HTMLElement = HTMLElement>(id: string): T => document.getElementById(id) as T;
const li = (text: string, cls = '') => Object.assign(document.createElement('li'), { textContent: text, className: cls });
const p = (text: string, cls = '') => Object.assign(document.createElement('p'), { textContent: text, className: cls });

const pad = (n: number) => String(n).padStart(2, '0');
export const backupFileName = (d: Date) =>
  `nihongo-trainer-backup-${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}.json`;

/** 備份區：匯出 JSON、匯入 JSON（先預覽，確認後才寫入） */
export function mountBackup(store: WordsStore): void {
  const msg = $('backupMsg');
  const preview = $('importPreview');
  const file = $<HTMLInputElement>('importFile');

  const say = (text: string, kind: '' | 'good' | 'bad' = '') => {
    msg.textContent = text;
    msg.className = 'muted backup-msg' + (kind ? ' ' + kind : '');
    msg.hidden = !text;
  };
  const closePreview = () => {
    preview.hidden = true;
    preview.replaceChildren();
    file.value = '';
  };

  $('exportBtn').addEventListener('click', () => {
    const now = new Date();
    const backup = store.exportBackup(now);
    const url = URL.createObjectURL(new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json' }));
    const a = Object.assign(document.createElement('a'), { href: url, download: backupFileName(now) });
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    say(`已匯出：${backup.words.length} 個自訂單詞、${Object.keys(backup.stats).length} 題統計`, 'good');
  });

  $('importBtn').addEventListener('click', () => file.click());

  file.addEventListener('change', async () => {
    const f = file.files?.[0];
    if (!f) return;
    say('');
    if (f.size > MAX_BACKUP_BYTES) {
      closePreview();
      return say('檔案太大（上限約 2 MB）', 'bad');
    }
    const parsed = parseBackup(await f.text());
    if (!parsed.ok) {
      closePreview();
      return say(parsed.error, 'bad');
    }
    showPreview(parsed.backup, store.planImport(parsed.backup));
  });

  function showPreview(backup: Backup, plan: ImportPlan) {
    const lines: HTMLElement[] = [p('匯入內容：')];
    const ul = document.createElement('ul');
    ul.append(
      li(`新增單詞：${plan.add.length} 個`),
      li(`內容相同、不重複新增：${plan.existing.length} 個`),
      li(`統計累加：${Object.keys(plan.builtinStats).length} 題（內建）` + (plan.add.length + plan.existing.length ? '＋自訂單詞的統計' : '')),
    );
    if (plan.skipped.length) ul.append(li(`略過：${plan.skipped.length} 個（${plan.skipped.slice(0, 3).map((s) => `${s.label}：${s.reason}`).join('；')}${plan.skipped.length > 3 ? '…' : ''}）`, 'warn'));
    if (plan.droppedStatKeys) ul.append(li(`${plan.droppedStatKeys} 題統計在目前版本找不到對應題目，會略過`));
    lines.push(ul);
    if (plan.wordsIgnoredBecauseLoggedOut) lines.push(p(`目前未登入，${plan.wordsIgnoredBecauseLoggedOut} 個自訂單詞不會匯入（登入後再匯入一次即可）。`, 'warn'));
    lines.push(p('統計是「累加」，匯入後無法單獨復原。同一份備份重複匯入不會重複累加。'));
    const row = document.createElement('div');
    row.className = 'wf-actions';
    const ok = Object.assign(document.createElement('button'), { type: 'button', className: 'primary', textContent: '確認匯入' });
    const cancel = Object.assign(document.createElement('button'), { type: 'button', textContent: '取消' });
    row.append(ok, cancel);
    lines.push(row);
    preview.replaceChildren(...lines);
    preview.hidden = false;
    cancel.addEventListener('click', () => {
      closePreview();
      say('已取消匯入');
    });
    ok.addEventListener('click', async () => {
      ok.disabled = true;
      ok.textContent = '匯入中…';
      try {
        const s = await store.applyImport(backup, plan);
        closePreview();
        say(summaryText(s), s.alreadyImported ? '' : 'good');
      } catch (e) {
        console.error(e);
        closePreview();
        say('匯入失敗，請稍後再試', 'bad');
      }
    });
    ok.focus();
  }
}

function summaryText(s: ImportSummary): string {
  const parts: string[] = [];
  if (s.alreadyImported) parts.push('這份備份已經匯入過，統計沒有重複累加');
  else parts.push(`統計已累加 ${s.statKeys} 題`);
  parts.push(`新增單詞 ${s.addedWords} 個`);
  if (s.existingWords) parts.push(`${s.existingWords} 個內容相同`);
  if (s.skipped.length) parts.push(`略過 ${s.skipped.length} 個`);
  if (s.pending) parts.push('目前連線較慢，連線後會自動同步');
  return '匯入完成：' + parts.join('，');
}
