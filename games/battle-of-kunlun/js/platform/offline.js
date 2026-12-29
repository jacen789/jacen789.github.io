import { registerServiceWorker } from '../../../../shared/app-kit.js';

// The current controller owns the exact release being played. A waiting
// worker must not prepare a different set of files behind an open match.
export function prepareOffline() {
  let workers;
  try { workers = navigator.serviceWorker; } catch { return; }
  if (!workers || !window.MessageChannel) return;
  const row = document.getElementById('offline-media');
  const download = document.getElementById('offline-download');
  const clear = document.getElementById('offline-clear');
  const confirmClear = document.getElementById('offline-confirm');
  const training = document.getElementById('training-dialog');
  let current;
  let failed = false;
  let downloading = false;

  function reviewClear(active) {
    download.hidden = active;
    confirmClear.hidden = !active;
    clear.textContent = active ? '取消' : '清理媒体';
  }

  function refresh(action = 'status') {
    if (current || !workers.controller) return;
    if (!confirmClear.hidden) reviewClear(false);
    const { port1, port2 } = new MessageChannel();
    current = port1;
    let timer;
    const close = () => {
      clearTimeout(timer);
      port1.close();
      current = null;
      downloading = false;
    };
    const update = ({ state, count = 0, total = 0, bytes = 0, paused = false }) => {
      clearTimeout(timer);
      if (state === 'unavailable') {
        row.hidden = true;
        close();
        return;
      }
      downloading = state === 'progress';
      if (state === 'failed') failed = action !== 'clear';
      else if (action !== 'status' || count === total) failed = false;
      row.hidden = false;
      const progress = count + '/' + total;
      const size = bytes >= 1e6 ? (bytes / 1e6).toFixed(1) + ' MB' : Math.ceil(bytes / 1000) + ' KB';
      const remaining = bytes ? ' · 余 ' + size : '';
      const complete = count === total;
      download.disabled = downloading || complete;
      clear.hidden = !downloading && !count;
      clear.disabled = paused;
      clear.textContent = downloading ? (paused ? '暂停中' : '暂停下载')
        : action === 'clear' && state === 'failed' ? '重试清理' : '清理媒体';
      download.textContent = downloading ? (paused ? '保存中 · ' : '正在下载 · ') + progress
        : complete ? '单人离线包已就绪 · ' + progress
        : failed ? '重试下载 · ' + progress + remaining
        : count ? '补齐离线包 · ' + progress + remaining : '下载单人离线包 · ' + size;
      if (downloading) watch(90000);
      else close();
    };
    function watch(ms) {
      timer = setTimeout(() => {
        // Some browsers permit registration but block storage or messaging.
        // Only a user-initiated transfer can produce a retry prompt.
        close();
        if (action === 'status') row.hidden = true;
        else {
          download.disabled = clear.disabled = false;
          if (action === 'download') {
            download.textContent = '下载中断 · 重试';
            clear.textContent = '清理媒体';
          }
          else clear.textContent = '重试清理';
        }
      }, ms);
    }
    if (action !== 'status') download.disabled = clear.disabled = true;
    port1.onmessage = event => update(event.data);
    watch(action === 'status' ? 10000 : 90000);
    try { workers.controller.postMessage({ type: 'offline-media', action }, [port2]); }
    catch { update({ state: 'unavailable' }); }
  }

  const check = () => refresh();
  document.getElementById('training-menu').addEventListener('click', check);
  download.addEventListener('click', () => refresh('download'));
  clear.addEventListener('click', () => {
    if (downloading) {
      current.postMessage('pause');
      return;
    }
    if (!current) reviewClear(confirmClear.hidden);
  });
  confirmClear.addEventListener('click', () => {
    if (!training.open || confirmClear.hidden || current) return;
    reviewClear(false);
    refresh('clear');
  });
  function cancelReview() {
    if (!confirmClear.hidden) reviewClear(false);
  }
  training.addEventListener('close', cancelReview);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) cancelReview();
    if (training.open && !document.hidden) check();
  });
  workers.addEventListener('controllerchange', check);
  registerServiceWorker().then(registration => {
    if (registration && training.open) check();
  });
}
