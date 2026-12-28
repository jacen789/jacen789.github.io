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
  const training = document.getElementById('training-dialog');
  let current;
  let failed = false;

  function refresh(action = 'status') {
    if (current || !workers.controller) return;
    const { port1, port2 } = new MessageChannel();
    current = port1;
    let timer;
    const close = () => {
      clearTimeout(timer);
      port1.close();
      current = null;
    };
    const update = ({ state, count = 0, total = 0, bytes = 0 }) => {
      clearTimeout(timer);
      if (state === 'unavailable') {
        row.hidden = true;
        close();
        return;
      }
      const pending = state === 'progress';
      if (state === 'failed') failed = action !== 'clear';
      else if (action !== 'status' || count === total) failed = false;
      row.hidden = false;
      const progress = count + '/' + total;
      const size = (bytes / 1e6).toFixed(1) + ' MB';
      const complete = count === total;
      download.disabled = pending || complete;
      clear.hidden = !count;
      clear.disabled = pending;
      clear.textContent = action === 'clear' && state === 'failed' ? '重试清理' : '清理媒体';
      download.textContent = pending ? '正在下载 · ' + progress
        : complete ? '单人离线包已就绪 · ' + progress
        : failed ? '重试下载 · ' + progress
        : count ? '补齐离线包 · ' + progress + ' · ' + size : '下载单人离线包 · ' + size;
      if (pending) watch(90000);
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
          if (action === 'download') download.textContent = '下载中断 · 重试';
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
    if (window.confirm('清理本游戏已缓存的图片与声音？程序和战绩会保留。下次游玩需要联网加载素材。')) {
      refresh('clear');
    }
  });
  workers.addEventListener('controllerchange', check);
  registerServiceWorker().then(registration => {
    if (registration && training.open) check();
  });
}
