import { ARENA_MARGIN, BASE_DASH_RANGE, MIN_DASH_RANGE, SLASH_HIT_HALF_WIDTH } from './constants.js';
import { disturbPetalsAlongSlash, whipScarfAlongSlash } from './ambient.js';
import { angleDiff, clamp, segmentCircleHit } from './math.js';

const WARDEN_CORRIDOR_FACTOR = 0.52;

export function getIaiStats(world) {
  const lvl = world.getBlessing('iaijutsu');
  if (lvl <= 0) {
    return { lvl: 0, ready: false, widthMult: 1, dmgMult: 1, chargeSec: 0.3 };
  }
  const chargeSec = lvl >= 2 ? 0.22 : 0.3;
  return {
    lvl,
    ready: world.aim.holdTime >= chargeSec,
    widthMult: lvl >= 2 ? 1.58 : 1.38,
    dmgMult: lvl >= 2 ? 2.6 : 2.0,
    chargeSec,
  };
}

export function getMaxRange(world) {
  return BASE_DASH_RANGE * (1 + 0.25 * world.getBlessing('longblade'));
}

export function getSlashHalfWidth(world) {
  const iaiStats = getIaiStats(world);
  const iai = (world.aim.iaiReady || iaiStats.ready) && iaiStats.lvl > 0 ? iaiStats.widthMult : 1;
  const perfect = world.aim.perfectIai ? 1.25 : 1;
  return SLASH_HIT_HALF_WIDTH * (1 + 0.32 * world.getBlessing('longblade')) * iai * perfect;
}

function targetAtPointer(world) {
  const aim = world.aim;
  if (!(aim.snapRadius > 0)) return null;
  let bestDist = aim.snapRadius;
  let target = null;
  for (const group of [world.enemies, world.projectiles]) {
    for (const e of group) {
      if (e.dead) continue;
      const dist = Math.hypot(e.x - aim.curX, e.y - aim.curY);
      if (dist < bestDist) {
        bestDist = dist;
        target = e;
      }
    }
  }
  return target;
}

export function recomputeAimVector(world) {
  const dx = world.aim.curX - world.aim.startX;
  const dy = world.aim.curY - world.aim.startY;
  const dragDist = Math.hypot(dx, dy);
  const maxRange = getMaxRange(world);

  let angle = world.player.facingAngle;
  let range = Math.min(maxRange, 220);

  // Landing on a visible target takes precedence over a short, shaky drag.
  const lock = targetAtPointer(world);
  if (!lock && dragDist >= 16) {
    angle = Math.atan2(dy, dx);
    range = clamp(dragDist * (world.aim.isTouch ? 1.45 : 1.15), MIN_DASH_RANGE, maxRange);
  } else {
    const pdx = (lock?.x ?? world.aim.curX) - world.player.x;
    const pdy = (lock?.y ?? world.aim.curY) - world.player.y;
    const pDist = Math.hypot(pdx, pdy);
    if (pDist >= 8) {
      angle = Math.atan2(pdy, pdx);
      range = clamp(pDist, MIN_DASH_RANGE, maxRange);
    }
  }

  const margin = ARENA_MARGIN;
  const rawX = world.player.x + Math.cos(angle) * range;
  const rawY = world.player.y + Math.sin(angle) * range;
  const endX = clamp(rawX, -world.halfW + margin, world.halfW - margin);
  const endY = clamp(rawY, -world.halfH + margin, world.halfH - margin);

  world.aim.endX = endX;
  world.aim.endY = endY;
  world.aim.angle = Math.atan2(endY - world.player.y, endX - world.player.x);
  world.aim.range = Math.hypot(endX - world.player.x, endY - world.player.y);
  world.player.facingAngle = world.aim.angle;
}

