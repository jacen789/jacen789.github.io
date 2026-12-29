import { CONTRAST_ENEMY } from '../core/roster.js';
import { getMechTier } from '../core/roster.js';
import { laneWaypoint } from '../core/lanes.js';
import { GROUND_SCALE, submergedEmber, teamAngle, teamPoint } from '../core/valley.js';
import { towerApproach } from '../core/siege.js';
import { approachAngle } from '../core/nav-graph.js';
import { battleGoal } from '../core/battle-guide.js';
import { CANVAS_H, CANVAS_W, HERO_ROSTER, THUMB_OCCLUSION_ZONES } from '../core/constants.js';
import { clamp } from '../core/math.js';
import { drawBeast } from './sprites.js';
import { roundRectPath } from './nameplate.js';

function pullClearOfHud(cx, cy, dx, dy, scale, hudBounds, pad = 22) {
  if (!Array.isArray(hudBounds) || hudBounds.length === 0) return scale;
  let s = scale;
  for (let pass = 0; pass < 2; pass++) {
    for (let i = 0; i < hudBounds.length; i++) {
      const b = hudBounds[i];
      if (!b || !(b.w > 0) || !(b.h > 0)) continue;
      const rx = cx + dx * s;
      const ry = cy + dy * s;
      const x0 = b.x - pad;
      const x1 = b.x + b.w + pad;
      const y0 = b.y - pad;
      const y1 = b.y + b.h + pad;
      if (rx <= x0 || rx >= x1 || ry <= y0 || ry >= y1) continue;
      let cand = 0;
      if (dx > 1 && cx < x0) cand = Math.max(cand, (x0 - cx) / dx);
      else if (dx < -1 && cx > x1) cand = Math.max(cand, (x1 - cx) / dx);
      if (dy > 1 && cy < y0) cand = Math.max(cand, (y0 - cy) / dy);
      else if (dy < -1 && cy > y1) cand = Math.max(cand, (y1 - cy) / dy);
      if (cand > 0 && cand < s) s = cand;
    }
  }
  return Math.max(64 / Math.max(1, Math.hypot(dx, dy)), s);
}

// The marker and pointer are measured in CSS pixels. Pull the whole
// silhouette clear of the controls before grouping nearby bearings.
function pin(target, base, cx, cy, zoom, w, h, hud, unit, view, fixedCount) {
  const dx = (target.x - cx) * zoom;
  const dy = (target.y - cy) * zoom * GROUND_SCALE;
  if (Math.abs(dx) <= w / 2 - 24 && Math.abs(dy) <= h / 2 - 24) {
    // Only fixed controls can hide a contact. Nameplates added while
    // placing earlier pins should never make a visible hero count twice.
    let covered = false;
    for (let i = 0; i < fixedCount; i++) {
      if (nearControl(w / 2 + dx, h / 2 + dy, hud[i], 0)) {
        covered = true;
        break;
      }
    }
    if (!covered) return null;
  }
  if (view && !view.radarProtected) reserveTags(view);
  const pad = 18 * unit;
  const inset = Math.max(44, pad);
  const edge = Math.min(1, (w / 2 - inset) / Math.max(1, Math.abs(dx)), (h / 2 - inset) / Math.max(1, Math.abs(dy)));
  const k = pullClearOfHud(w / 2, h / 2, dx, dy, edge, hud, Math.max(22, pad));
  return {
    x: w / 2 + dx * k, y: h / 2 + dy * k, angle: Math.atan2(dy, dx),
    base, distance: dx * dx + dy * dy, target, count: 1,
  };
}

