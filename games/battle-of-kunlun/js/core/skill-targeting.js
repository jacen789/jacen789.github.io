import { windReach } from './river-weather.js';
import { hiddenFrom } from './team-sight.js';
import { evolvedArt } from './beast-arts.js';
import {
  ARENA_OBSTACLES,
  ENEMY_ABILITY_TIMING,
  BEAST_SPACING,
  CONTROL_TUNING,
  DEFAULT_HERO_IDX,
  HERO_ROSTER,
  HEAD_R,
  SKILL_CONFIG,
  STONE_SOURCE,
  MECH_BASE_SPEED,
  TEAM_BLUE,
  WORLD_H,
  WORLD_W,
  getHeroKit,
} from './constants.js';
import { clamp, clampRayEnd, normalizeAngle, raycastWallHit, solveBallisticIntercept } from './math.js';
import { chosenReach, dashRange, isOnWater, traceDisplacement } from './valley.js';
import { getMechTier, isSameTeam } from './roster.js';

// The shell's brief recovery blocks damage without shedding a tower
// already tanked. Respawning, teleporting and phasing always break it.
export function isMechIntangible(mech, holdingTower = false) {
  if (!mech || mech.dead) return true;
  return mech.ghostTimer > 0 || mech.spawnProtectTimer > 0 ||
    (!holdingTower && mech.shellGuardTimer > 0);
}

export function findAutoAimAngle(world, caster, maxRange = 580, projSpeed = 0) {
  if (!world || !caster) return caster?.angle || 0;
  const sx = caster.x;
  const sy = caster.y;
  const fallback = Number.isFinite(caster.targetAngle) ? caster.targetAngle : (caster.angle || 0);
  const casterTeam = caster.team ?? TEAM_BLUE;
  let bestDist = maxRange + 80;
  let bestAngle = fallback;
  for (const target of world.mechs || []) {
    if (!target || target === caster || isSameTeam(caster, target) || isMechIntangible(target)) continue;
    if (hiddenFrom(world, target, casterTeam)) continue;
    const d = Math.hypot(target.x - sx, target.y - sy);
    if (d > 10 && d < bestDist) {
      bestDist = d;
      if (projSpeed > 0) {
        const spd = Number.isFinite(target.lastSpeed) ? target.lastSpeed : MECH_BASE_SPEED;
        const vx = (Number.isFinite(target.dirX) ? target.dirX : Math.cos(target.angle || 0)) * spd;
        const vy = (Number.isFinite(target.dirY) ? target.dirY : Math.sin(target.angle || 0)) * spd;
        const sol = solveBallisticIntercept(sx, sy, target.x, target.y, vx, vy, projSpeed, 0.50);
        const px = clamp(sol.x, 30, WORLD_W - 30);
        const py = clamp(sol.y, 30, WORLD_H - 30);
        bestAngle = Math.atan2(py - sy, px - sx);
      } else {
        bestAngle = Math.atan2(target.y - sy, target.x - sx);
      }
    }
  }
  return bestAngle;
}

export function applyMagneticAimAssist(world, caster, angle, maxRange = 560, projSpeed = 0) {
  if (!world || !caster || !Number.isFinite(angle)) return angle;
  const tol = CONTROL_TUNING.magneticAssistRad || 0.14;
  const sx = caster.x;
  const sy = caster.y;
  const casterTeam = caster.team ?? TEAM_BLUE;
  const reach = maxRange + 60;
  let bestDiff = tol;
  let assisted = angle;
  for (const target of world.mechs || []) {
    if (!target || target === caster || isSameTeam(caster, target) || isMechIntangible(target)) continue;
    if (hiddenFrom(world, target, casterTeam)) continue;
    const d = Math.hypot(target.x - sx, target.y - sy);
    if (d <= 10 || d > reach) continue;
    let tx = target.x;
    let ty = target.y;
    if (projSpeed > 0) {
      const spd = Number.isFinite(target.lastSpeed) ? target.lastSpeed : MECH_BASE_SPEED;
      const vx = (Number.isFinite(target.dirX) ? target.dirX : Math.cos(target.angle || 0)) * spd;
      const vy = (Number.isFinite(target.dirY) ? target.dirY : Math.sin(target.angle || 0)) * spd;
      const sol = solveBallisticIntercept(sx, sy, target.x, target.y, vx, vy, projSpeed, 0.45);
      tx = clamp(sol.x, 30, WORLD_W - 30);
      ty = clamp(sol.y, 30, WORLD_H - 30);
    }
    const candAng = Math.atan2(ty - sy, tx - sx);
    const diff = Math.abs(normalizeAngle(candAng - angle));
    if (diff < bestDiff) {
      bestDiff = diff;
      assisted = candAng;
    }
  }
  return assisted;
}