// Preview and release must agree on the first shield and the resulting landing point.
function traceSlash(world) {
  const { x: ax, y: ay } = world.player;
  const { endX, endY, angle } = world.aim;
  const halfW = getSlashHalfWidth(world);
  const iaiStats = getIaiStats(world);
  const path = { x: endX, y: endY, halfW, iai: iaiStats.ready, damage: iaiStats.ready ? iaiStats.dmgMult : 1, blocker: null };
  if (path.iai) return path;

  let earliest = Infinity;
  for (const e of world.enemies) {
    if (e.dead || e.kind !== 'warden' || e.openTimer > 0) continue;
    const hit = segmentCircleHit(ax, ay, endX, endY, e.x, e.y, e.radius + halfW * WARDEN_CORRIDOR_FACTOR);
    if (!hit || hit.t >= earliest) continue;
    const approach = Math.atan2(ay - e.y, ax - e.x);
    if (Math.abs(angleDiff(approach, e.shieldAngle)) > e.shieldHalfArc) continue;
    earliest = hit.t;
    path.blocker = e;
  }
  if (path.blocker) {
    const distance = Math.max(0, world.aim.range * earliest - 28);
    path.x = ax + Math.cos(angle) * distance;
    path.y = ay + Math.sin(angle) * distance;
  }
  return path;
}

export function computeAimPreview(world, out = null) {
  const preview = out || {
    enemyIds: new Set(),
    orbIds: new Set(),
    blockedIds: new Set(),
    expectedCount: 0,
    endX: world.aim.endX,
    endY: world.aim.endY,
  };
  preview.enemyIds.clear();
  preview.orbIds.clear();
  preview.blockedIds.clear();
  preview.expectedCount = 0;

  if (!world.aim.active || world.state !== 'playing') {
    preview.endX = world.player.x;
    preview.endY = world.player.y;
    return preview;
  }

  const ax = world.player.x;
  const ay = world.player.y;
  const { x: bx, y: by, blocker, halfW, iai } = traceSlash(world);
  if (blocker) preview.blockedIds.add(blocker.id);
  preview.endX = bx;
  preview.endY = by;

  for (const e of world.enemies) {
    if (e.dead || preview.blockedIds.has(e.id)) continue;
    const width = halfW * (e.kind === 'oni' ? .48 : WARDEN_CORRIDOR_FACTOR);
    const hit = segmentCircleHit(ax, ay, bx, by, e.x, e.y, e.radius + width);
    if (!hit) continue;
    if (e.kind === 'warden' && !iai && !(e.openTimer > 0)) {
      const approach = Math.atan2(ay - e.y, ax - e.x);
      if (Math.abs(angleDiff(approach, e.shieldAngle)) <= e.shieldHalfArc) {
        preview.blockedIds.add(e.id);
        continue;
      }
    }
    preview.enemyIds.add(e.id);
  }

  for (const p of world.projectiles) {
    if (segmentCircleHit(ax, ay, bx, by, p.x, p.y, p.radius + halfW * 0.65)) {
      preview.orbIds.add(p.id);
    }
  }

  preview.expectedCount = preview.enemyIds.size + preview.orbIds.size;
  return preview;
}

export function spawnCounterShard(world, x, y, fallbackAngle, oldVx = 0, oldVy = 0) {
  let target = null;
  let bestD = Infinity;
  for (const e of world.enemies) {
    if (e.dead) continue;
    const d = Math.hypot(e.x - x, e.y - y);
    if (d < bestD) {
      bestD = d;
      target = e;
    }
  }
  const hasVel = Math.hypot(oldVx || 0, oldVy || 0) > 1e-4;
  const ang = target
    ? Math.atan2(target.y - y, target.x - x)
    : hasVel
    ? Math.atan2(-oldVy, -oldVx)
    : fallbackAngle;
  const speed = 780;
  world.counterShards.push({
    x,
    y,
    vx: Math.cos(ang) * speed,
    vy: Math.sin(ang) * speed,
    targetId: target ? target.id : null,
    radius: 9,
    life: 1.5,
  });
}

