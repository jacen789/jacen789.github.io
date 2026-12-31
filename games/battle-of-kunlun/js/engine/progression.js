import { IMPACT, markImpact, witnessed } from '../core/pilot-impact.js';
import { watchingActor } from '../core/director.js';
import {
  DEFAULT_HERO_IDX,
  HERO_ROSTER,
  LENGTH_TIERS,
  MAX_MECH_LENGTH,
  RAINBOW,
  SKILL_CONFIG,
  WORLD_H,
  WORLD_W,
  getHeroMaxHp,
} from '../core/constants.js';
import { normalizeAngle } from '../core/math.js';
import { holdsGround, stopAtBody, traceDisplacement } from '../core/valley.js';
import { getMechLength, getMechTier, syncBodyToTrail } from './unit.js';

export function syncMechMaxHp(mech, resetFull = false) {
  if (!mech) return 100;
  const heroIdx = Number.isInteger(mech.heroIdx) ? mech.heroIdx : DEFAULT_HERO_IDX;
  const newMax = getHeroMaxHp(heroIdx, getMechLength(mech), mech.coreMod ?? 0);
  const oldMax = mech.maxHp || newMax;
  mech.maxHp = newMax;
  if (mech.dead) {
    mech.hp = 0;
  } else if (resetFull || !Number.isFinite(mech.hp)) {
    mech.hp = newMax;
    mech.combatDelay = 0;
    mech.hitFlashTimer = 0;
  } else if (newMax > oldMax) {
    mech.hp = Math.min(newMax, mech.hp + (newMax - oldMax));
  } else {
    mech.hp = Math.min(newMax, mech.hp);
  }
  return newMax;
}

function creditAid(world, healer, ally, gained) {
  healer.allyHealing = (healer.allyHealing || 0) + gained;
  if (healer.id == null || ally.id == null) return;
  const now = world.simTime || 0;
  (ally.recentHealers ??= new Map()).set(healer.id, now);
  // Catch-up credit needs real wounds in a fight, not a trip to camp.
  if (healer.dead || !(ally.lastAttackerHeroIdx >= 0) ||
      !(now - ally.lastAttackerTime <= SKILL_CONFIG.assistWindowSec) ||
      getMechTier(healer).level >= getMechTier(ally).level) return;
  const saved = (healer.aidCreditHp || 0) + gained;
  const cost = SKILL_CONFIG.aidHpPerPoint;
  healer.aidCreditHp = saved % cost;
  if (saved >= cost) growMech(world, healer, Math.floor(saved / cost), 3);
}

export function healMech(world, mech, amount = 0, popupColor = '#4ade80', caster = null, feedback = null) {
  // A hit can synchronously cause a lethal shield reflection. Ignore
  // lifesteal after death before it reaches health or the match ledger.
  if (!mech || mech.dead || !(amount > 0)) return 0;
  syncMechMaxHp(mech, false);
  const effMult = (mech.woundTimer || 0) > 0 ? (SKILL_CONFIG.woundHealMult || 0.55) : 1;
  const effAmount = amount * effMult;
  const before = mech.hp ?? mech.maxHp;
  mech.hp = Math.min(mech.maxHp, before + effAmount);
  const gained = Math.round(mech.hp - before);
  if (gained > 0 && world) {
    const healer = caster || mech;
    if (healer !== mech && healer.team === mech.team) {
      creditAid(world, healer, mech, gained);
      if (witnessed(world, healer, mech)) markImpact(world, healer, IMPACT.AID);
    }
    healer.healingDone = (healer.healingDone || 0) + gained;
    if (Number.isInteger(healer.heroIdx)) {
      const hst = world.getHeroStat?.(healer.team, healer.heroIdx) || world.heroStats?.[healer.heroIdx];
      if (hst) {
        hst.healingDone = (hst.healingDone || 0) + gained;
        if (healer !== mech && healer.team === mech.team) hst.allyHealing = (hst.allyHealing || 0) + gained;
      }
    }
    if (healer.playerId >= 0 && world.duelStats?.[healer.playerId]) {
      world.duelStats[healer.playerId].healingDone = (world.duelStats[healer.playerId].healingDone || 0) + gained;
    }
    if (watchingActor(world, mech) && !feedback?.hidden) {
      if (!feedback?.quiet) world.pushSound('heal');
      world.addPopup(mech.x, mech.y, (feedback?.label || '') + '+' + gained, popupColor, 1, .68,
        { channel: 'heal', targetId: mech.id, amount: gained });
    }
  }
  return gained;
}

