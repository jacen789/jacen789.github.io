import { attackColor, HERO_ROSTER, DEFAULT_HERO_IDX, FX_PALETTE, RAINBOW, TEAM_BLUE } from '../core/constants.js';
import { beastMotion } from '../core/beast-motion.js';
import { clamp } from '../core/math.js';

export function addPopup(world, x, y, text, color = '#fde047', scale = 1.0, life = 0.82, opts = null) {
  // A volley and a stream of small heals should each read as one number.
  // Keep the original expiry so a continuous stream never occupies a slot.
  const channel = opts?.channel;
  if (channel) {
    const prev = world.popups.find(p => p.channel === channel && p.targetId === opts.targetId &&
      p.maxLife - p.life < .28);
    if (prev) {
      prev.amount += opts.amount;
      prev.text = (prev.amount > 0 ? '+' : '') + prev.amount;
      prev.scale = Math.max(prev.scale, scale);
      return;
    }
  }
  world.popups.push({
    channel,
    targetId: opts?.targetId,
    amount: opts?.amount,
    x,
    y,
    rise: 0,
    text,
    color,
    scale,
    life,
    maxLife: life,
    vx: opts?.vx || 0,
    vy: opts?.vy,
    gravity: opts?.gravity || 0,
  });
  if (world.popups.length > 10) world.popups.shift();
}

export function addGroundDecal(world, x, y, radius, style = 'scorch', color = '#fb923c', life = 8.0) {
  if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
  if (!world.groundDecals) world.groundDecals = [];
  const dc = {
    x,
    y,
    radius: Math.max(12, radius || 36),
    style: style || 'scorch',
    color,
    life,
    maxLife: life,
    rot: ((x * 13 + y * 7) % 628) / 100,
  };
  world.groundDecals.push(dc);
  if (world.groundDecals.length > 28) {
    const idx = world.groundDecals.findIndex((d) => d && d.style !== 'crater');
    if (idx >= 0) world.groundDecals.splice(idx, 1);
    else world.groundDecals.shift();
  }
  return dc;
}

export function addMinimapPing(world, x, y, color = '#38bdf8', maxRadius = 26, life = 1.4) {
  if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
  if (!world.minimapPings) world.minimapPings = [];
  const mp = { x, y, color, maxRadius, life, maxLife: life };
  world.minimapPings.push(mp);
  if (world.minimapPings.length > 12) world.minimapPings.shift();
  return mp;
}

export function pushCameraPunch(world, dx, dy, mag = 6) {
  const d = Math.hypot(dx || 0, dy || 0) || 1;
  const ux = (dx || 0) / d;
  const uy = (dy || 0) / d;
  world._camPunchX = clamp((world._camPunchX || 0) + ux * mag, -18, 18);
  world._camPunchY = clamp((world._camPunchY || 0) + uy * mag, -18, 18);
  world._camZoomPunch = Math.min(0.025, (world._camZoomPunch || 0) + mag * 0.0018);
}

export function triggerHitStop(world, sec = 0.03) {
  world._hitStopTimer = Math.max(world._hitStopTimer || 0, Math.min(0.045, sec));
}

export function addSlashArc(world, x, y, angle, radius = 175, spread = 1.92, color = '#fbbf24', empowered = false, life = 0.22) {
  if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
  const arc = {
    x,
    y,
    angle,
    radius,
    spread,
    color,
    empowered: Boolean(empowered),
    life,
    maxLife: life,
  };
  world.slashArcs.push(arc);
  if (world.slashArcs.length > 24) world.slashArcs.shift();
  return arc;
}

export function emitShockwave(world, x, y, maxRadius, color, style = 'ring', opts = {}) {
  if (!world) return;
  if (world.duelMode) {
    // A burst may belong to an echo or a bot. Relay its real footprint
    // instead of guessing the effect from a player ID on the guest.
    const event = { radius: Math.round(maxRadius), style, color };
    if (opts.team === 0 || opts.team === 1) event.team = opts.team;
    if (opts.charged) event.charged = true;
    if (opts.hoof) event.hoof = opts.hoof;
    world.pushNetFx('wave', opts.beatOwner ?? -1, x, y, event);
  }
  if (typeof world.addShockwave === 'function') {
    world.addShockwave(x, y, maxRadius, color, style, opts);
  } else if (Array.isArray(world.shockwaves)) {
    world.shockwaves.push({
      x,
      y,
      team: opts.team,
      radius: opts.radius ?? 14,
      maxRadius,
      color,
      style,
      alpha: opts.alpha ?? 0.9,
      ...(opts.hoof && { hoof: opts.hoof }),
      ...(opts.decay != null ? { decay: opts.decay } : {}),
      ...(opts.speed != null ? { speed: opts.speed } : {}),
    });
  }
}

export function addShockwave(world, x, y, maxRadius, color = '#38bdf8', style = 'ring', opts = null) {
  const sw = {
    x,
    y,
    radius: opts?.radius ?? 14,
    maxRadius: Math.max(24, maxRadius || 96),
    team: opts?.team,
    charged: !!opts?.charged,
    color,
    style: style || 'ring',
    alpha: opts?.alpha ?? 0.88,
    maxAlpha: opts?.alpha ?? 0.88,
    decay: opts?.decay ?? 2.25,
    speed: opts?.speed ?? 10.5,
    rot: opts?.rot ?? (Math.random() * Math.PI * 2),
    vrot: opts?.vrot ?? 1.8,
  };
  if (opts?.hoof) sw.hoof = opts.hoof;
  world.shockwaves.push(sw);
  if (world.shockwaves.length > 32) world.shockwaves.shift();
  return sw;
}