export function damageEnemy(world, e, dmg, slashAngle, source = 'blade') {
  if (e.dead) return false;
  // Passive damage cannot clear a gold guard offscreen. A sword strike
  // breaks its plate in applySlashCorridor. Reflections pierce it directly.
  if ((e.plated || e.cracked) && source !== 'parry') return false;
  if (e.guarded && e.petals.length && !(e.stunTimer > 0) && source !== 'parry') dmg *= .35;
  e.hp -= dmg;
  e.flashTimer = 0.12;
  world._spawnParticles(e.x, e.y, e.kind === 'oni' ? 14 : 9, 'blood', slashAngle);

  if (e.hp > 0) {
    if (e.kind === 'oni') {
      world._spawnPopup(e.x, e.y - 38, `-${Math.round(dmg * 10) / 10}`, 'gold');
    }
    return false;
  }

  e.dead = true;
  world.kills++;
  world.combo++;
  world.comboTimer = 2.6;
  if (world.combo > world.maxCombo) world.maxCombo = world.combo;

  const basePts = e.kind === 'oni' ? 2000 : e.kind === 'warden' ? 220 : e.kind === 'twins' ? 180 : 120;
  const mult = Math.min(8, 1 + Math.floor(world.combo / 2));
  world.score += basePts * mult;

  if (world.combo >= 3) {
    world._spawnPopup(e.x, e.y - 24, `×${world.combo}`, source === 'parry' ? 'parry' : 'gold');
  }

  // Physical bisection polygon halves flying perpendicular to cut angle (with preserved facing!)
  const perp = slashAngle + Math.PI * 0.5;
  const sepSpeed = 115 + world._rand() * 55;
  const fwdSpeed = 65 + world._rand() * 45;
  for (const side of [-1, 1]) {
    world.corpses.push({
      x: e.x + Math.cos(perp) * side * 3,
      y: e.y + Math.sin(perp) * side * 3,
      vx: Math.cos(perp) * side * sepSpeed + Math.cos(slashAngle) * fwdSpeed,
      vy: Math.sin(perp) * side * sepSpeed + Math.sin(slashAngle) * fwdSpeed,
      angle: slashAngle,
      cutAngle: slashAngle,
      rotVel: side * (2.6 + world._rand() * 2.4),
      radius: e.radius,
      side,
      kind: e.kind,
      aimAngle: e.aimAngle || 0,
      shieldAngle: e.shieldAngle || 0,
      shieldHalfArc: e.shieldHalfArc || 1.18,
      life: 0.72,
      maxLife: 0.72,
    });
  }

  if (e.kind === 'ember') {
    const baseA = world._rand() * Math.PI * 2;
    for (let k = 0; k < 3; k++) {
      const ang = baseA + (k * Math.PI * 2) / 3;
      world.projectiles.push({
        id: world._nextEntityId++,
        x: e.x + Math.cos(ang) * 14,
        y: e.y + Math.sin(ang) * 14,
        vx: Math.cos(ang) * 210,
        vy: Math.sin(ang) * 210,
        angle: ang,
        radius: 8,
        life: 4.0,
      });
    }
  }

  if (e.kind === 'oni') {
    world.hitStopTimer = Math.max(world.hitStopTimer, 0.16);
    world.flashAlpha = 0.72;
    world.shakeTime = 0.38;
    world.shakeAmp = 15;
    world.finisher = {
      active: true,
      life: 0.45,
      maxLife: 0.45,
      x1: e.x - Math.cos(slashAngle) * 320,
      y1: e.y - Math.sin(slashAngle) * 320,
      x2: e.x + Math.cos(slashAngle) * 320,
      y2: e.y + Math.sin(slashAngle) * 320,
      kanji: '断',
    };
    world.events.push({ type: 'finisher', boss: true, kills: 1, kanji: '断' });
    world.rings.push({ x: e.x, y: e.y, r: 18, maxR: 320, life: 0.55, maxLife: 0.55, color: 'gold' });
    world.projectiles = [];
    world.beams = [];
    if (world.player.hp < world.player.maxHp) {
      world.player.hp++;
      world._spawnPopup(world.player.x, world.player.y - 36, '+1 朱印', 'gold');
    }
  }

  return true;
}

