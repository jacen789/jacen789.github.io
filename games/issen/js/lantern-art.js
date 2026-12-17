import { drawCalligraphicSlash, drawGlintStar, drawPetal, drawRoninArt } from './art.js';
import { BLOOM_RADIUS } from './lanterns.js';
import { createScarfNodes } from './ambient.js';

export function lanternLayout(points, w, h) {
  const portrait = h > w;
  const margin = Math.min(88, Math.max(32, Math.min(w, h) * .13));
  const dx = (w - margin * 2) / (portrait ? 4 : 6);
  const dy = (h - margin * 2) / (portrait ? 6 : 4);
  const step = Math.min(dx, dy);
  const sx = Math.min(dx, step * 1.33);
  const sy = Math.min(dy, step * 1.33);
  return {
    sx, sy, size: Math.min(1.5, Math.max(.65, step / 74)),
    points: points.map(([x, y]) => ({
      x: w / 2 + (portrait ? 2 - y : x - 3) * sx,
      y: h / 2 + (portrait ? 3 - x : y - 2) * sy,
    })),
  };
}

function halo(ctx, radius, center, edge) {
  const g = ctx.createRadialGradient(0, 0, 0, 0, 0, radius);
  g.addColorStop(0, center);
  g.addColorStop(1, edge);
  ctx.fillStyle = g;
  ctx.fillRect(-radius, -radius, radius * 2, radius * 2);
}

function drawLantern(ctx, x, y, size, kind, lit, selected, glow) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(size, size);
  const blue = kind === 'pair';
  const flower = kind === 'bloom';
  const rim = lit ? '#ffe39a' : blue ? '#94dcff' : flower ? '#ffcb70' : '#ffae85';
  if (selected || lit) {
    halo(ctx, lit ? 65 : 48, lit ? '#ffb537b8' : '#ffda8299', '#ff902000');
    if (glow > 0) {
      ctx.save();
      ctx.globalAlpha = glow;
      ctx.strokeStyle = '#ffe997';
      ctx.lineWidth = 2.5 * glow;
      ctx.beginPath();
      ctx.arc(0, 0, 26 + (1 - glow) * 50, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }
  }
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
  silk.addColorStop(0, lit ? '#fff6b9' : blue ? '#508eb2' : flower ? '#eda442' : '#cf4734');
  silk.addColorStop(.72, lit ? '#ffb431' : blue ? '#174c75' : flower ? '#9d4c0c' : '#931f1b');
  silk.addColorStop(1, lit ? '#ee5b0b' : '#210f13');
  ctx.fillStyle = silk;
  ctx.fill();
  ctx.stroke();
  ctx.strokeStyle = lit ? '#ac4e1e80' : '#ffeab342';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.ellipse(0, 0, 12, 18, 0, 0, 2 * Math.PI);
  ctx.stroke();
  ctx.fillStyle = rim;
  ctx.fillRect(-9, -20, 18, 3);
  ctx.fillRect(-9, 17, 18, 3);
  if (lit) {
    drawGlintStar(ctx, 0, 0, 10, '#fffdef');
  } else if (flower) {
    ctx.fillStyle = '#fff1c8';
    for (let i = 0; i < 5; i++) {
      ctx.rotate(Math.PI * .4);
      ctx.beginPath();
      ctx.ellipse(0, -6, 2.65, 4.5, 0, 0, Math.PI * 2);
      ctx.fill();
    }
  } else {
    ctx.strokeStyle = blue ? '#ddf6ff' : '#ffdeb2';
    ctx.lineWidth = 1.8;
    for (const off of blue ? [-3, 3] : [0]) {
      ctx.beginPath();
      ctx.arc(off, 0, blue ? 5.4 : 6, 0, Math.PI * 2);
      ctx.stroke();
    }
  }
  ctx.restore();
}

function line(ctx, a, b, color, width, dash = []) {
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.setLineDash(dash);
  ctx.beginPath();
  ctx.moveTo(a.x, a.y);
  ctx.lineTo(b.x, b.y);
  ctx.stroke();
  ctx.setLineDash([]);
}

