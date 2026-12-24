import { GROUND_SCALE } from '../core/valley.js';
import { drawFigure, drawProp, drawSanctuary } from './sprites.js';
import { fitLabelX, labelFits } from './nameplate.js';
import { ALLY, ENEMY, INK, SELF, TAU, beam, caption, disk, gem, halo, polygon, stand, telegraph } from './space.js';

export function drawTowerReach(ctx, s, view) {
  if (s.destroyed) return;
  const { local, team, time } = view;
  const r = s.attackRange;
  const danger = s.team !== team;
  const targeted = danger && s.lockedTargetId != null && s.lockedTargetId === local?.id;
  const nearby = local && Math.hypot(local.x - s.x, local.y - s.y) < r + 175;
  if (danger && (nearby || s.lockedTargetId != null)) {
    ctx.save();
    const cover = !targeted && s.lockedTargetId != null;
    if (!targeted) ctx.setLineDash([12, 8]);
    disk(ctx, s.x, s.y, r, targeted ? '#ef342627' : '#62281410',
      targeted ? '#ff624a' : cover ? '#ffe8abb2' : '#ff9a79d6', targeted ? 3.6 : 2.1);
    if (targeted) {
      ctx.lineWidth = 2.8;
      ctx.strokeStyle = '#ff5544';
      ctx.setLineDash([9, 7]);
      ctx.lineDashOffset = -time * 62;
      ctx.beginPath();
      ctx.moveTo(s.x, s.y);
      ctx.lineTo(local.x, local.y);
      ctx.stroke();
    }
    ctx.restore();
  }
}

// A flash crosses the scene after the solid figures. Starting below a roof
// would hide short shots from the player standing underneath it.
export function drawStructureBeam(ctx, s, team) {
  const enemy = s.team !== team;
  const base = s.kind === 'base';
  const x = s.x + (base ? (enemy ? -10 : 10) : 0);
  const y = s.y - (base ? 5 : 134) / GROUND_SCALE;
  const color = enemy ? ENEMY : ALLY;
  const opacity = Math.min(1, s.laserBeamTimer / .15);
  beam(ctx, x, y, s.laserTargetX, s.laserTargetY - 17 / GROUND_SCALE, color,
    6 + (s.targetHeatStacks || 0) * 1.5, opacity);
}

export function drawStructure(ctx, s, view) {
  const { visible, team, time, tags } = view;
  const base = s.kind === 'base';
  const radius = base ? 112 : 64;
  const red = s.team !== team;
  const color = red ? '#ff6960' : '#48dfff';
  const ruined = s.destroyed || s.hp <= 0;
  const underRoof = !ruined && visible.some(m => Math.abs(m.x - s.x) < radius + 24 &&
    m.y < s.y && s.y - m.y < 222);
  ctx.save();
  halo(ctx, s.x + 16, s.y + 5, radius * 1.27, radius * 1.14, '#041324', ruined ? .36 : .84);
  stand(ctx, s.x, s.y);
  if (underRoof) ctx.globalAlpha = .42;
  if (!drawSanctuary(ctx, red ? 1 : 0, base, ruined)) {
    gem(ctx, 0, -29, radius * .5, 54, ruined ? '#545e6f' : color);
  }
  if (!ruined) {
    const x = base ? (red ? -10 : 10) : 0;
    const y = base ? -2 : -131;
    const hit = (s.hitFlashTimer || 0) > 0;
    halo(ctx, x, y, base ? 42 : 29, base ? 46 : 28, hit ? '#ffe0b6' : color, hit ? 1 : .64 + .15 * Math.sin(time * 3));
    gem(ctx, x, y - 3, base ? 10 : 5, base ? 16 : 9, hit ? '#ffefd3' : color, '#ffffdd');
    const shielded = base && view.towers[s.team];
    const locked = red && s.lockedTargetId != null && s.lockedTargetId === view.local?.id;
    const title = locked ? '锁定你' : base ? shielded ? '灵玉 · 有盾' : '灵玉' : '守护塔';
    tags.push({
      target: s, title, color, y: -151, large: base,
      value: Math.ceil(s.hp),
    });
  }
  ctx.restore();
}

