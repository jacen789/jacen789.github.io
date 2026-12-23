// Shared lifecycle only. Each legend owns its rules, camera, sound cues and controls.
import { createCanvasGame } from './game-shell.js';
import { bindDialogFallbacks, closeDialog, downloadBlob, openDialog, prefersReducedMotion, isImeEvent } from './app-kit.js';
import { Synth } from './synth.js';
import { readStory, saveStory } from './story-records.js';

function routeClassic() {
  const q = new URLSearchParams(location.search);
  const slug = document.querySelector('[data-mobile]').dataset.mobile;
  if (q.get('mode') === 'daily' || q.get('mode') === 'classic'
    || (slug === 'orbit-metro' && q.has('map'))
    || (slug === 'star-core-arena' && (q.has('demo') || q.has('ai') || /^#room=/i.test(location.hash)))
    || (slug === 'apex-drift' && /^#ghost=/i.test(location.hash))) {
    location.replace('./classic.html' + location.search + location.hash);
    return true;
  }
  return false;
}

export function writeLabel(node, value) {
  const text = String(value);
  if (node.textContent !== text) node.textContent = text;
}

export function mountStory(createGame) {
  if (routeClassic()) return;
  window.addEventListener('hashchange', routeClassic);
  bindDialogFallbacks();
  const byId = id => document.getElementById(id);
  const slug = document.querySelector('[data-mobile]').dataset.mobile;
  const root = byId('story');
  const title = byId('title').textContent;
  const canvas = byId('world');
  const ctx = canvas.getContext('2d', { alpha: false });
  const dialog = byId('guide');
  // A drag may be in progress when P, Escape or a tab change pauses the
  // game. A pointer that went down on the field must not dismiss a dialog
  // that only opened before that same pointer came up.
  const downPointers = new Set();
  window.addEventListener('pointerdown', event => downPointers.add(event.pointerId), true);
  for (const kind of ['pointerup', 'pointercancel']) {
    window.addEventListener(kind, event => downPointers.delete(event.pointerId), true);
  }
  window.addEventListener('blur', () => downPointers.clear());
  const audio = new Synth({ gain: 0.35 });
  const muted = byId('mute');
  const reduced = prefersReducedMotion();
  let record = readStory(slug);
  let finish = null;
  let playing = false;
  let mode = 'opening';
  let dims;
  let dirty = true;
  let clock = 0;
  let shell;
  let lag = 0;
  let painted = -1;
  const running = () => playing && !dialog.open;
  const notify = (msg = '') => {
    const element = byId('cue');
    writeLabel(element, msg);
    element.hidden = !msg;
  };

  const syncAudio = () => {
    muted.setAttribute('aria-pressed', String(!audio.isMuted()));
    muted.setAttribute('aria-label', audio.isMuted() ? '开启声音' : '关闭声音');
    muted.title = muted.getAttribute('aria-label') + ' (M)';
  };
  muted.onclick = event => {
    audio.toggleMute();
    if (playing && event.detail > 0) canvas.focus({ preventScroll: true });
    syncAudio();
    if (!audio.isMuted()) audio.tone({ freq: 390, endFreq: 440, dur: 0.23 });
  };
  syncAudio();

  function switchMode(next) {
    mode = next;
    playing = next === 'playing';
    root.dataset.mode = next;
    byId('opening').hidden = next !== 'opening';
    byId('outcome').hidden = next !== 'ending';
    byId('gameplay').hidden = !playing;
    byId('pause').hidden = !playing;
    byId('help').hidden = playing;
    byId('menu-title').hidden = next === 'opening';
    canvas.tabIndex = playing ? 0 : -1;
    notify();
    dirty = true;
    lag = 0;
    shell?.syncAwake();
  }

  function refreshRecord() {
    const notice = record.error || game.summary?.(record) || '';
    writeLabel(byId('record'), notice);
    byId('record').hidden = !notice;
  }

  function start(option) {
    audio.unlock();
    finish = null;
    if (dialog.open) closeDialog(dialog);
    game.cancel?.();
    switchMode('playing');
    game.reset(option);
    canvas.focus({ preventScroll: true });
    shell.resetClock();
    shell.start();
  }

  function home() {
    if (dialog.open) closeDialog(dialog);
    game.cancel?.();
    switchMode('opening');
    game.intro?.();
    refreshRecord();
    byId('start').focus({ preventScroll: true });
    shell.start();
  }

  function complete(result) {
    if (!playing || finish) return;
    finish = result;
    game.cancel?.();
    if (result.save !== false) record = saveStory(slug, result);
    writeLabel(byId('ending-title'), result.title);
    writeLabel(byId('ending-text'), result.text);
    writeLabel(byId('ending-record'), record.error || result.detail || '');
    writeLabel(byId('again'), result.action || '再来一次');
    switchMode('ending');
    byId('again').focus({ preventScroll: true });
  }

  function guide() {
    if (dialog.open) return;
    game.cancel?.();
    byId('restart').hidden = byId('return-home').hidden = !playing;
    writeLabel(byId('guide-title'), playing ? '稍歇片刻' : '玩法与出处');
    writeLabel(byId('continue'), playing ? '继续' : '知道了');
    openDialog(dialog, { duringDrag: downPointers.size > 0 });
    shell.syncAwake();
  }

  function paint() {
    if (!dims) return;
    const { width, height } = dims;
    ctx.setTransform(canvas.width / width, 0, 0, canvas.height / height, 0, 0);
    ctx.save();
    game.paint(ctx, { width, height, clock, mode, reduced });
    ctx.restore();
    dirty = false;
    painted = clock;
  }

  const hooks = {
    audio, canvas, byId, notify, start, complete, running, reduced,
    record: () => record,
    invalidate: () => { dirty = true; },
    // A physical hold is released on cancellation, loss of focus or a pause.
    hold(button, press, release, cancel = release) {
      let current = null;
      const reset = (event, abort) => {
        if (event.pointerId !== current) return;
        current = null;
        button.classList.remove('held');
        if (running()) (abort ? cancel : release)(event);
      };
      button.addEventListener('pointerdown', event => {
        if (!running() || current !== null || event.button !== 0) return;
        event.preventDefault();
        current = event.pointerId;
        button.setPointerCapture(current);
        button.classList.add('held');
        press(event);
      });
      button.addEventListener('pointerup', event => reset(event, false));
      for (const kind of ['pointercancel', 'lostpointercapture']) {
        button.addEventListener(kind, event => reset(event, true));
      }
      button.addEventListener('click', event => {
        if (event.detail === 0 && running()) { press(event); release(event); }
      });
    },
  };
  const game = createGame(hooks);
  game.intro?.();
  refreshRecord();
  byId('start').onclick = () => start();
  byId('again').onclick = () => start(finish?.next);
  byId('restart').onclick = () => start(game.retry?.());
  byId('home').onclick = byId('return-home').onclick = home;
  byId('pause').onclick = byId('help').onclick = guide;
  dialog.addEventListener('close', () => {
    shell.resetClock();
    shell.syncAwake();
    dirty = true;
    if (playing) {
      audio.unlock();
      // Restoring focus to the pause button would consume the next Space or
      // Enter and reopen the dialog on the first flight, stride or crossing.
      canvas.focus({ preventScroll: true });
    }
  });
  byId('save-scene').onclick = async () => {
    if (!finish) return;
    const card = document.createElement('canvas');
    card.width = 1600;
    card.height = 1032;
    const g = card.getContext('2d');
    try {
      g.save();
      game.paint(g, { width: card.width, height: 900, clock, mode: 'postcard', reduced: true });
      g.restore();
      g.fillStyle = '#10181d';
      g.fillRect(0, 900, card.width, 132);
      g.fillStyle = '#ffe7ae';
      g.font = '58px StoryBrush, serif';
      g.fillText(title, 48, 983);
      g.fillStyle = '#fffbef';
      g.font = '500 32px system-ui, sans-serif';
      g.fillText(finish.title + '   /   ' + (finish.detail || finish.text), 345, 978, 1205);
      const blob = await new Promise(resolve => card.toBlob(resolve, 'image/png'));
      if (!blob || !downloadBlob(blob, title + '.png')) throw Error();
    } catch {
      writeLabel(byId('ending-record'), '这台设备未能保存画卷，可以截屏留念。');
    } finally {
      card.height = card.width = 0;
    }
  };

  const handleKey = event => {
    if (dialog.open || event.altKey || event.metaKey || event.ctrlKey || isImeEvent(event)) return;
    const down = event.type === 'keydown';
    if (event.target?.matches?.('input,select,textarea,[contenteditable=true]')) return;
    if (down && !event.repeat && event.code === 'KeyM') {
      muted.click();
      return;
    }
    if (playing && down && !event.repeat && (event.key === 'Escape' || event.code === 'KeyP')) {
      event.preventDefault();
      guide();
      return;
    }
    if (down && mode === 'opening' && !event.repeat && event.key === 'Enter' && event.target === document.body) {
      start();
      return;
    }
    if (!running()) return;
    if (event.target?.closest?.('button,a') && ['Enter',' '].includes(event.key)) return;
    if (game.key?.(event, down)) event.preventDefault();
  };
  window.addEventListener('keydown', handleKey);
  window.addEventListener('keyup', handleKey);
  shell = createCanvasGame({
    canvas, resizeTarget: root, isActive: running, maxDpr: game.maxDpr || 2,
    onResize(size) {
      if (dims && dims.width === size.width && dims.height === size.height && dims.dpr === size.dpr) return;
      dims = size;
      paint();
    },
    onVisibilityPause: guide,
    onInputReset: () => game.cancel?.(),
    onFrame(dt) {
      if (document.hidden || dialog.open) return;
      clock += dt;
      if (playing) {
        lag = Math.min(0.08, lag + dt);
        while (lag >= 1 / 60 && running()) {
          game.tick(1 / 60);
          lag -= 1 / 60;
        }
        if (playing) game.sync?.();
        const interval = game.paintInterval?.() ?? 0;
        if (!playing || clock - painted >= interval) dirty = true;
      }
      const ambient = mode === 'opening' && !reduced && clock - painted >= 1 / 24;
      if (dirty || ambient) paint();
      if (!playing && (mode === 'ending' || reduced) && !dirty) shell.stop();
    },
  });
  window.addEventListener('pageshow', () => {
    shell.resize();
    shell.start();
  });
  document.fonts.ready.then(() => { dirty = true; shell.start(); });
}
