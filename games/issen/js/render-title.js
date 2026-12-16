import {
  drawCalligraphicSlash,
  drawEnemySilhouette,
  drawGlintStar,
  drawRoninArt,
} from './art.js';
import { clamp } from './math.js';

const _titleScarf = Array.from({ length: 8 }, () => ({ x: 0, y: 0 }));
const _titleFoes = [
  { kind: 'ronin', x: 0, y: 0, radius: 15, aimAngle: Math.PI * 0.9, lungeTimer: 0, flashTimer: 0 },
  { kind: 'archer', x: 0, y: 0, radius: 14, aimAngle: Math.PI, flashTimer: 0 },
  { kind: 'warden', x: 0, y: 0, radius: 18, shieldAngle: Math.PI * 0.62, shieldHalfArc: 1.18, flashTimer: 0 },
];

export function drawTitleScene(ctx, world, renderer) {
  const t = renderer.theme;
  const sec = world.simTime || 0;
  const isNarrow = renderer.width < 680;
  const roninX = isNarrow ? -world.halfW * 0.16 : world.halfW * 0.24;
  const roninY = isNarrow ? -56 : 12;
  const face = Math.atan2(-28 - roninY, (roninX + 160) - roninX) + Math.sin(sec * 0.9) * 0.08;

  for (let i = 0; i < _titleScarf.length; i++) {
    _titleScarf[i].x = roninX - Math.cos(face) * (i * 5.2) - Math.sin(sec * 3 + i * 0.6) * 2.5;
    _titleScarf[i].y = roninY - Math.sin(face) * (i * 5.2) + i * 1.6 + Math.cos(sec * 2.4 + i) * 1.8;
  }

  const tipX = clamp(roninX + Math.cos(face) * 185, -world.halfW + 34, world.halfW - 34);
  const tipY = clamp(roninY + Math.sin(face) * 185, -world.halfH + 34, world.halfH - 34);
  ctx.save();
  ctx.strokeStyle = t.aimLine;
  ctx.globalAlpha = 0.35 + Math.sin(sec * 2.5) * 0.12;
  ctx.lineWidth = 1.8;
  ctx.setLineDash([8, 8]);
  ctx.beginPath();
  ctx.moveTo(roninX, roninY);
  ctx.lineTo(tipX, tipY);
  ctx.stroke();
  ctx.restore();

  drawCalligraphicSlash(
    ctx,
    {
      x1: clamp(roninX - 110, -world.halfW + 24, world.halfW - 24),
      y1: clamp(roninY + 64, -world.halfH + 24, world.halfH - 24),
      x2: clamp(tipX + 42, -world.halfW + 24, world.halfW - 24),
      y2: clamp(tipY - 22, -world.halfH + 24, world.halfH - 24),
      width: 18,
      life: 0.45 + 0.35 * Math.sin(sec * 1.4),
      maxLife: 1,
      iai: true,
    },
    renderer.themeId
  );

  const boundX = world.halfW - 34;
  const boundY = world.halfH - 34;
  _titleFoes[0].x = clamp(roninX + (isNarrow ? 128 : 165), -boundX, boundX);
  _titleFoes[0].y = clamp(roninY - 46, -boundY, boundY);

  _titleFoes[1].x = clamp(roninX + (isNarrow ? 175 : 245), -boundX, boundX);
  _titleFoes[1].y = clamp(roninY + 66, -boundY, boundY);
  _titleFoes[1].aimAngle = Math.atan2(roninY - _titleFoes[1].y, roninX - _titleFoes[1].x);

  _titleFoes[2].x = clamp(roninX + (isNarrow ? 74 : 95), -boundX, boundX);
  _titleFoes[2].y = clamp(roninY - 118, -boundY, boundY);

  for (let i = 0; i < _titleFoes.length; i++) {
    drawEnemySilhouette(ctx, _titleFoes[i], renderer.themeId, sec);
  }

  drawRoninArt(ctx, {
    x: roninX,
    y: roninY,
    facingAngle: face,
    scarfNodes: _titleScarf,
    aiming: true,
    iaiReady: false,
    perfectIai: Math.sin(sec * 2.2) > 0.55,
    themeId: renderer.themeId,
  });
  drawGlintStar(ctx, roninX + Math.cos(face) * 24, roninY + Math.sin(face) * 24, 12, t.bladePrimary);
}