export function paintCourt(ctx, journey, layout, theme, target, action, time) {
  const { size, points, sx, sy } = layout;
  const paper = theme === 'paper';
  const { pair, bloom } = journey.court;
  const start = points[journey.source];
  const preview = journey.preview(target);
  const age = action ? Math.max(0, (time - action.time) / 1000) : Infinity;
  const gold = paper ? '#91451b' : '#ffda80';
  ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height);
  ctx.save();
  ctx.lineCap = 'round';
  if (pair && !journey.isLit(pair[0])) {
    line(ctx, points[pair[0]], points[pair[1]], paper ? '#126791' : '#8fddff', 2.4, [4, 6]);
  }
  if (bloom && !journey.isLit(bloom)) {
    const lamp = points[bloom];
    ctx.beginPath();
    ctx.ellipse(lamp.x, lamp.y, BLOOM_RADIUS * sx, BLOOM_RADIUS * sy, 0, 0, 2 * Math.PI);
    ctx.strokeStyle = gold;
    ctx.lineWidth = 1.6;
    ctx.setLineDash([4, 8]);
    ctx.fillStyle = '#f4c05a1c';
    ctx.fill();
    ctx.stroke();
  }
  let pos = 0;
  for (const id of journey.path) {
    line(ctx, points[pos], points[id], paper ? '#97421ea3' : '#f6c875b3', 2.5);
    pos = id;
  }
  if (preview.length) {
    line(ctx, start, points[target], paper ? '#93452025' : '#ffcd641c', 14);
    line(ctx, start, points[target], gold, 2.6, [7, 9]);
    ctx.beginPath();
    ctx.arc(points[target].x, points[target].y, size * 30, 0, Math.PI * 2);
    ctx.lineWidth = 2.3;
    ctx.strokeStyle = gold;
    ctx.stroke();
  }
  for (let i = 1; i < points.length; i++) {
    const { x, y } = points[i];
    const justLit = action?.added.includes(i);
    drawLantern(ctx, x, y, size, pair?.includes(i) ? 'pair' : bloom === i ? 'bloom' : '',
      journey.isLit(i), preview.includes(i), justLit ? Math.max(0, 1 - age * 1.45) : 0);
    if (justLit && age < 1.05) {
      for (let j = 0; j < 7; j++) {
        const angle = j * 2.4 + i;
        const spread = Math.sin(age * 1.6) * (38 + j * 7) * size;
        drawPetal(ctx, { x: x + Math.cos(angle) * spread, y: y + Math.sin(angle) * spread + age * 32,
          rot: angle + age * 3, tint: j % 2 ? 'gold' : 'red', size: 4 * size, alpha: .95 - .88 * age }, theme);
      }
    }
  }
  if (age < .46) {
    const src = points[action.from];
    drawCalligraphicSlash(ctx, { x1: src.x, y1: src.y, x2: start.x, y2: start.y,
      life: .46 - age, maxLife: .46, width: 23, iai: true }, theme);
  }
  const dest = points[target] || points[0];
  const angle = Math.atan2(dest.y - start.y, dest.x - start.x);
  ctx.translate(start.x, start.y);
  ctx.scale(size, size);
  if (pos) ctx.translate(0, 2);
  halo(ctx, 33, paper ? '#fffef2' : '#19222f', '#19222f00');
  drawRoninArt(ctx, { facingAngle: angle, aiming: Boolean(target), scarfNodes: createScarfNodes(7, 0, 0, angle), themeId: theme });
  ctx.restore();
}
// Turn each player's shortest routes into a set of nine miniature constellations.
export function paintScroll(canvas, journey, courts, sky) {
  const ctx = canvas.getContext('2d');
  const { width, height } = canvas;
  ctx.save();
  ctx.fillStyle = '#101925';
  ctx.fillRect(0, 0, width, height);
  if (sky?.naturalWidth) {
    const scale = width / sky.naturalWidth;
    ctx.drawImage(sky, 0, 0, width, sky.naturalHeight * scale);
    const mist = ctx.createLinearGradient(0, 0, 0, sky.naturalHeight * scale);
    mist.addColorStop(0, '#10192522');
    mist.addColorStop(.56, '#10192533');
    mist.addColorStop(.98, '#101925');
    ctx.fillStyle = mist;
    ctx.fillRect(0, 0, width, height);
  }
  ctx.strokeStyle = '#d6b270';
  ctx.lineWidth = 2;
  ctx.strokeRect(28, 28, width - 56, height - 56);
  ctx.fillStyle = '#fff0c9';
  ctx.font = 'bold 82px "Songti SC", "Noto Serif CJK SC", serif';
  ctx.fillText('九庭灯火', 84, 350);
  ctx.font = '36px "Songti SC", serif';
  const steps = journey.best.reduce((a, b) => a + b, 0);
  const lamps = courts.reduce((sum, c) => sum + c.points.length - 1, 0);
  ctx.fillText(steps + ' 步，点亮 ' + lamps + ' 盏灯。', 88, 425);
  courts.forEach(({ name, points }, i) => {
    const cx = 230 + i % 3 * 310;
    const cy = 590 + Math.floor(i / 3) * 225;
    const at = id => ({ x: cx + (points[id][0] - 3) * 34, y: cy + (points[id][1] - 2) * 28 });
    let last = at(0);
    for (const step of journey.routes[i]) {
      line(ctx, last, at(step), '#ffd68b', 3);
      last = at(step);
    }
    for (let j = 0; j < points.length; j++) {
      const { x, y } = at(j);
      ctx.save();
      ctx.translate(x, y);
      halo(ctx, 20, '#fbc865aa', '#de6b1a00');
      drawGlintStar(ctx, 0, 0, j ? 11 : 17, j ? '#ffe6ab' : '#ff8059');
      ctx.restore();
    }
    ctx.fillStyle = '#f3daab';
    ctx.textAlign = 'center';
    ctx.font = '30px "Songti SC", serif';
    ctx.fillText(name + ' · ' + journey.best[i] + ' 步', cx, cy + 111);
  });
  ctx.fillStyle = '#edc280';
  ctx.font = '32px Georgia, serif';
  ctx.fillText('一 闪　 /　I S S E N', width / 2, 1274);
  ctx.restore();
}
