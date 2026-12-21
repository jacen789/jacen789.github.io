import { roundedRect } from '../../../shared/canvas-path.js';
import {
  GRID_COLS,
  GRID_ROWS,
  TILE_SIZE,
  WORLD_W,
  WORLD_H,
  isBuildableTile,
  tileKey,
  tileToWorld,
} from './maps.js';

function hashTile(col, row) {
  const n = Math.sin(col * 127.1 + row * 311.7) * 43758.5453;
  return n - Math.floor(n);
}

function drawHexPath(ctx, cx, cy, r, rotation = 0) {
  ctx.beginPath();
  for (let i = 0; i < 6; i++) {
    const a = rotation + (Math.PI / 3) * i;
    const x = cx + Math.cos(a) * r;
    const y = cy + Math.sin(a) * r;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.closePath();
}

function drawTerrain(ctx, map, time, reducedMotion = false) {
  const { theme } = map;

  // Base canyon bedrock gradient
  const bgGrad = ctx.createLinearGradient(0, 0, WORLD_W, WORLD_H);
  bgGrad.addColorStop(0, theme.groundA);
  bgGrad.addColorStop(0.5, theme.groundB);
  bgGrad.addColorStop(1, theme.groundA);
  ctx.fillStyle = bgGrad;
  ctx.fillRect(0, 0, WORLD_W, WORLD_H);

  // Subtle tactical tile facets & buildable pads
  for (let row = 0; row < GRID_ROWS; row++) {
    for (let col = 0; col < GRID_COLS; col++) {
      const key = tileKey(col, row);
      if (map.pathSet.has(key)) continue;

      const x = col * TILE_SIZE;
      const y = row * TILE_SIZE;
      const cx = x + TILE_SIZE * 0.5;
      const cy = y + TILE_SIZE * 0.5;
      const h = hashTile(col, row);

      // Subtle rocky titanium floor plate variation
      ctx.fillStyle = h > 0.5 ? 'rgba(255,255,255,0.018)' : 'rgba(0,0,0,0.12)';
      ctx.fillRect(x + 2, y + 2, TILE_SIZE - 4, TILE_SIZE - 4);

      // Crisp recessed tile border
      ctx.strokeStyle = 'rgba(148, 184, 218, 0.08)';
      ctx.lineWidth = 1;
      ctx.strokeRect(x + 2.5, y + 2.5, TILE_SIZE - 5, TILE_SIZE - 5);

      if (map.primePadSet.has(key)) {
        // Highlighted prime hexagonal build pad
        const pulse = reducedMotion ? 0.85 : (0.72 + Math.sin(time * 2.2 + col * 0.7 + row * 0.9) * 0.28);
        drawHexPath(ctx, cx, cy, 19, Math.PI / 6);
        ctx.fillStyle = 'rgba(18, 32, 52, 0.78)';
        ctx.fill();
        ctx.strokeStyle = theme.padGlow;
        ctx.lineWidth = 1.6;
        ctx.stroke();

        drawHexPath(ctx, cx, cy, 13, Math.PI / 6);
        ctx.strokeStyle = `rgba(245, 193, 108, ${(0.22 * pulse).toFixed(3)})`;
        ctx.lineWidth = 1;
        ctx.stroke();

        // Corner LED dot
        ctx.fillStyle = `rgba(56, 189, 248, ${(0.35 * pulse).toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(cx, cy, 2.2, 0, Math.PI * 2);
        ctx.fill();
      } else {
        // Clean standard buildable deck socket
        ctx.fillStyle = 'rgba(148, 184, 218, 0.1)';
        ctx.beginPath();
        ctx.arc(cx, cy, 1.5, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  // Ambient canyon props (tactical floodlights & vents)
  for (const prop of map.props) {
    const pt = tileToWorld(prop.col, prop.row);
    if (prop.kind === 'lamp') {
      const glow = ctx.createRadialGradient(pt.x, pt.y, 2, pt.x, pt.y, 68);
      glow.addColorStop(0, 'rgba(245, 193, 108, 0.14)');
      glow.addColorStop(1, 'rgba(245, 193, 108, 0)');
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, 68, 0, Math.PI * 2);
      ctx.fill();
    } else if (prop.kind === 'vent') {
      const glow = ctx.createRadialGradient(pt.x, pt.y, 2, pt.x, pt.y, 44);
      glow.addColorStop(0, theme.ambientFog);
      glow.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, 44, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}

function drawRoad(ctx, map, time, reducedMotion = false) {
  const { points, theme } = map;
  if (points.length < 2) return;

  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  const tracePath = () => {
    ctx.beginPath();
    ctx.moveTo(points[0].x, points[0].y);
    for (let i = 1; i < points.length; i++) {
      ctx.lineTo(points[i].x, points[i].y);
    }
  };

  // Outer recessed trench shadow
  tracePath();
  ctx.strokeStyle = 'rgba(2, 6, 12, 0.78)';
  ctx.lineWidth = 46;
  ctx.stroke();

  // Metallic armored guardrail trim
  tracePath();
  ctx.strokeStyle = theme.roadEdge;
  ctx.lineWidth = 40;
  ctx.stroke();

  // Road surface deck
  tracePath();
  ctx.strokeStyle = theme.roadFill;
  ctx.lineWidth = 34;
  ctx.stroke();

  // Center tactical conduit line
  tracePath();
  ctx.strokeStyle = 'rgba(148, 184, 218, 0.14)';
  ctx.lineWidth = 2;
  ctx.setLineDash([8, 10]);
  ctx.lineDashOffset = reducedMotion ? 0 : -time * 28;
  ctx.stroke();
  ctx.setLineDash([]);

  // Animated directional chevrons along each road segment
  const spacing = 38;
  const scroll = reducedMotion ? 16 : (time * 36) % spacing;

  for (let i = 0; i < points.length - 1; i++) {
    const a = points[i];
    const b = points[i + 1];
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const len = Math.hypot(dx, dy);
    const angle = Math.atan2(dy, dx);

    for (let d = scroll; d < len - 10; d += spacing) {
      if (d < 12) continue;
      const px = a.x + (dx / len) * d;
      const py = a.y + (dy / len) * d;
      const alpha = reducedMotion ? 0.36 : (0.25 + 0.35 * Math.sin(time * 4 - d * 0.06));

      ctx.save();
      ctx.translate(px, py);
      ctx.rotate(angle);
      ctx.strokeStyle = theme.chevron;
      ctx.globalAlpha = Math.max(0.16, alpha);
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.moveTo(-5, -7);
      ctx.lineTo(3, 0);
      ctx.lineTo(-5, 7);
      ctx.stroke();
      ctx.restore();
    }
  }

  ctx.restore();
}

function drawGates(ctx, map, state, reducedMotion = false) {
  const { time, lives, maxLives } = state;
  const start = map.points[0];
  const next = map.points[1] || start;
  const startAngle = Math.atan2(next.y - start.y, next.x - start.x);

  // Spawn Gate (Armored blast tunnel)
  ctx.save();
  ctx.translate(start.x, start.y);
  ctx.rotate(startAngle);

  ctx.fillStyle = '#1b2638';
  ctx.strokeStyle = '#ef4444';
  ctx.lineWidth = 2;
  ctx.beginPath();
  roundedRect(ctx, -21, -20, 34, 40, 6);
  ctx.fill();
  ctx.stroke();

  // Pulsing warning portal glow
  const pulse = reducedMotion ? 0.65 : (0.55 + Math.sin(time * 5) * 0.45);
  ctx.fillStyle = `rgba(239, 68, 68, ${(0.3 + pulse * 0.35).toFixed(3)})`;
  ctx.beginPath();
  roundedRect(ctx, -14, -13, 18, 26, 4);
  ctx.fill();

  // Hazard chevrons on gate
  ctx.strokeStyle = '#f5c16c';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(4, -8);
  ctx.lineTo(11, 0);
  ctx.lineTo(4, 8);
  ctx.stroke();
  ctx.restore();

  // Base Core (Aegis Titanium Reactor)
  const end = map.points[map.points.length - 1];
  const hpRatio = maxLives > 0 ? lives / maxLives : 0;
  const coreColor = hpRatio > 0.5 ? '#38bdf8' : hpRatio > 0.25 ? '#f5c16c' : '#ef4444';

  ctx.save();
  ctx.translate(end.x, end.y);

  // Outer aura
  const aura = ctx.createRadialGradient(0, 0, 6, 0, 0, 32);
  aura.addColorStop(0, hpRatio > 0.5 ? 'rgba(56, 189, 248, 0.36)' : 'rgba(239, 68, 68, 0.36)');
  aura.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = aura;
  ctx.beginPath();
  ctx.arc(0, 0, 32, 0, Math.PI * 2);
  ctx.fill();

  // Hexagonal titanium core fortress
  drawHexPath(ctx, 0, 0, 22, Math.PI / 6);
  ctx.fillStyle = '#0e1d30';
  ctx.fill();
  ctx.strokeStyle = '#f5c16c';
  ctx.lineWidth = 2.2;
  ctx.stroke();

  // Rotating containment ring
  ctx.save();
  if (!reducedMotion) ctx.rotate(time * 1.1);
  ctx.strokeStyle = coreColor;
  ctx.lineWidth = 2;
  ctx.setLineDash([7, 5]);
  ctx.beginPath();
  ctx.arc(0, 0, 15, 0, Math.PI * 2);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.restore();

  // Inner reactor gem
  const gemPulse = reducedMotion ? 8.2 : (8 + Math.sin(time * 4) * 1.4);
  ctx.fillStyle = coreColor;
  ctx.beginPath();
  ctx.arc(0, 0, gemPulse, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#f8fafc';
  ctx.beginPath();
  ctx.arc(0, 0, 3.6, 0, Math.PI * 2);
  ctx.fill();

  ctx.restore();
}

function drawBurnZones(ctx, burnZones, time, reducedMotion = false) {
  for (const z of burnZones) {
    const fade = Math.min(1, (z.duration - z.age) / 0.7);
    ctx.save();
    ctx.globalAlpha = 0.75 * fade;

    const grad = ctx.createRadialGradient(z.x, z.y, 4, z.x, z.y, z.radius);
    grad.addColorStop(0, 'rgba(254, 240, 138, 0.52)');
    grad.addColorStop(0.5, 'rgba(251, 146, 60, 0.38)');
    grad.addColorStop(1, 'rgba(239, 68, 68, 0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(z.x, z.y, z.radius, 0, Math.PI * 2);
    ctx.fill();

    // Flickering molten rim
    ctx.strokeStyle = 'rgba(251, 146, 60, 0.6)';
    ctx.lineWidth = 1.6;
    ctx.setLineDash([6, 6]);
    ctx.lineDashOffset = reducedMotion ? 0 : time * 18;
    ctx.beginPath();
    ctx.arc(z.x, z.y, z.radius * 0.84, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.restore();
  }
}

function drawTowerBase(ctx, tower, isSelected) {
  ctx.save();
  ctx.translate(tower.x, tower.y);

  // Drop shadow
  ctx.fillStyle = 'rgba(0, 0, 0, 0.45)';
  ctx.beginPath();
  ctx.ellipse(0, 5, 20, 17, 0, 0, Math.PI * 2);
  ctx.fill();

  // Armored hexagonal pedestal
  drawHexPath(ctx, 0, 0, 20, Math.PI / 6);
  ctx.fillStyle = tower.level === 3 ? '#1e2c40' : '#152235';
  ctx.fill();
  ctx.strokeStyle = isSelected
    ? '#ffe4a8'
    : tower.level === 3
      ? '#f5c16c'
      : tower.level === 2
        ? '#7dd3fc'
        : '#3c5473';
  ctx.lineWidth = isSelected ? 2.4 : tower.level === 3 ? 2 : 1.5;
  ctx.stroke();

  // Inner metallic ring
  ctx.strokeStyle = 'rgba(148, 184, 218, 0.22)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.arc(0, 0, 14, 0, Math.PI * 2);
  ctx.stroke();

  // Build/upgrade shimmer
  if (tower.buildFlash > 0) {
    ctx.strokeStyle = `rgba(245, 193, 108, ${(tower.buildFlash * 2).toFixed(3)})`;
    ctx.lineWidth = 3;
    drawHexPath(ctx, 0, 0, 21 + (0.5 - tower.buildFlash) * 14, Math.PI / 6);
    ctx.stroke();
  }

  ctx.restore();
}

function drawTowerWeapon(ctx, tower, time, reducedMotion = false) {
  ctx.save();
  ctx.translate(tower.x, tower.y);

  const recoilShift = reducedMotion ? 0 : -tower.recoil * 4.2;

  if (tower.type === 'railgun') {
    ctx.rotate(tower.angle);
    ctx.translate(recoilShift, 0);

    // Turret housing
    ctx.fillStyle = '#2b3f5a';
    ctx.strokeStyle = '#94b8da';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    roundedRect(ctx, -11, -9, 20, 18, 4);
    ctx.fill();
    ctx.stroke();

    if (tower.level === 3 && tower.branch === 'A') {
      // Gatling Storm: triple rotary barrels
      const barrelOffsets = [-5.5, 0, 5.5];
      for (const oy of barrelOffsets) {
        ctx.fillStyle = '#cbd5e1';
        ctx.fillRect(6, oy - 1.6, 15, 3.2);
      }
      ctx.fillStyle = '#38bdf8';
      ctx.fillRect(14, -7, 3, 14);
    } else if (tower.level === 3 && tower.branch === 'B') {
      // Armor Piercer: long heavy railgun with brass-cyan coil
      ctx.fillStyle = '#334155';
      ctx.fillRect(4, -5.5, 20, 11);
      ctx.fillStyle = '#f5c16c';
      ctx.fillRect(6, -6.5, 4, 13);
      ctx.fillRect(13, -6.5, 4, 13);
      ctx.fillStyle = '#38bdf8';
      ctx.fillRect(7, -1.8, 17, 3.6);
    } else {
      // Lv.1 / Lv.2 twin kinetic barrels
      const spread = tower.level >= 2 ? 4.2 : 3.2;
      ctx.fillStyle = '#cbd5e1';
      ctx.fillRect(6, -spread - 1.7, 14, 3.4);
      ctx.fillRect(6, spread - 1.7, 14, 3.4);
      ctx.fillStyle = '#38bdf8';
      ctx.fillRect(8, -1.2, 10, 2.4);
    }

    // Center cap
    ctx.fillStyle = '#0f1c2e';
    ctx.beginPath();
    ctx.arc(-2, 0, 4.5, 0, Math.PI * 2);
    ctx.fill();
  } else if (tower.type === 'cryo') {
    const pulse = reducedMotion ? 0.9 : (0.8 + Math.sin(time * 4 + tower.id) * 0.2);

    // Orbiting frost ring(s)
    ctx.save();
    if (!reducedMotion) ctx.rotate(tower.spinAngle);
    ctx.strokeStyle = tower.branch === 'B' ? '#f5c16c' : '#7dd3fc';
    ctx.lineWidth = tower.level >= 2 ? 2.2 : 1.6;
    ctx.setLineDash([7, 5]);
    ctx.beginPath();
    ctx.arc(0, 0, 13, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.restore();

    if (tower.level === 3 && tower.branch === 'A') {
      // Absolute Zero glacial spikes
      for (let i = 0; i < 4; i++) {
        const a = (Math.PI / 2) * i + Math.PI / 4;
        ctx.fillStyle = '#bae6fd';
        ctx.beginPath();
        ctx.moveTo(Math.cos(a) * 16, Math.sin(a) * 16);
        ctx.lineTo(Math.cos(a + 0.35) * 9, Math.sin(a + 0.35) * 9);
        ctx.lineTo(Math.cos(a - 0.35) * 9, Math.sin(a - 0.35) * 9);
        ctx.closePath();
        ctx.fill();
      }
    }

    // Glowing ice crystal obelisk
    const grad = ctx.createRadialGradient(0, -2, 1, 0, 0, 11);
    grad.addColorStop(0, '#f0f9ff');
    grad.addColorStop(0.55, '#38bdf8');
    grad.addColorStop(1, '#0284c7');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.moveTo(0, -13 * pulse);
    ctx.lineTo(9, 0);
    ctx.lineTo(0, 11);
    ctx.lineTo(-9, 0);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = '#e0f2fe';
    ctx.lineWidth = 1.2;
    ctx.stroke();
  } else if (tower.type === 'tesla') {
    // Copper/titanium insulator coils
    ctx.strokeStyle = tower.branch === 'A' ? '#f5c16c' : '#94a3b8';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(0, 0, 12, 0, Math.PI * 2);
    ctx.stroke();

    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.arc(0, 0, 8, 0, Math.PI * 2);
    ctx.stroke();

    if (tower.level === 3 && tower.branch === 'B') {
      // Tri-node storm web emitters
      for (let i = 0; i < 3; i++) {
        const a = (reducedMotion ? 0 : time * 1.8) + (Math.PI * 2 * i) / 3;
        ctx.fillStyle = '#67e8f9';
        ctx.beginPath();
        ctx.arc(Math.cos(a) * 12, Math.sin(a) * 12, 3, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // Crackling plasma orb
    const orbR = reducedMotion ? 5.8 : (5.5 + Math.sin(time * 12 + tower.id) * 1.1);
    const orbGrad = ctx.createRadialGradient(0, 0, 1, 0, 0, orbR + 4);
    orbGrad.addColorStop(0, '#ffffff');
    orbGrad.addColorStop(0.45, tower.branch === 'A' ? '#fde68a' : '#67e8f9');
    orbGrad.addColorStop(1, 'rgba(34, 211, 238, 0)');
    ctx.fillStyle = orbGrad;
    ctx.beginPath();
    ctx.arc(0, 0, orbR + 4, 0, Math.PI * 2);
    ctx.fill();
  } else if (tower.type === 'beam') {
    ctx.rotate(tower.angle);

    // Heavy brass-gold chassis (inspired directly by cover.webp!)
    ctx.fillStyle = '#9a6b2f';
    ctx.strokeStyle = '#ffe4a8';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    roundedRect(ctx, -11, -10, 21, 20, 5);
    ctx.fill();
    ctx.stroke();

    // Focused emitter barrel
    ctx.fillStyle = '#d49a45';
    ctx.fillRect(6, -6, 13, 12);
    ctx.fillStyle = tower.activeBeams.length > 0 ? '#fffbeb' : '#f5c16c';
    ctx.fillRect(14, -4, 6, 8);

    if (tower.level === 3 && tower.branch === 'B') {
      // Twin prism fins
      ctx.fillStyle = '#7dd3fc';
      ctx.fillRect(12, -9, 5, 3);
      ctx.fillRect(12, 6, 5, 3);
    }

    // Heat core indicator scaling with beamRamp
    const rampNorm = Math.min(1, ((tower.beamRamp || 1) - 1) / 2);
    ctx.fillStyle = rampNorm > 0.3 ? '#fffbeb' : '#f5c16c';
    ctx.beginPath();
    ctx.arc(-2, 0, 4 + rampNorm * 2.5, 0, Math.PI * 2);
    ctx.fill();
  } else if (tower.type === 'mortar') {
    ctx.rotate(tower.angle);
    ctx.translate(recoilShift * 1.1, 0);

    // Heavy hydraulic cradle
    ctx.fillStyle = '#3b2d26';
    ctx.strokeStyle = '#fb923c';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(0, 0, 12, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Thick artillery barrel
    ctx.fillStyle = '#475569';
    ctx.strokeStyle = '#cbd5e1';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    roundedRect(ctx, -4, -6.5, 22, 13, 3);
    ctx.fill();
    ctx.stroke();

    // Accent rings for Lv.3A / Lv.3B
    ctx.fillStyle = tower.branch === 'B' ? '#ef4444' : '#fb923c';
    ctx.fillRect(4, -7.2, 4, 14.4);
    ctx.fillStyle = '#0f172a';
    ctx.beginPath();
    ctx.ellipse(17, 0, 3, 5.2, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.restore();

  // Level chevron pips at bottom of tower base
  ctx.save();
  ctx.translate(tower.x, tower.y + 15);
  const pipCount = tower.level;
  const pipColor = tower.level === 3
    ? (tower.branch === 'A' ? '#f5c16c' : '#38bdf8')
    : '#e2e8f0';
  for (let i = 0; i < pipCount; i++) {
    const ox = (i - (pipCount - 1) * 0.5) * 6;
    ctx.fillStyle = pipColor;
    ctx.beginPath();
    ctx.arc(ox, 0, 2.2, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

function drawEnemy(ctx, enemy, time, reducedMotion = false) {
  ctx.save();
  ctx.translate(enemy.x, enemy.y);

  // Ground shadow
  ctx.fillStyle = 'rgba(0, 0, 0, 0.42)';
  ctx.beginPath();
  ctx.ellipse(0, enemy.radius * 0.48, enemy.radius * 0.95, enemy.radius * 0.58, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.save();
  ctx.rotate(enemy.angle);

  if (enemy.type === 'boss') {
    // Iconic Red Armored Mechanical Spider Boss!
    ctx.strokeStyle = '#7f1d1d';
    ctx.lineWidth = 3.2;
    ctx.lineCap = 'round';
    for (let side of [-1, 1]) {
      for (let leg = 0; leg < 4; leg++) {
        const baseA = side * (0.45 + leg * 0.44);
        const swing = reducedMotion ? 0 : Math.sin(enemy.walkPhase * 1.4 + leg * 1.5 + (side > 0 ? 0 : Math.PI)) * 0.22;
        const kneeX = Math.cos(baseA + swing) * 18;
        const kneeY = Math.sin(baseA + swing) * 18;
        const footX = Math.cos(baseA + swing * 1.2) * 28;
        const footY = Math.sin(baseA + swing * 1.2) * 28;

        ctx.strokeStyle = '#450a0a';
        ctx.lineWidth = 4.2;
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(kneeX, kneeY);
        ctx.lineTo(footX, footY);
        ctx.stroke();

        ctx.strokeStyle = '#dc2626';
        ctx.lineWidth = 2.2;
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(kneeX, kneeY);
        ctx.lineTo(footX, footY);
        ctx.stroke();
      }
    }

    // Abdomen + armored carapace
    ctx.fillStyle = enemy.hitFlash > 0 ? '#fecaca' : '#b91c1c';
    ctx.strokeStyle = '#f5c16c';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.ellipse(-7, 0, 13, 11, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Cephalothorax
    ctx.fillStyle = enemy.hitFlash > 0 ? '#ffffff' : '#dc2626';
    drawHexPath(ctx, 7, 0, 11, 0);
    ctx.fill();
    ctx.stroke();

    // Glowing optic eyes
    ctx.fillStyle = '#fef08a';
    ctx.beginPath();
    ctx.arc(13, -3.5, 2.3, 0, Math.PI * 2);
    ctx.arc(13, 3.5, 2.3, 0, Math.PI * 2);
    ctx.fill();
  } else if (enemy.type === 'scout') {
    // Sleek recon wasp drone
    ctx.fillStyle = enemy.hitFlash > 0 ? '#ffffff' : enemy.color;
    ctx.beginPath();
    ctx.moveTo(enemy.radius + 2, 0);
    ctx.lineTo(-enemy.radius * 0.6, -enemy.radius * 0.85);
    ctx.lineTo(-enemy.radius * 0.2, 0);
    ctx.lineTo(-enemy.radius * 0.6, enemy.radius * 0.85);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = '#fef08a';
    ctx.lineWidth = 1.2;
    ctx.stroke();
  } else if (enemy.type === 'trooper') {
    // Armored tactical soldier unit
    ctx.fillStyle = enemy.hitFlash > 0 ? '#ffffff' : enemy.color;
    ctx.strokeStyle = '#7f1d1d';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    roundedRect(ctx, -9, -9, 18, 18, 5);
    ctx.fill();
    ctx.stroke();
    // Visor
    ctx.fillStyle = '#fef08a';
    ctx.fillRect(3, -5, 4, 10);
  } else if (enemy.type === 'crab') {
    // Heavy armored shield-crab
    drawHexPath(ctx, 0, 0, enemy.radius, 0);
    ctx.fillStyle = enemy.hitFlash > 0 ? '#ffffff' : '#64748b';
    ctx.fill();
    ctx.strokeStyle = '#e2e8f0';
    ctx.lineWidth = 2.2;
    ctx.stroke();

    // Heavy front shield plate
    ctx.fillStyle = '#dc2626';
    ctx.beginPath();
    ctx.arc(4, 0, 8, -Math.PI * 0.45, Math.PI * 0.45);
    ctx.fill();
  } else if (enemy.type === 'carrier') {
    // Hovering shielded cruiser
    drawHexPath(ctx, 0, 0, enemy.radius - 1, Math.PI / 6);
    ctx.fillStyle = enemy.hitFlash > 0 ? '#ffffff' : '#1e3a5f';
    ctx.fill();
    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 1.8;
    ctx.stroke();
    ctx.fillStyle = '#bae6fd';
    ctx.beginPath();
    ctx.arc(3, 0, 4.5, 0, Math.PI * 2);
    ctx.fill();
  } else if (enemy.type === 'splitter') {
    // Volatile twin-core automaton
    const pulse = reducedMotion ? 1 : (1 + Math.sin(time * 8 + enemy.id) * 0.08);
    ctx.scale(pulse, pulse);
    ctx.fillStyle = enemy.hitFlash > 0 ? '#ffffff' : '#ea580c';
    ctx.strokeStyle = '#fde68a';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.arc(0, -4.5, 7, 0, Math.PI * 2);
    ctx.arc(0, 4.5, 7, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#fffbeb';
    ctx.beginPath();
    ctx.arc(0, 0, 3, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.restore();

  // Energy shield bubble
  if (enemy.shield > 0) {
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.85)';
    ctx.fillStyle = 'rgba(56, 189, 248, 0.16)';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.arc(0, 0, enemy.radius + 4, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }

  // Cryo slow / deep freeze visuals
  if (enemy.freezeTimer > 0) {
    ctx.fillStyle = 'rgba(186, 230, 253, 0.45)';
    ctx.strokeStyle = '#e0f2fe';
    ctx.lineWidth = 1.8;
    drawHexPath(ctx, 0, 0, enemy.radius + 4, Math.PI / 6);
    ctx.fill();
    ctx.stroke();
  } else if (enemy.slowTimer > 0) {
    ctx.strokeStyle = 'rgba(125, 211, 252, 0.85)';
    ctx.lineWidth = 1.8;
    ctx.setLineDash([4, 3]);
    ctx.beginPath();
    ctx.arc(0, 0, enemy.radius + 3, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
  }

  // Brittle vulnerability marker (+35% damage)
  if (enemy.vulnTimer > 0) {
    ctx.fillStyle = '#f5c16c';
    ctx.beginPath();
    ctx.moveTo(0, -enemy.radius - 15);
    ctx.lineTo(4, -enemy.radius - 21);
    ctx.lineTo(-4, -enemy.radius - 21);
    ctx.closePath();
    ctx.fill();
  }

  // Stun sparks
  if (enemy.stunTimer > 0) {
    ctx.strokeStyle = '#fde047';
    ctx.lineWidth = 1.6;
    const a = reducedMotion ? 0 : time * 10;
    ctx.beginPath();
    ctx.arc(0, -enemy.radius - 5, 5, a, a + Math.PI * 1.2);
    ctx.stroke();
  }

  // Overhead HP & Shield Bars
  const barW = enemy.isBoss ? 48 : 26;
  const barH = enemy.isBoss ? 5 : 3.5;
  const bx = -barW * 0.5;
  const by = -enemy.radius - 10;

  ctx.fillStyle = 'rgba(4, 9, 18, 0.85)';
  ctx.fillRect(bx - 1, by - 1, barW + 2, barH + 2);

  const hpPct = Math.max(0, Math.min(1, enemy.hp / enemy.maxHp));
  ctx.fillStyle = enemy.isBoss ? '#f5c16c' : hpPct > 0.45 ? '#34d399' : '#f87171';
  ctx.fillRect(bx, by, barW * hpPct, barH);

  if (enemy.maxShield > 0 && enemy.shield > 0) {
    const shPct = Math.max(0, Math.min(1, enemy.shield / enemy.maxShield));
    ctx.fillStyle = 'rgba(4, 9, 18, 0.85)';
    ctx.fillRect(bx - 1, by - 4.5, barW + 2, 3.2);
    ctx.fillStyle = '#38bdf8';
    ctx.fillRect(bx, by - 4, barW * shPct, 2.4);
  }

  ctx.restore();
}

function drawActiveBeams(ctx, towers, time, reducedMotion = false) {
  for (const tower of towers) {
    if (!tower.activeBeams || tower.activeBeams.length === 0) continue;
    for (const b of tower.activeBeams) {
      const rampNorm = Math.min(1, (b.ramp - 1) / Math.max(0.5, (b.maxRamp || 2.5) - 1));
      const width = (b.primary ? 3.2 : 2.2) + rampNorm * 5.2;
      const flicker = reducedMotion ? 0.94 : (0.88 + Math.sin(time * 42) * 0.12);

      ctx.save();
      ctx.lineCap = 'round';

      // Outer golden plasma glow
      ctx.strokeStyle = `rgba(245, 193, 108, ${(0.38 * flicker).toFixed(3)})`;
      ctx.lineWidth = width * 2.4;
      ctx.beginPath();
      ctx.moveTo(b.x1, b.y1);
      ctx.lineTo(b.x2, b.y2);
      ctx.stroke();

      // Mid solar gold beam
      ctx.strokeStyle = '#f5c16c';
      ctx.lineWidth = width;
      ctx.beginPath();
      ctx.moveTo(b.x1, b.y1);
      ctx.lineTo(b.x2, b.y2);
      ctx.stroke();

      // Blinding white-hot inner core
      ctx.strokeStyle = '#fffbeb';
      ctx.lineWidth = Math.max(1.4, width * 0.42);
      ctx.beginPath();
      ctx.moveTo(b.x1, b.y1);
      ctx.lineTo(b.x2, b.y2);
      ctx.stroke();

      // Molten impact flare
      const flareR = 6 + rampNorm * 8;
      const flare = ctx.createRadialGradient(b.x2, b.y2, 1, b.x2, b.y2, flareR);
      flare.addColorStop(0, '#ffffff');
      flare.addColorStop(0.5, 'rgba(245, 193, 108, 0.85)');
      flare.addColorStop(1, 'rgba(251, 146, 60, 0)');
      ctx.fillStyle = flare;
      ctx.beginPath();
      ctx.arc(b.x2, b.y2, flareR, 0, Math.PI * 2);
      ctx.fill();

      ctx.restore();
    }
  }
}

function drawProjectiles(ctx, projectiles, bomblets) {
  for (const p of projectiles) {
    if (p.kind === 'railgun') {
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(p.angle);
      const len = p.heavy ? 18 : 12;
      ctx.strokeStyle = p.color;
      ctx.lineWidth = p.heavy ? 3.5 : 2.2;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(-len, 0);
      ctx.lineTo(3, 0);
      ctx.stroke();
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(2, 0, p.heavy ? 2.6 : 1.8, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    } else if (p.kind === 'mortar') {
      // Ground shadow
      ctx.fillStyle = 'rgba(0,0,0,0.35)';
      ctx.beginPath();
      ctx.ellipse(p.x, p.y, 7, 4.5, 0, 0, Math.PI * 2);
      ctx.fill();

      // Elevated glowing artillery shell
      const sy = p.y - p.arcHeight;
      ctx.fillStyle = '#fb923c';
      ctx.beginPath();
      ctx.arc(p.x, sy, 5.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#fffbeb';
      ctx.beginPath();
      ctx.arc(p.x, sy, 2.4, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  for (const b of bomblets) {
    ctx.fillStyle = 'rgba(0,0,0,0.28)';
    ctx.beginPath();
    ctx.arc(b.x, b.y, 3.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#fde047';
    ctx.beginPath();
    ctx.arc(b.x, b.y - b.arcHeight, 3.8, 0, Math.PI * 2);
    ctx.fill();
  }
}

function drawEffects(ctx, effects, reducedMotion = false) {
  if (!effects.length) return;
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  for (const fx of effects) {
    const t = Math.min(1, fx.age / fx.duration);
    const inv = 1 - t;

    if (fx.kind === 'muzzle') {
      ctx.save();
      ctx.translate(fx.x, fx.y);
      ctx.rotate(fx.angle);
      ctx.globalAlpha = inv;
      ctx.fillStyle = fx.color;
      ctx.beginPath();
      ctx.ellipse(4, 0, 8 * inv + 2, 3.5 * inv + 1, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    } else if (fx.kind === 'spark') {
      ctx.save();
      ctx.globalAlpha = inv;
      ctx.strokeStyle = fx.color;
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.arc(fx.x, fx.y, 3 + t * 10, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    } else if (fx.kind === 'cryo_ring') {
      const r = 14 + (fx.maxRadius - 14) * t;
      ctx.save();
      ctx.globalAlpha = inv * 0.85;
      ctx.strokeStyle = fx.deepFreeze ? '#f0f9ff' : fx.brittle ? '#f5c16c' : '#38bdf8';
      ctx.lineWidth = fx.deepFreeze ? 4.2 : 2.6;
      ctx.beginPath();
      ctx.arc(fx.x, fx.y, r, 0, Math.PI * 2);
      ctx.stroke();

      ctx.fillStyle = fx.deepFreeze
        ? `rgba(186, 230, 253, ${(inv * 0.24).toFixed(3)})`
        : `rgba(56, 189, 248, ${(inv * 0.14).toFixed(3)})`;
      ctx.beginPath();
      ctx.arc(fx.x, fx.y, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    } else if (fx.kind === 'lightning') {
      const pts = fx.points;
      if (!pts || pts.length < 2) continue;
      ctx.save();
      ctx.globalAlpha = inv;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';

      const drawJagged = (width, color) => {
        ctx.strokeStyle = color;
        ctx.lineWidth = width;
        ctx.beginPath();
        for (let i = 0; i < pts.length - 1; i++) {
          const a = pts[i];
          const b = pts[i + 1];
          const segs = 4;
          ctx.moveTo(a.x, a.y);
          for (let s = 1; s < segs; s++) {
            const frac = s / segs;
            const jitterPhase = reducedMotion ? 0 : fx.age * 90;
            const amp = reducedMotion ? 4 : 9;
            const jx = (Math.sin(i * 19 + s * 31 + jitterPhase) * amp);
            const jy = (Math.cos(i * 23 + s * 17 + jitterPhase) * amp);
            ctx.lineTo(a.x + (b.x - a.x) * frac + jx, a.y + (b.y - a.y) * frac + jy);
          }
          ctx.lineTo(b.x, b.y);
        }
        ctx.stroke();
      };

      drawJagged(fx.highVoltage ? 7 : 5, fx.highVoltage ? 'rgba(245, 193, 108, 0.55)' : 'rgba(34, 211, 238, 0.5)');
      drawJagged(fx.highVoltage ? 3 : 2.2, fx.highVoltage ? '#fef08a' : '#e0f2fe');
      ctx.restore();
    } else if (fx.kind === 'explosion' || fx.kind === 'burst') {
      const r = fx.radius * (0.25 + 0.75 * Math.pow(t, 0.6));
      ctx.save();
      ctx.globalAlpha = inv;
      const grad = ctx.createRadialGradient(fx.x, fx.y, 2, fx.x, fx.y, r);
      grad.addColorStop(0, '#fffbeb');
      grad.addColorStop(0.45, fx.color || '#fb923c');
      grad.addColorStop(1, 'rgba(239, 68, 68, 0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(fx.x, fx.y, r, 0, Math.PI * 2);
      ctx.fill();

      ctx.strokeStyle = '#fde68a';
      ctx.lineWidth = 2 * inv;
      ctx.beginPath();
      ctx.arc(fx.x, fx.y, r * 0.95, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    } else if (fx.kind === 'orbital') {
      // Dazzling golden Orbital Strike beam + shockwave!
      ctx.save();
      const beamAlpha = Math.max(0, 1 - t * 1.45);
      if (beamAlpha > 0) {
        const beamW = (1 - t * 0.5) * 46;
        const grad = ctx.createLinearGradient(fx.x - beamW, 0, fx.x + beamW, 0);
        grad.addColorStop(0, 'rgba(245, 193, 108, 0)');
        grad.addColorStop(0.3, `rgba(245, 193, 108, ${(beamAlpha * 0.65).toFixed(3)})`);
        grad.addColorStop(0.5, `rgba(255, 251, 235, ${beamAlpha.toFixed(3)})`);
        grad.addColorStop(0.7, `rgba(245, 193, 108, ${(beamAlpha * 0.65).toFixed(3)})`);
        grad.addColorStop(1, 'rgba(245, 193, 108, 0)');
        ctx.fillStyle = grad;
        ctx.fillRect(fx.x - beamW, 0, beamW * 2, fx.y + 18);
      }

      // Expanding golden shockwave ring
      const ringR = fx.radius * (0.2 + 0.95 * Math.pow(t, 0.55));
      ctx.globalAlpha = inv;
      const blast = ctx.createRadialGradient(fx.x, fx.y, 4, fx.x, fx.y, ringR);
      blast.addColorStop(0, 'rgba(255, 251, 235, 0.92)');
      blast.addColorStop(0.45, 'rgba(245, 193, 108, 0.55)');
      blast.addColorStop(1, 'rgba(251, 146, 60, 0)');
      ctx.fillStyle = blast;
      ctx.beginPath();
      ctx.arc(fx.x, fx.y, ringR, 0, Math.PI * 2);
      ctx.fill();

      ctx.strokeStyle = '#ffe4a8';
      ctx.lineWidth = 3.5 * inv;
      ctx.beginPath();
      ctx.arc(fx.x, fx.y, ringR, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }
  }
  ctx.restore();
}

function drawFloatingTexts(ctx, floatingTexts) {
  ctx.save();
  ctx.font = '700 13px Inter, system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (const ft of floatingTexts) {
    const inv = Math.max(0, 1 - ft.age / ft.duration);
    ctx.globalAlpha = inv;
    ctx.fillStyle = 'rgba(4, 9, 18, 0.85)';
    ctx.fillText(ft.text, ft.x + 1, ft.y + 1);
    ctx.fillStyle = ft.color;
    ctx.fillText(ft.text, ft.x, ft.y);
  }
  ctx.restore();
}

function drawTacticalOverlays(ctx, state, uiState) {
  const { map, towers, time } = state;
  const reducedMotion = Boolean(uiState.reducedMotion);

  // 1. Selected existing tower range ring & lock brackets
  if (uiState.selectedTowerId != null) {
    const tower = towers.find((t) => t.id === uiState.selectedTowerId);
    if (tower && uiState.selectedTowerRange > 0) {
      ctx.save();
      ctx.fillStyle = 'rgba(56, 189, 248, 0.08)';
      ctx.strokeStyle = 'rgba(125, 211, 252, 0.65)';
      ctx.lineWidth = 1.6;
      ctx.setLineDash([6, 5]);
      ctx.beginPath();
      ctx.arc(tower.x, tower.y, uiState.selectedTowerRange, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.restore();
    }
  }

  // 2. Armed Orbital Strike reticle
  if (uiState.armedOrbital && uiState.hoverWorld) {
    const { x, y } = uiState.hoverWorld;
    const r = state.orbitalRadius || 95;
    ctx.save();
    ctx.translate(x, y);

    ctx.fillStyle = 'rgba(245, 193, 108, 0.14)';
    ctx.strokeStyle = '#f5c16c';
    ctx.lineWidth = 2;
    ctx.setLineDash([8, 6]);
    ctx.lineDashOffset = reducedMotion ? 0 : -time * 32;
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.setLineDash([]);

    // Rotating crosshair
    if (!reducedMotion) ctx.rotate(time * 1.4);
    ctx.strokeStyle = '#ffe4a8';
    ctx.lineWidth = 1.8;
    for (let i = 0; i < 4; i++) {
      const a = (Math.PI / 2) * i;
      ctx.beginPath();
      ctx.moveTo(Math.cos(a) * 14, Math.sin(a) * 14);
      ctx.lineTo(Math.cos(a) * 28, Math.sin(a) * 28);
      ctx.stroke();
    }
    ctx.restore();
    return;
  }

  // 3. Tower placement hover preview
  if (uiState.selectedBuildType && uiState.hoverTile) {
    const { col, row } = uiState.hoverTile;
    if (col >= 0 && col < GRID_COLS && row >= 0 && row < GRID_ROWS) {
      const occupied = towers.some((t) => t.col === col && t.row === row);
      const valid = isBuildableTile(map, col, row) && !occupied && uiState.canAffordSelected;
      const pt = tileToWorld(col, row);
      const range = uiState.buildPreviewRange || 140;

      ctx.save();
      // Range ring
      ctx.fillStyle = valid ? 'rgba(52, 211, 153, 0.1)' : 'rgba(248, 113, 113, 0.1)';
      ctx.strokeStyle = valid ? 'rgba(52, 211, 153, 0.72)' : 'rgba(248, 113, 113, 0.72)';
      ctx.lineWidth = 1.6;
      ctx.setLineDash([6, 4]);
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, range, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.setLineDash([]);

      // Hex pad highlight
      drawHexPath(ctx, pt.x, pt.y, 21, Math.PI / 6);
      ctx.fillStyle = valid ? 'rgba(52, 211, 153, 0.24)' : 'rgba(248, 113, 113, 0.26)';
      ctx.fill();
      ctx.strokeStyle = valid ? '#34d399' : '#f87171';
      ctx.lineWidth = 2;
      ctx.stroke();

      if (!valid) {
        ctx.strokeStyle = '#f87171';
        ctx.lineWidth = 2.4;
        ctx.beginPath();
        ctx.moveTo(pt.x - 8, pt.y - 8);
        ctx.lineTo(pt.x + 8, pt.y + 8);
        ctx.moveTo(pt.x + 8, pt.y - 8);
        ctx.lineTo(pt.x - 8, pt.y + 8);
        ctx.stroke();
      }
      ctx.restore();
    }
  }
}

export function renderGame(ctx, state, uiState = {}) {
  if (!ctx || !state) return;

  const reducedMotion = Boolean(uiState.reducedMotion);
  ctx.save();

  // Subtle impact screen shake (disabled under prefers-reduced-motion)
  if (!reducedMotion && state.screenShake > 0) {
    const mag = Math.min(7, state.screenShake * 14);
    const ox = Math.sin(state.time * 75) * mag;
    const oy = Math.cos(state.time * 61) * mag;
    ctx.translate(ox, oy);
  }

  drawTerrain(ctx, state.map, state.time, reducedMotion);
  drawRoad(ctx, state.map, state.time, reducedMotion);
  drawBurnZones(ctx, state.burnZones, state.time, reducedMotion);
  drawGates(ctx, state.map, state, reducedMotion);
  drawTacticalOverlays(ctx, state, uiState);

  for (const tower of state.towers) {
    const isSelected = tower.id === uiState.selectedTowerId;
    drawTowerBase(ctx, tower, isSelected);
  }

  // Draw ground enemies sorted by Y for crisp overlap
  const sortedEnemies = [...state.enemies].sort((a, b) => a.y - b.y);
  for (const enemy of sortedEnemies) {
    drawEnemy(ctx, enemy, state.time, reducedMotion);
  }

  for (const tower of state.towers) {
    drawTowerWeapon(ctx, tower, state.time, reducedMotion);
  }

  drawActiveBeams(ctx, state.towers, state.time, reducedMotion);
  drawProjectiles(ctx, state.projectiles, state.bomblets);
  drawEffects(ctx, state.effects, reducedMotion);
  drawFloatingTexts(ctx, state.floatingTexts);

  ctx.restore();
}
