import { openDialog } from '../../shared/app-kit.js';
import { bindSmoothDialogExit, setupLightDismissFallback } from '../../shared/dialog.js';
import { bindWakePreference, wakeEnabled } from '../../shared/screen-awake.js';
import { retireMissingShells } from '../../shared/retire-shells.js';
import { bindBackup } from './portal-backup.js?v=46';
import { syncProgress } from './portal-records.js?v=46';
import { bindAppUpdates } from './portal-updates.js?v=48';

const map = document.getElementById('arena-info');
const wake = document.getElementById('wake-play');
for (const dialog of document.querySelectorAll('dialog')) {
  bindSmoothDialogExit(dialog);
  setupLightDismissFallback(dialog);
}
bindWakePreference(wake);
bindBackup();
bindAppUpdates();
retireMissingShells({ live: document.querySelector('.card-link').href }).catch(() => {});

function sync() {
  wake.checked = wakeEnabled();
  syncProgress();
}
sync();
window.addEventListener('pageshow', sync);
window.addEventListener('storage', sync);

let preview;
document.getElementById('map-open').addEventListener('click', async () => {
  openDialog(map);
  if (preview) return;
  try {
    preview = import('./portal-arena-preview.js?v=47');
    (await preview).initArenaPreview();
  } catch {
    preview = null;
    map.querySelector('#map-note').textContent = '地图标记未能载入，请检查网络后重新打开。';
  }
});
