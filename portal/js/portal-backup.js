import { exportRecords, restoreRecords, syncProgress } from './portal-records.js?v=50';
import { downloadBlob } from '../../shared/app-kit.js';
import { gameStorage } from '../../shared/game-storage.js';

export function bindBackup() {
  const dialog = document.querySelector('#game-backup');
  const status = dialog.querySelector('[role=status]');
  const picker = dialog.querySelector('input');
  const getStorage = () => {
    const s = gameStorage({ silent: true });
    if (!s) throw new DOMException('Storage blocked', 'SecurityError');
    return s;
  };
  function showError(error) {
    status.textContent = error instanceof SyntaxError ? '文件格式有误，请选择有效的 JSON 备份。'
      : error instanceof DOMException ? '无法读写，请检查文件和浏览器存储权限。' : error.message;
  }
  function showRestored({ added, skipped }) {
    status.textContent = `已恢复 ${added} 项，保留本机已有记录 ${skipped} 项。`;
    syncProgress();
  }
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
  dialog.querySelector('#backup-load').addEventListener('click', () => picker.click());
  picker.addEventListener('change', async () => {
    const file = picker.files[0];
    if (!file) return;
    picker.value = '';
    try {
      const text = await file.text();
      if (!dialog.open) return;
      showRestored(restoreRecords(text, getStorage()));
    } catch (error) { showError(error); }
  });
}