export function canReflectShot(shot) {
  return !shot.pierce && !shot.explosive && shot.style !== 'scute';
}

export function basicShotRadius(unit, attack) {
  const enhanced = unit.attackCombo >= 2 || unit.spellbladeTimer > 0;
  return (attack.radius || 7) + (enhanced ? 2 : 0);
}

// A fan shares one launch point. Its arrows diverge only after launch.
export function shotOrigin(caster, angle, basic = false) {
  const offset = HEAD_R + (basic ? 6 : 8);
  return {
    x: clamp(caster.x + Math.cos(angle) * offset, 20, WORLD_W - 20),
    y: clamp(caster.y + Math.sin(angle) * offset, 20, WORLD_H - 20),
  };
}

export function shotEnd(world, start, angle, range, radius, wallPierce, margin = 12, casterTeam = null) {
  const ray = clampRayEnd(start.x, start.y, angle, range, WORLD_W, WORLD_H, margin);
  const solid = wallPierce ? null : world.obstacles || ARENA_OBSTACLES;
  const flight = start.loft || start.ownerIdx === STONE_SOURCE ? start : null;
  const path = raycastWallHit(start.x, start.y, angle, ray.len, solid, radius * .45, null, flight);
  // Basic shots and the fish’s fan stop on opposing buildings.
  if (casterTeam == null || !world.structures?.length) return path;
  const buildings = world.structures.filter(s => !s.destroyed && s.team !== casterTeam);
  const contact = raycastWallHit(start.x, start.y, angle, path.dist, buildings, radius);
  return contact.hit ? contact : path;
}

// The five blades begin on either side of the beast. Clip the fan at
// nearby walls before converging. Never launch a blade beyond cover.
export function volleyPath(world, caster, skill, angle, index, count, range) {
  const offset = index - (count - 1) / 2;
  if (!skill.focus) {
    const bearing = normalizeAngle(angle + offset * (skill.spread || SKILL_CONFIG.barrageSpread));
    return {
      ...shotOrigin(caster, angle, skill.basic), angle: bearing, loft: skill.loft,
      range: skill.windborne ? windReach(world.weather, caster, bearing, range) : range,
    };
  }
  const start = traceDisplacement(world, caster, angle + Math.sign(offset) * Math.PI / 2,
    Math.abs(offset) * skill.span * 2 / (count - 1));
  const dx = caster.x + skill.focus * Math.cos(angle) - start.x;
  const dy = caster.y + skill.focus * Math.sin(angle) - start.y;
  return { ...start, angle: Math.atan2(dy, dx), range };
}

export function currentEnd(world, caster, angle, range) {
  const ray = clampRayEnd(caster.x, caster.y, angle, range, WORLD_W, WORLD_H);
  return raycastWallHit(caster.x, caster.y, angle, ray.len, world.obstacles || ARENA_OBSTACLES, HEAD_R - .01);
}

export function fireSteps(world, caster, skill, angle) {
  const middle = traceDisplacement(world, caster, angle, skill.offset);
  const points = [middle];
  for (const side of [-1, 1]) {
    const flank = traceDisplacement(world, middle, angle + side * Math.PI / 2, skill.stride);
    // Don't stack multiple traps against the same rock.
    if (Math.hypot(flank.x - middle.x, flank.y - middle.y) >= skill.stride * .5) points.push(flank);
  }
  return points;
}

// Dragging favours a 60-degree sector. If it is empty retain the same
// safe fallback as a tap. Health and distance break ties inside it.
export function directionPenalty(caster, target, angle) {
  if (!Number.isFinite(angle)) return 0;
  if (target === caster) return 2;
  const bearing = Math.atan2(target.y - caster.y, target.x - caster.x);
  return Math.abs(normalizeAngle(bearing - angle)) <= Math.PI / 6 + 1e-8 ? 0 : 2;
}

