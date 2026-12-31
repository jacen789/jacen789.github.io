import { bindDialogFallback, closeDialog, openDialog } from '../../../../shared/app-kit.js';
import { SOLO_LEVELS } from '../core/config.js';

function byId(id) { return document.getElementById(id); }

export function syncLobbyAudio(sound, music) {
  for (const [id, on, label] of [['btn-lobby-sound', sound, '音效 (M)'], ['btn-lobby-bgm', music, '背景音乐与环境音 (B)']]) {
    const button = byId(id);
    if (!button) continue;
    button.classList.toggle('muted', !on);
    button.setAttribute('aria-pressed', String(on));
    button.title = (on ? '关闭' : '开启') + label;
    button.setAttribute('aria-label', button.title);
    const option = byId(id.replace('lobby-', ''));
    option?.setAttribute('aria-label', button.title);
    option?.setAttribute('title', button.title);
    option?.setAttribute('aria-pressed', String(on));
  }
}

export function syncSoloOptions(app) {
  const level = SOLO_LEVELS[app.difficulty] || SOLO_LEVELS.standard;
  const menu = byId('solo-menu');
  const assist = app.soloAssist;
  if (menu) {
    const status = level.name + ' · ' + (app.soloBlessing ? '护佑' : assist ? '辅助' : '手动');
    menu.textContent = status;
    menu.setAttribute('aria-label', '单人设置 · ' + status);
    menu.title = (assist ? '可跟队，自动普攻和急救。' : '手动走位和出招。') +
      (app.soloBlessing ? '已开护佑，不计战绩。' : '无额外伤害和护盾。');
    menu.classList.toggle('blessed', app.soloBlessing);
  }
  const panel = byId('solo-dialog');
  if (panel) {
    for (const btn of panel.querySelectorAll('[data-difficulty]')) {
      btn.setAttribute('aria-pressed', String(btn.dataset.difficulty === app.difficulty));
    }
    byId('difficulty-detail').textContent = level.detail;
    byId('solo-assist').setAttribute('aria-pressed', String(assist));
    byId('solo-blessing').setAttribute('aria-pressed', String(app.soloBlessing));
  }
  const pause = byId('pause-assist');
  if (pause) {
    pause.textContent = assist ? '辅助开' : '辅助关';
    pause.setAttribute('aria-pressed', String(assist));
  }
  const tip = byId('pause-tip');
  if (tip && app.theater?.canReturn) {
    tip.textContent = app.theater.hasReturned
      ? '可随时回剧场换兽。本局不计个人战绩。'
      : '点「回剧场」让 AI 接手，可再选兽。本局将不计个人战绩。';
    return;
  }
  if (tip) tip.textContent = (app.world?.soloBlessing ? '新手护佑 · 不计战绩。' : '') +
    (assist ? '点跟队或按住普攻自动前进。三招由你出手。' : '手动走位和出招。开辅助可跟队、自动普攻和急救。');
}

export function bindPreparation(app, bindBtn, practice) {
  const training = byId('training-dialog');
  const solo = byId('solo-dialog');
  const abort = new AbortController();
  app._cleanups.push(() => abort.abort());
  for (const dialog of [training, solo]) {
    if (!dialog) continue;
    bindDialogFallback(dialog, null, abort.signal);
    bindBtn(dialog === training ? 'training-menu' : 'solo-menu', () => openDialog(dialog));
    app._listen(dialog, 'click', e => {
      if (e.target.closest('[data-dismiss]')) closeDialog(dialog);
    });
  }
  app._listen(training, 'click', e => {
    const action = e.target.closest('button');
    if (!action || action.closest('#offline-media') || action.hasAttribute('data-dismiss')) return;
    closeDialog(training);
    if (action.dataset.drill) practice(action.dataset.drill);
    if (action.id === 'roam-valley') practice('roam');
    if (action.id === 'btn-start-ai') app.startGame(true);
  });
  app._listen(solo, 'click', e => {
    const level = e.target.closest('[data-difficulty]')?.dataset.difficulty;
    if (!Object.hasOwn(SOLO_LEVELS, level)) return;
    app.difficulty = level;
    app._savePreferences();
    syncSoloOptions(app);
  });
  bindBtn('solo-blessing', () => {
    app.soloBlessing = !app.soloBlessing;
    syncSoloOptions(app);
  });
  syncSoloOptions(app);
}
