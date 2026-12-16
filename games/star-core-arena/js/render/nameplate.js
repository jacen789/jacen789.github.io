const _trailHpState = new WeakMap();

export function roundRectPath(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

export function drawNameplate(ctx, x, y, opts) {
  ctx.save();
  const {
    relation = 'ally',
    aiAuto = false,
    name = '',
    level = 1,
    hp = null,
    maxHp = null,
    attackCombo = 0,
    unit = null,
  } = opts || {};
  const hasHp = Number.isFinite(hp) && Number.isFinite(maxHp) && maxHp > 0;
  const barW = relation === 'self' ? 58 : 50;
  const barH = relation === 'self' ? 6.5 : 5.5;
  const barX = x - barW * 0.5;
  const barY = y - 38;

  if (name) {
    const labelTxt = `${aiAuto ? 'AI·' : ''}${name}`;
    const nameFont = relation === 'self' ? '700 11px system-ui, sans-serif' : '600 10px system-ui, sans-serif';
    ctx.font = nameFont;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'bottom';
    ctx.lineWidth = 3;
    ctx.strokeStyle = 'rgba(5, 8, 16, 0.85)';
    ctx.strokeText(labelTxt, x, barY - 3);
    ctx.fillStyle = relation === 'self' ? '#fef08a' : relation === 'ally' ? '#e0f2fe' : '#ffe4e6';
    ctx.fillText(labelTxt, x, barY - 3);
  }

  if (hasHp) {
    const ratio = Math.max(0, Math.min(1, hp / maxHp));
    let trailRatio = ratio;
    if (unit && (typeof unit === 'object' || typeof unit === 'function')) {
      const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
      const prev = _trailHpState.get(unit);
      const dt = prev ? Math.max(0.004, Math.min(0.1, (now - prev.ts) / 1000)) : 0.016;
      const prevTrail = prev && Number.isFinite(prev.hp) ? prev.hp : hp;
      const alpha = 1 - Math.exp(-dt * 8);
      const nextTrail = prevTrail > hp ? Math.max(hp, prevTrail - (prevTrail - hp) * alpha) : hp;
      _trailHpState.set(unit, { hp: nextTrail, ts: now });
      trailRatio = Math.max(ratio, Math.min(1, nextTrail / maxHp));
    }

    ctx.fillStyle = 'rgba(6, 10, 20, 0.88)';
    roundRectPath(ctx, barX, barY, barW, barH, 3);
    ctx.fill();

    if (trailRatio > ratio + 0.01) {
      const trailW = Math.max(2.5, (barW - 2) * trailRatio);
      ctx.fillStyle = 'rgba(253, 224, 71, 0.65)';
      roundRectPath(ctx, barX + 1, barY + 1, trailW, barH - 2, 2);
      ctx.fill();
    }

    if (ratio > 0.01) {
      const fillW = Math.max(2.5, (barW - 2) * ratio);
      ctx.fillStyle = ratio <= 0.28
        ? '#fb7185'
        : relation === 'self'
          ? '#4ade80'
          : relation === 'ally'
            ? '#38bdf8'
            : '#f43f5e';
      roundRectPath(ctx, barX + 1, barY + 1, fillW, barH - 2, 2);
      ctx.fill();
    }

    ctx.fillStyle = 'rgba(6, 10, 20, 0.55)';
    for (let tickHp = 50; tickHp < maxHp; tickHp += 50) {
      const tx = barX + (tickHp / maxHp) * barW;
      ctx.fillRect(tx, barY + 1, 1, barH - 2);
    }

    ctx.strokeStyle = relation === 'self'
      ? 'rgba(253, 224, 71, 0.72)'
      : relation === 'enemy'
        ? 'rgba(253, 164, 175, 0.62)'
        : 'rgba(125, 211, 252, 0.48)';
    ctx.lineWidth = 0.9;
    roundRectPath(ctx, barX, barY, barW, barH, 3);
    ctx.stroke();

    const lvR = 7.2;
    const lvX = barX - lvR - 2;
    const lvY = barY + barH * 0.5;
    ctx.fillStyle = relation === 'self' ? '#ca8a04' : relation === 'ally' ? '#0284c7' : '#be123c';
    ctx.beginPath();
    ctx.arc(lvX, lvY, lvR, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.72)';
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.font = '800 8.5px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#ffffff';
    ctx.fillText(String(level), lvX, lvY + 0.5);

    if (relation === 'self' && attackCombo > 0) {
      const pipGap = 3;
      const pipW = (barW - pipGap * 2) / 3;
      const pipY = barY + barH + 2.5;
      for (let p = 0; p < 3; p++) {
        const px = barX + p * (pipW + pipGap);
        const lit = p < attackCombo;
        const ready = attackCombo >= 2;
        ctx.fillStyle = lit
          ? (ready ? '#fde047' : '#38bdf8')
          : 'rgba(148, 163, 184, 0.28)';
        roundRectPath(ctx, px, pipY, pipW, 2.8, 1.4);
        ctx.fill();
      }
    }
  }
  ctx.restore();
}
