import { ARENA_MARGIN } from './constants.js';
import { angleDiff, clamp, normalizeAngle } from './math.js';

export function stepBoss(world, b, dt, px, py, toPlayerAngle) {
  for (const pet of b.petals) {
    pet.angle = normalizeAngle(pet.angle + 0.95 * dt);
  }

  b.phaseTimer -= dt;
  if (b.phase === 'orb_fan') {
    const drift = 42;
    b.x += Math.cos(toPlayerAngle) * drift * dt;
    b.y += Math.sin(toPlayerAngle) * drift * dt;
    if (b.phaseTimer <= 0) {
      const count = 5;
      for (let i = 0; i < count; i++) {
        const ang = toPlayerAngle + (i - (count - 1) * 0.5) * 0.28;
        world.projectiles.push({
          id: world._nextEntityId++,
          x: b.x + Math.cos(ang) * 32,
          y: b.y + Math.sin(ang) * 32,
          vx: Math.cos(ang) * 355,
          vy: Math.sin(ang) * 355,
          angle: ang,
          radius: 9,
          life: 3.6,
        });
      }
      b.phase = 'beam_sweep';
      b.phaseTimer = 1.45;
      b.aimAngle = toPlayerAngle;
      world.beams.push({
        x1: b.x,
        y1: b.y,
        x2: b.x + Math.cos(toPlayerAngle) * 900,
        y2: b.y + Math.sin(toPlayerAngle) * 900,
        timer: 0.9,
        maxTimer: 0.9,
        fired: false,
        fireLife: 0,
      });
    }
  } else if (b.phase === 'beam_sweep') {
    if (b.phaseTimer <= 0) {
      b.phase = 'charge_windup';
      b.phaseTimer = 0.75;
      b.aimAngle = toPlayerAngle;
    }
  } else if (b.phase === 'charge_windup') {
    b.aimAngle = toPlayerAngle;
    if (b.phaseTimer <= 0) {
      b.phase = 'charge_rush';
      b.phaseTimer = 0.55;
      b.chargeVx = Math.cos(b.aimAngle) * 580;
      b.chargeVy = Math.sin(b.aimAngle) * 580;
    }
  } else if (b.phase === 'charge_rush') {
    b.x += b.chargeVx * dt;
    b.y += b.chargeVy * dt;
    if (Math.hypot(px - b.x, py - b.y) <= b.radius + world.player.radius - 2) {
      world._hurtPlayer(b.x, b.y);
    }
    const hitWall =
      Math.abs(b.x) >= world.halfW - b.radius - 6 ||
      Math.abs(b.y) >= world.halfH - b.radius - 6;
    if (hitWall || b.phaseTimer <= 0) {
      b.x = clamp(b.x, -world.halfW + b.radius + 14, world.halfW - b.radius - 14);
      b.y = clamp(b.y, -world.halfH + b.radius + 14, world.halfH - b.radius - 14);
      b.stunTimer = 1.1; // Vulnerable exposed core!
      b.phase = 'orb_fan';
      b.phaseTimer = 1.2;
      world._spawnPopup(b.x, b.y - 42, '破绽露出!', 'gold');
    }
  }

  b.x = clamp(b.x, -world.halfW + b.radius + 14, world.halfW - b.radius - 14);
  b.y = clamp(b.y, -world.halfH + b.radius + 14, world.halfH - b.radius - 14);
}

