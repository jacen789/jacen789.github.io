import { exportRecords, restoreRecords, syncProgress } from './portal-records.js?v=24';

export function bindBackup() {
  const dialog = document.querySelector('#game-backup');
  const status = dialog.querySelector('[role=status]');
  const picker = dialog.querySelector('input');
  function showError(error) {
    status.textContent = error instanceof SyntaxError ? '文件格式有误，请选择有效的 JSON 备份。'
      : error instanceof DOMException ? '无法读写，请检查文件和浏览器存储权限。' : error.message;
  }
  document.querySelector('#backup-open').addEventListener('click', () => {
    status.textContent = '';
    dialog.showModal();
  });
  dialog.querySelector('#backup-save').addEventListener('click', () => {
    try {
      const data = new Blob([exportRecords(localStorage)], { type: 'application/json' });
      const link = document.createElement('a');
      link.href = URL.createObjectURL(data);
      link.download = 'game-records-' + new Date().toISOString().slice(0, 10) + '.json';
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 30000);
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
      const { added, skipped } = restoreRecords(text, localStorage);
      status.textContent = `已恢复 ${added} 款，保留本机已有战绩 ${skipped} 款。`;
      syncProgress();
    } catch (error) { showError(error); }
  });
}
