import { CANVAS_H, CANVAS_W, TEAM_RED, WORLD_H, WORLD_W } from './constants.js';
import { LANDMARKS, MIGU_TREES } from './landmarks.js';
import { nightInsects } from './river-weather.js';
import { GROUND_SCALE, objectiveRise, viewSign } from './valley.js';
import { shoalActivity } from './wild-habits.js';

export const ease = u => u * u * (3 - 2 * u);

// The tree at the head of the river exists once in screen geography.
// The actual fish and bosses, in contrast, already have world coordinates.
const grove = LANDMARKS.grove;
const distance = p => (p.x - grove.x) ** 2 + (p.y - grove.y) ** 2;
const trunk = MIGU_TREES.reduce((a, b) => distance(a) < distance(b) ? a : b);
export const sunrise = { x: 76, y: -22 };
export const flowers = { x: trunk.x, y: trunk.y - 60 };

// Anticipate the first blow from actual movement, not a bot's private
// target. A turn in place or two beasts travelling in parallel won't do.
export function converging(a, b, seconds) {
  const dx = a.x - b.x, dy = a.y - b.y;
  const vx = a.lastSpeed * a.dirX - b.lastSpeed * b.dirX;
  const vy = a.lastSpeed * a.dirY - b.lastSpeed * b.dirY;
  const dot = dx * vx + dy * vy;
  if (!(dot < 0)) return false;
  const t = Math.min(seconds, -dot / (vx * vx + vy * vy));
  return (dx + vx * t) ** 2 + (dy + vy * t) ** 2 < 365 ** 2;
}

export function pairedZoom(world, a, b) {
  const dx = Math.abs(a.x - b.x);
  const dy = Math.abs(a.y - b.y) * GROUND_SCALE;
  // Do not rotate the valley or fake a larger gap for a melee pair.
  const thirds = (world._viewLogicalW || CANVAS_W) / (3 * Math.max(1, dx));
  const vertical = .62 * (world._viewLogicalH || CANVAS_H) / (dy + 124);
  const close = 1.12 + .63 * ease(Math.min(1, Math.max(0, (dx - 120) / 130)));
  return Math.max(.82, Math.min(close, thirds, vertical));
}

// Only a hero fighting the gate counts here. A wave trading by itself
// should not drag the camera off a duel or prevent a quiet cutaway.
export function engagesGate(s, m) {
  return (s.underAttackCd > 0 || (m.id != null && s.lockedTargetId === m.id)) &&
    !m.dead && s.team !== m.team && (m.x - s.x) ** 2 + (m.y - s.y) ** 2 <= 440 ** 2;
}

// Leave room for the roof and for fighters spreading out during a chase.
// The roof always rises towards the top matte, even on the opposite bank.
export function frameGroup(world, out, team, center, target, chaseRange) {
  const sy = viewSign(team) * GROUND_SCALE;
  const anchor = target || center;
  let left = anchor.x, right = left;
  let top = anchor.y * sy - (target ? objectiveRise(target) : 100), bottom = anchor.y * sy + 30;
  for (const m of world.mechs) {
    if (m.dead) continue;
    const range = out.trading && m.combatDelay > 0 ? chaseRange : 510;
    if ((m.x - center.x) ** 2 + (m.y - center.y) ** 2 > range ** 2) continue;
    top = Math.min(top, m.y * sy - 100);
    bottom = Math.max(bottom, m.y * sy + 30);
    left = Math.min(left, m.x);
    right = Math.max(right, m.x);
  }
  out.x = (left + right) * .5;
  out.y = (top + bottom) * .5 / sy;
  out.zoom = Math.max(.82, Math.min(out.zoom, .66 * (world._viewLogicalH || CANVAS_H) / (bottom - top),
    .86 * (world._viewLogicalW || CANVAS_W) / (right - left + 180)));
}

export function quiet(world, lookAhead = 0) {
  for (const s of world.structures) {
    if (s.destroyed || !(s.underAttackCd > 0 || s.lockedTargetId != null)) continue;
    if (s.underAttackCd > 0 && (s.kind === 'base' || s.role === 'high')) return false;
    for (const m of world.mechs) if (engagesGate(s, m)) return false;
  }
  for (const c of world.neutrals) {
    if (c.isBoss && c.alive && !c.returning && (c.aggroTargetId != null || c.strike)) return false;
  }
  const units = world.mechs;
  for (let i = 0; i < units.length; i++) {
    const a = units[i];
    if (a.dead) continue;
    for (let j = i + 1; j < units.length; j++) {
      const b = units[j];
      if (a.team === b.team || b.dead) continue;
      const range = a.combatDelay > 0 || b.combatDelay > 0 ? 580 : 400;
      if ((a.x - b.x) ** 2 + (a.y - b.y) ** 2 < range * range ||
          (lookAhead && converging(a, b, lookAhead))) return false;
    }
  }
  return true;
}

function moment(world) {
  const sky = world.weather;
  if (sky?.dawn > .24) return 'sun';
  if (sky?.foraging > .12) {
    for (const fish of world.neutrals) {
      if (fish.kind === 'heluo' && shoalActivity(world, fish) === 'feed') return fish;
    }
  }
  if (nightInsects(sky) > .76) return 'bloom';
  for (const parent of world.neutrals) {
    if (parent.hasYoung && parent.alive && parent.habit === 'eat' && parent.habitTime < .8) return parent;
  }
  return null;
}

// Called on a cut or at the director's 5 Hz scan, never by combat AI.
export function cutaway(film, world) {
  const subject = moment(world);
  const change = subject !== film.season;
  film.season = subject;
  const boss = film.waking;
  film.waking = null;
  if (!film.pure || film.reduced || film.intro || film.slow || film.fly || film.clock < film.stayUntil ||
      film.clock < film.exchangeUntil || film.held < 4 || (!boss && (!change || !subject || film.clock < film.nextView))) return;
  if (!quiet(world, 3 * film.rate)) return;
  const at = boss || (subject === 'sun' ? sunrise : subject === 'bloom' ? flowers : subject);
  const rotate = (at === sunrise || at === flowers) && world.getLocalMech().team === TEAM_RED;
  const x = rotate ? WORLD_W - at.x : at.x;
  const y = rotate ? WORLD_H - at.y : at.y;
  film.nextView = film.clock + 14;
  film.scenery = {
    boss: boss && film.lens ? boss : null,
    x, y, zoom: boss ? 1.54 : at === sunrise ? 1.86 : 1.7,
    time: 0, side: viewSign(world.getLocalMech().team),
    startX: world.camX, startY: world.camY, startZ: world.camZoom,
  };
}

export function trackScenery(film, world, dt) {
  const scene = film.scenery;
  if (!scene) return false;
  scene.time += dt;
  if (scene.time < 3.25 && film.pure && !film.reduced && !film.slow &&
      !film.waking && !world._camPeek?.active && quiet(world, film.rate)) return true;
  film.scenery = null;
  film.scan = 0;
  film.held = 4;
  return false;
}

export function scenicFrame(film) {
  const s = film.scenery;
  const t = ease(Math.min(1, s.time / .78));
  const shift = s.time / 3.25;
  film.x = s.startX + (s.x + s.side * (shift - .5) * 96 - s.startX) * t;
  film.y = s.startY + (s.y - s.side * shift * 30 - s.startY) * t;
  film.zoom = s.startZ + (s.zoom + .17 * shift - s.startZ) * t;
}
