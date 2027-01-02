import { fleck } from './pigment.js';
import { isFieldCue } from '../core/field-cues.js';

// Read in the direction of travel. No fill disk, hazard colour, looping
// animation or moving pointer. The ends are the actual points of contact.
function furrow(ctx, length, slide) {
  const span = Math.min(82, length);
  for (let i = -1; i <= 1; i += 2) {
    const y = i * (slide ? 10 : 15);
    ctx.beginPath();
    ctx.moveTo(-span, i * 4);
    ctx.quadraticCurveTo(-span * .24, y - 6, 0, y);
    ctx.quadraticCurveTo(-span * .24, y + 5, -span, i * 4);
    ctx.fillStyle = slide ? '#402f259e' : '#704329b4';
    ctx.fill();
    fleck(ctx, -span * .32, y - i * 3, span * .51, i * 3, .09, slide ? '#bce5e4' : '#ffdfa0');
  }
  if (!slide) {
    // Piled sand against the front foot, not a second impact.
    for (let i = -2; i <= 2; i++) {
      fleck(ctx, 11 - i * i * 3, i * 7, 6, 3, 1.2, i % 2 ? '#c48a4f' : '#ffdc95');
    }
  }
}

function scatter(ctx, t) {
  for (let i = 0; i < 6; i++) {
    ctx.rotate(1.0472);
    const gap = 10 + 30 * t + i % 3 * 5;
    ctx.beginPath();
    ctx.moveTo(gap, 2);
    ctx.lineTo(gap + 17, -5);
    ctx.lineTo(gap + 8, 5);
    ctx.closePath();
    ctx.fillStyle = i % 2 ? '#b7e684' : '#74bb54';
    ctx.fill();
    ctx.strokeStyle = '#253d21';
    ctx.lineWidth = 1.8;
    ctx.stroke();
  }
}

function collision(ctx, t) {
  // A taper along the incoming force, with two flecks thrown back.
  // Two contacts can overlap. Avoid a stack of direction markers.
  const x = 5 + t * 7;
  fleck(ctx, x - 12, 1, 35 - 14 * t, 0, .55, '#a3491daa');
  fleck(ctx, x - 8, 1, 28 - 14 * t, 0, .39, '#ffef9c');
  for (let side = -1; side <= 1; side += 2) {
    const y = side * (8 + t * 14);
    fleck(ctx, -9, y, -13, side * 9, .59, '#ffdc8c');
    fleck(ctx, -21, y * 1.73, -5, side * 7, .74, '#fff8cb');
  }
}

function claw(ctx, t) {
  for (let i = -1; i <= 1; i++) {
    const y = i * 13, x = 6 + t * 23;
    ctx.beginPath();
    ctx.moveTo(-27, y - 10);
    ctx.quadraticCurveTo(-12, y + 11, x, y + 12);
    ctx.quadraticCurveTo(-11, y - 1, -27, y - 10);
    ctx.fillStyle = '#7d3e1c';
    ctx.fill();
    fleck(ctx, x * .28, y + 7, 21, 6, .17, '#ffcf83');
  }
}

function vapor(ctx, t) {
  for (let i = -1; i <= 1; i += 2) {
    ctx.beginPath();
    ctx.moveTo(-41, i * 9);
    ctx.quadraticCurveTo(-5, i * (35 + t * 18), 18 + t * 20, i * 17);
    ctx.quadraticCurveTo(-16, i * (20 + t * 18), -41, i * 9);
    ctx.fillStyle = '#ddfaffbe';
    ctx.fill();
  }
}

function brokenThread(ctx, length, t) {
  const gap = Math.min(length * .32, 8 + 68 * t);
  ctx.setLineDash([9, 8]);
  ctx.beginPath();
  ctx.moveTo(-length, 0);
  ctx.lineTo(-length * .33 - gap, 0);
  ctx.moveTo(-length * .33 + gap, 0);
  ctx.lineTo(0, 0);
  ctx.strokeStyle = '#d0faff';
  ctx.lineWidth = 3;
  ctx.stroke();
}

function sparks(ctx, length, t) {
  for (let i = 0; i < 8; i++) {
    const x = (i + t) * length / 8 - length;
    const wind = Math.sin(i * 5.3 + t * 4);
    fleck(ctx, x, wind * 14, 7 + 4 * wind, -4, .72, i % 2 ? '#ffbc54' : '#fff2ad');
  }
}

// Tracks lie on the ground. Claws and transferred force flash in
// front of the contacting bodies, below the gate beam and nameplates.
export function drawFieldCues(ctx, arcs, view, raised = false) {
  let pending = false;
  for (const arc of arcs) {
    if (!isFieldCue(arc) || !view.inView(arc.x2, arc.y2, 70)) continue;
    const contact = arc.style === 'transfer' || arc.style === 'retaliation';
    if (raised !== contact) {
      if (contact) pending = true;
      continue;
    }
    const age = 1 - arc.life / arc.maxLife;
    if (raised && age >= .65) continue;
    const t = view.reduced ? .62 : 1 - (1 - age) ** 3;
    const dx = arc.x2 - arc.x1, dy = arc.y2 - arc.y1;
    const length = Math.hypot(dx, dy);
    ctx.save();
    ctx.translate(arc.x2, arc.y2);
    if (length) ctx.rotate(Math.atan2(dy, dx));
    ctx.globalAlpha *= raised ? Math.min(.95, (.65 - age) * 2) : Math.min(.94, (1 - age) * 1.6);
    switch (arc.style) {
      case 'slide': case 'sink': furrow(ctx, length, arc.style === 'slide'); break;
      case 'trample': scatter(ctx, t); break;
      case 'reversal': vapor(ctx, t); break;
      case 'lostLock': brokenThread(ctx, length, t); break;
      case 'spread': sparks(ctx, length, t); break;
      case 'transfer': collision(ctx, t); break;
      case 'retaliation': claw(ctx, t); break;
    }
    ctx.restore();
  }
  return pending;
}
