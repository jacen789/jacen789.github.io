import { SKILL_CONFIG, WORLD_W, WORLD_H } from '../core/constants.js';

// Fixed crossings between the two jungles, clear of camps and roads.
export function spawnPortals(world) {
  world.portals = [
    { id: 0, x: 965, y: 820, r: SKILL_CONFIG.portalR, cd: 0, color: '#22d3ee' },
    { id: 1, x: WORLD_W - 965, y: WORLD_H - 820, r: SKILL_CONFIG.portalR, cd: 0, color: '#f59e0b' },
  ];
}

export function stepWorldVFX(world, dt) {
  const particleDamp = Math.exp(-dt * 4.4);
  for (let i = world.particles.length - 1; i >= 0; i--) {
    const p = world.particles[i];
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.vx *= particleDamp;
    p.vy *= particleDamp;
    p.rot += p.vrot * dt;
    p.life -= dt;
    if (p.life <= 0) {
      const last = world.particles.length - 1;
      if (i !== last) world.particles[i] = world.particles[last];
      world.particles.pop();
    }
  }
  for (let i = world.popups.length - 1; i >= 0; i--) {
    const pop = world.popups[i];
    if (pop.vx) pop.x += pop.vx * dt;
    if (pop.vy !== undefined) {
      pop.vy += (pop.gravity || 0) * dt;
      pop.rise -= pop.vy * dt;
    } else {
      pop.rise += 36 * dt;
    }
    pop.life -= dt;
    if (pop.life <= 0) world.popups.splice(i, 1);
  }
  if (world.groundDecals) {
    for (let i = world.groundDecals.length - 1; i >= 0; i--) {
      const dc = world.groundDecals[i];
      dc.life -= dt;
      if (dc.life <= 0) world.groundDecals.splice(i, 1);
    }
  }
  if (world.minimapPings) {
    for (let i = world.minimapPings.length - 1; i >= 0; i--) {
      const mp = world.minimapPings[i];
      mp.life -= dt;
      if (mp.life <= 0) world.minimapPings.splice(i, 1);
    }
  }
  for (let i = world.shockwaves.length - 1; i >= 0; i--) {
    const sw = world.shockwaves[i];
    sw.radius += (sw.maxRadius - sw.radius) * Math.min(1, dt * (sw.speed || 10.5));
    if (sw.vrot) sw.rot = (sw.rot || 0) + sw.vrot * dt;
    sw.alpha -= dt * (sw.decay || 2.1);
    if (sw.alpha <= 0) world.shockwaves.splice(i, 1);
  }
  for (let i = world.vfxArcs.length - 1; i >= 0; i--) {
    const arc = world.vfxArcs[i];
    arc.life -= dt;
    if (arc.life <= 0) {
      const last = world.vfxArcs.length - 1;
      if (i !== last) world.vfxArcs[i] = world.vfxArcs[last];
      world.vfxArcs.pop();
    }
  }
  for (let i = world.slashArcs.length - 1; i >= 0; i--) {
    const sa = world.slashArcs[i];
    sa.life -= dt;
    if (sa.life <= 0) {
      const last = world.slashArcs.length - 1;
      if (i !== last) world.slashArcs[i] = world.slashArcs[last];
      world.slashArcs.pop();
    }
  }
  if (world.afterimages) {
    for (let i = world.afterimages.length - 1; i >= 0; i--) {
      const af = world.afterimages[i];
      af.life -= dt;
      if (af.life <= 0) world.afterimages.splice(i, 1);
    }
  }
  if (world.castFlares) {
    for (let i = world.castFlares.length - 1; i >= 0; i--) {
      const cf = world.castFlares[i];
      cf.life -= dt;
      if (cf.life <= 0) world.castFlares.splice(i, 1);
    }
  }
  if (world.banner) {
    world.banner.life -= dt;
    if (world.banner.life <= 0) world.banner = null;
  }
  if (world.shakeTime > 0) world.shakeTime = Math.max(0, world.shakeTime - dt);
  if (world._camPunchX) world._camPunchX *= Math.exp(-dt * 16);
  if (world._camPunchY) world._camPunchY *= Math.exp(-dt * 16);
  if (world._camZoomPunch) world._camZoomPunch *= Math.exp(-dt * 14);
  if (world._hitStopTimer > 0) world._hitStopTimer = Math.max(0, world._hitStopTimer - dt);
}
