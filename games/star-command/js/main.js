import { HERO_ROSTER, TEAM_BLUE, TEAM_RED } from '../../star-core-arena/js/core/constants.js';
import { SoundEngine } from '../../star-core-arena/js/audio/sound-engine.js';
import { SpriteAtlas } from '../../star-core-arena/js/render/sprites.js';
import { readStorageItem, writeStorageItem } from '../../star-core-arena/js/platform/storage.js';
import { CommandView } from './command-view.js';

const HERO_KEY = 'star_command_hero_v1';
const TEAM_KEY = 'star_command_team_v1';
const SOUND_KEY = 'star_command_sound_v1';

function loadSelection() {
  const rawHero = Number(readStorageItem(HERO_KEY));
  const heroIdx = Number.isInteger(rawHero) && rawHero >= 0 && rawHero < HERO_ROSTER.length ? rawHero : 0;
  const team = readStorageItem(TEAM_KEY) === 'red' ? TEAM_RED : TEAM_BLUE;
  return { heroIdx, team, coreMod: 0 };
}

export function bootStarCommand() {
  if (typeof document === 'undefined') return null;
  const root = document.getElementById('command');
  if (!root) return null;

  const selection = loadSelection();
  const sound = new SoundEngine();
  sound.enabled = readStorageItem(SOUND_KEY) !== 'off';
  const sprites = new SpriteAtlas();

  const playSound = (type, arg = null) => {
    if (!type || !sound.enabled) return;
    if (type === 'unlock') sound.unlock();
    else if (type === 'boost' || type === 'boostStart') sound.playBoostStart();
    else if (type === 'explosion') sound.playExplosion(arg ?? 1);
    else if (type === 'streak') sound.playStreak(arg ?? 3);
    else if (type === 'eat') sound.playEat(arg ?? 0);
    else if (type === 'phaseShift') sound.playPhaseShift();
    else sound.playEvent(type);
  };

  const toggleSound = () => {
    sound.enabled = !sound.enabled;
    writeStorageItem(SOUND_KEY, sound.enabled ? 'on' : 'off');
    if (sound.enabled) sound.unlock();
  };

  const view = new CommandView(root, {
    sound,
    playSound,
    toggleSound,
    sprites,
    selection: () => ({ ...selection }),
    setSelection: ({ heroIdx, team }) => {
      if (Number.isInteger(heroIdx) && heroIdx >= 0 && heroIdx < HERO_ROSTER.length) {
        selection.heroIdx = heroIdx;
        writeStorageItem(HERO_KEY, String(heroIdx));
      }
      if (team === TEAM_BLUE || team === TEAM_RED) {
        selection.team = team;
        writeStorageItem(TEAM_KEY, team === TEAM_RED ? 'red' : 'blue');
      }
    },
    onExit: () => {
      window.location.assign('../../index.html');
    },
  });

  view.open();

  let lastTs = 0;
  let rafId = 0;
  const loop = (ts) => {
    const dt = lastTs ? Math.min(0.05, Math.max(0.001, (ts - lastTs) / 1000)) : 1 / 60;
    lastTs = ts;
    view.tick(dt);
    rafId = requestAnimationFrame(loop);
  };
  rafId = requestAnimationFrame(loop);

  const onVisibility = () => {
    if (document.hidden) {
      lastTs = 0;
      if (view.active && view.shade.hidden && view.battle?.phase === 'moving') {
        view.pause();
      }
    }
  };
  document.addEventListener('visibilitychange', onVisibility);

  const api = {
    view,
    destroy() {
      cancelAnimationFrame(rafId);
      document.removeEventListener('visibilitychange', onVisibility);
      view.destroy();
    },
  };
  if (typeof window !== 'undefined') {
    window.__STAR_COMMAND__ = api;
  }
  return api;
}

if (typeof document !== 'undefined') {
  bootStarCommand();
}

if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator && typeof window !== 'undefined') {
  window.addEventListener('load', () => {
    if (/^https?:$/.test(window.location?.protocol || '')) {
      navigator.serviceWorker.register('./sw.js').catch(() => {});
    }
  });
}