export function huntingTarget(world, caster, range, angle = null) {
  let prey = null;
  let best = Infinity;
  let distance = Infinity;
  for (const unit of world.mechs) {
    if (isSameTeam(unit, caster) || isMechIntangible(unit) || hiddenFrom(world, unit, caster.team)) continue;
    const d = Math.hypot(unit.x - caster.x, unit.y - caster.y);
    const ratio = unit.hp / unit.maxHp + directionPenalty(caster, unit, angle);
    if (d > range || ratio > best || (ratio === best && d >= distance)) continue;
    prey = unit;
    best = ratio;
    distance = d;
  }
  return prey;
}

// Read one short stride at cast time. No tracking after the warning
// appears. The prey can double back, even when the eagle is behind rock.
export function huntingPoint(world, caster, range, skill, angle = null) {
  const prey = huntingTarget(world, caster, range, angle);
  if (!prey) return null;
  const step = Math.min(prey.lastSpeed || 0, MECH_BASE_SPEED) * skill.lead;
  if (step <= 0) return { x: prey.x, y: prey.y };
  const stride = Math.atan2(prey.dirY, prey.dirX);
  return traceDisplacement(world, prey, Number.isFinite(stride) ? stride : prey.angle || 0, step);
}

// One voice carries beyond the circle. A single recipient and the shortest
// valid hop keep the guide unambiguous even in a team fight.
export function songRelay(world, caster, radius, angle = null) {
  let pick = null;
  for (const ally of world.mechs) {
    if (ally.dead || !isSameTeam(ally, caster) || ally.hp >= ally.maxHp ||
        Math.hypot(ally.x - caster.x, ally.y - caster.y) <= radius) continue;
    const ratio = ally.hp / ally.maxHp;
    const cost = ratio + directionPenalty(caster, ally, angle);
    if (pick && cost > pick.cost) continue;
    for (const via of world.mechs) {
      if (via === caster || via.dead || !isSameTeam(via, caster) ||
          Math.hypot(via.x - caster.x, via.y - caster.y) > radius) continue;
      const gap = Math.hypot(via.x - ally.x, via.y - ally.y);
      if (gap > radius || (pick && cost === pick.cost && gap >= pick.gap)) continue;
      pick = { via, ally, ratio, gap, cost };
    }
  }
  return pick;
}

export function canFlyOverWall(world, caster, skill) {
  return Boolean(skill.wallPierce || (skill.waterPierce && caster && isOnWater(world, caster)));
}

// Also used by the guest, where quantized endpoints can shorten the flight.
export function swoopProgress(attack) {
  return attack.fired && attack.maxLife > 0
    ? Math.max(0, Math.min(1, 1 - attack.life / attack.maxLife)) : 0;
}

export function swoopRange(tier) {
  return Math.round(SKILL_CONFIG.sniperRange * (1 + (tier.scale - 1) * .36));
}

