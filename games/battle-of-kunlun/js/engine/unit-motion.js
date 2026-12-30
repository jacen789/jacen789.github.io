import {
  HEAD_R,
  SEG_SPACING,
  WORLD_H,
  WORLD_W,
} from '../core/constants.js';
import { clamp } from '../core/math.js';
import { startImpulse, finishImpulse } from './impulse.js';
import { settleFooting } from '../core/footing.js';
import {
  dashEnd,
  glideSource,
  holdsGround,
  predictKnockback,
  refreshImpulse,
  resolveObstacleCollision,
  resolveStructureCollision,
  stopAtBody,
} from '../core/valley.js';

export class TrailRing {
  constructor(cap = 256) {
    this.cap = cap;
    this.mask = cap - 1;
    this.xs = new Float32Array(cap);
    this.ys = new Float32Array(cap);
    this.head = 0;
    this.count = 0;
  }

  get length() {
    return this.count;
  }

  clear() {
    this.head = 0;
    this.count = 0;
  }

  getX(i) {
    return this.xs[(this.head - i + this.cap) & this.mask];
  }

  getY(i) {
    return this.ys[(this.head - i + this.cap) & this.mask];
  }

  pushHead(x, y) {
    if (this.count === 0) {
      this.head = 0;
      this.xs[0] = x;
      this.ys[0] = y;
      this.count = 1;
      return;
    }
    this.head = (this.head + 1) & this.mask;
    this.xs[this.head] = x;
    this.ys[this.head] = y;
    if (this.count < this.cap) this.count++;
  }

  unshift(pt) {
    if (pt) this.pushHead(pt.x, pt.y);
  }

  truncate(len) {
    if (len >= 0 && len < this.count) this.count = len;
  }

  shiftAll(dx, dy) {
    for (let i = 0; i < this.count; i++) {
      const idx = (this.head - i + this.cap) & this.mask;
      this.xs[idx] += dx;
      this.ys[idx] += dy;
    }
  }

  clampAll(minX, maxX, minY, maxY) {
    for (let i = 0; i < this.count; i++) {
      const idx = (this.head - i + this.cap) & this.mask;
      this.xs[idx] = clamp(this.xs[idx], minX, maxX);
      this.ys[idx] = clamp(this.ys[idx], minY, maxY);
    }
  }

  *[Symbol.iterator]() {
    for (let i = 0; i < this.count; i++) {
      const idx = (this.head - i + this.cap) & this.mask;
      yield { x: this.xs[idx], y: this.ys[idx] };
    }
  }

  map(fn) {
    const out = new TrailRing(this.cap);
    for (let i = this.count - 1; i >= 0; i--) {
      const idx = (this.head - i + this.cap) & this.mask;
      const pt = fn({ x: this.xs[idx], y: this.ys[idx] }, i);
      out.pushHead(pt.x, pt.y);
    }
    return out;
  }
}

export function resetMechTrail(headX, headY, angle, bodyLen) {
  const len = Math.max(0, bodyLen || 0);
  if (len === 0) {
    const trail = new TrailRing(64);
    trail.pushHead(headX, headY);
    return trail;
  }
  const totalDist = (len + 4) * SEG_SPACING;
  const step = 3;
  const count = Math.min(511, Math.ceil(totalDist / step));
  const backX = -Math.cos(angle);
  const backY = -Math.sin(angle);
  const cap = count >= 250 ? 512 : count >= 120 ? 256 : 128;
  const trail = new TrailRing(cap);
  for (let i = count; i >= 0; i--) {
    trail.pushHead(headX + backX * i * step, headY + backY * i * step);
  }
  return trail;
}

export function resetPositionTrail(mech) {
  const ang = mech.angle;
  const safeMin = HEAD_R + 8;
  const safeMaxX = WORLD_W - HEAD_R - 8;
  const safeMaxY = WORLD_H - HEAD_R - 8;
  if (mech.body.length === 0 && mech.trail && typeof mech.trail.clear === 'function' && typeof mech.trail.pushHead === 'function') {
    mech.trail.clear();
    mech.trail.pushHead(mech.x, mech.y);
  } else {
    mech.trail = resetMechTrail(mech.x, mech.y, ang, mech.body.length);
    mech.trail.clampAll(safeMin, safeMaxX, safeMin, safeMaxY);
  }
  for (let k = 0; k < mech.body.length; k++) {
    mech.body[k].x = clamp(mech.x - Math.cos(ang) * (k + 1) * SEG_SPACING, safeMin, safeMaxX);
    mech.body[k].y = clamp(mech.y - Math.sin(ang) * (k + 1) * SEG_SPACING, safeMin, safeMaxY);
  }
}