export function refundCasterCd(mech, amount, excludeSlot = -1) {
  if (!mech || !(amount > 0) || !Array.isArray(mech.skillCooldowns)) return;
  for (let s = 0; s < 3; s++) {
    if (s !== excludeSlot) {
      mech.skillCooldowns[s] = Math.max(0, (mech.skillCooldowns[s] || 0) - amount);
    }
  }
  if (mech.kind === 'bot') {
    mech.abilityCooldown = mech.skillCooldowns[2];
  }
}

export function delayCasterCd(mech, amount) {
  if (!mech || !(amount > 0) || !Array.isArray(mech.skillCooldowns)) return;
  const kit = HERO_ROSTER[mech.heroIdx ?? DEFAULT_HERO_IDX]?.skills || [];
  for (let s = 0; s < 3; s++) {
    const cap = kit[s]?.cd || 24;
    mech.skillCooldowns[s] = Math.min(cap, (mech.skillCooldowns[s] || 0) + amount);
  }
  if (mech.kind === 'bot') {
    mech.abilityCooldown = mech.skillCooldowns[2];
  }
}

export function checkLocalTierPopup(world, mech) {
  const current = getMechTier(mech);
  const previous = LENGTH_TIERS[mech.growthTier || 0];
  mech.growthTier = current.tier;
  if (!world || mech.dead || current.tier <= previous.tier || !watchingActor(world, mech)) return;
  const maxed = current.level === LENGTH_TIERS.length;
  if (!maxed && current.evoStage === previous.evoStage) return;
  const caption = current.level + (maxed ? '级 · 满级' : '级 · 招式强化');
  world.addPopup(mech.x, mech.y, caption, '#ffe088', 1.15, .9);
  const color = current.evoStage >= 3 ? '#fde047' : '#38bdf8';
  world.addShockwave?.(mech.x, mech.y, 155, color, 'ring', { radius: 18, alpha: .95 });
  world.pushSound('streak', current.evoStage >= 4 ? 8 : current.evoStage >= 2 ? 5 : 3);
  if (current.evoStage >= 3) world.spawnBurst(mech.x, mech.y, RAINBOW, 22);
}

// One local pool, with a single 20% cooperation bonus. The last hitter
// gets two shares. All possible splits in 5v5 are exact in hundredths.
export function shareExperience(world, recipients, finisher, soloPoints) {
  if (!recipients.length) return;
  const pool = soloPoints * (recipients.length === 1 ? 100 : 120);
  const shares = recipients.length + Number(recipients.includes(finisher));
  const share = Math.round(pool / shares);
  for (const ally of recipients) {
    if (getMechLength(ally) >= MAX_MECH_LENGTH) continue;
    const earned = (ally.xpRemainder || 0) + share * (ally === finisher ? 2 : 1);
    ally.xpRemainder = earned % 100;
    if (earned >= 100) growMech(world, ally, Math.floor(earned / 100));
  }
}

export function growMech(world, mech, count = 1, color = 2) {
  if (!mech || !(count > 0)) return 0;
  const curLen = getMechLength(mech);
  const room = Math.max(0, MAX_MECH_LENGTH - curLen);
  const added = Math.min(Math.round(count), room);
  if (added <= 0) return 0;

  if (Number.isFinite(mech.powerLen)) {
    mech.powerLen = Math.min(MAX_MECH_LENGTH, mech.powerLen + added);
  } else {
    mech.powerLen = Math.min(MAX_MECH_LENGTH, curLen + added);
  }
  if (added === room) mech.xpRemainder = 0;
  if (mech.body && mech.body.length > 0) {
    const maxB = MAX_MECH_LENGTH - 1;
    for (let k = 0; k < added && mech.body.length < maxB; k++) {
      const tail = mech.body[mech.body.length - 1] || mech;
      mech.body.push({ color, x: tail.x, y: tail.y });
    }
    if (mech.trail) {
      syncBodyToTrail(mech.trail, mech.body);
    }
  }

  syncMechMaxHp(mech, false);
  if (world) {
    checkLocalTierPopup(world, mech);
    const len = getMechLength(mech);
    if (len > (mech.maxLen || 0)) mech.maxLen = len;
    if (mech.playerId >= 0 && world.duelStats?.[mech.playerId]) {
      if (len > world.duelStats[mech.playerId].maxLen) {
        world.duelStats[mech.playerId].maxLen = len;
      }
    }
  }
  return added;
}

