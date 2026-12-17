import { drawCalligraphicSlash, drawGlintStar, drawPetal, drawRoninArt } from './art.js';
import { BLOOM_RADIUS } from './lanterns.js';
import { createScarfNodes } from './ambient.js';

export function lanternLayout(points, w, h) {
  const portrait = h > w;
  const marginX = Math.min(88, Math.max(36, Math.min(w, h) * 0.125));
  const marginTop = Math.min(84, Math.max(44, Math.min(w, h) * 0.13));
  const marginBottom = Math.min(108, Math.max(portrait ? 86 : 68, Math.min(w, h) * 0.17));
  const dx = (w - marginX * 2) / (portrait ? 4 : 6);
  const dy = (h - marginTop - marginBottom) / (portrait ? 6 : 4);
  const step = Math.min(dx, dy);
  const sx = Math.min(dx, step * 1.33);
  const sy = Math.min(dy, step * 1.33);
  const cy = marginTop + (h - marginTop - marginBottom) * 0.5;
  return {
    w, h, sx, sy,
    size: Math.min(1.5, Math.max(0.66, step / 74)),
    points: points.map(([x, y]) => ({
      x: w / 2 + (portrait ? 2 - y : x - 3) * sx,
      y: cy + (portrait ? 3 - x : y - 2) * sy,
    })),
  };
}

/**
 * Deterministic lightweight particle pool (fireflies, petals, rain, snow, sky lanterns)
 * driven purely by continuous wall time so rendering stays allocation-free.
 */
export function createAmbientPool() {
  const seeds = [];
  for (let i = 0; i < 28; i++) {
    const s1 = Math.sin(i * 127.1 + 31.7) * 43758.5453;
    const s2 = Math.sin(i * 269.5 + 183.3) * 43758.5453;
    const s3 = Math.sin(i * 419.2 + 71.9) * 43758.5453;
    seeds.push({
      u: s1 - Math.floor(s1),
      v: s2 - Math.floor(s2),
      p: s3 - Math.floor(s3),
    });
  }
  return seeds;
}

function halo(ctx, radius, center, edge) {
  const g = ctx.createRadialGradient(0, 0, 0, 0, 0, radius);
  g.addColorStop(0, center);
  g.addColorStop(1, edge);
  ctx.fillStyle = g;
  ctx.fillRect(-radius, -radius, radius * 2, radius * 2);
}

function easeOutCubic(t) {
  const k = 1 - Math.max(0, Math.min(1, t));
  return 1 - k * k * k;
}

function drawRoundedPill(ctx, cx, cy, text, bg, border, color, fontSize) {
  ctx.save();
  ctx.font = `700 ${fontSize}px system-ui, "PingFang SC", sans-serif`;
  const tw = ctx.measureText(text).width;
  const pw = tw + fontSize * 1.15;
  const ph = fontSize * 1.72;
  const x = cx - pw * 0.5;
  const y = cy - ph * 0.5;
  const r = ph * 0.5;
  ctx.beginPath();
  if (ctx.roundRect) ctx.roundRect(x, y, pw, ph, r);
  else ctx.rect(x, y, pw, ph);
  ctx.fillStyle = bg;
  ctx.fill();
  ctx.strokeStyle = border;
  ctx.lineWidth = 1.3;
  ctx.stroke();
  ctx.fillStyle = color;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, cx, cy + 0.5);
  ctx.restore();
}