// Relay only the visible endpoints of a strike or heal. The receiving
// client draws it once and never repeats the heal or target selection.
export function sendArc(world, from, to, color, style, life, team = from.team) {
  world.addVfxArc?.(from.x, from.y, to.x, to.y, color, style, life, team);
  if (world.duelMode) world.pushNetFx('link', -1, from.x, from.y, {
    x: Math.round(to.x), y: Math.round(to.y), color, style, life, team,
  });
}

export function addVfxArc(world, x1, y1, x2, y2, color = '#f43f5e', style = 'lightning', life = 0.22, team) {
  if (!Number.isFinite(x1) || !Number.isFinite(y1) || !Number.isFinite(x2) || !Number.isFinite(y2)) return null;
  const arc = {
    x1,
    y1,
    x2,
    y2,
    team,
    color,
    style: style || 'lightning',
    life,
    maxLife: life,
    seed: Math.random() * 100,
  };
  world.vfxArcs.push(arc);
  if (world.vfxArcs.length > 28) world.vfxArcs.shift();
  return arc;
}

export function spawnBurst(world, cx, cy, color, count, qualityScale = 1, opts = null) {
  const scaledCount = qualityScale < 0.9 ? Math.max(2, Math.round(count * qualityScale)) : Math.min(count, 18);
  const maxParticles = 180;
  const room = Math.max(0, maxParticles - world.particles.length);
  const n = Math.min(scaledCount, Math.max(2, room));
  if (world.particles.length + n > maxParticles) {
    world.particles.splice(0, world.particles.length + n - maxParticles);
  }
  const shape = opts?.shape || 'spark';
  const speedMin = opts?.speedMin ?? (shape === 'cross' ? 36 : 80);
  const speedSpan = opts?.speedSpan ?? (shape === 'cross' ? 68 : 175);
  const sizeMin = opts?.sizeMin ?? (shape === 'cross' ? 5.2 : 3.0);
  const sizeSpan = opts?.sizeSpan ?? 3.8;
  const lifeBase = opts?.life ?? (shape === 'cross' ? 0.48 : 0.34);
  const isHex = typeof color === 'string';
  const secondary = opts?.secondary || null;
  for (let i = 0; i < n; i++) {
    const angle = (Math.PI * 2 * i) / n + (Math.random() - 0.5) * 0.52;
    const speed = speedMin + Math.random() * speedSpan;
    const hex = isHex
      ? (secondary && (i & 1) === 1 ? secondary : color)
      : color === RAINBOW
        ? FX_PALETTE[i % 4].main
        : (FX_PALETTE[color] || FX_PALETTE[0]).main;
    const life = lifeBase + Math.random() * 0.18;
    world.particles.push({
      x: cx,
      y: cy,
      vx: shape === 'cross' ? (Math.random() - 0.5) * 70 : Math.cos(angle) * speed,
      vy: shape === 'cross' ? -(55 + Math.random() * 75) : Math.sin(angle) * speed,
      size: sizeMin + Math.random() * sizeSpan,
      color: hex,
      shape,
      life,
      maxLife: life,
      rot: shape === 'spark' ? angle : Math.random() * Math.PI,
      vrot: shape === 'cross' ? 0 : (Math.random() - 0.5) * 11,
    });
  }
}

export function addAfterimage(world, mech, life = 0.24) {
  if (!mech || !Number.isFinite(mech.x) || !Number.isFinite(mech.y)) return null;
  if (!world.afterimages) world.afterimages = [];
  const { angle, pose, height } = beastMotion(mech, world.elapsed);
  const af = {
    x: mech.x,
    y: mech.y,
    angle, pose, height,
    owner: mech.id,
    heroIdx: mech.heroIdx ?? DEFAULT_HERO_IDX,
    team: mech.team ?? TEAM_BLUE,
    color: mech.skin?.main || '#38bdf8',
    life,
    maxLife: life,
  };
  world.afterimages.push(af);
  if (world.afterimages.length > 36) world.afterimages.shift();
  return af;
}

// At point blank a bolt can land before the next snapshot. Leave the
// impact in the effects layer only. It can never travel on or hit twice.
export function showShotContact(world, x, y, { heroIdx, team, angle, distance, empowered, spellblade }) {
  const beast = HERO_ROSTER[heroIdx];
  const cue = world.addCastFlare(x, y, attackColor(beast, empowered, spellblade), angle, 'contact', .14);
  Object.assign(cue, { aaHero: beast.skill, aaHeroIdx: heroIdx, ownerTeam: team, distance, empowered, spellblade });
}

export function addCastFlare(world, x, y, color = '#38bdf8', angle = null, kind = 'burst', life = 0.28) {
  if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
  if (!world.castFlares) world.castFlares = [];
  const cf = {
    x,
    y,
    color,
    angle: Number.isFinite(angle) ? angle : null,
    kind,
    life,
    maxLife: life,
  };
  world.castFlares.push(cf);
  if (world.castFlares.length > 24) world.castFlares.shift();
  return cf;
}
