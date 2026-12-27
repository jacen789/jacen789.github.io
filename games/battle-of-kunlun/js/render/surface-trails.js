import { isAirborne } from '../core/beast-motion.js';
import { isOnWater } from '../core/valley.js';

// Only the local beast and a visible swimming fish leave traces. Screen
// positions, facing changes and the distance covered by a leap do not count.
const hooves = new Set(['greed', 'hunt', 'flood']);
function contact(unit) {
  if (unit.kind === 'heluo') return 'fin';
  if (unit.ownSkill === 'pulse') return 'single';
  if (unit.ownSkill === 'venom' || unit.ownSkill === 'drought') return 'belly';
  return hooves.has(unit.ownSkill) ? 'hoof' : 'paw';
}
const stride = { fin: 12, single: 55, belly: 29, hoof: 38, paw: 34 };

export function surfaceContacts(view, unit, lifted = false) {
  const memory = view.surfaces;
  if (!memory) return [];
  const actor = unit.worldActor ?? unit;
  const fish = unit.kind === 'heluo';
  if (view.reduced || view.crowded || lifted || unit.obscured ||
      (fish ? !unit.alive || unit.strike || unit.pushTime > 0 :
        unit !== view.local || unit.dead || unit.ghostTimer > 0 || unit.pulsePushTime > 0 || isAirborne(unit))) {
    memory.delete(actor);
    return [];
  }
  const { world, team, time } = view;
  const wet = isOnWater(world, unit);
  const shape = contact(unit);
  const pitch = stride[shape];
  let s = memory.get(actor);
  const distance = s ? Math.hypot(unit.x - s.x, unit.y - s.y) : 0;
  const dt = s ? time - s.time : 0;
  // A hidden camp is replaced with a landmark that has a different
  // identity. Never infer a path across even one missed visible frame.
  const skipped = s && view.surfaceFrame !== undefined && view.surfaceFrame !== s.frame + 1;
  if (!s || skipped || team !== s.team || dt < 0 || dt > .25 || distance > dt * 380 + 6) {
    memory.set(actor, { x: unit.x, y: unit.y, time, team, wet, frame: view.surfaceFrame,
      next: pitch, damp: 0, side: 1, marks: [] });
    return [];
  }

  // When the water retreats under a motionless foot there was no step
  // onto land. Also check the former position against today's shoreline.
  if (s.wet && !wet) {
    s.damp = distance > .01 && isOnWater(world, s) ? 3 : 0;
    s.dryUntil = time + 1.4;
    s.next = Math.min(s.next, distance + 15);
  }
  if (wet || time > s.dryUntil) s.damp = 0;
  if (dt > 0 && distance > .01) {
    const dx = (unit.x - s.x) / distance, dy = (unit.y - s.y) / distance;
    for (; s.next <= distance; s.next += pitch) {
      const offset = shape === 'hoof' || shape === 'paw' ? s.side * 10 : 0;
      const p = { x: s.x + dx * s.next - dy * offset, y: s.y + dy * s.next + dx * offset };
      const water = isOnWater(world, p);
      s.side *= -1;
      if (!water && (fish || !s.damp)) continue;
      const rain = world.weather?.rain || 0;
      s.marks.push({ ...p, water, shape, dx, dy, time: time - dt * (1 - s.next / distance),
        duration: water ? (fish ? .91 : .54) : 1.36 - .69 * rain,
        strength: water ? 1 : s.damp-- / 3 });
      if (s.marks.length > 5) s.marks.shift();
    }
    s.next -= distance;
  }
  s.frame = view.surfaceFrame;
  s.time = time;
  s.x = unit.x;
  s.y = unit.y;
  s.wet = wet;
  // Recheck planted marks when a stone lands, a stream dries or the
  // waterline catches up with the walker. Spent marks never reappear.
  let n = 0;
  for (const p of s.marks) {
    if (time - p.time < p.duration && isOnWater(world, p) === p.water) s.marks[n++] = p;
  }
  s.marks.length = n;
  return s.marks;
}

function wake(ctx, view, p, age) {
  const fin = p.shape === 'fin';
  // Ten tails fan out much farther than the head. Their crests appear
  // behind the tips, well away from the two straight attack lines.
  const spread = fin ? 35 + 24 * age : 12 + 29 * age;
  const start = fin ? -11 : 10;
  const end = fin ? -48 : -17;
  const wet = (x, y) => isOnWater(view.world, {
    x: p.x + p.dx * x - p.dy * y, y: p.y + p.dy * x + p.dx * y,
  });
  ctx.fillStyle = '#c6fcf3';
  ctx.beginPath();
  for (const side of [-1, 1]) {
    const y = spread * side + (fin ? 3 * Math.sin(p.time * 8) : 0);
    const high = y * (fin ? 1.16 : 1);
    const near = y * (fin ? .79 : .64);
    if (!wet(start, near) || !wet(end, y) || !wet((start + end) / 2, high)) continue;
    const middle = (start + end) / 2;
    ctx.moveTo(start, near);
    ctx.quadraticCurveTo(middle, high, end, y);
    ctx.quadraticCurveTo(middle, high - side * 7, start, near);
    if (fin && age < .6 && Math.sin(p.time * 11) * side > 0 && wet(-39, y * .8)) {
      ctx.moveTo(-32, y * .85);
      ctx.quadraticCurveTo(-40, y * .89, -46, y * .69);
      ctx.quadraticCurveTo(-39, y * .78, -32, y * .85);
    }
  }
  ctx.fill();
}

function drawWetPrint(ctx, shape) {
  ctx.fillStyle = '#13414c';
  ctx.beginPath();
  const pad = (x, y, w, h, angle) => {
    ctx.moveTo(x + w * Math.cos(angle), y + w * Math.sin(angle));
    ctx.ellipse(x, y, w, h, angle, 0, Math.PI * 2);
  };
  if (shape === 'belly') {
    pad(-4, 0, 15, 4, -.04);
    pad(-19, 5, 4, 2, .24);
  } else if (shape === 'paw') {
    pad(-4, 0, 5, 7.2, 0);
    for (const side of [-1, 0, 1]) pad(5 - 2 * Math.abs(side), side * 6.4, 3.4, 2.6, -side * .54);
  } else {
    const scale = shape === 'single' ? 1.26 : .9;
    for (const side of [-1, 1]) {
      pad(1, side * 4.7 * scale, 8.3 * scale, 3.75 * scale, -side * .18);
      pad(-10 * scale, side * 4.4 * scale, 2.2 * scale, 2.2 * scale, 0);
    }
  }
  ctx.fill();
  // A short broken highlight reads as moisture even at night.
  ctx.fillStyle = '#a1e5dd';
  ctx.beginPath();
  pad(-4, -2, 3.6, 1.6, 0);
  ctx.fill();
}

export function drawSurfaceTrail(ctx, view, unit, lifted) {
  for (const p of surfaceContacts(view, unit, lifted)) {
    const age = (view.time - p.time) / p.duration;
    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.rotate(Math.atan2(p.dy, p.dx));
    ctx.globalAlpha *= (p.water ? .74 : .95) * p.strength * (1 - age ** 1.4);
    if (p.water) wake(ctx, view, p, age);
    else drawWetPrint(ctx, p.shape);
    ctx.restore();
  }
}