function drawAmbientAtmosphere(ctx, pool, w, h, mood, paper, sec, reduced) {
  if (!pool?.length || reduced) return;
  ctx.save();
  if (mood === 'rain') {
    ctx.strokeStyle = paper ? 'rgba(62, 86, 108, 0.22)' : 'rgba(164, 212, 240, 0.22)';
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    for (let i = 0; i < 22; i++) {
      const s = pool[i];
      const prog = (s.v + sec * (0.9 + s.p * 0.55)) % 1;
      const x = ((s.u * w) - prog * 55 + w) % w;
      const y = prog * h;
      ctx.moveTo(x, y);
      ctx.lineTo(x - 6, y + 18);
    }
    ctx.stroke();
    // Subtle expanding puddle ripples
    for (let i = 0; i < 6; i++) {
      const s = pool[i + 10];
      const age = (sec * 0.45 + s.p * 3) % 1;
      const rx = s.u * w;
      const ry = (0.18 + s.v * 0.72) * h;
      ctx.globalAlpha = (1 - age) * (paper ? 0.18 : 0.2);
      ctx.beginPath();
      ctx.ellipse(rx, ry, 5 + age * 28, 3 + age * 14, 0, 0, Math.PI * 2);
      ctx.stroke();
    }
  } else if (mood === 'snow') {
    ctx.fillStyle = paper ? 'rgba(120, 140, 160, 0.35)' : 'rgba(235, 244, 255, 0.65)';
    for (let i = 0; i < 26; i++) {
      const s = pool[i];
      const y = ((s.v + sec * (0.045 + s.p * 0.035)) % 1) * h;
      const x = ((s.u + Math.sin(sec * 0.7 + i) * 0.025 + 1) % 1) * w;
      const r = 1.4 + s.p * 2.2;
      ctx.globalAlpha = 0.28 + s.p * 0.42;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
    }
  } else if (mood === 'sakura' || mood === 'plum' || mood === 'leaves') {
    const isLeaf = mood === 'leaves';
    const isPlum = mood === 'plum';
    for (let i = 0; i < 16; i++) {
      const s = pool[i];
      const y = ((s.v + sec * (0.04 + s.p * 0.03)) % 1) * h;
      const x = ((s.u - sec * 0.018 + Math.sin(sec * 1.1 + i * 1.7) * 0.03 + 2) % 1) * w;
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(sec * (0.9 + s.p) + i);
      ctx.scale(1, 0.4 + 0.6 * Math.abs(Math.cos(sec * 1.4 + i)));
      ctx.globalAlpha = paper ? 0.38 : 0.48;
      ctx.fillStyle = isLeaf ? (i % 2 ? '#d95338' : '#e09142') : isPlum ? '#f3b7b7' : '#f7d5d8';
      const sz = isLeaf ? 5.2 + s.p * 2.5 : 3.8 + s.p * 2;
      ctx.beginPath();
      ctx.moveTo(0, -sz);
      ctx.quadraticCurveTo(sz * 0.9, 0, 0, sz);
      ctx.quadraticCurveTo(-sz * 0.9, 0, 0, -sz);
      ctx.fill();
      ctx.restore();
    }
  } else {
    // firefly / mist / moon — calm drifting golden motes
    const count = mood === 'firefly' ? 22 : 14;
    for (let i = 0; i < count; i++) {
      const s = pool[i];
      const x = ((s.u + Math.sin(sec * (0.28 + s.p * 0.25) + i * 2.1) * 0.045 + 1) % 1) * w;
      const y = ((s.v + Math.cos(sec * (0.22 + s.p * 0.2) + i * 1.4) * 0.04 + 1) % 1) * h;
      const pulse = 0.25 + 0.75 * Math.pow(0.5 + 0.5 * Math.sin(sec * (1.5 + s.p * 1.8) + i * 3), 2);
      const r = (mood === 'firefly' ? 9 : 6) + s.p * 6;
      ctx.save();
      ctx.translate(x, y);
      ctx.globalAlpha = pulse * (paper ? 0.28 : 0.52);
      halo(ctx, r, mood === 'firefly' ? '#ffe285' : '#f4d9a6', 'rgba(244,217,166,0)');
      ctx.restore();
    }
  }
  ctx.restore();
}

function drawSkyLanterns(ctx, pool, w, h, solvedAge, paper, reduced) {
  if (solvedAge < 0 || reduced) return;
  ctx.save();
  const count = 8;
  for (let i = 0; i < count; i++) {
    const s = pool[i + 2];
    const startDelay = i * 0.28;
    if (solvedAge < startDelay) continue;
    const t = solvedAge - startDelay;
    const y = h + 28 - ((t * (26 + s.p * 16)) % (h + 90));
    const x = (0.1 + s.u * 0.8) * w + Math.sin(t * 0.9 + i * 1.9) * 14;
    const sc = 0.45 + s.p * 0.45;
    const fade = Math.min(1, t / 0.8) * Math.min(1, Math.max(0, y / 90));
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(sc, sc);
    ctx.globalAlpha = fade * (paper ? 0.42 : 0.58);
    halo(ctx, 28, 'rgba(255, 198, 92, 0.55)', 'rgba(255, 150, 40, 0)');
    ctx.fillStyle = '#ffcf70';
    ctx.beginPath();
    ctx.moveTo(-8, 8);
    ctx.lineTo(-10, -8);
    ctx.quadraticCurveTo(0, -14, 10, -8);
    ctx.lineTo(8, 8);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#fff5cc';
    ctx.fillRect(-3.5, 2, 7, 5);
    ctx.restore();
  }
  ctx.restore();
}

