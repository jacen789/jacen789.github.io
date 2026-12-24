import { FANG_TAKE_RADIUS } from '../core/constants.js';
import { GROUND_SCALE } from '../core/valley.js';
import { CAMP_LABELS, fangControl, hasSiegeWave } from '../core/battle-guide.js';
import { drawFigure, drawSmallFigure, drawSanctuary } from './sprites.js';
import { fitLabelX, labelFits, roundRectPath } from './nameplate.js';
import { ALLY, ENEMY, INK, SELF, TAU, beam, caption, disk, drawFang, gem, halo, polygon, stand, telegraph } from './space.js';

const beaconHeight = s => s.kind === 'base' ? 5 : s.role === 'inner' ? 169 : 111;

export function drawTowerReach(ctx, s, view) {
  if (s.destroyed) return;
  const { local, team } = view;
  const r = s.attackRange;
  const danger = s.team !== team;
  const targeted = danger && s.lockedTargetId != null && s.lockedTargetId === local?.id;
  const nearby = local && Math.hypot(local.x - s.x, local.y - s.y) < r + 175;
  const open = s.kind === 'turret' && hasSiegeWave(s, view.world.minions);
  if (danger ? nearby || s.lockedTargetId != null : open && nearby) {
    ctx.save();
    if (!targeted) ctx.setLineDash(open ? [28, 6] : [12, 9]);
    disk(ctx, s.x, s.y, r, targeted ? '#ef342627' : open ? '#ffd4510b' : '#6228140b',
      targeted ? '#ff624a' : open ? '#ffdc75e0' : '#ff9a79d6', targeted ? 3.6 : open ? 3 : 2.1);
    ctx.restore();
  }
}

// Draw above the eaves. From below, an entire short lock line would
// otherwise disappear under the roof just when the player needs to retreat.
export function drawTowerLock(ctx, s, { local, time }) {
  if (!local || local.dead || s.lockedTargetId !== local.id) return;
  ctx.save();
  ctx.lineWidth = 3;
  ctx.strokeStyle = '#ff634d';
  ctx.setLineDash([11, 9]);
  ctx.lineDashOffset = -time * 62;
  ctx.beginPath();
  ctx.moveTo(s.x, s.y - beaconHeight(s) / GROUND_SCALE);
  ctx.lineTo(local.x, local.y - 14 / GROUND_SCALE);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.translate(local.x, local.y);
  for (let i = 0; i < 3; i++) {
    ctx.rotate(TAU / 3);
    polygon(ctx, [58, -10, 58, 10, 43, 0], '#ff6046', '#ffdfac');
  }
  ctx.restore();
}

// A flash crosses the scene after the solid figures. Starting below a roof
// would hide short shots from the player standing underneath it.
export function drawStructureBeam(ctx, s, team) {
  const enemy = s.team !== team;
  const base = s.kind === 'base';
  const x = s.x + (base ? (enemy ? -10 : 10) : 0);
  const y = s.y - beaconHeight(s) / GROUND_SCALE;
  const color = enemy ? ENEMY : ALLY;
  const opacity = Math.min(1, s.laserBeamTimer / .15);
  beam(ctx, x, y, s.laserTargetX, s.laserTargetY - 17 / GROUND_SCALE, color,
    6 + (s.targetHeatStacks || 0) * 1.5, opacity);
}

// Keep the quiet side of the lane clear. A wounded objective, a live
// siege or a deliberate map peek always restores the information.
function showHealth(view, target) {
  const hero = view.local;
  return !hero || hero.dead || view.world._camPeek?.active || target.hp < target.maxHp ||
    Math.hypot(target.x - hero.x, target.y - hero.y) <= 520;
}

