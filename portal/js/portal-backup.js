import { exportRecords, restoreRecords, syncProgress } from './portal-records.js?v=53';
import { downloadBlob } from '../../shared/app-kit.js';
import { gameStorage } from '../../shared/game-storage.js';

export function bindBackup() {
  const dialog = document.querySelector('#game-backup');
  const status = dialog.querySelector('[role=status]');
  const picker = dialog.querySelector('input[type=file]');
  const main = dialog.querySelector('#backup-main');
  const review = dialog.querySelector('#backup-review');
  const keep = dialog.querySelector('#backup-keep');
  const replace = dialog.querySelector('#backup-replace');
  const confirmOverwrite = dialog.querySelector('#backup-confirm');
  const difference = dialog.querySelector('#backup-difference');
  const explanation = difference.textContent;
  const load = dialog.querySelector('#backup-load');
  let pending;
  let selection = 0;
  const getStorage = () => {
    const s = gameStorage({ silent: true });
    if (!s) throw new DOMException('Storage blocked', 'SecurityError');
    return s;
  };
  function showError(error) {
    status.textContent = error instanceof SyntaxError ? '文件格式有误，请选择有效的 JSON 备份。'
      : error instanceof DOMException ? '无法读写，请检查文件和浏览器存储权限。' : error.message;
  }
  function showRestored({ added, skipped, replaced }) {
    status.textContent = replaced ? `已覆盖 ${replaced} 项，补充 ${added} 项。` :
      `已恢复 ${added} 项，保留本机已有记录 ${skipped} 项。`;
    syncProgress();
  }
  function reviewOverwrite(active) {
    // The original target becomes Cancel, so a double tap never overwrites.
    keep.hidden = active;
    confirmOverwrite.hidden = !active;
    replace.textContent = active ? '取消' : '使用备份';
    difference.textContent = active ? '覆盖后无法撤销。请核对上方场次。' : explanation;
  }
  function clearReview() {
    reviewOverwrite(false);
    selection++;
    pending = null;
    review.hidden = true;
    review.querySelector('tbody').replaceChildren();
    main.hidden = false;
  }
  function compare(plan) {
    pending = plan;
    const body = review.querySelector('tbody');
    for (const { name, local, backup } of plan.comparison) {
      const row = body.insertRow();
      const label = document.createElement('th');
      label.scope = 'row';
      label.textContent = name;
      row.append(label);
      row.insertCell().textContent = local;
      row.insertCell().textContent = backup;
    }
    keep.textContent = plan.missing ? '只补空缺' : '保留本机';
    main.hidden = true;
    review.hidden = false;
    keep.focus();
  }
  function choose(overwrite) {
    if (!pending || !dialog.open) return;
    if (overwrite && confirmOverwrite.hidden) return;
    const commit = overwrite ? pending.replace : pending.keep;
    clearReview();
    try { showRestored(commit()); }
    catch (error) { syncProgress(); showError(error); }
    load.focus();
  }
  keep.addEventListener('click', () => choose(false));
  replace.addEventListener('click', () => reviewOverwrite(confirmOverwrite.hidden));
  confirmOverwrite.addEventListener('click', () => choose(true));
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) reviewOverwrite(false);
  });
  function openBackup() {
    status.textContent = '';
    if (!dialog.open) dialog.showModal();
  }
  document.querySelector('#backup-open').addEventListener('click', openBackup);
  if (location.hash === '#game-backup') openBackup();
  window.addEventListener('hashchange', () => {
    if (location.hash === '#game-backup') openBackup();
  });
  dialog.addEventListener('close', () => {
    clearReview();
    if (location.hash === '#game-backup') history.replaceState(null, '', location.pathname + location.search);
  });
  dialog.querySelector('#backup-save').addEventListener('click', () => {
    try {
      downloadBlob(
        new Blob([exportRecords(getStorage())], { type: 'application/json' }),
        'kunlun-records-' + new Date().toISOString().slice(0, 10) + '.json',
        30000
      );
      status.textContent = '已请求下载，请妥善保存备份。';
    } catch (error) { showError(error); }
  });
  load.addEventListener('click', () => picker.click());
  picker.addEventListener('change', async () => {
    const file = picker.files[0];
    if (!file) return;
    picker.value = '';
    const request = ++selection;
    try {
      const text = await file.text();
      if (!dialog.open || request !== selection) return;
      const result = restoreRecords(text, getStorage(), compare);
      if (result) showRestored(result);
    } catch (error) {
      if (dialog.open && request === selection) showError(error);
    }
  });
}