export function syncBodyToTrail(trail, body) {
  if (!trail || trail.length === 0 || !body) return;
  let trailIdx = 0;
  let accumDist = 0;

  if (typeof trail.getX === 'function') {
    const tLen = trail.count;
    if (trail.xs && trail.ys) {
      const xs = trail.xs;
      const ys = trail.ys;
      const head = trail.head;
      const mask = trail.mask;
      for (let segIdx = 0; segIdx < body.length; segIdx++) {
        const targetDist = (segIdx + 1) * SEG_SPACING;
        while (trailIdx < tLen - 1) {
          const i0 = (head - trailIdx) & mask;
          const i1 = (head - (trailIdx + 1)) & mask;
          const ax = xs[i0];
          const ay = ys[i0];
          const dx = xs[i1] - ax;
          const dy = ys[i1] - ay;
          const segLen = Math.sqrt(dx * dx + dy * dy);
          if (accumDist + segLen >= targetDist && segLen > 0.0001) {
            const t = (targetDist - accumDist) / segLen;
            body[segIdx].x = ax + dx * t;
            body[segIdx].y = ay + dy * t;
            break;
          }
          accumDist += segLen;
          trailIdx++;
        }
        if (trailIdx >= tLen - 1) {
          const lastIdx = (head - (tLen - 1)) & mask;
          body[segIdx].x = xs[lastIdx];
          body[segIdx].y = ys[lastIdx];
        }
      }

      const maxKeep = (body.length + 3) * SEG_SPACING;
      let keepDist = accumDist;
      for (let i = trailIdx; i < tLen - 1; i++) {
        const i0 = (head - i) & mask;
        const i1 = (head - (i + 1)) & mask;
        const tdx = xs[i1] - xs[i0];
        const tdy = ys[i1] - ys[i0];
        keepDist += Math.sqrt(tdx * tdx + tdy * tdy);
        if (keepDist > maxKeep && i + 2 < tLen) {
          trail.truncate(i + 2);
          break;
        }
      }
      return;
    }

    for (let segIdx = 0; segIdx < body.length; segIdx++) {
      const targetDist = (segIdx + 1) * SEG_SPACING;
      while (trailIdx < tLen - 1) {
        const ax = trail.getX(trailIdx);
        const ay = trail.getY(trailIdx);
        const dx = trail.getX(trailIdx + 1) - ax;
        const dy = trail.getY(trailIdx + 1) - ay;
        const segLen = Math.sqrt(dx * dx + dy * dy);
        if (accumDist + segLen >= targetDist && segLen > 0.0001) {
          const t = (targetDist - accumDist) / segLen;
          body[segIdx].x = ax + dx * t;
          body[segIdx].y = ay + dy * t;
          break;
        }
        accumDist += segLen;
        trailIdx++;
      }
      if (trailIdx >= tLen - 1) {
        body[segIdx].x = trail.getX(tLen - 1);
        body[segIdx].y = trail.getY(tLen - 1);
      }
    }

    const maxKeep = (body.length + 3) * SEG_SPACING;
    let keepDist = accumDist;
    for (let i = trailIdx; i < tLen - 1; i++) {
      const tdx = trail.getX(i + 1) - trail.getX(i);
      const tdy = trail.getY(i + 1) - trail.getY(i);
      keepDist += Math.sqrt(tdx * tdx + tdy * tdy);
      if (keepDist > maxKeep && i + 2 < tLen) {
        trail.truncate(i + 2);
        break;
      }
    }
    return;
  }

  for (let segIdx = 0; segIdx < body.length; segIdx++) {
    const targetDist = (segIdx + 1) * SEG_SPACING;
    while (trailIdx < trail.length - 1) {
      const a = trail[trailIdx];
      const b = trail[trailIdx + 1];
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const segLen = Math.sqrt(dx * dx + dy * dy);
      if (accumDist + segLen >= targetDist && segLen > 0.0001) {
        const t = (targetDist - accumDist) / segLen;
        body[segIdx].x = a.x + dx * t;
        body[segIdx].y = a.y + dy * t;
        break;
      }
      accumDist += segLen;
      trailIdx++;
    }
    if (trailIdx >= trail.length - 1) {
      const last = trail[trail.length - 1];
      body[segIdx].x = last.x;
      body[segIdx].y = last.y;
    }
  }

  const maxKeep = (body.length + 3) * SEG_SPACING;
  let keepDist = 0;
  for (let i = 0; i < trail.length - 1; i++) {
    const tdx = trail[i + 1].x - trail[i].x;
    const tdy = trail[i + 1].y - trail[i].y;
    keepDist += Math.sqrt(tdx * tdx + tdy * tdy);
    if (keepDist > maxKeep && i + 2 < trail.length) {
      trail.length = i + 2;
      break;
    }
  }
}