export function drawStructure(ctx, s, view) {
  const { visible, team, time, tags } = view;
  const base = s.kind === 'base';
  const radius = base ? 112 : 76;
  const red = s.team !== team;
  const color = red ? '#ff6960' : '#48dfff';
  const ruined = s.destroyed || s.hp <= 0;
  const underRoof = !ruined && visible.some(m => Math.abs(m.x - s.x) < radius + 24 &&
    m.y < s.y && s.y - m.y < (s.role === 'inner' ? 276 : 222));
  ctx.save();
  halo(ctx, s.x + 16, s.y + 5, radius * 1.27, radius * 1.14, '#041324', ruined ? .36 : .84);
  const exposed = !base && !ruined && hasSiegeWave(s, view.world.minions);
  if (!base && !ruined) {
    ctx.save();
    ctx.translate(s.x, s.y);
    ctx.rotate(time * .22);
    if (exposed) ctx.setLineDash([18, 24]);
    disk(ctx, 0, 0, 84, null, exposed ? '#ffe086' : color + 'ac', exposed ? 5 : 3);
    ctx.restore();
  }
  stand(ctx, s.x, s.y);
  if (underRoof) ctx.globalAlpha = .42;
  if (!drawSanctuary(ctx, red ? 1 : 0, s, ruined)) {
    gem(ctx, 0, -29, radius * .5, 54, ruined ? '#545e6f' : color);
  }
  if (!ruined) {
    const x = base ? (red ? -10 : 10) : 0;
    const y = -beaconHeight(s);
    const hit = (s.hitFlashTimer || 0) > 0;
    const light = hit ? '#ffe0b6' : exposed ? SELF : color;
    halo(ctx, x, y, base ? 42 : 36, base ? 46 : 36, light, hit ? 1 : .65 + .16 * Math.sin(time * 3));
    gem(ctx, x, y, base ? 10 : s.role === 'inner' ? 7 : 11, base ? 16 : s.role === 'inner' ? 10 : 16, light, '#ffffdd');
    const shielded = base && view.towers[s.team];
    const locked = red && s.lockedTargetId != null && s.lockedTargetId === view.local?.id;
    const title = locked ? '锁定你' : base ? shielded ? '灵玉 · 有盾' : '灵玉'
      : exposed ? s.name + ' · 破甲' : s.name;
    if (locked || exposed || s.laserBeamTimer > 0 || showHealth(view, s)) {
      tags.push({
        target: s, title, color, y: base ? -151 : y - 34, large: base || exposed, exposed,
        value: Math.ceil(s.hp),
      });
    }
  }
  ctx.restore();
}

export function drawWildRange(ctx, camp, view) {
  if (camp.alive && camp.kind === 'overlord' && view.world.practice?.scene === 'fang') {
    ctx.save();
    ctx.setLineDash([10, 8]);
    disk(ctx, camp.x, camp.y, FANG_TAKE_RADIUS, null, '#ffe08c', 3);
    ctx.restore();
  }
  if (camp.alive && camp.aoeWindup > 0) {
    telegraph(ctx, camp.x, camp.y, camp.aoeRadius, true, 1 - camp.aoeWindup / (camp.aoeWindupDur || 1));
  }
  if (camp.aoeFlashTimer > 0) disk(ctx, camp.x, camp.y, camp.aoeRadius, '#ffde8b44', SELF, 3);
  if (camp.dropTime > 0) {
    const { flight, contested } = fangControl(camp, view.visible);
    const arc = 4 * flight * (1 - flight);
    const lift = view.reduced ? 33 : 33 + (flight > 0 ? 112 * arc : Math.sin(view.time * 3.6) * 4);
    const rim = contested ? '#ff8568' : '#ffdf75';
    ctx.save();
    disk(ctx, camp.x, camp.y, FANG_TAKE_RADIUS, contested ? '#f45a462e' : '#ffce512e', rim, 3.5);
    if (flight > 0) disk(ctx, camp.x, camp.y, FANG_TAKE_RADIUS * flight, null, '#fff3b9', 2.4);
    disk(ctx, camp.x, camp.y, FANG_TAKE_RADIUS - 8, null, '#ffe69787', 1.5);
    stand(ctx, camp.x, camp.y, lift);
    halo(ctx, 0, 0, 52, 44, '#ffb22b', .9);
    drawFang(ctx, 0, 0, 1);
    // The tooth can arc behind a player. Keep its countdown on the rim
    // and place it only after the heroes' health bars have been reserved.
    const title = contested ? '争夺中' : flight > 0 ? '即将落牙' : '穷奇牙';
    view.tags.push({ target: camp, fang: true, title, value: Math.ceil(camp.dropTime) + 's', color: rim });
    ctx.restore();
  } else if (!camp.alive && camp.respawnTimer > 0 && view.local &&
      Math.hypot(view.local.x - camp.x, view.local.y - camp.y) < 345 &&
      !view.visible.some(m => Math.hypot(m.x - camp.x, m.y - camp.y) < 114)) {
    ctx.save();
    stand(ctx, camp.x, camp.y);
    caption(ctx, Math.ceil(camp.respawnTimer) + 's', 0, 0, '#fff3d0c0', 13 * view.textScale);
    ctx.restore();
  }
}