export function getSkillAimSpec(mech, slot = 2, world = null) {
  const s = slot === 0 || slot === 1 || slot === 2 ? slot : 2;
  const hIdx = mech?.heroIdx ?? DEFAULT_HERO_IDX;
  const kit = getHeroKit(hIdx);
  const sk = kit?.[s] || kit?.[2];
  const tier = mech ? getMechTier(mech) : { scale: 1 };
  const scale = tier.scale || 1;
  if (!sk) return { shape: 'aura', range: 220, spread: 0, color: '#38bdf8', directional: false, projSpeed: 0, blastRadius: 0, teamRadius: 0 };
  const color = sk.color || HERO_ROSTER[hIdx]?.main || '#38bdf8';

  if (sk.aim) {
    const base = evolvedArt(sk, tier);
    const art = base.coiledRange && mech?.tailReadyTimer > 0
      ? { ...base, range: base.coiledRange, push: base.coiledPush, coiled: true }
      : base;
    const directional = art.aim !== 'aura';
    const range = art.range || art.dashDist || Math.max(art.radius || 0, art.teamRadius || 0);
    return {
      shape: art.dashDist ? 'dash' : directional ? 'line' : 'aura', art, range,
      spread: art.spread || 0, color, directional, projSpeed: 0, blastRadius: art.radius || 0,
      teamRadius: art.teamRadius || 0, wallPass: !!art.wallPass, kind: art.kind, id: art.id,
    };
  }
  if (s === 2) {
    const id = sk.id;
    if (id === 'sniper') {
      return { shape: 'line', range: swoopRange(tier),
        radius: Math.round((SKILL_CONFIG.sniperWidth || 16) * scale), spread: 0, color, directional: true, projSpeed: SKILL_CONFIG.swoopSpeed, blastRadius: 0, teamRadius: 0, wallPierce: true, id };
    }
    if (id === 'barrage') {
      const count = tier.barrageCount || SKILL_CONFIG.barrageCount || 3;
      const spread = (SKILL_CONFIG.barrageSpread || 0.24) * Math.max(1, count - 1) + 0.14;
      return { shape: 'cone', range: Math.round((SKILL_CONFIG.barrageRange || 520) * scale), spread, color, directional: true, projSpeed: SKILL_CONFIG.barrageSpeed || 740, blastRadius: 0, teamRadius: 0, wallPierce: false, id };
    }
    if (id === 'decoy') {
      return { shape: 'cone', range: 520, spread: SKILL_CONFIG.decoySpread * (tier.decoyCount === 4 ? 2.7 : 2), color, directional: true, projSpeed: 0, blastRadius: tier.evoStage >= 2 ? 125 : 115, teamRadius: 0, wallPierce: true, id };
    }
    // The arc and the claw require actual contact within a fixed radius.
    // A larger blessing is never a promise of a hit in that outer ring.
    const blastRadius = {
      frost: Math.round(SKILL_CONFIG.frostRadius * scale),
      pulse: Math.round(SKILL_CONFIG.pulseRadius * scale),
      blaze: Math.round(180 * scale),
      shield: Math.round(SKILL_CONFIG.shieldKnockRadius * scale),
      ghost: SKILL_CONFIG.ghostContactRadius,
      frenzy: SKILL_CONFIG.frenzyZapRadius,
      greed: tier.evoStage >= 3 ? SKILL_CONFIG.greedBlastRadius : 0,
    }[id] || 0;
    const teamRadius = {
      pulse: Math.max(260, blastRadius),
      shield: Math.round(280 * scale),
      frenzy: Math.round(270 * scale),
      greed: tier.greedAuraRadius || Math.round(SKILL_CONFIG.greedAuraRadius * scale),
    }[id] || 0;
    return { shape: 'aura', range: Math.max(blastRadius, teamRadius), spread: 0, color, directional: id === 'shield',
      projSpeed: 0, blastRadius, teamRadius, wallPierce: false, id };
  }

  const blastRadius = Math.round((sk.pulseRadius || sk.radius || sk.slashRadius || 0) * scale);
  const teamRadius = Math.round((sk.teamRadius || 0) * scale);
  if (sk.kind === 'current' || sk.kind === 'hunting_cry' || sk.kind === 'mine_cluster') {
    const range = sk.range ? Math.round(sk.range * scale) : sk.stride;
    return { shape: sk.kind === 'current' ? 'line' : 'aura', range, spread: 0, color, directional: true,
      projSpeed: sk.speed || 0, blastRadius: sk.kind === 'hunting_cry' ? sk.radius : blastRadius,
      teamRadius: 0, wallPierce: sk.kind === 'hunting_cry', id: sk.id };
  }
  if (sk.kind === 'volley') {
    const count = sk.id === 'barrage_q' ? (tier.barrageCount || sk.count || 3) : (sk.count || 1);
    const range = Math.round((sk.range || 540) * scale);
    const projSpeed = sk.speed || SKILL_CONFIG.barrageSpeed || 740;
    const wallPierce = canFlyOverWall(world, mech, sk);
    if (count > 1) {
      const spread = (sk.spread || 0.24) * (count - 1) + 0.14;
      return { shape: 'cone', range, spread, color, directional: true, projSpeed, blastRadius, teamRadius, wallPierce, kind: sk.kind, id: sk.id };
    }
    return { shape: 'line', range, spread: 0, color, directional: true, projSpeed, blastRadius, teamRadius, wallPierce, kind: sk.kind, id: sk.id };
  }
  if ((sk.dashDist || 0) > 0) {
    return { shape: 'dash', range: dashRange(world, mech, sk), spread: 0, color, directional: true, projSpeed: 0, blastRadius, teamRadius, kind: sk.kind, id: sk.id, wallPass: Boolean(sk.wallPass) };
  }
  const auraR = Math.round((sk.pulseRadius || sk.radius || sk.teamRadius || 240) * scale);
  return { shape: 'aura', range: auraR, spread: 0, color, directional: sk.kind === 'chorus', projSpeed: 0, blastRadius, teamRadius, wallPierce: false, kind: sk.kind, id: sk.id };
}