export function applySlashCorridor(
  world,
  p0x,
  p0y,
  p1x,
  p1y,
  slashAngle,
  halfW,
  baseDamage,
  {
    ignoreShields = false,
    perfectIai = false,
    canSpawnAfterimage = false,
    canSpawnCrescent = false,
    isAfterimage = false,
  } = {}
) {
  world.slashArcs.push({
    x1: p0x,
    y1: p0y,
    x2: p1x,
    y2: p1y,
    width: (isAfterimage ? 16 : 26) * (ignoreShields || perfectIai ? 1.35 : 1),
    life: 0.3,
    maxLife: 0.3,
    iai: ignoreShields || perfectIai,
  });
  world.scars.push({
    x1: p0x,
    y1: p0y,
    x2: p1x,
    y2: p1y,
    life: 6.5,
    maxLife: 6.5,
  });
  if (world.scars.length > 26) world.scars.shift();

  let kills = 0;
  let parries = 0;
  let bossHits = 0;
  let platesBroken = 0;
  let bossKilled = false;
  const killedTwinPairs = new Map();
  const deadPositions = [];

  // 1. Cut & parry enemy projectiles
  for (let i = world.projectiles.length - 1; i >= 0; i--) {
    const p = world.projectiles[i];
    if (!segmentCircleHit(p0x, p0y, p1x, p1y, p.x, p.y, p.radius + halfW * 0.65)) continue;
    world.projectiles.splice(i, 1);
    parries++;
    world.parries++;
    world.combo++;
    world.comboTimer = 2.6;
    if (world.combo > world.maxCombo) world.maxCombo = world.combo;
    world.score += 180 * Math.max(1, Math.min(6, world.combo));

    spawnCounterShard(world, p.x, p.y, slashAngle, p.vx, p.vy);
    const novaLvl = world.getBlessing('parry_nova');
    if (novaLvl > 0) {
      const extra = 1 + novaLvl;
      for (let k = 0; k < extra; k++) {
        spawnCounterShard(world, p.x, p.y, slashAngle + (k - 0.5) * 0.75, 0, 0);
      }
    }
    world._spawnParticles(p.x, p.y, 10, 'parry', slashAngle);
    world._spawnPopup(p.x, p.y - 20, '弹反一闪!', 'parry');
    world.rings.push({ x: p.x, y: p.y, r: 6, maxR: 48, life: 0.25, maxLife: 0.25, color: 'parry' });
  }

  // 2. Intersect enemies & boss petals/core
  for (const e of world.enemies) {
    if (e.dead) continue;

    if (e.kind === 'oni') {
      const wasArmored = e.petals.length > 0;
      for (let pi = e.petals.length - 1; pi >= 0; pi--) {
        const pet = e.petals[pi];
        const px = e.x + Math.cos(pet.angle) * e.petalDist;
        const py = e.y + Math.sin(pet.angle) * e.petalDist;
        if (segmentCircleHit(p0x, p0y, p1x, p1y, px, py, pet.radius + halfW * 0.45)) {
          e.petals.splice(pi, 1);
          bossHits++;
          world._spawnParticles(px, py, 14, 'spark', slashAngle);
          world._spawnPopup(px, py - 18, '破甲!', 'gold');
        }
      }
      const coreHit = segmentCircleHit(p0x, p0y, p1x, p1y, e.x, e.y, e.radius + halfW * 0.48);
      if (coreHit && e.guarded && !isAfterimage && (perfectIai || ignoreShields) && e.petals.length) {
        e.petals.pop();
        world._spawnPopup(e.x, e.y - 52, '破甲!', 'gold');
      }
      if (wasArmored && !e.petals.length && world.mode === 'endless') {
        e.stunTimer = Math.max(e.stunTimer, 1.65);
        world.beams.length = 0;
        world.showHint('破甲成功！现在击中鬼面，伤害翻倍。');
      }
      if (coreHit) {
        bossHits++;
        const dmg = e.stunTimer > 0 || ignoreShields ? baseDamage * 2 : baseDamage;
        const killedBoss = damageEnemy(world, e, dmg, slashAngle, 'blade');
        if (killedBoss) {
          kills++;
          bossKilled = true;
          deadPositions.push({ x: e.x, y: e.y });
        }
      }
      continue;
    }

    const hit = segmentCircleHit(p0x, p0y, p1x, p1y, e.x, e.y, e.radius + halfW * WARDEN_CORRIDOR_FACTOR);
    if (!hit) continue;
    if (isAfterimage && (e.plated || e.cracked)) continue;
    if (e.cracked) e.cracked = false;
    if (e.plated) {
      e.plated = false;
      platesBroken++;
      world._spawnParticles(e.x, e.y, 12, 'spark', slashAngle);
      if (!perfectIai && !ignoreShields) {
        e.cracked = true;
        e.stunTimer = .7;
        world._spawnPopup(e.x, e.y - 35, '破甲!', 'gold');
        continue;
      }
      world.score += 300;
      world._spawnPopup(e.x, e.y - 45, '一刀破甲', 'gold');
    }

    if (e.kind === 'warden' && !ignoreShields && !isAfterimage && !(e.openTimer > 0)) {
      const approach = Math.atan2(p0y - e.y, p0x - e.x);
      if (Math.abs(angleDiff(approach, e.shieldAngle)) <= e.shieldHalfArc) {
        continue;
      }
    }

    const killed = damageEnemy(world, e, baseDamage, slashAngle, 'blade');
    if (killed) {
      kills++;
      deadPositions.push({ x: e.x, y: e.y });
      if (e.kind === 'twins' && e.pairId) {
        const pair = killedTwinPairs.get(e.pairId) || [];
        pair.push({ x: e.x, y: e.y, t: hit.t });
        killedTwinPairs.set(e.pairId, pair);
      }
    }
  }

  // 3. Twins Resonance Detonation
  for (const [pairId, pair] of killedTwinPairs) {
    if (pair.length >= 2) {
      const blastPoint = pair[0].t > pair[1].t ? pair[0] : pair[1];
      world.rings.push({ x: blastPoint.x, y: blastPoint.y, r: 12, maxR: 185, life: 0.36, maxLife: 0.36, color: 'threat' });
      world._spawnPopup(blastPoint.x, blastPoint.y - 34, '双生共鸣爆裂!', 'gold');
      world.score += 450;
      for (const other of world.enemies) {
        if (other.dead || other.pairId === pairId) continue;
        if (Math.hypot(other.x - blastPoint.x, other.y - blastPoint.y) <= 185 + other.radius) {
          if (damageEnemy(world, other, 2, slashAngle, 'resonance')) {
            kills++;
            deadPositions.push({ x: other.x, y: other.y });
          }
        }
      }
    }
  }

  // 4. Chain Arc lightning blessing
  const arcLvl = world.getBlessing('arc');
  if (arcLvl > 0 && kills > 0) {
    const origin = deadPositions[0];
    let hops = 0;
    const maxHops = arcLvl === 1 ? 2 : 3;
    const rad = arcLvl === 1 ? 170 : 215;
    for (const e of world.enemies) {
      if (e.dead || hops >= maxHops) continue;
      if (Math.hypot(e.x - origin.x, e.y - origin.y) <= rad) {
        hops++;
        world.slashArcs.push({
          x1: origin.x,
          y1: origin.y,
          x2: e.x,
          y2: e.y,
          width: 8,
          life: 0.22,
          maxLife: 0.22,
          iai: true,
        });
        if (damageEnemy(world, e, 1, Math.atan2(e.y - origin.y, e.x - origin.x), 'arc')) {
          kills++;
          deadPositions.push({ x: e.x, y: e.y });
        }
      }
    }
  }

  // 5. Chain Burst blessing every 3 kills (while-loop handles >=6 kills cleanly)
  const burstLvl = world.getBlessing('chain_burst');
  if (burstLvl > 0 && kills > 0) {
    world.chainBurstCounter += kills;
    while (world.chainBurstCounter >= 3) {
      world.chainBurstCounter -= 3;
      const p = deadPositions[deadPositions.length - 1] || { x: p1x, y: p1y };
      const bRad = 150 + (burstLvl - 1) * 35;
      world.rings.push({ x: p.x, y: p.y, r: 8, maxR: bRad, life: 0.32, maxLife: 0.32, color: 'gold' });
      for (const e of world.enemies) {
        if (!e.dead && Math.hypot(e.x - p.x, e.y - p.y) <= bRad) {
          if (damageEnemy(world, e, 2, slashAngle, 'burst')) {
            kills++;
            deadPositions.push({ x: e.x, y: e.y });
          }
        }
      }
    }
  }

  // 6. Afterimage & Crescent blessings
  if (canSpawnAfterimage) {
    const aiLvl = world.getBlessing('afterimage');
    if (aiLvl > 0) {
      world.afterimages.push({
        x1: p0x,
        y1: p0y,
        x2: p1x,
        y2: p1y,
        angle: slashAngle,
        halfW: halfW * 0.9,
        damage: aiLvl,
        timer: 0.36,
        maxTimer: 0.36,
      });
    }
  }

  if (canSpawnCrescent) {
    const cLvl = world.getBlessing('crescent');
    if (cLvl > 0) {
      world.crescents.push({
        x: p1x,
        y: p1y,
        vx: Math.cos(slashAngle) * 760,
        vy: Math.sin(slashAngle) * 760,
        angle: slashAngle,
        radius: 36 + (cLvl - 1) * 14,
        damage: cLvl,
        life: 0.52,
        hitIds: new Set(),
      });
    }
  }

  if (kills >= 2 || parries >= 1 || bossHits >= 1) {
    world.hitStopTimer = Math.max(world.hitStopTimer, kills >= 3 ? 0.068 : 0.044);
    world.shakeTime = Math.max(world.shakeTime, 0.16);
    world.shakeAmp = Math.max(world.shakeAmp, Math.min(12, 3.5 + kills * 1.8 + parries * 2));
    world.flashAlpha = Math.max(world.flashAlpha, kills >= 3 ? 0.24 : 0.1);
  } else if (kills === 1) {
    world.shakeTime = Math.max(world.shakeTime, 0.09);
    world.shakeAmp = Math.max(world.shakeAmp, 3.2);
  }

  return { kills, parries, bossHits, bossKilled, platesBroken };
}