export function stepEnemies(world, dt) {
  const px = world.player.x;
  const py = world.player.y;
  const margin = ARENA_MARGIN;

  for (const e of world.enemies) {
    if (e.dead || e.practice) continue;
    if (e.openTimer > 0) e.openTimer = Math.max(0, e.openTimer - dt);
    if (e.flashTimer > 0) e.flashTimer = Math.max(0, e.flashTimer - dt);
    if (e.stunTimer > 0) {
      e.stunTimer = Math.max(0, e.stunTimer - dt);
      continue;
    }

    const dx = px - e.x;
    const dy = py - e.y;
    const dist = Math.max(1, Math.hypot(dx, dy));
    const toPlayerAngle = Math.atan2(dy, dx);

    if (e.kind === 'oni') {
      stepBoss(world, e, dt, px, py, toPlayerAngle);
      continue;
    }

    if (e.kind === 'ronin' || e.kind === 'twins') {
      if (e.lungeTimer > 0) {
        e.lungeTimer -= dt;
        if (e.lungeTimer <= 0.25) {
          e.x += e.lungeDirX * 370 * dt;
          e.y += e.lungeDirY * 370 * dt;
        }
      } else {
        const speed = e.kind === 'twins' ? 88 : 96;
        e.x += (dx / dist) * speed * dt;
        e.y += (dy / dist) * speed * dt;
        if (dist < 135) {
          e.lungeTimer = 0.65; // 0.40s windup then 0.25s lunge
          e.lungeDirX = dx / dist;
          e.lungeDirY = dy / dist;
        }
      }
      e.x = clamp(e.x, -world.halfW + margin, world.halfW - margin);
      e.y = clamp(e.y, -world.halfH + margin, world.halfH - margin);
      if (Math.hypot(px - e.x, py - e.y) <= e.radius + world.player.radius - 2) {
        world._hurtPlayer(e.x, e.y);
      }
    } else if (e.kind === 'archer') {
      if (e.aimTimer > 0) {
        e.aimTimer -= dt;
        if (e.aimTimer > 0.22) {
          e.aimAngle = toPlayerAngle;
        }
        if (e.aimTimer <= 0) {
          const spd = 415;
          world.projectiles.push({
            id: world._nextEntityId++,
            x: e.x + Math.cos(e.aimAngle) * 18,
            y: e.y + Math.sin(e.aimAngle) * 18,
            vx: Math.cos(e.aimAngle) * spd,
            vy: Math.sin(e.aimAngle) * spd,
            angle: e.aimAngle,
            radius: 8,
            life: 3.4,
          });
          e.stateTimer = 1.65;
        }
      } else {
        const desired = 250;
        const moveSign = dist < desired - 40 ? -1 : dist > desired + 40 ? 1 : 0;
        e.x += (dx / dist) * 65 * moveSign * dt;
        e.y += (dy / dist) * 65 * moveSign * dt;
        e.stateTimer -= dt;
        if (e.stateTimer <= 0) {
          e.aimTimer = 1.05;
          e.aimAngle = toPlayerAngle;
        }
      }
      e.x = clamp(e.x, -world.halfW + margin, world.halfW - margin);
      e.y = clamp(e.y, -world.halfH + margin, world.halfH - margin);
    } else if (e.kind === 'warden') {
      const diff = angleDiff(toPlayerAngle, e.shieldAngle);
      const turnRate = 1.35 * dt;
      e.shieldAngle = normalizeAngle(e.shieldAngle + clamp(diff, -turnRate, turnRate));
      e.x += (dx / dist) * 58 * dt;
      e.y += (dy / dist) * 58 * dt;
      e.x = clamp(e.x, -world.halfW + margin, world.halfW - margin);
      e.y = clamp(e.y, -world.halfH + margin, world.halfH - margin);
      if (Math.hypot(px - e.x, py - e.y) <= e.radius + world.player.radius - 2) {
        world._hurtPlayer(e.x, e.y);
      }
    } else if (e.kind === 'ember') {
      e.x += (dx / dist) * 84 * dt;
      e.y += (dy / dist) * 84 * dt;
      e.x = clamp(e.x, -world.halfW + margin, world.halfW - margin);
      e.y = clamp(e.y, -world.halfH + margin, world.halfH - margin);
      if (Math.hypot(px - e.x, py - e.y) <= e.radius + world.player.radius - 2) {
        world._hurtPlayer(e.x, e.y);
      }
    }
  }
}
