import { isFieldCue } from '../core/field-cues.js';

// Read in the direction of travel. No fill disk, hazard colour, looping
// animation or moving pointer. The ends are the actual points of contact.
function furrow(ctx, length, slide) {
  ctx.lineCap = 'round';
  for (let i = -1; i <= 1; i += 2) {
    ctx.beginPath();
    ctx.moveTo(-length, i * 5);
    ctx.lineTo(-length * .3, i * 8);
    ctx.lineTo(0, i * (slide ? 10 : 15));
    ctx.strokeStyle = slide ? '#422d21' : '#704329';
    ctx.lineWidth = 6;
    ctx.stroke();
    ctx.strokeStyle = slide ? '#bce5e4' : '#ffdfa0';
    ctx.lineWidth = 2;
    ctx.stroke();
  }
  if (!slide) {
    // Piled sand against the front foot, not a second impact.
    for (let i = -2; i <= 2; i++) {
      ctx.fillStyle = i % 2 ? '#c48a4f' : '#ffdc95';
      ctx.fillRect(9 - i * i * 3, i * 7 - 3, 8, 6);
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
  ctx.lineJoin = 'round';
  ctx.beginPath();
  const tip = 7 + t * 9;
  ctx.moveTo(-55 + t * 31, 1);
  ctx.lineTo(-3, -5);
  ctx.lineTo(tip, -1);
  ctx.lineTo(-1, 5);
  ctx.closePath();
  for (let side = -1; side <= 1; side += 2) {
    const y = side * (9 + t * 12);
    ctx.moveTo(0, y);
    ctx.lineTo(-14, y + side * 2);
    ctx.lineTo(-23 + side * 6, y + side * 20);
    ctx.closePath();
  }
  ctx.strokeStyle = '#613617';
  ctx.lineWidth = 4;
  ctx.stroke();
  ctx.fillStyle = '#ffdf83';
  ctx.fill();
  ctx.fillStyle = '#fff6cb';
  ctx.fillRect(-6, -3, 9, 6);
}

function claw(ctx, t) {
  for (let i = -1; i <= 1; i++) {
    const offset = i * 12;
    ctx.beginPath();
    ctx.moveTo(-27, offset - 10);
    ctx.quadraticCurveTo(-12, offset + 5, 6 + t * 23, offset + 12);
    ctx.lineWidth = 6;
    ctx.strokeStyle = '#552919';
    ctx.stroke();
    ctx.lineWidth = 2.8;
    ctx.strokeStyle = '#ffc579';
    ctx.stroke();
  }
}

function vapor(ctx, t) {
  ctx.strokeStyle = '#e5fbff';
  ctx.lineWidth = 6;
  ctx.beginPath();
  for (let i = -1; i <= 1; i += 2) {
    ctx.moveTo(-41, i * 9);
    ctx.quadraticCurveTo(-5, i * (35 + t * 18), 18 + t * 20, i * 17);
  }
  ctx.stroke();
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
    ctx.fillStyle = i % 2 ? '#ffbc54' : '#fff2ad';
    ctx.fillRect(x, i % 3 * 5 - 5, 9, 4);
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