function drawLantern(ctx, x, y, size, kind, lit, selected, glow, sway, orderNum, paper) {
  ctx.save();
  ctx.translate(x, y);
  // Subtle wet-flagstone warm reflection puddle below lit lanterns
  if (lit && !paper) {
    ctx.save();
    ctx.translate(0, 30 * size);
    ctx.scale(1.35, 0.42);
    halo(ctx, 32 * size, 'rgba(255, 178, 56, 0.28)', 'rgba(255, 120, 20, 0)');
    ctx.restore();
  }
  ctx.scale(size, size);
  ctx.rotate(sway);

  const blue = kind === 'pair';
  const flower = kind === 'bloom';
  const rim = lit ? '#ffe6a3' : blue ? '#9ce0ff' : flower ? '#ffd07a' : '#ffb48d';

  if (selected || lit) {
    const pulse = lit ? 66 + glow * 16 : 50;
    halo(ctx, pulse, lit ? 'rgba(255, 182, 58, 0.72)' : 'rgba(255, 220, 134, 0.62)', 'rgba(255, 144, 32, 0)');
    if (glow > 0) {
      ctx.save();
      ctx.globalAlpha = glow;
      ctx.strokeStyle = '#ffec9f';
      ctx.lineWidth = 2.6 * glow;
      ctx.beginPath();
      ctx.arc(0, 0, 25 + (1 - glow) * 54, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }
  } else {
    // Gentle soft halo even when unlit so lanterns invite the eye on dark stone
    halo(ctx, 29, blue ? 'rgba(130, 210, 255, 0.16)' : flower ? 'rgba(248, 198, 92, 0.22)' : 'rgba(255, 140, 100, 0.14)', 'rgba(0,0,0,0)');
  }

  const pop = 1 + (glow > 0 ? Math.sin(glow * Math.PI) * 0.18 : selected ? 0.08 : 0);
  ctx.scale(pop, pop);

  ctx.lineWidth = 1.4;
  ctx.strokeStyle = rim;
  ctx.beginPath();
  ctx.arc(0, -19, 6, Math.PI, 2 * Math.PI);
  ctx.moveTo(0, 18);
  ctx.lineTo(0, 30);
  ctx.stroke();
  ctx.fillStyle = rim;
  ctx.fillRect(-2.5, 24, 5, 7);

  ctx.beginPath();
  ctx.ellipse(0, 0, 19, 18, 0, 0, Math.PI * 2);
  const silk = ctx.createRadialGradient(-3, -3, 0, 0, 0, 20);
  silk.addColorStop(0, lit ? '#fff8c4' : blue ? '#599bc2' : flower ? '#f2ae4c' : '#d44b37');
  silk.addColorStop(0.72, lit ? '#ffb636' : blue ? '#1a537e' : flower ? '#a45210' : '#96221d');
  silk.addColorStop(1, lit ? '#ee5c0b' : '#210f13');
  ctx.fillStyle = silk;
  ctx.fill();
  ctx.stroke();

  ctx.strokeStyle = lit ? 'rgba(172, 78, 30, 0.48)' : 'rgba(255, 234, 179, 0.28)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.ellipse(0, 0, 12, 18, 0, 0, Math.PI * 2);
  ctx.stroke();

  ctx.fillStyle = rim;
  ctx.fillRect(-9, -20, 18, 3);
  ctx.fillRect(-9, 17, 18, 3);

  if (lit) {
    drawGlintStar(ctx, 0, 0, 10.5, '#fffef0');
  } else if (flower) {
    ctx.fillStyle = '#fff2cb';
    for (let i = 0; i < 5; i++) {
      ctx.rotate(Math.PI * 0.4);
      ctx.beginPath();
      ctx.ellipse(0, -6, 2.65, 4.5, 0, 0, Math.PI * 2);
      ctx.fill();
    }
  } else {
    ctx.strokeStyle = blue ? '#e0f7ff' : '#ffe1b8';
    ctx.lineWidth = 1.8;
    for (const off of blue ? [-3, 3] : [0]) {
      ctx.beginPath();
      ctx.arc(off, 0, blue ? 5.4 : 6, 0, Math.PI * 2);
      ctx.stroke();
    }
  }

  // Tiny chain order badge when previewing a multi-lamp stroke
  if (orderNum > 0 && !lit) {
    ctx.rotate(-sway);
    ctx.beginPath();
    ctx.arc(16, -15, 9, 0, Math.PI * 2);
    ctx.fillStyle = '#f5c475';
    ctx.fill();
    ctx.fillStyle = '#1b1409';
    ctx.font = '800 10.5px ui-monospace, monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(orderNum), 16, -14.5);
  }
  ctx.restore();
}

function drawVermilionSeal(ctx, x, y, text, scale = 1, alpha = 1) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(-0.08);
  ctx.scale(scale, scale);
  ctx.globalAlpha = alpha;
  const s = 46;
  ctx.fillStyle = '#b92d22';
  if (ctx.roundRect) {
    ctx.beginPath();
    ctx.roundRect(-s * 0.5, -s * 0.5, s, s, 6);
    ctx.fill();
  } else {
    ctx.fillRect(-s * 0.5, -s * 0.5, s, s);
  }
  ctx.strokeStyle = 'rgba(255, 240, 224, 0.72)';
  ctx.lineWidth = 1.6;
  ctx.strokeRect(-s * 0.5 + 3.5, -s * 0.5 + 3.5, s - 7, s - 7);
  ctx.fillStyle = '#fff5e6';
  ctx.font = '800 16px "Songti SC", "Noto Serif CJK SC", serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text.slice(0, 1), 0, -9);
  ctx.fillText(text.slice(1, 2), 0, 10);
  ctx.restore();
}