export function triggerUnitDash(world, mech, angle, dist, duration = 0.18, opts = {}) {
  if (!mech || !Number.isFinite(dist) || dist <= 0) return false;
  const dur = Math.max(0.08, duration || 0.18);
  const a = Number.isFinite(angle) ? angle : (mech.angle || 0);
  // A dash takes over velocity, never the independent movement stick.
  mech.angle = a;
  mech.strideAngle = a;
  mech.dirX = Math.cos(a);
  mech.dirY = Math.sin(a);
  const landing = dashEnd(world, mech, a, dist, opts);
  mech.overfly = Boolean(opts.overfly);
  mech.shortGlide = !!opts.waterDashDist && !glideSource(world, mech);
  mech.dashVx = (landing.x - mech.x) / dur;
  mech.dashVy = (landing.y - mech.y) / dur;
  mech.dashTimer = dur;
  mech.dashMaxTimer = dur;
  mech.dashWallPass = Boolean(opts?.wallPass);
  if (world?.addAfterimage) {
    world.addAfterimage(mech, 0.24);
  }
  return true;
}

export function stepUnitDash(world, mech, dt) {
  if (!mech || (mech.dashTimer || 0) <= 0 || !(dt > 0)) return false;
  const prevStep = Math.floor(mech.dashTimer * 35);
  const x = mech.x, y = mech.y;
  const step = Math.min(dt, mech.dashTimer);
  const minB = HEAD_R + 6;
  mech.x = clamp(mech.x + (mech.dashVx || 0) * step, minB, WORLD_W - minB);
  mech.y = clamp(mech.y + (mech.dashVy || 0) * step, minB, WORLD_H - minB);
  if (!mech.dashWallPass) {
    resolveObstacleCollision(mech, world?.obstacles);
    if (world?.structures) resolveStructureCollision(mech, world.structures);
  }
  const blocked = holdsGround(mech) && stopAtBody(world, mech, x, y, mech);
  mech.dashTimer = blocked ? 0 : Math.max(0, mech.dashTimer - dt);
  if (world?.addAfterimage && Math.floor(mech.dashTimer * 35) !== prevStep) {
    world.addAfterimage(mech, 0.22);
  }
  if (mech.dashTimer === 0) {
    mech.overfly = false;
    mech.dashVx = 0;
    mech.dashVy = 0;
    if (mech.dashWallPass) {
      resolveObstacleCollision(mech, world?.obstacles, { force: true });
      if (world?.structures) resolveStructureCollision(mech, world.structures, { force: true });
      mech.dashWallPass = false;
    }
  }
  return true;
}

export function queuePulseKnockback(mech, source, strength, radius, sourceId = null, world = null) {
  const end = predictKnockback(world, mech, source, strength, radius);
  if (!end) return false;
  const { wet, angle } = end;
  startImpulse(world, mech, end, sourceId);
  // Credit only extra travel beyond a dry push. A wall, death or a
  // second impact can stop the victim before the water makes a difference.
  mech.waterThreshold = wet && strength > 0 && sourceId != null && sourceId === world?.localMechId
    ? Math.abs(strength) + .01 : null;
  if (wet) {
    const splash = world?.addCastFlare?.(mech.x, mech.y, '#90ffef', angle, 'wake', .36);
    const distance = Math.hypot(mech.pulsePushX, mech.pulsePushY);
    if (splash) splash.distance = distance;
    if (world?.duelMode) world.pushNetFx('wake', -1, mech.x, mech.y, {
      angle: Math.round(angle * 1000) / 1000, distance: Math.round(distance),
    });
  }
  return true;
}