export function drawWild(ctx, camp, view) {
  const { time, tags, local } = view;
  const { x, y, r, name, kind } = camp;
  const big = kind === 'tyrant' || kind === 'overlord';
  const col = camp.color || SELF;
  const h = Math.sin(time * 2 + x) * 3;
  ctx.save();
  halo(ctx, x, y, r * 1.76, r * 1.35, '#061e25', .7);
  stand(ctx, x, y, 4 + h);
  if (big) {
    if (view.visible.some(m => Math.abs(m.x - x) < 50 && m.y > y - 95 && m.y < y + 40)) {
      ctx.globalAlpha *= .5;
    }
    const angle = Math.atan2((local?.y ?? 1400) - y, (local?.x ?? 1400) - x);
    drawFigure(ctx, kind === 'tyrant' ? 10 : 11, angle, camp.aoeWindup > 0 ? 7 : 0, 1.48);
  } else {
    halo(ctx, 0, -25, 44, 40, col, .46);
    const bird = kind === 'blue_buff';
    const pose = camp.hitFlashTimer > 0 ? 5 : Math.floor(time * (bird ? 5 : 2.8) + x) % 5;
    if (local?.x < x) ctx.scale(-1, 1);
    if (!drawSmallFigure(ctx, bird ? 2 : 3, pose)) gem(ctx, 0, -25, 19, 26, col);
  }
  if (camp.hitFlashTimer > 0) halo(ctx, 0, -30, 38, 29, '#ffffbc', .9);
  if (big || showHealth(view, camp)) {
    const idle = camp.hp >= camp.maxHp;
    tags.push({
      target: camp, title: idle ? CAMP_LABELS[kind] : name, color: SELF,
      y: big ? -95 : -70, large: big, value: idle ? null : Math.ceil(camp.hp),
    });
  }
  ctx.restore();
}

export function drawObjectiveTag(ctx, tag, view) {
  const { textScale: scale, bars } = view;
  const { target: s, color, title, value, large, fang } = tag;
  const width = large || fang ? 112 : 88;
  const x = fitLabelX(view, s.x, width / 2 + 2);
  if (x === null) return;
  ctx.save();
  stand(ctx, x, s.y);
  const foot = s.y * GROUND_SCALE;
  const below = (s.r ?? 0) + 34 * scale;
  const gap = 32 * scale;
  const rim = FANG_TAKE_RADIUS * GROUND_SCALE + 21 * scale;
  const positions = fang ? [rim, -rim, rim + gap, -rim - gap, -rim - gap * 2]
    : [tag.y, tag.y - gap, below, below + gap, tag.y - gap * 2];
  const y = positions.find(offset =>
    labelFits(view, x, foot + offset, width / 2, fang ? 13 : 23, fang ? 13 : 9) &&
    !bars.some(bar => Math.abs(x - bar.x) < (width / 2 + (bar.halfWidth || 42) + 3) * scale &&
      Math.abs(foot + offset - bar.y) < (bar.body ? 46 : 30) * scale));
  if (y === undefined) {
    ctx.restore();
    return;
  }
  bars.push({ x, y: foot + y, halfWidth: width / 2 });
  ctx.translate(0, y);
  ctx.scale(scale, scale);
  if (fang) {
    roundRectPath(ctx, -52, -12, 104, 24, 12);
    ctx.fillStyle = '#132327e8';
    ctx.fill();
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.5;
    ctx.stroke();
    drawFang(ctx, -39, 0, .33);
    caption(ctx, title + ' ' + value, 8, 0, '#fff1ba', 14);
    ctx.restore();
    return;
  }
  const ratio = Math.max(0, Math.min(1, s.hp / Math.max(1, s.maxHp)));
  ctx.fillStyle = INK;
  ctx.fillRect(-width / 2 - 2, -1, width + 4, 9);
  ctx.fillStyle = color;
  ctx.fillRect(-width / 2, 1, width * ratio, 5);
  caption(ctx, value == null ? title : title + ' ' + value, 0, -12, tag.exposed ? '#ffe183' : '#fff9e5', 13);
  ctx.restore();
}
