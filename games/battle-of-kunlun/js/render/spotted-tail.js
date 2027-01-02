import { brush, fleck } from './pigment.js';

// A single spine from the rump to the golden tuft. Its two control points
// divide the reach in thirds, so every spot stays on the flexing tail.
export function spottedTail(ctx, span, root, tip, quiet, color = '#ab78cf') {
  if (span < 3) return;
  const w = Math.min(12, span * .18);
  const a = span / 3, b = 2 * a;
  // Offset the flanks across the local tangent. A vertical flick must
  // have the same weight as a horizontal one.
  const shoulder = w * root / Math.hypot(a, root);
  const wrist = w * tip / Math.hypot(a, tip);
  ctx.beginPath();
  ctx.moveTo(0, -w);
  ctx.bezierCurveTo(a + shoulder, root - w * 1.3, b - wrist * .7, tip - w * .8, span, -w * .33);
  ctx.bezierCurveTo(b + wrist, tip + w, a - shoulder, root + w * 1.35, 0, w);
  ctx.quadraticCurveTo(-w, 0, 0, -w);
  ctx.fillStyle = '#392042';
  ctx.fill();
  ctx.beginPath();
  ctx.moveTo(1, -w * .68);
  ctx.bezierCurveTo(a + shoulder * .81, root - w * 1.14, b - wrist * .57, tip - w * .62, span, -w * .08);
  ctx.bezierCurveTo(b + wrist * .41, tip + w * .39, a - shoulder * .41, root + w * .5, 1, w * .56);
  ctx.fillStyle = color;
  ctx.fill();
  const count = quiet ? 4 : 7;
  for (let i = 1; i <= count; i++) {
    const u = i / (count + 1), v = 1 - u;
    const y = 3 * u * v * (v * root + u * tip);
    const slope = (v * (v - 2 * u) * root + u * (2 * v - u) * tip) / a;
    const spread = Math.min(1, span / 132) / Math.sqrt(1 + slope * slope);
    const dx = (i % 2 ? 1 : -1) * (5 - u * 2.5) * spread;
    fleck(ctx, span * u, y, dx - slope * 4 * spread, dx * slope + 4 * spread, .97, '#321d43');
  }
  ctx.save();
  ctx.translate(span, 0);
  ctx.rotate(Math.atan2(-tip, a));
  if (!quiet) brush(ctx, 0, 0, Math.min(63, span), -28, '#e9aaff', .9);
  ctx.scale(w / 12, w / 12);
  ctx.beginPath();
  ctx.moveTo(-21, -5);
  ctx.bezierCurveTo(-10, -10, -4, -8, 0, 0);
  ctx.quadraticCurveTo(-1, 18, -27, 22);
  ctx.quadraticCurveTo(-12, 14, -12, 7);
  ctx.lineTo(-23, 5);
  ctx.closePath();
  ctx.fillStyle = '#ffbc53';
  ctx.fill();
  ctx.strokeStyle = '#462333';
  ctx.lineWidth = 1.8;
  ctx.stroke();
  fleck(ctx, -8, -1, 4, 4, 1, '#fff2bd');
  ctx.restore();
}

// Wind-up and release share the same sweeping tip, with the root
// hidden under the caster. The danger edge stays at the full radius.
export function constrict(ctx, r, t, reduced, crowded) {
  const reach = r * (.98 - .32 * t * t);
  const angle = reduced ? .5 : -1.2 + (t + .47 * t * (1 - t)) * 4.4;
  ctx.rotate(angle);
  if (!reduced && !crowded && reach > 38) {
    // Shed the previous turn in fragments. Never draw a second tail.
    for (let i = 1; i <= 3; i++) {
      ctx.save();
      ctx.rotate(-i * .69);
      ctx.translate(reach * (.98 - i * .04), 0);
      ctx.rotate(1.29);
      brush(ctx, 0, 0, reach * (.72 - i * .06), -reach * .28, '#ce89ec', .9 - i * .14);
      fleck(ctx, 0, i * 2, 12 - i * 2, 1, .54, '#ffe3a9');
      ctx.restore();
    }
  }
  spottedTail(ctx, reach, -reach * 1.09, -reach * .89, reduced || crowded);
}