// The countdown and footprint are shared by both the screen and observers.
export function blastWarning(unit) {
  if (unit.ownSkill !== 'pulse' && unit.ownSkill !== 'blaze' && unit.ownSkill !== 'frost') return;
  const time = unit.abilityWindup > 0 ? unit.abilityWindup
    : unit.pulseCd > 0 && unit.pulseTimer >= unit.pulseCd ? unit.pulseCd : 0;
  if (!(time > 0 && time <= ENEMY_ABILITY_TIMING.windup)) return;
  const rain = unit.ownSkill === 'frost';
  return { x: unit.x, y: unit.y, radius: getSkillAimSpec(unit, 2).blastRadius, time,
    rain, stuns: rain && getMechTier(unit).evoStage >= 3 };
}

// Both the preview and the cast use this bearing. Targeted skills
// face the selected footprint, not the uncorrected stick angle.
export function planCast(world, caster, skill, input = null, aimDistance = null) {
  const manual = Number.isFinite(input) ? normalizeAngle(input) : null;
  const bearing = p => p ? Math.atan2(p.y - caster.y, p.x - caster.x) : manual;
  if (skill.id === 'shield') {
    const { teamRadius } = getSkillAimSpec(caster, 2, world);
    let guard = null, best = Infinity;
    for (const ally of world.mechs) {
      if (ally === caster || ally.dead || !isSameTeam(ally, caster)) continue;
      const gap = Math.hypot(ally.x - caster.x, ally.y - caster.y);
      if (gap > teamRadius + 1e-8) continue;
      const cost = gap + teamRadius * directionPenalty(caster, ally, manual);
      // Side-by-side allies can both be exactly one body width away.
      if (cost < best - 1e-8 ||
          (Math.abs(cost - best) <= 1e-8 && guard.shieldTimer > 0 && !(ally.shieldTimer > 0))) {
        guard = ally;
        best = cost;
      }
    }
    return { angle: bearing(guard), guard };
  }
  if (skill.kind === 'hunting_cry') {
    const range = Math.round(skill.range * getMechTier(caster).scale);
    const prey = huntingPoint(world, caster, range, skill, manual);
    return { angle: bearing(prey), prey };
  }
  if (skill.kind === 'chorus') {
    const radius = Math.round(skill.teamRadius * getMechTier(caster).scale);
    const relay = songRelay(world, caster, radius, manual);
    return { angle: bearing(relay?.ally), relay };
  }
  if (skill.id === 'barrage' || skill.id === 'sniper') {
    const { range } = getSkillAimSpec(caster, 2, world);
    return planSalvo(world, caster, range, skill.id === 'sniper', manual);
  }
  if (skill.id === 'decoy') return { angle: manual ?? findAutoAimAngle(world, caster, 520) };
  const angle = tacticalDirection(world, caster, skill, manual);
  if (skill.dashDist) {
    const range = dashRange(world, caster, skill);
    return { angle, reach: chosenReach(range, manual == null ? null : aimDistance) };
  }
  return { angle };
}

function tacticalDirection(world, caster, skill, aimAngle) {
  const volley = skill.kind === 'volley' || skill.kind === 'current';
  if (!(volley || skill.dashDist || skill.kind === 'mine_cluster')) return aimAngle;
  const speed = volley ? (skill.speed || SKILL_CONFIG.barrageSpeed || 740) : 0;
  const range = skill.dashDist ? dashRange(world, caster, skill)
    : Math.round((skill.range || skill.stride || 540) * getMechTier(caster).scale);
  if (!Number.isFinite(aimAngle)) return findAutoAimAngle(world, caster, range, speed);
  return volley && caster.kind !== 'bot' ? applyMagneticAimAssist(world, caster, aimAngle, range, speed) : aimAngle;
}

// Finish crossing the current footprint before turning for another
// pass. Only automatic movement uses this. Manual direction stays free.
export function phaseThroughAngle(mech, target) {
  // Continue through the whole footprint, including during the
  // siphon cooldown or a non-damaging phase granted by a companion.
  const dx = target.x - mech.x, dy = target.y - mech.y;
  const crossed = dx * mech.dirX + dy * mech.dirY <= 0;
  if ((mech.ghostContactId != null && target.id === mech.ghostContactId) ||
      (crossed && dx * dx + dy * dy < BEAST_SPACING ** 2)) {
    return Math.atan2(mech.dirY, mech.dirX);
  }
  return Math.atan2(target.y - mech.y, target.x - mech.x);
}