export function bounceMechOnCrash(mech, hitWall = false, sourcePt = null, world = null) {
  if (!mech) return;
  const curAngle = mech.angle || 0;
  let nextAngle;
  if (hitWall) {
    nextAngle = Math.atan2(WORLD_H * 0.5 - mech.y, WORLD_W * 0.5 - mech.x);
  } else if (sourcePt && Number.isFinite(sourcePt.x) && Number.isFinite(sourcePt.y) && Math.hypot(mech.x - sourcePt.x, mech.y - sourcePt.y) > 1) {
    nextAngle = Math.atan2(mech.y - sourcePt.y, mech.x - sourcePt.x);
  } else {
    nextAngle = normalizeAngle(curAngle + Math.PI * 0.78);
  }
  // A struck echo can still recoil after the walk phase of this tick.
  // Spend that impulse against the same walls and bodies as a regular push.
  const end = traceDisplacement(world, mech, nextAngle, 20);
  if (holdsGround(mech)) stopAtBody(world, mech, mech.x, mech.y, end);
  const { x: nx, y: ny } = end;
  if (mech.landing) {
    mech.landing.x += nx - mech.x;
    mech.landing.y += ny - mech.y;
  }
  mech.spawnProtectTimer = Math.max(mech.spawnProtectTimer || 0, SKILL_CONFIG.crashProtect || 0.70);
  mech.x = nx;
  mech.y = ny;
  mech.angle = nextAngle;
  mech.targetAngle = nextAngle;
  if (mech.input) mech.input.angle = nextAngle;
  mech.dirX = Math.cos(nextAngle);
  mech.dirY = Math.sin(nextAngle);
  if (mech.trail) {
    if (typeof mech.trail.pushHead === 'function') mech.trail.pushHead(nx, ny);
    else mech.trail.unshift({ x: nx, y: ny });
    syncBodyToTrail(mech.trail, mech.body);
  }
}

export function stripTail(world, target, count, attackerId, ringColor = '#fb7185', popupPrefix = '') {
  if (!target || target.dead || !(count > 0)) return 0;
  const minKeepLen = getMechTier(target).minLen;
  const curLen = getMechLength(target);
  const maxDrain = Math.max(0, curLen - minKeepLen);
  const drained = Math.min(Math.round(count), maxDrain);
  if (drained <= 0) return 0;

  if (Number.isFinite(target.powerLen)) {
    target.powerLen = Math.max(minKeepLen, target.powerLen - drained);
  }
  if (target.body && target.body.length > 0) {
    const minKeep = target.kind === 'local' ? 4 : 3;
    for (let s = 0; s < drained && target.body.length > minKeep; s++) {
      target.body.pop();
    }
    if (target.trail) {
      syncBodyToTrail(target.trail, target.body);
    }
  }
  if (attackerId && world) {
    const attacker = world.getMechById(attackerId);
    if (attacker) {
      growMech(world, attacker, Math.min(drained, SKILL_CONFIG.stripGrowth || 1), 2);
    }
  }
  syncMechMaxHp(target, false);
  if (world && target.id === world.localMechId) {
    target.growthTier = getMechTier(target).tier;
  } else if (world && attackerId === world.localMechId && popupPrefix) {
    world.addPopup(target.x, target.y, `经验 −${drained}`, ringColor, 1.04, 0.85);
  }
  return drained;
}

export function getMineHit(mech, mine) {
  const r = mine.r || SKILL_CONFIG.blazeRadius;
  const hr = r + 4;
  const hdx = mech.x - mine.x;
  const hdy = mech.y - mine.y;
  const head = Math.abs(hdx) <= hr && Math.abs(hdy) <= hr && hdx * hdx + hdy * hdy <= hr * hr;
  let cutIdx = -1;
  const segs = mech.body || [];
  const r2 = r * r;
  for (let k = 0; k < segs.length; k++) {
    const s = segs[k];
    const sdx = s.x - mine.x;
    const sdy = s.y - mine.y;
    if (Math.abs(sdx) <= r && Math.abs(sdy) <= r && sdx * sdx + sdy * sdy <= r2) {
      cutIdx = k;
      break;
    }
  }
  return { head, cutIdx };
}