export function drawWildRange(ctx, camp, view) {
  if (camp.alive && camp.aoeWindup > 0) {
    telegraph(ctx, camp.x, camp.y, camp.aoeRadius, true, 1 - camp.aoeWindup / (camp.aoeWindupDur || 1));
  }
  if (camp.aoeFlashTimer > 0) disk(ctx, camp.x, camp.y, camp.aoeRadius, '#ffde8b44', SELF, 3);
  if (!camp.alive && camp.respawnTimer > 0 && view.local &&
      Math.hypot(view.local.x - camp.x, view.local.y - camp.y) < 345) {
    ctx.save();
    stand(ctx, camp.x, camp.y);
    caption(ctx, Math.ceil(camp.respawnTimer) + 's', 0, 0, '#fff3d0c0', 13);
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
    const angle = Math.atan2((local?.y ?? 1400) - y, (local?.x ?? 1400) - x);
    drawFigure(ctx, kind === 'tyrant' ? 10 : 11, angle, camp.aoeWindup > 0 ? 7 : 0, 1.48);
  } else {
    halo(ctx, 0, -25, 44, 40, col, .46);
    if (!drawProp(ctx, kind === 'blue_buff' ? 4 : 5)) gem(ctx, 0, -25, 19, 26, col);
    halo(ctx, 0, -5, 15, 13, col, .75);
  }
  if (camp.hitFlashTimer > 0) halo(ctx, 0, -30, 38, 29, '#ffffbc', .9);
  tags.push({ target: camp, title: name, color: SELF, y: big ? -95 : -62, large: big, value: Math.ceil(camp.hp) });
  ctx.restore();
}

export function drawMeteor(ctx, ev, time) {
  const t = Math.max(0, Math.min(1, 1 - ev.timer / ev.maxTimer));
  telegraph(ctx, ev.x, ev.y, ev.r, true, t);
  ctx.save();
  stand(ctx, ev.x, ev.y, 260 * (1 - t * t));
  halo(ctx, 0, 0, 36, 44, '#ffca49', .8);
  gem(ctx, 0, 0, 18, 25, '#ff843a');
  for (let i = 0; i < 7; i++) {
    const a = TAU * i / 7 + time;
    gem(ctx, 17 * Math.cos(a), 13 * Math.sin(a) - 29, 2, 10, SELF);
  }
  ctx.restore();
}

export function drawBuildingTag(ctx, tag, view) {
  const { textScale: scale, bars } = view;
  const { target: s, color, title, value, large } = tag;
  const width = (large ? 112 : 88);
  const x = fitLabelX(view, s.x, width / 2 + 2);
  if (x === null) return;
  const ratio = Math.max(0, Math.min(1, s.hp / Math.max(1, s.maxHp)));
  ctx.save();
  stand(ctx, x, s.y);
  const foot = s.y * GROUND_SCALE;
  const below = (s.r ?? 0) + 34 * scale;
  const gap = 32 * scale;
  const y = [tag.y, tag.y - gap, below, below + gap, tag.y - gap * 2].find(offset =>
    labelFits(view, x, foot + offset, width / 2, 23, 9) &&
    !bars.some(bar => Math.abs(x - bar.x) < (width / 2 + (bar.halfWidth || 42) + 3) * scale &&
      Math.abs(foot + offset - bar.y) < (bar.body ? 46 : 30) * scale));
  if (y === undefined) {
    ctx.restore();
    return;
  }
  bars.push({ x, y: foot + y, halfWidth: width / 2 });
  ctx.translate(0, y);
  ctx.scale(scale, scale);
  ctx.fillStyle = INK;
  ctx.fillRect(-width / 2 - 2, -1, width + 4, 9);
  ctx.fillStyle = color;
  ctx.fillRect(-width / 2, 1, width * ratio, 5);
  caption(ctx, title + ' ' + value, 0, -12, '#fff9e5', 13);
  ctx.restore();
}
