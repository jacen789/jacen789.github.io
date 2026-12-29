import { hiddenFrom } from '../core/team-sight.js';
import { artContacts, wetSeam, artLine, artPushes } from '../core/art-targets.js';
import { isMechIntangible } from '../core/skill-targeting.js';
import { arrow, landingDanger, landingMarker, markPushes, outline, outlineEchoes } from './aim-marks.js';
import { ALLY, INK, SELF, TAU, beam, gem, markEdge } from './space.js';

function markLineHits(ctx, world, pilot, plan) {
  const { lines, sk, angle } = plan;
  const fork = sk.aim === 'fork';
  const single = sk.aim === 'line';
  ctx.beginPath();
  for (const line of lines) {
    ctx.moveTo(line.x, line.y);
    ctx.lineTo(line.x2, line.y2);
  }
  ctx.lineWidth = sk.radius * 2;
  ctx.lineCap = 'round';
  ctx.strokeStyle = sk.color + '36';
  ctx.stroke();
  for (const l of lines) {
    if (single) {
      arrow(ctx, pilot, { x: l.x2, y: l.y2 }, sk.coiled ? SELF : sk.color, 7);
    } else {
      beam(ctx, l.x, l.y, l.x2, l.y2, fork ? sk.color : ALLY, 5, .82);
      gem(ctx, l.x2, l.y2, 4, 9, SELF, INK);
    }
  }
  if (fork) {
    const focus = { x: pilot.x + Math.cos(angle) * sk.focus, y: pilot.y + Math.sin(angle) * sk.focus };
    if (artContacts(focus, 1, pilot, lines) === 2) {
      outline(ctx, focus, sk.radius, SELF, false);
      gem(ctx, focus.x, focus.y, 7, 11, SELF, INK);
    }
  } else if (sk.id === 'quill') {
    // The pinned quills also come back. Moving after release changes all
    // these rays, and a wall can still deny the return.
    for (const pin of world.zones || []) {
      if (pin.team !== pilot.team || pin.kind !== 'pin') continue;
      const l = artLine(world, pin, pilot, sk.radius);
      ctx.setLineDash([12, 12]);
      beam(ctx, l.x, l.y, l.x2, l.y2, SELF, 4, .72);
      ctx.setLineDash([]);
    }
  }
  if (!single) {
    for (const unit of world.mechs) {
      if (unit.team === pilot.team || isMechIntangible(unit) || hiddenFrom(world, unit, pilot.team)) continue;
      const count = artContacts(unit, sk.radius, pilot, lines);
      if (count) markEdge(ctx, unit.x, unit.y, 32, 0, TAU, fork && count > 1 ? SELF : ALLY);
    }
  }
}

function markRelief(ctx, world, pilot, sk, center, target) {
  const one = sk.aim === 'ally';
  outline(ctx, center, sk.teamRadius, ALLY, true);
  if (one && target !== pilot) arrow(ctx, pilot, target, SELF, 6);
  for (const ally of world.mechs) {
    if (ally.team !== pilot.team || ally.dead || (one && target !== ally)) continue;
    if (Math.hypot(center.x - ally.x, center.y - ally.y) > sk.teamRadius) continue;
    if (!one && ally === pilot) continue;
    markEdge(ctx, ally.x, ally.y, 40, 0, TAU, one ? SELF : ALLY);
    if (one || ally.graceTimer > 0) gem(ctx, ally.x, ally.y - 44, 7, 11, SELF, INK);
  }
}

export function drawArtGuide(ctx, world, pilot, plan, view) {
  const { sk, target, end, lines, points } = plan;
  const center = sk.impact ? end : points[0] || pilot;
  if (lines.length) markLineHits(ctx, world, pilot, plan);
  else if (points.length > 1) {
    outlineEchoes(ctx, points, sk.radius, sk.id === 'stone' ? '#ffd697' : sk.id === 'venom' ? '#acff9f' : ALLY);
    arrow(ctx, pilot, points[0], SELF, 6);
  } else if (sk.radius && (sk.dmg || !sk.teamRadius)) {
    outline(ctx, center, sk.radius, SELF, false);
    if (sk.aim === 'spot') {
      arrow(ctx, pilot, center, SELF, 6);
      if (plan.repair) {
        const { x, y } = plan.repair;
        beam(ctx, center.x, center.y, x, y, '#ffe6a2', 3, .95);
        for (const d of [-1, 1]) gem(ctx, x + d * 10, y, 9, 14, '#ffe6a2', INK);
      } else gem(ctx, center.x, center.y, 7, 11, sk.color, INK);
    }
    if (sk.id === 'coil') outline(ctx, center, sk.radius / 2, '#d6a5ff', true);
  }
  const contact = points.at(-1)?.contact;
  if (contact) {
    const color = wetSeam(world, contact) ? '#ffe690' : '#9cc5ca';
    const { pass: { x, y, dx, dy } } = contact;
    for (const s of [-1, 1]) gem(ctx, x + dx * s * 14, y + dy * s * 14, 9, 14, color, INK);
  }
  if (plan.crossing) {
    const [a, b, c] = plan.crossing.stones;
    beam(ctx, a.x, a.y, c.x, c.y, INK, 9, .72);
    beam(ctx, a.x, a.y, c.x, c.y, '#ffd888', 4, .95);
    for (const p of [a, b, c]) gem(ctx, p.x, p.y, 11, 14, '#ffe6a2', INK);
  }
  if (end) {
    arrow(ctx, pilot, end, sk.aim === 'rescue' ? ALLY : SELF, 9);
    landingMarker(ctx, end, pilot.team, landingDanger(world, pilot, end), view);
    if (target && sk.aim === 'prey') markEdge(ctx, target.x, target.y, 36, 0, TAU, SELF);
  }
  if (sk.teamRadius && (!sk.dmg || sk.teamRadius !== sk.radius)) {
    markRelief(ctx, world, pilot, sk, center, target);
  }
  if (sk.push) markPushes(ctx, artPushes(world, pilot, plan), sk.push, pilot);
}
