import { WORLD_W, WORLD_H } from '../core/constants.js';
import { clamp } from '../core/math.js';
import { teamPoint } from '../core/valley.js';
import { acceptSignal, SIGNALS } from '../engine/team-signals.js';

// Returning to the centre after choosing a sector cancels the gesture.
// The same finger owns the whole drag, even with the other thumb moving.
export function bindSignalFlag(app, flag, send) {
  if (!flag) return;
  let press;
  const clear = () => {
    press = null;
    delete flag.dataset.pick;
  };
  function pick(e) {
    const dx = (e.clientX - press.x) * (app.preferences?.leftHand ? -1 : 1);
    const dy = e.clientY - press.y;
    const r = Math.hypot(dx, dy);
    if (r <= 13) return press.dragged ? '' : 'rally';
    press.dragged = true;
    if (r > 128 || dx > 12) return '';
    return Math.abs(dy) < -dx * .48 ? 'rally' : dy < 0 ? 'attack' : 'retreat';
  }
  app._listen(flag, 'pointerdown', e => {
    if (press || e.button !== 0) return;
    e.preventDefault();
    flag.setPointerCapture?.(e.pointerId);
    press = { id: e.pointerId, x: e.clientX, y: e.clientY };
    flag.dataset.pick = 'rally';
  });
  app._listen(flag, 'pointermove', e => {
    if (press?.id === e.pointerId) flag.dataset.pick = pick(e);
  });
  app._listen(flag, 'pointerup', e => {
    if (press?.id !== e.pointerId) return;
    const kind = pick(e);
    clear();
    if (kind) send(kind);
  });
  for (const type of ['lostpointercapture', 'pointercancel']) {
    app._listen(flag, type, e => { if (press?.id === e.pointerId) clear(); });
  }
  app._listen(flag, 'click', e => { if (!e.detail && !e.pointerType) send('rally'); });
  app.input?._resetters?.push(clear);
  return clear;
}

export function bindSignals(app) {
  const target = document.getElementById('map-target');
  if (!target) return null;
  const choices = document.getElementById('signal-choices');
  const key = document.querySelector('#lb-map .map-key');
  const caption = document.getElementById('signal-caption');
  let point, latest;
  const cancelFlag = bindSignalFlag(app, document.getElementById('quick-signal'), kind => {
    if (app.hud.leaderboardExpanded) return;
    const peek = app.world._camPeek;
    send(kind, peek?.active ? peek : app.world.getLocalMech());
  });

  function clear() {
    cancelFlag?.();
    point = null;
    target.removeAttribute('data-marked');
    target.setAttribute('aria-expanded', 'false');
    choices.hidden = true;
    key.hidden = false;
  }

  function send(kind, ground) {
    const { world } = app;
    const player = world.getLocalMech();
    if (world.state !== 'playing' || app._screenBlocked || world.practice || !player) return;
    const { x, y } = ground || point || player;
    const command = { kind, x: Math.round(clamp(x, 0, WORLD_W)), y: Math.round(clamp(y, 0, WORLD_H)) };
    const ok = world.duelMode ? app.multiplayer.signal(command) : acceptSignal(world, player, command);
    if (!ok) {
      world.showBanner('稍后再发信号', '#ffe1a5', .85);
    }
    if (app.hud.leaderboardExpanded) app.toggleLeaderboard(false);
  }

  app._listen(target, 'click', e => {
    const player = app.world.getLocalMech();
    if (app.world.state !== 'playing' || app.world.practice || !player) return;
    const rect = target.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const at = e.detail ? {
      x: clamp((e.clientX - rect.left) / rect.width, 0, 1) * WORLD_W,
      y: clamp((e.clientY - rect.top) / rect.height, 0, 1) * WORLD_H,
    } : teamPoint(player.x, player.y, player.team);
    point = teamPoint(at.x, at.y, player.team);
    target.style.setProperty('--signal-x', (at.x / WORLD_W) * 100 + '%');
    target.style.setProperty('--signal-y', (at.y / WORLD_H) * 100 + '%');
    target.toggleAttribute('data-marked', true);
    target.setAttribute('aria-expanded', 'true');
    key.hidden = true;
    choices.hidden = false;
    if (!e.detail) choices.querySelector('button').focus({ preventScroll: true });
  });
  app._listen(choices, 'click', e => {
    const kind = e.target.closest('button')?.dataset.signal;
    if (point && Object.hasOwn(SIGNALS, kind)) send(kind);
  });
  app._listen(document.getElementById('btn-lb-log'), 'click', clear);

  function refresh(world, local) {
    const signal = world.teamSignals?.[local?.team];
    const active = signal && world.state === 'playing' && world.simTime < signal.at + 2.8 ? signal : null;
    if (latest === active) return;
    latest = active;
    caption.hidden = !active;
    if (active) {
      const { label, color } = SIGNALS[signal.kind];
      caption.textContent = signal.caller + ' · ' + label;
      caption.style.color = color;
      caption.classList.toggle('north', teamPoint(signal.x, signal.y, local.team).y > WORLD_H * .72);
    }
  }
  return { send, clear, refresh };
}