// The first round and its preview use the skill stick. Subsequent
// rounds may be steered with the attack stick, independently of gait.
export function planSalvo(world, caster, range, sniper, manual, previousAngle) {
  if (Number.isFinite(manual)) return { angle: manual, targetId: null };
  const target = salvoTarget(world, caster, range, sniper);
  if (!target) return { angle: previousAngle ?? caster.angle ?? 0, targetId: null };
  return { angle: Math.atan2(target.y - caster.y, target.x - caster.x), targetId: target.id };
}

export function salvoTarget(world, caster, range, sniper) {
  let best = null;
  let gap = range + (sniper ? HEAD_R * 2 : 80);
  const team = caster.team ?? 1;
  for (const unit of world.mechs) {
    if (!unit || unit === caster || (unit.team ?? 1) === team || isMechIntangible(unit) ||
        hiddenFrom(world, unit, team)) continue;
    const dx = unit.x - caster.x, dy = unit.y - caster.y;
    const d = Math.hypot(dx, dy);
    if (d <= 10 || d >= gap) continue;
    if (!sniper) {
      // The centre feather must have a clear path to the near edge
      // of the target. An enemy behind a ridge cannot steal the volley.
      const angle = Math.atan2(dy, dx);
      const start = shotOrigin(caster, angle);
      const radius = SKILL_CONFIG.barrageRadius;
      const reach = windReach(world.weather, caster, angle, range);
      const end = shotEnd(world, start, angle, reach, radius, false, 12, team);
      if (end.dist + HEAD_R + radius < Math.hypot(unit.x - start.x, unit.y - start.y)) continue;
    }
    best = unit;
    gap = d;
  }
  return best;
}

const ECHO_FANS = [[0], [-1, 1], [-1, 0, 1], [-1.35, -.45, .45, 1.35]];
const RIM = HEAD_R + 12;

export function launchEchoes(x, y, aim, count, speedMult, owner, team) {
  const offsets = ECHO_FANS[clamp((count || 2) - 1, 0, 3)];
  return offsets.map(offset => {
    const angle = normalizeAngle(aim + offset * SKILL_CONFIG.decoySpread);
    return {
      x: clamp(x + Math.cos(angle) * 30, RIM, WORLD_W - RIM),
      y: clamp(y + Math.sin(angle) * 30, RIM, WORLD_H - RIM),
      angle, turnRate: Math.sign(offset) * SKILL_CONFIG.decoyTurnRate,
      speedMult, owner, team,
    };
  });
}

// Advances only the supplied echo. A guide can steer a scratch copy
// through the same arc without detonating mines or changing the world.
export function steerEcho(world, echo, dt, team = echo.team) {
  let chase = null;
  let best = 420 * 420;
  for (const unit of world.mechs) {
    if (!unit || unit.id === echo.owner || (unit.team ?? 1) === team || isMechIntangible(unit)) continue;
    const dx = unit.x - echo.x, dy = unit.y - echo.y;
    const d = dx * dx + dy * dy;
    if (d < best && !hiddenFrom(world, unit, team)) {
      best = d;
      chase = unit;
    }
  }
  if (chase) {
    const target = Math.atan2(chase.y - echo.y, chase.x - echo.x);
    const diff = normalizeAngle(target - echo.angle);
    const turn = 2.4 * dt;
    echo.angle = Math.abs(diff) <= turn ? target : normalizeAngle(echo.angle + Math.sign(diff) * turn);
  } else if (echo.turnRate) {
    echo.angle = normalizeAngle(echo.angle + echo.turnRate * dt);
  }
  const speed = SKILL_CONFIG.decoySpeed * (echo.speedMult || 1);
  const x = echo.x + Math.cos(echo.angle) * speed * dt;
  const y = echo.y + Math.sin(echo.angle) * speed * dt;
  if (x < RIM || x > WORLD_W - RIM) echo.angle = Math.PI - echo.angle;
  if (y < RIM || y > WORLD_H - RIM) echo.angle = -echo.angle;
  echo.x = clamp(x, RIM, WORLD_W - RIM);
  echo.y = clamp(y, RIM, WORLD_H - RIM);
  return chase;
}