function line(ctx, a, b, color, width, dash = [], dashOffset = 0) {
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.setLineDash(dash);
  ctx.lineDashOffset = dashOffset;
  ctx.beginPath();
  ctx.moveTo(a.x, a.y);
  ctx.lineTo(b.x, b.y);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.lineDashOffset = 0;
}

export function paintCourt(ctx, journey, layout, theme, target, action, time, options = {}) {
  const { size, points, sx, sy } = layout;
  const w = layout.w || ctx.canvas.clientWidth || ctx.canvas.width;
  const h = layout.h || ctx.canvas.clientHeight || ctx.canvas.height;
  const paper = theme === 'paper';
  const reduced = Boolean(options.reduced);
  const hintId = options.hintId || 0;
  const pool = options.pool;
  const solvedAt = options.solvedAt || 0;
  const sec = time * 0.001;

  const { pair, bloom, mood } = journey.court;
  const totalLamps = Math.max(1, points.length - 1);
  const ratio = journey.lit / totalLamps;
  const start = points[journey.source];
  const preview = journey.preview(target);
  const previewOrder = new Map(preview.map((id, i) => [id, i + 1]));
  const ageMs = action ? Math.max(0, time - action.time) : Infinity;
  const age = ageMs * 0.001;
  const gold = paper ? '#96491d' : '#ffdc86';

  ctx.clearRect(0, 0, w, h);
  ctx.save();
  ctx.lineCap = 'round';

  // 1. Gradual courtyard awakening: cool moonlight -> warm golden sanctuary as lamps ignite
  if (ratio > 0) {
    const warmth = ctx.createRadialGradient(w * 0.5, h * 0.5, 20, w * 0.5, h * 0.5, Math.max(w, h) * 0.65);
    warmth.addColorStop(0, paper ? `rgba(218, 152, 58, ${(ratio * 0.14).toFixed(3)})` : `rgba(255, 178, 64, ${(ratio * 0.22).toFixed(3)})`);
    warmth.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = warmth;
    ctx.fillRect(0, 0, w, h);
  }

  // 2. Seasonal atmospheric particles behind lanterns
  drawAmbientAtmosphere(ctx, pool, w, h, mood || 'mist', paper, sec, reduced);

  // 3. Twin-pair thread & preview pulse
  const pairLit = pair && journey.isLit(pair[0]) && (!action?.timingMap?.has(pair[1]) || ageMs >= action.timingMap.get(pair[1]).delayMs);
  if (pair && !pairLit) {
    const pairPreviewed = preview.includes(pair[0]) || preview.includes(pair[1]);
    const color = paper ? '#126791' : pairPreviewed ? '#b9ecff' : '#8fddff';
    if (pairPreviewed) line(ctx, points[pair[0]], points[pair[1]], 'rgba(130, 220, 255, 0.22)', 10);
    line(ctx, points[pair[0]], points[pair[1]], color, pairPreviewed ? 3 : 2.2, [5, 7], reduced ? 0 : -sec * 18);
  }

  // 4. Flower-bloom halo
  const bloomLit = bloom && journey.isLit(bloom) && (!action?.timingMap?.has(bloom) || ageMs >= action.timingMap.get(bloom).delayMs);
  if (bloom && !bloomLit) {
    const lamp = points[bloom];
    const hot = preview.includes(bloom);
    const pulse = reduced ? 1 : 1 + Math.sin(sec * 2.2) * 0.025;
    ctx.beginPath();
    ctx.ellipse(lamp.x, lamp.y, BLOOM_RADIUS * sx * pulse, BLOOM_RADIUS * sy * pulse, 0, 0, Math.PI * 2);
    ctx.strokeStyle = hot ? '#ffe79e' : gold;
    ctx.lineWidth = hot ? 2.4 : 1.5;
    ctx.setLineDash([5, 8]);
    ctx.lineDashOffset = reduced ? 0 : -sec * 12;
    ctx.fillStyle = hot ? 'rgba(248, 200, 96, 0.22)' : 'rgba(244, 192, 90, 0.1)';
    ctx.fill();
    ctx.stroke();
    ctx.setLineDash([]);
  }

  // 5. Expanding bloom burst wave during action
  if (action?.plan?.bloom && ageMs >= action.plan.bloom.startMs && ageMs < action.plan.bloom.startMs + 680) {
    const bt = (ageMs - action.plan.bloom.startMs) / 680;
    const bp = points[action.plan.bloom.id];
    ctx.save();
    ctx.globalAlpha = (1 - bt) * 0.78;
    ctx.strokeStyle = '#ffe28e';
    ctx.lineWidth = 3.5 * (1 - bt);
    ctx.beginPath();
    ctx.ellipse(bp.x, bp.y, BLOOM_RADIUS * sx * easeOutCubic(bt), BLOOM_RADIUS * sy * easeOutCubic(bt), 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  // 6. Zipping ice-blue twin-pair spark arc during action
  if (action?.plan?.pairArc && ageMs >= action.plan.pairArc.startMs && ageMs <= action.plan.pairArc.startMs + action.plan.pairArc.durMs + 140) {
    const { from: pf, to: pt, startMs, durMs } = action.plan.pairArc;
    const u = Math.min(1, (ageMs - startMs) / durMs);
    const fade = ageMs > startMs + durMs ? 1 - (ageMs - startMs - durMs) / 140 : 1;
    const a = points[pf];
    const b = points[pt];
    const sxp = a.x + (b.x - a.x) * easeOutCubic(u);
    const syp = a.y + (b.y - a.y) * easeOutCubic(u);
    ctx.save();
    ctx.globalAlpha = fade;
    line(ctx, a, { x: sxp, y: syp }, '#9de8ff', 4.5);
    ctx.translate(sxp, syp);
    halo(ctx, 22, '#e2f9ff', 'rgba(130,220,255,0)');
    ctx.restore();
  }

  // 7. Completed golden trail
  let pos = 0;
  for (let idx = 0; idx < journey.path.length; idx++) {
    const id = journey.path[idx];
    const isCurrent = action && idx === journey.path.length - 1 && age < 0.28;
    if (!isCurrent) {
      line(ctx, points[pos], points[id], paper ? 'rgba(151, 66, 30, 0.22)' : 'rgba(246, 200, 117, 0.24)', 8);
      line(ctx, points[pos], points[id], paper ? 'rgba(151, 66, 30, 0.72)' : 'rgba(246, 200, 117, 0.8)', 2.4);
    }
    pos = id;
  }

  // 8. Gentle breathing invitation ripple on hint lamp (before hovering anything else)
  if (hintId && !journey.solved && !journey.isLit(hintId)) {
    const hp = points[hintId];
    const pulse = reduced ? 0.5 : (sec * 0.85) % 1;
    ctx.save();
    ctx.strokeStyle = gold;
    ctx.globalAlpha = (1 - pulse) * 0.78;
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.arc(hp.x, hp.y, size * (26 + pulse * 30), 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  // 9. Hover / hold preview route + floating count pill
  if (preview.length) {
    const tp = points[target];
    line(ctx, start, tp, paper ? 'rgba(147, 69, 32, 0.16)' : 'rgba(255, 205, 100, 0.16)', 16);
    line(ctx, start, tp, gold, 2.8, [8, 9], reduced ? 0 : -sec * 34);
    ctx.beginPath();
    ctx.arc(tp.x, tp.y, size * 31, 0, Math.PI * 2);
    ctx.lineWidth = 2.3;
    ctx.strokeStyle = gold;
    ctx.stroke();

    const clearsAll = journey.lit + preview.length >= totalLamps;
    const pillText = clearsAll ? `全亮 · +${preview.length}` : `点亮 ${preview.length} 盏`;
    const py = tp.y - size * 46 < 24 ? tp.y + size * 46 : tp.y - size * 46;
    drawRoundedPill(
      ctx,
      tp.x,
      py,
      pillText,
      clearsAll ? '#f5c475' : (paper ? 'rgba(28, 22, 16, 0.88)' : 'rgba(12, 18, 28, 0.9)'),
      clearsAll ? '#fff0c4' : 'rgba(245, 196, 117, 0.65)',
      clearsAll ? '#1d1408' : '#ffe4a8',
      Math.max(12, Math.round(13 * Math.min(1.15, size)))
    );
  }

  // 10. Lanterns with choreographed sequential ignition
  for (let i = 1; i < points.length; i++) {
    const { x, y } = points[i];
    const timed = action?.timingMap?.get(i);
    const revealed = !timed || ageMs >= timed.delayMs;
    const lit = journey.isLit(i) && revealed;
    const localAge = timed ? (ageMs - timed.delayMs) * 0.001 : Infinity;
    const glow = timed && revealed ? Math.max(0, 1 - localAge * 1.45) : 0;
    const sway = reduced ? 0 : Math.sin(sec * 1.35 + i * 1.15) * (lit ? 0.032 : 0.02);
    const kind = pair?.includes(i) ? 'pair' : bloom === i ? 'bloom' : '';
    const orderNum = preview.length >= 2 ? (previewOrder.get(i) || 0) : 0;
    drawLantern(ctx, x, y, size, kind, lit, preview.includes(i), glow, sway, orderNum, paper);

    if (timed && revealed && localAge >= 0 && localAge < 1.0) {
      for (let j = 0; j < 7; j++) {
        const angle = j * 2.4 + i;
        const spread = Math.sin(localAge * 1.65) * (36 + j * 7) * size;
        drawPetal(ctx, {
          x: x + Math.cos(angle) * spread,
          y: y + Math.sin(angle) * spread + localAge * 30,
          rot: angle + localAge * 3.1,
          tint: j % 2 ? 'gold' : 'red',
          size: 4 * size,
          alpha: 0.92 - 0.88 * localAge,
        }, theme);
      }
    }
  }

  // 11. Calligraphic slash ribbon + smooth gliding ronin with trailing scarf
  let rx = start.x;
  let ry = start.y;
  let facingDest = points[target] || points[0];
  let dashActive = false;
  if (action && !reduced && age < 0.28) {
    dashActive = true;
    const src = points[action.from];
    const u = easeOutCubic(age / 0.28);
    rx = src.x + (start.x - src.x) * u;
    ry = src.y + (start.y - src.y) * u;
    facingDest = start;
  }
  if (action && age < 0.5) {
    const src = points[action.from];
    drawCalligraphicSlash(ctx, {
      x1: src.x, y1: src.y, x2: start.x, y2: start.y,
      life: 0.5 - age, maxLife: 0.5, width: 24, iai: true,
    }, theme);
  }

  // Floating combo flourish on multi-lamp stroke
  if (action && action.added.length >= 2 && age > 0.14 && age < 1.25) {
    const ft = (age - 0.14) / 1.11;
    const fp = points[action.to];
    ctx.save();
    ctx.globalAlpha = ft < 0.2 ? ft / 0.2 : 1 - (ft - 0.2) / 0.8;
    const label = action.added.length >= 5 ? `+${action.added.length} · 满庭生花` : `+${action.added.length}`;
    drawRoundedPill(
      ctx,
      fp.x,
      fp.y - size * 34 - ft * 28,
      label,
      'rgba(18, 14, 8, 0.84)',
      '#f5c475',
      '#ffe5a0',
      Math.max(13, Math.round(14 * size))
    );
    ctx.restore();
  }

  const angle = Math.atan2(facingDest.y - ry, facingDest.x - rx);
  ctx.save();
  ctx.translate(rx, ry);
  ctx.scale(size, size);
  if (pos && !dashActive) ctx.translate(0, 2);
  halo(ctx, 35, paper ? 'rgba(255, 254, 242, 0.92)' : 'rgba(24, 34, 48, 0.85)', 'rgba(24, 34, 48, 0)');
  drawRoninArt(ctx, {
    facingAngle: angle,
    aiming: Boolean(target) || dashActive,
    scarfNodes: createScarfNodes(7, 0, 0, angle),
    themeId: theme,
  });
  ctx.restore();

  // 12. Solved celebration: rising sky lanterns & vermilion shortest-path wax seal
  if (journey.solved) {
    const solvedAge = solvedAt ? Math.max(0, (time - solvedAt) * 0.001) : 1.5;
    drawSkyLanterns(ctx, pool, w, h, solvedAge, paper, reduced);
    const isPerfect = journey.path.length === journey.plan.par;
    if (isPerfect && (reduced || solvedAge >= 0.28)) {
      const st = reduced ? 1 : Math.min(1, (solvedAge - 0.28) / 0.22);
      const stampScale = 1 + (1 - easeOutCubic(st)) * 0.65;
      const corners = [[w - 44, 44], [44, 44], [w - 44, h - 68], [44, h - 68]];
      let best = corners[0];
      let bestDist = -1;
      for (const c of corners) {
        let minD = Infinity;
        for (const pt of points) {
          const d = Math.hypot(pt.x - c[0], pt.y - c[1]);
          if (d < minD) minD = d;
        }
        if (minD > bestDist) { bestDist = minD; best = c; }
      }
      drawVermilionSeal(ctx, best[0], best[1], '最短', stampScale, Math.min(1, st * 1.4));
    }
  }

  ctx.restore();
}

/**
 * Render a museum-grade lantern constellation keepsake scroll (9-court, 12-court seasonal,
 * or single-court daily bookmark).
 */
export function paintScroll(canvas, journey, courts, sky, options = {}) {
  const ctx = canvas.getContext('2d');
  const { width, height } = canvas;
  const paper = options.theme === 'paper';
  const single = Boolean(options.single);
  const title = options.title || '九庭灯火';
  const dateLabel = options.dateLabel || new Date().toISOString().slice(0, 10).replace(/-/g, '.');
  const steps = single ? (journey.best[0] || journey.path.length) : journey.best.reduce((a, b) => a + b, 0);
  const lamps = courts.reduce((sum, c) => sum + c.points.length - 1, 0);
  const allPerfect = !single && courts.every((c, i) => journey.best[i] && journey.best[i] === options.pars?.[i]);

  ctx.save();
  ctx.fillStyle = paper ? '#f4ecdc' : '#0f1722';
  ctx.fillRect(0, 0, width, height);

  if (sky?.naturalWidth && !paper) {
    const scale = width / sky.naturalWidth;
    const drawH = sky.naturalHeight * scale;
    ctx.drawImage(sky, 0, 0, width, drawH);
    const mist = ctx.createLinearGradient(0, 0, 0, drawH);
    mist.addColorStop(0, 'rgba(15,23,34,0.16)');
    mist.addColorStop(0.55, 'rgba(15,23,34,0.42)');
    mist.addColorStop(0.98, '#0f1722');
    ctx.fillStyle = mist;
    ctx.fillRect(0, 0, width, height);
  }

  // Double gold filigree border with corner accents
  const border = paper ? '#9a6b28' : '#d6b270';
  ctx.strokeStyle = border;
  ctx.lineWidth = 2.5;
  ctx.strokeRect(28, 28, width - 56, height - 56);
  ctx.lineWidth = 1;
  ctx.strokeStyle = paper ? 'rgba(154,107,40,0.45)' : 'rgba(214,178,112,0.45)';
  ctx.strokeRect(42, 42, width - 84, height - 84);

  const ink = paper ? '#1c1812' : '#fff0c9';
  const muted = paper ? '#5d4e38' : '#dfcaa0';

  ctx.textAlign = 'left';
  ctx.fillStyle = ink;
  ctx.font = 'bold 82px "Songti SC", "Noto Serif CJK SC", serif';
  ctx.fillText(title, 84, single ? 320 : 310);

  ctx.font = '32px "Songti SC", "Noto Serif CJK SC", serif';
  ctx.fillStyle = muted;
  ctx.fillText(options.subtitle || `${steps} 步，点亮 ${lamps} 盏灯。`, 88, single ? 388 : 378);

  ctx.font = '24px Georgia, ui-monospace, monospace';
  ctx.fillText(dateLabel, 88, single ? 430 : 420);

  // Vermilion engraved seal
  drawVermilionSeal(ctx, width - 126, single ? 306 : 296, allPerfect ? '圆满' : '一闪', 1.55, 0.94);

  const drawConstellation = (court, route, bestSteps, cx, cy, sx, sy, isPerfect, label) => {
    const at = id => ({ x: cx + (court.points[id][0] - 3) * sx, y: cy + (court.points[id][1] - 2) * sy });
    if (court.pair) {
      line(ctx, at(court.pair[0]), at(court.pair[1]), paper ? 'rgba(28,108,148,0.45)' : 'rgba(143,221,255,0.45)', single ? 3.5 : 1.6, [5, 6]);
    }
    let last = at(0);
    for (const step of route || []) {
      line(ctx, last, at(step), paper ? '#9a521d' : '#ffd68b', single ? 5.5 : 2.8);
      last = at(step);
    }
    for (let j = 0; j < court.points.length; j++) {
      const { x, y } = at(j);
      ctx.save();
      ctx.translate(x, y);
      halo(ctx, single ? 44 : 18, paper ? 'rgba(214,148,54,0.45)' : 'rgba(251,200,101,0.68)', 'rgba(222,107,26,0)');
      drawGlintStar(ctx, 0, 0, j ? (single ? 20 : 10) : (single ? 28 : 15), j ? (paper ? '#b06319' : '#ffe6ab') : '#e0583c');
      ctx.restore();
    }
    if (label) {
      ctx.fillStyle = ink;
      ctx.textAlign = 'center';
      ctx.font = `${single ? 38 : 26}px "Songti SC", "Noto Serif CJK SC", serif`;
      ctx.fillText(label + (isPerfect ? ' · ★' : ''), cx, cy + sy * 2 + (single ? 76 : 48));
    }
  };

  if (single) {
    const c = courts[0];
    const route = journey.routes[0]?.length ? journey.routes[0] : journey.path;
    drawConstellation(c, route, steps, width * 0.5, 760, 118, 96, steps === options.pars?.[0], `${c.name} · ${steps} 步`);
    if (c.clearVerse) {
      ctx.fillStyle = muted;
      ctx.textAlign = 'center';
      ctx.font = '32px "Songti SC", "Noto Serif CJK SC", serif';
      ctx.fillText(c.clearVerse, width * 0.5, 1135);
    }
  } else {
    const rows = Math.ceil(courts.length / 3);
    const startY = rows > 3 ? 520 : 570;
    const gapY = rows > 3 ? 175 : 220;
    const sx = rows > 3 ? 29 : 34;
    const sy = rows > 3 ? 23 : 28;
    courts.forEach((court, i) => {
      const cx = 230 + (i % 3) * 310;
      const cy = startY + Math.floor(i / 3) * gapY;
      const perfect = Boolean(journey.best[i] && journey.best[i] === options.pars?.[i]);
      const shortName = court.name.includes('·') ? court.name.split('·')[1].trim() : court.name;
      drawConstellation(court, journey.routes[i], journey.best[i], cx, cy, sx, sy, perfect, `${shortName} · ${journey.best[i]} 步`);
    });
  }

  ctx.textAlign = 'center';
  ctx.fillStyle = border;
  ctx.font = '30px Georgia, serif';
  ctx.fillText('一 闪　 /　I S S E N', width / 2, 1272);
  ctx.restore();
}