export function advancePulseKnockback(mech, dt, targetOrMechs = null, structures = null, world = null) {
  if ((mech.pulsePushTime || 0) > 0) {
    if (world) refreshImpulse(world, mech);
    const fraction = Math.min(1, dt / mech.pulsePushTime);
    const body = mech.body || [];
    // Only a segmented body uses a trail as geometry. A single figure's
    // trail may still contain its old spawn point on the far map edge.
    const trail = body.length ? mech.trail : null;
    const isRing = Boolean(trail && typeof trail.getX === 'function');
    let minX = mech.x;
    let maxX = mech.x;
    let minY = mech.y;
    let maxY = mech.y;
    for (let i = 0; i < body.length; i++) {
      const p = body[i];
      if (p.x < minX) minX = p.x;
      if (p.x > maxX) maxX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.y > maxY) maxY = p.y;
    }
    if (isRing) {
      for (let i = 0; i < trail.count; i++) {
        const px = trail.getX(i);
        const py = trail.getY(i);
        if (px < minX) minX = px;
        if (px > maxX) maxX = px;
        if (py < minY) minY = py;
        if (py > maxY) maxY = py;
      }
    } else if (trail) {
      for (let i = 0; i < trail.length; i++) {
        const p = trail[i];
        if (p.x < minX) minX = p.x;
        if (p.x > maxX) maxX = p.x;
        if (p.y < minY) minY = p.y;
        if (p.y > maxY) maxY = p.y;
      }
    }
    const margin = HEAD_R + 6;
    let dx = Math.max(Math.min(0, margin - minX), Math.min(Math.max(0, WORLD_W - margin - maxX), mech.pulsePushX * fraction));
    let dy = Math.max(Math.min(0, margin - minY), Math.min(Math.max(0, WORLD_H - margin - maxY), mech.pulsePushY * fraction));
    const startX = mech.x, startY = mech.y;
    mech.x += dx;
    mech.y += dy;
    const path = mech.impulse;
    const hit = world && holdsGround(mech) &&
      stopAtBody(world, mech, startX, startY, mech, null, null, path?.strong);
    if (hit) {
      if (path) {
        path.blocker = hit;
        path.wall = null;
      }
      mech.pulsePushTime = 0;
      dx = mech.x - startX;
      dy = mech.y - startY;
    }
    for (let i = 0; i < body.length; i++) {
      body[i].x += dx;
      body[i].y += dy;
    }
    if (isRing) {
      trail.shiftAll(dx, dy);
    } else if (trail) {
      for (let i = 0; i < trail.length; i++) {
        trail[i].x += dx;
        trail[i].y += dy;
      }
    }
    mech.pulsePushX *= 1 - fraction;
    mech.pulsePushY *= 1 - fraction;
    mech.pulsePushTime = Math.max(0, mech.pulsePushTime - dt);
    if (dx !== 0 || dy !== 0) {
      resolveObstacleCollision(mech, world?.obstacles);
      if (structures) resolveStructureCollision(mech, structures);
      if (world) settleFooting(world, mech);
      if (mech.waterThreshold != null) {
        mech.waterThreshold -= Math.hypot(mech.x - startX, mech.y - startY);
        if (mech.waterThreshold <= 0) {
          const caster = Array.isArray(targetOrMechs)
            ? targetOrMechs.find(m => m.id === mech.pushSourceId) : targetOrMechs;
          if (caster && caster.id === mech.pushSourceId) caster.waterPushes = (caster.waterPushes || 0) + 1;
          mech.waterThreshold = null;
        }
      }
      if (mech.landing && mech.dashTimer > 0) {
        mech.landing.x += mech.x - startX;
        mech.landing.y += mech.y - startY;
      }
    }
    if (!mech.pulsePushTime) finishImpulse(world, mech);
  }
  if (!mech.pulsePushTime) {
    mech.pushSourceId = null;
    mech.waterThreshold = null;
  }
}