function drawPin(ctx, p, unit, highContrast) {
  ctx.save();
  ctx.translate(p.x, p.y);
  if (unit !== 1) ctx.scale(unit, unit);
  const rim = p.base ? '#ffdb76' : highContrast ? CONTRAST_ENEMY.color : '#ff7183';
  ctx.save();
  ctx.rotate(p.angle);
  ctx.fillStyle = rim;
  ctx.strokeStyle = '#131d2e';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(17, 0);
  ctx.lineTo(10, -5);
  ctx.lineTo(10, 5);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.restore();

  ctx.fillStyle = p.base ? '#593518' : '#4a1220';
  ctx.strokeStyle = '#101622';
  ctx.lineWidth = 3.5;
  ctx.beginPath();
  ctx.arc(0, 0, 9.3, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.strokeStyle = rim;
  ctx.lineWidth = 1.6;
  ctx.stroke();
  const hero = !p.base && HERO_ROSTER[p.target.heroIdx];
  if (p.count > 1) {
    ctx.fillStyle = '#fff8df';
    ctx.font = '800 12px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(p.count), 0, 0);
  } else if (hero) {
    drawBeast(ctx, 7.7, hero, rim);
  } else {
    ctx.fillStyle = p.base ? '#ffdb76' : '#ffccd2';
    ctx.fillRect(-1.3, -5.7, 2.6, 6.3);
    ctx.fillRect(-1.3, 2.6, 2.6, 2.5);
  }
  ctx.restore();
}

export function drawObjectiveCue(ctx, world, local, elapsed) {
  if (world._camPeek?.active || world.aiEnabled || world.state !== 'playing') return;
  const goal = battleGoal(world.structures, local, world);
  if (!goal || goal.wait || (world.practice && !goal.escort)) return;
  const target = goal.target;
  if (!goal.escort && Math.hypot(target.x - local.x, target.y - local.y) < target.attackRange + 100) return;
  // Route in the simulation's coordinates. Turning before choosing
  // an exit would switch the two side roads on the opposite screen.
  const approach = towerApproach(world, target, local);
  const next = goal.escort ? target : approach || laneWaypoint(local, target);
  const angle = approachAngle(world, local, next, goal.escort || Boolean(approach));
  const defensive = !goal.escort && target.team === local.team;
  const foot = teamPoint(local.x, local.y, local.team);
  ctx.save();
  ctx.translate(foot.x, foot.y);
  ctx.rotate(teamAngle(angle, local.team));
  ctx.translate(93 + 5 * Math.sin(4 * elapsed), 0);
  ctx.strokeStyle = defensive ? '#fb7185' : '#ffda7c';
  ctx.lineWidth = 4;
  ctx.lineJoin = 'round';
  for (const x of [0, 11]) {
    ctx.globalAlpha = x === 0 ? .5 : .95;
    ctx.beginPath();
    ctx.moveTo(x, -9);
    ctx.lineTo(x + 8, 0);
    ctx.lineTo(x, 9);
    ctx.stroke();
  }
  ctx.restore();
}

// Tags have already been projected in world space. Only when a mark
// is needed, append their occupied pixels to the frame's HUD bounds.
function reserveTags(view) {
  view.radarProtected = true;
  const { camera, width, height, textScale, hudBounds, bars } = view;
  const z = camera.camZoom, k = z * textScale;
  for (const b of bars) {
    const w = b.halfWidth * k;
    hudBounds.push({
      x: width / 2 + (b.x - camera.camX) * z - w,
      y: height / 2 + (b.y - camera.camY * GROUND_SCALE) * z - b.above * k,
      w: 2 * w, h: (b.above + b.below) * k,
    });
  }
}

export function drawEdgeRadar(ctx, world, myTeam, camX, camY, zoom, canvasW = CANVAS_W, canvasH = CANVAS_H, hudBounds = null, unit = 1, view = null) {
  if (world._camPeek?.active) return;
  const base = world.structures?.find(s => s.kind === 'base' && s.team === myTeam && !s.destroyed && s.underAttackCd > 0);
  const fixedCount = (hudBounds?.length || 0) - (view?.thumbAlerts?.length || 0);
  const home = base && pin(base, true, camX, camY, zoom, canvasW, canvasH, hudBounds, unit, view, fixedCount);
  const pins = [];
  for (const sn of world.mechs || []) {
    if (!sn || sn.dead || sn.team === myTeam || world.isMechStealthedFrom?.(sn, myTeam)) continue;
    if (view?.thumbAlerts?.some(slot => slot.contacts.includes(sn))) continue;
    const p = pin(sn, false, camX, camY, zoom, canvasW, canvasH, hudBounds, unit, view, fixedCount);
    if (p) pins.push(p);
  }
  pins.sort((a, b) => a.distance - b.distance);
  const overlap = (a, b) => Math.hypot(a.x - b.x, a.y - b.y) < 26 * unit;
  const groups = [];
  for (const p of pins) {
    if (home && overlap(p, home)) continue;
    const group = groups.find(q => overlap(p, q));
    if (group) group.count++;
    else if (groups.length < 2) groups.push(p);
  }
  for (const p of groups) drawPin(ctx, p, unit, view?.highContrast);
  if (home) drawPin(ctx, home, unit);
}

export function stickBounds(layout, origin) {
  const { stick, movingStick, stickArea } = layout || {};
  if (!origin || !movingStick || !stickArea) return stick;
  movingStick.x = stickArea.x + origin.x * stickArea.w - movingStick.w / 2;
  movingStick.y = stickArea.y + origin.y * stickArea.h - movingStick.h / 2;
  return movingStick;
}

// A thumb can hide a visible enemy. It cannot reveal a hidden one.
// Use the measured control bounds, even in a browser with a safe inset.
function nearControl(x, y, box, pad) {
  return box && x > box.x - pad && x < box.x + box.w + pad &&
    y > box.y - pad && y < box.y + box.h + pad;
}

function alarmSlot(group, right, w, h, layout, u) {
  const { hit, count, mines, box } = group;
  const single = count === 1 && !mines && HERO_ROSTER[hit.m?.heroIdx] ? hit.m : null;
  const label = single ? HERO_ROSTER[single.heroIdx].name
    : count && mines ? '敌人和雷' : count ? '敌 ×' + count : '盲区雷' + (mines > 1 ? '×' + mines : '');
  const width = (single ? 28 + label.length * 11 : Math.max(43, 17 + label.length * 11)) * u;
  const height = (single ? 23 : 19) * u, half = width / 2;
  const zone = THUMB_OCCLUSION_ZONES[right ? 'right' : 'left'];
  const cx = box ? box.x + box.w / 2 : zone.alertX * w / CANVAS_W;
  const top = box ? box.y - 9 * u : zone.alertY * h / CANVAS_H + height / 2;
  const inset = right ? -1 : 1;
  const obstacles = layout?.bounds || [];
  const step = 14 * u;
  // Test the gap above the actual button, then its inner edge. Never
  // relocate a warning over the central area used to steer and aim.
  for (let row = 0; row < 7; row++) {
    const y = top - height - row * step;
    if (y < 4 * u) break;
    for (const col of [0, 1, -1, 2, -2]) {
      const x = clamp(cx - half + col * step * inset, 5 * u, w - width - 5 * u);
      if (obstacles.some(b => x < b.x + b.w + 3 * u && x + width + 3 * u > b.x &&
          y < b.y + b.h + 3 * u && y + height + 6 * u > b.y)) continue;
      return { x, y, w: width, h: height, tip: clamp(hit.x, x + 7 * u, x + width - 7 * u),
        single, label, contacts: group.contacts, mine: count === 0 };
    }
  }
  return null;
}

export function planThumbAlerts(world, team, camX, camY, zoom, w, h, layout) {
  if (!world || world.state !== 'playing' || world._camPeek?.active) return [];
  const u = layout?.unit || 1;
  const left = THUMB_OCCLUSION_ZONES.left, right = THUMB_OCCLUSION_ZONES.right;
  const groups = [null, null];
  function check(target, mine) {
    const x = w / 2 + (target.x - camX) * zoom;
    const y = h / 2 + (target.y - camY) * zoom * GROUND_SCALE;
    if (x < 10 || x > w - 10 || y < 10 || y > h - 10) return;
    const side = x < w / 2 ? 0 : 1;
    let box;
    if (layout) {
      const pad = 9 * u;
      if (nearControl(x, y, layout.stick, pad)) {
        box = layout.stick;
      } else {
        box = layout.pads?.find(b => nearControl(x, y, b, pad));
        if (!box) return;
      }
    } else if (side ? x < right.xMin * w / CANVAS_W || y < right.yMin * h / CANVAS_H
      : x > left.xMax * w / CANVAS_W || y < left.yMin * h / CANVAS_H) return;
    const g = groups[side] ??= { hit: { x, m: target }, count: 0, mines: 0, contacts: [], box };
    if (mine) g.mines++;
    else {
      g.contacts.push(target);
      g.count++;
    }
  }
  for (const m of world.mechs || []) {
    if (!m || m.dead || m.team === team || world.isMechStealthedFrom?.(m, team)) continue;
    check(m, false);
  }
  for (const z of world.blazeZones || []) {
    if (!z) continue;
    const owner = Number.isInteger(z.ownerTeam) ? z.ownerTeam : world.getOwnerTeam?.(z.owner);
    if (owner !== team && !submergedEmber(world, z)) check(z, true);
  }
  const out = [];
  for (let side = 0; side < 2; side++) {
    if (!groups[side]) continue;
    const slot = alarmSlot(groups[side], side, w, h, layout, u);
    if (slot) out.push(slot);
  }
  return out;
}

export function drawThumbZoneAlerts(ctx, world, myTeam, camX, camY, zoom, enabled = true, canvasW = CANVAS_W, canvasH = CANVAS_H, slots = null, u = 1, highContrast = false) {
  if (!enabled) return;
  const alarms = slots ?? planThumbAlerts(world, myTeam, camX, camY, zoom, canvasW, canvasH);
  for (const { x, y, w, h, tip, single, label, mine } of alarms) {
    const ink = mine ? '#ffcd6c' : highContrast ? CONTRAST_ENEMY.light : '#ff9097';
    ctx.save();
    ctx.fillStyle = mine ? '#35220bef' : '#3b101bee';
    ctx.strokeStyle = ink;
    ctx.lineWidth = 1.1 * u;
    roundRectPath(ctx, x, y, w, h, 6 * u);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = ink;
    ctx.beginPath();
    ctx.moveTo(tip - 4 * u, y + h);
    ctx.lineTo(tip + 4 * u, y + h);
    ctx.lineTo(tip, y + h + 4 * u);
    ctx.closePath();
    ctx.fill();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '750 ' + 11 * u + 'px system-ui, sans-serif';
    ctx.fillStyle = mine ? '#ffedbd' : '#fff0ee';
    if (single) {
      // This chip replaces the nameplate behind the thumb. Keep the
      // level and remaining life together so neither can float away.
      const health = clamp(single.hp / (single.maxHp || 1), 0, 1);
      const inset = 5 * u, bar = w - 2 * inset;
      ctx.fillText(getMechTier(single).level + ' · ' + label, x + w / 2, y + 9 * u, w - 7 * u);
      ctx.fillStyle = '#13080c';
      ctx.fillRect(x + inset, y + 16 * u, bar, 3 * u);
      ctx.fillStyle = '#ff697b';
      ctx.fillRect(x + inset, y + 16 * u, Math.max(1.5 * u, bar * health), 3 * u);
    } else {
      ctx.fillText(label, x + w / 2, y + h / 2, w - 6 * u);
    }
    ctx.restore();
  }
}