export function releaseSlash(world) {
  if (world.state !== 'playing' || !world.aim.active) return null;

  recomputeAimVector(world);
  const { x: p0x, y: p0y } = world.player;
  const { perfectIai, angle: slashAngle, range } = world.aim;
  const { x: p1x, y: p1y, halfW, iai, damage: baseDamage, blocker } = traceSlash(world);
  const clangTriggered = Boolean(blocker);
  world.cancelAim();

  if (world.player.charges <= 0 || range < 12) {
    world._spawnPopup(p0x, p0y - 28, range < 12 ? '已到边界' : '回气中', 'muted');
    return { executed: false, kills: 0, parries: 0, clang: false, perfectIai: false };
  }
  world.player.charges--;

  for (let i = 0; i < 5; i++) {
    const t = i / 5;
    const life = 0.24 - i * 0.024;
    world.dashGhosts.push({
      x: p0x + (p1x - p0x) * t,
      y: p0y + (p1y - p0y) * t,
      angle: slashAngle,
      life,
      maxLife: life,
    });
  }

  const scoreBefore = world.score;
  const res = applySlashCorridor(world, p0x, p0y, p1x, p1y, slashAngle, halfW, baseDamage, {
    ignoreShields: iai,
    perfectIai,
    canSpawnAfterimage: true,
    canSpawnCrescent: true,
  });

  world.player.x = p1x;
  world.player.y = p1y;
  world.player.facingAngle = slashAngle;
  whipScarfAlongSlash(world.scarf, p0x, p0y, p1x, p1y, slashAngle);

  disturbPetalsAlongSlash(world.petals, p0x, p0y, p1x, p1y, slashAngle, { rng: world.rng });

  if (perfectIai) {
    const gained = world.score - scoreBefore;
    if (gained > 0) {
      world.score += Math.round(gained * 0.5);
    }
    world._spawnPopup(p1x, p1y - 34, '完美居合!', 'gold');
    world.rings.push({ x: p1x, y: p1y, r: 10, maxR: 92, life: 0.28, maxLife: 0.28, color: 'gold' });
  }

  if (clangTriggered) {
    if (world.mode === 'endless') {
      blocker.openTimer = blocker.stunTimer = 1.8;
      world.showHint('盾牌已裂，再点它一次！');
    } else {
      world.showHint('点盾牌旁的空地，从背后出击。');
    }
    world._spawnParticles(p1x, p1y, 14, 'spark', slashAngle + Math.PI);
    world._spawnPopup(p1x, p1y - 26, '铁壁格挡!', 'clang');
    world.shakeTime = Math.max(world.shakeTime, 0.14);
    world.shakeAmp = Math.max(world.shakeAmp, 5.5);
    world.events.push({ type: 'clang' });
  }

  const success = res.kills > 0 || res.parries > 0 || res.bossHits > 0 || res.platesBroken > 0;
  if (world.mode === 'endless' && world.wave === 1) {
    world.showHint(success ? '命中！继续点剩下的红圈。' : '点红圈就能出击，慢慢来。', 12);
  } else if (res.platesBroken && !perfectIai && !iai) {
    world.showHint('金甲已破！再点一次。', 1.6);
  } else if (!success && !clangTriggered && range >= world.getMaxRange() - 1) {
    world.showHint('靠近了，再点一次。', 1.5);
  } else if (success && world.hintTime > 0 && !clangTriggered && !res.bossHits) {
    world.hintTime = 0;
  }
  if (success) {
    world.player.charges = Math.min(world.player.maxCharges, world.player.charges + 1);
    const focusBonus = 0.45 * (1 + 0.4 * world.getBlessing('deep_focus'));
    world.player.focus = Math.min(world.player.maxFocus, world.player.focus + focusBonus);
    world.player.invulnTimer = Math.max(world.player.invulnTimer, 0.24);
    const tempoLvl = world.getBlessing('bloodtempo');
    if (tempoLvl > 0 && world.combo >= 3) {
      world.slowEnemiesTimer = Math.max(world.slowEnemiesTimer, tempoLvl >= 2 ? 2.2 : 1.5);
    }
  }

  if (res.kills >= 3 && !res.bossKilled) {
    world.hitStopTimer = Math.max(world.hitStopTimer, 0.135);
    world.flashAlpha = Math.max(world.flashAlpha, 0.68);
    world.shakeTime = Math.max(world.shakeTime, 0.28);
    world.shakeAmp = Math.max(world.shakeAmp, 12);
    world.finisher = {
      active: true,
      life: 0.36,
      maxLife: 0.36,
      x1: p0x,
      y1: p0y,
      x2: p1x,
      y2: p1y,
      kanji: '灭',
    };
    world.events.push({ type: 'finisher', boss: false, kills: res.kills, kanji: '灭' });
  }

  const shockLvl = world.getBlessing('shockwave');
  if (shockLvl > 0) {
    const sRad = 135 + (shockLvl - 1) * 35;
    world.rings.push({ x: p1x, y: p1y, r: 10, maxR: sRad, life: 0.28, maxLife: 0.28, color: 'blade' });
    for (const e of world.enemies) {
      if (e.dead || e.guarded || e.plated || e.cracked) continue;
      const d = Math.hypot(e.x - p1x, e.y - p1y);
      if (d <= sRad && d > 1) {
        const push = 46 + (shockLvl - 1) * 20;
        e.x = clamp(e.x + ((e.x - p1x) / d) * push, -world.halfW + ARENA_MARGIN, world.halfW - ARENA_MARGIN);
        e.y = clamp(e.y + ((e.y - p1y) / d) * push, -world.halfH + ARENA_MARGIN, world.halfH - ARENA_MARGIN);
        e.stunTimer = Math.max(e.stunTimer || 0, 0.65);
        if (e.kind === 'archer') e.aimTimer = 0;
      }
    }
  }

  world.events.push({
    type: 'slash',
    kills: res.kills,
    parries: res.parries,
    combo: world.combo,
    iai,
    perfectIai,
  });

  return {
    executed: true,
    kills: res.kills,
    parries: res.parries,
    bossHits: res.bossHits,
    clang: clangTriggered,
    perfectIai,
  };
}
