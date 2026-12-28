import { clamp } from '../core/math.js';
import { inFangRing } from '../core/battle-guide.js';
import { getSkillAimSpec, songRelay } from '../core/skill-targeting.js';
import { GROUND_SCALE, isOnWater, viewSign } from '../core/valley.js';
import { placePracticeTarget, stopPracticePush } from '../engine/practice.js';
import { drillHint, firstThrowHint } from './field-drills.js';

export function bindPlacement(ground) {
  ground.abort = new AbortController();
  const on = (type, handler) => ground.canvas.addEventListener(type, handler,
    { capture: true, signal: ground.abort.signal, passive: false });
  on('pointerdown', e => begin(ground, e));
  on('pointermove', e => move(ground, e));
  on('touchstart', e => {
    // The touch fallback must not steer the pilot during placement.
    if (ground.drag) consume(e);
  });
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) {
    on(type, e => {
      if (e.pointerId !== ground.drag?.id) return;
      consume(e);
      const { unit, moved } = ground.drag;
      endPlacement(ground, type === 'pointerup');
      if (type === 'pointerup' && !moved && unit.team !== ground.settings.team && e.pointerType === 'mouse') {
        const pilot = ground.world.getLocalMech();
        ground.cast(-1, Math.atan2(unit.y - pilot.y, unit.x - pilot.x));
      }
    });
  }
}

function consume(e) {
  if (e.cancelable) e.preventDefault();
  e.stopImmediatePropagation();
}

function grab(ground, e) {
  if (ground.world.practice.liveCooldowns || ground.world._camPeek || !ground.renderer.camera) return null;
  const rect = ground.canvas.getBoundingClientRect();
  const sx = ground.renderer.logicalW / rect.width, sy = ground.renderer.logicalH / rect.height;
  const px = (e.clientX - rect.left) * sx, py = (e.clientY - rect.top) * sy;
  const mm = ground.renderer.minimapRect;
  if (mm && px >= mm.x && px <= mm.x + mm.w && py >= mm.y && py <= mm.y + mm.h) return null;
  const unit = ground.renderer.pickTarget(px, py, ground.world.mechs);
  if (!unit || unit.dead || unit === ground.world.getLocalMech()) return null;
  const { x, y, combatDelay } = unit;
  const camera = ground.renderer.camera;
  const zoom = camera.camZoom * viewSign(camera.team);
  return { unit, origin: { x, y, combatDelay }, sx: sx / zoom, sy: sy / (zoom * GROUND_SCALE) };
}

function begin(ground, e) {
  if (ground.drag || e.button !== 0) return;
  const selection = grab(ground, e);
  if (!selection) return;
  consume(e);
  ground.drag = { ...selection, id: e.pointerId, x: e.clientX, y: e.clientY };
  ground.canvas.style.cursor = 'grabbing';
  ground.canvas.setPointerCapture(e.pointerId);
}

function move(ground, e) {
  const action = ground.drag;
  if (!action) {
    if (e.pointerType === 'mouse') ground.canvas.style.cursor = grab(ground, e) ? 'grab' : '';
    return;
  }
  if (action.id !== e.pointerId) return;
  consume(e);
  if (!action.moved && Math.hypot(e.clientX - action.x, e.clientY - action.y) < 4) return;
  action.moved = true;
  const { unit, origin, sx, sy } = action;
  const rect = ground.canvas.getBoundingClientRect();
  const x = clamp(e.clientX, rect.left + 28, rect.right - 28) - action.x;
  const y = clamp(e.clientY, rect.top + 30, rect.bottom - 28) - action.y;
  placePracticeTarget(ground.world, unit, origin.x + x * sx, origin.y + y * sy);
  const { camp } = ground;
  const pilot = ground.world.getLocalMech();
  if (ground.world.practice.firstStone) {
    ground.help.textContent = firstThrowHint(ground.world, pilot) || '挪开队友再横移';
  } else if (unit.team === pilot.team) {
    const r = getSkillAimSpec(pilot, 1, ground.world).teamRadius;
    const inReach = Math.hypot(pilot.x - unit.x, pilot.y - unit.y) <= r;
    if (pilot.ownSkill !== 'greed') ground.help.textContent = !inReach ? '队友离开范围' :
      pilot.ownSkill === 'dance' ? '在翼下 · 试试振羽' : '在护命范围内';
    else ground.help.textContent = songRelay(ground.world, pilot, r) ? '能接力 · 试试同声相和'
      : inReach ? '队友在歌声内' : '相隔太远 · 靠近队友';
  } else if (camp?.kind === 'overlord' && (camp.alive || camp.dropTime > 0)) {
    ground.help.textContent = inFangRing(camp, unit)
      ? '对手在圈内' : '对手在圈外';
  } else {
    ground.help.textContent = isOnWater(ground.world, unit) ? '水上 · 击退更远' : '岸上 · 普通击退';
  }
  ground.dirty = true;
}

export function endPlacement(ground, commit) {
  if (!ground.drag) return;
  const { unit, origin, moved, id } = ground.drag;
  if (!commit) Object.assign(unit, origin);
  else if (moved) stopPracticePush(unit);
  ground.drag = null;
  if (ground.canvas.hasPointerCapture(id)) ground.canvas.releasePointerCapture(id);
  ground.canvas.style.cursor = '';
  if (moved) {
    // A retry can start before the next frame. Rebuild the hit targets
    // now so a cancelled drag never turns into steering the pilot.
    if (!commit || unit.team !== ground.settings.team) {
      ground.help.textContent = ground.camp ? drillHint(ground, ground.world.getLocalMech()) : ground.hint;
    }
    ground.paint();
  }
}
