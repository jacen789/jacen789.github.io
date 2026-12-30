import { windReach } from '../core/river-weather.js';
import { recordCast } from './cast-history.js';
import { nestKeeper } from '../core/wild-strike.js';
import { enterCombat, hiddenFrom } from '../core/team-sight.js';
import { canTargetStructure, clearStructureShot } from '../core/siege.js';
import {
  attackColor,
  ARENA_OBSTACLES,
  COMBAT_DEPTH_CONFIG,
  DEFAULT_HERO_IDX,
  HERO_ROSTER,
  currentBasicAttack,
  meleeReach,
  nextBasicRange,
  MECH_BASE_SPEED,
  TEAM_BLUE,
  TEAM_RED,
  WORLD_H,
  WORLD_W,
} from '../core/constants.js';
import { clamp, lineBlockedByWalls, normalizeAngle, solveBallisticIntercept } from '../core/math.js';
import { basicShotRadius, shotOrigin } from '../core/skill-targeting.js';
import { getMechTier, isMechIntangible } from './unit.js';
import { refundCasterCd } from './combat.js';
import { fieldTargets } from './objectives.js';
import { strikeInReach } from './melee.js';

export function getBasicAttackConfig(mech) {
  const hero = HERO_ROSTER[mech?.heroIdx ?? DEFAULT_HERO_IDX] || HERO_ROSTER[DEFAULT_HERO_IDX];
  const cfg = currentBasicAttack(mech);
  const wallPierce = hero?.basicWallPierce ?? Boolean(cfg.wallPierce);
  return { ...cfg, wallPierce, dmg: cfg.dmg * getMechTier(mech).basicMult };
}

export function aimAtUnit(caster, target, projSpeed) {
  if (!(projSpeed > 0)) return Math.atan2(target.y - caster.y, target.x - caster.x);
  const spd = Number.isFinite(target.lastSpeed) ? target.lastSpeed : MECH_BASE_SPEED;
  const dirX = Number.isFinite(target.dirX) ? target.dirX : Math.cos(target.angle || 0);
  const dirY = Number.isFinite(target.dirY) ? target.dirY : Math.sin(target.angle || 0);
  const sol = solveBallisticIntercept(caster.x, caster.y, target.x, target.y, dirX * spd, dirY * spd, projSpeed, 0.42);
  const px = clamp(sol.x, 30, WORLD_W - 30);
  const py = clamp(sol.y, 30, WORLD_H - 30);
  return Math.atan2(py - caster.y, px - caster.x);
}

export function selectBasicAim(world, caster, range = 360, projSpeed = 0, wallPierce = true) {
  if (!world || !caster) return { angle: caster?.angle || 0, camp: null };
  let selectedCamp = null;
  const sx = caster.x;
  const sy = caster.y;
  const team = caster.team ?? TEAM_BLUE;
  const obsList = world.obstacles || ARENA_OBSTACLES;
  const melee = currentBasicAttack(caster).melee;
  const maxD = melee ? meleeReach(range) : range + 24;
  let bestAng = Number.isFinite(caster.targetAngle) ? caster.targetAngle : (caster.angle || 0);
  let bestScore = Infinity;

  for (const target of world.mechs || []) {
    if (!target || target === caster || target.dead || (target.team ?? TEAM_RED) === team || isMechIntangible(target)) continue;
    if (hiddenFrom(world, target, team)) continue;
    const dx = target.x - sx;
    const dy = target.y - sy;
    const dist = Math.hypot(dx, dy);
    if (dist > maxD || dist < 1) continue;
    const blocked = !wallPierce && lineBlockedByWalls(sx, sy, target.x, target.y, obsList);
    if (melee && blocked) continue;
    const hpRatio = target.maxHp > 0 ? clamp((target.hp ?? target.maxHp) / target.maxHp, 0, 1) : 1;
    // Prioritize unobstructed low-HP finish targets and close threats
    const score = dist + hpRatio * 150 + (blocked ? 260 : 0);
    if (score < bestScore) {
      bestScore = score;
      bestAng = aimAtUnit(caster, target, projSpeed);
    }
  }

  for (const s of world.structures || []) {
    if (!s || s.destroyed || s.team === team) continue;
    const dist = Math.hypot(s.x - sx, s.y - sy) - (s.r || 36);
    if (dist > range + 18 || !canTargetStructure(world, s, caster)) continue;
    if (!clearStructureShot(world, caster, s, getBasicAttackConfig(caster), wallPierce)) continue;
    const score = Math.max(0, dist) + (s.kind === 'base' ? 90 : 105);
    if (score < bestScore) {
      bestScore = score;
      bestAng = Math.atan2(s.y - sy, s.x - sx);
    }
  }

  for (const camp of fieldTargets(world, team)) {
    if (!camp || !camp.alive) continue;
    const gap = Math.hypot(camp.x - sx, camp.y - sy);
    // Walking past a youngster or a displaced adult does not count
    // as entering the nest. An ongoing fight can still be answered.
    if (world.soloAssist && camp.leashDist && camp.aggroTargetId !== caster.id) {
      const nest = nestKeeper(world, camp);
      const dx = (nest.homeX ?? nest.x) - sx, dy = (nest.homeY ?? nest.y) - sy;
      if (dx * dx + dy * dy > camp.leashDist ** 2) continue;
    }
    const dist = gap - (camp.r || 28);
    if (dist > range + 16 || world.hasSight?.(team, camp) === false) continue;
    const blocked = !wallPierce && lineBlockedByWalls(sx, sy, camp.x, camp.y, obsList);
    if (melee && blocked) continue;
    const aggroBonus = camp.aggroTargetId === caster.id ? -35 : 0;
    const score = Math.max(0, dist) + 135 + (camp.parentId ? 105 : 0) + aggroBonus + (blocked ? 280 : 0);
    if (score < bestScore) {
      bestScore = score;
      bestAng = Math.atan2(camp.y - sy, camp.x - sx);
      selectedCamp = !blocked && camp.kind !== 'minion' ? camp : null;
    }
  }

  return { angle: bestAng, camp: selectedCamp };
}

export function findBasicAttackAngle(...args) {
  return selectBasicAim(...args).angle;
}

// Read-only. Show the next swing or empowered bolt in the practice
// ground without consuming a combo step, an enchantment or a cooldown.
export function basicAttackPlan(world, caster, aimAngle = null) {
  const hero = HERO_ROSTER[caster.heroIdx ?? DEFAULT_HERO_IDX] || HERO_ROSTER[DEFAULT_HERO_IDX];
  const role = caster.role || hero?.role || 'mage';
  const cfg = getBasicAttackConfig(caster);
  const wallPierce = cfg.wallPierce;
  const empowered = (caster.attackCombo || 0) >= 2;
  const hasSpellblade = caster.spellbladeTimer > 0;
  const range = nextBasicRange(caster, cfg);
  const angle = Number.isFinite(aimAngle)
    ? normalizeAngle(aimAngle)
    : findBasicAttackAngle(world, caster, range, cfg.melee ? 0 : cfg.speed, wallPierce);
  const bonus = COMBAT_DEPTH_CONFIG.spellbladeRoleBonus;
  const mult = hasSpellblade && role === 'marksman' ? bonus.marksmanRangeMult : 1;
  const radius = basicShotRadius(caster, cfg);
  const reach = Math.round(range * mult);
  return { hero, role, cfg, empowered, hasSpellblade, range, angle, wallPierce, radius,
    maxRange: cfg.windborne ? windReach(world.weather, caster, angle, reach) : reach };
}

export function performBasicAttack(world, caster, aimAngle = null) {
  if (!world || !caster || caster.dead || world.state !== 'playing') return false;
  if ((caster.attackCd || 0) > 0) return false;

  const plan = basicAttackPlan(world, caster, aimAngle);
  const { hero, role, cfg, empowered, hasSpellblade, angle: ang, wallPierce, radius, maxRange } = plan;
  const team = caster.team ?? TEAM_BLUE;

  // Check ambush stealth BEFORE combatDelay triggers
  const isAmbush = Boolean(world.isMechStealthedFrom?.(caster, 1 - team));
  if (hasSpellblade) caster.spellbladeTimer = 0;

  caster.attackCombo = empowered ? 0 : (caster.attackCombo || 0) + 1;

  caster.attackCd = cfg.cd;
  recordCast(world, caster, -1);
  caster.attackAnimTimer = 0.16;
  caster.basicAfterCast = caster.castAnimTimer > 0;
  caster.recallTimer = 0;
  enterCombat(caster);
  if (isAmbush) {
    caster.hasteTimer = Math.max(caster.hasteTimer || 0, COMBAT_DEPTH_CONFIG.ambushHasteDur || 0.35);
  }
  const sbRole = COMBAT_DEPTH_CONFIG.spellbladeRoleBonus || {};
  if (hasSpellblade && role === 'assassin') {
    caster.hasteTimer = Math.max(caster.hasteTimer || 0, sbRole.assassinHasteDur || 0.45);
    refundCasterCd(caster, sbRole.assassinCdRefund || 0.45, 2);
  }

  caster.attackAimAngle = ang;

  const local = world.getLocalMech?.();
  const nearLocal = caster.id === world.localMechId || (local && Math.hypot(caster.x - local.x, caster.y - local.y) < 620);

  const spellbladeMult = hasSpellblade ? (COMBAT_DEPTH_CONFIG.spellbladeDmgMult || 1.2) : 1;
  const ambushMult = isAmbush ? (COMBAT_DEPTH_CONFIG.ambushDmgMult || 1.15) : 1;

  if (hasSpellblade) {
    world.addCastFlare?.(caster.x, caster.y, '#fde047', ang, 'spellblade', 0.24);
  }

  if (cfg.melee) {
    strikeInReach(world, caster, plan, team, isAmbush, spellbladeMult * ambushMult);
    if (nearLocal) world.pushSound(empowered || hasSpellblade ? 'cut' : 'graze');
    return true;
  }

  const color = attackColor(hero, empowered, hasSpellblade);
  const { x: ox, y: oy } = shotOrigin(caster, ang, true);
  const ownerIdx = caster.playerId >= 0 ? caster.playerId : 15;
  const mult = empowered && cfg.empoweredMult ? cfg.empoweredMult : 1.0;
  const sbSpeedMult = (hasSpellblade && role === 'marksman') ? (sbRole.marksmanSpeedMult || 1.14) : 1;
  const sbSlowDur = (hasSpellblade && role === 'marksman') ? (sbRole.marksmanSlowDur || 0.35) : 0;
  const sbCdRefund = (hasSpellblade && role === 'mage') ? (sbRole.mageCdRefund || 0.75) : 0;
  const sbAllyHeal = (hasSpellblade && role === 'support') ? (sbRole.supportAllyHeal || 10) : 0;
  const sbAllyHealR = (hasSpellblade && role === 'support') ? (sbRole.supportAllyRadius || 260) : 0;

  world.barrageArrows.push({
    origin: { x: caster.x, y: caster.y },
    x: ox,
    y: oy,
    dirX: Math.cos(ang),
    dirY: Math.sin(ang),
    angle: ang,
    dist: 0,
    maxRange,
    speed: Math.round(cfg.speed * sbSpeedMult),
    radius,
    dmg: Math.round(cfg.dmg * mult * spellbladeMult * ambushMult),
    stripSegs: (role === 'marksman' && empowered) ? (cfg.empoweredStrip || 1) : 0,
    slowDur: Math.max((role === 'marksman' && empowered) ? (cfg.empoweredSlow || 0.22) : 0, sbSlowDur),
    headOnlySlow: false,
    drainCd: 0,
    woundDur: (role === 'assassin' && empowered) ? (cfg.empoweredWound || 1.2) : 0,
    pierce: false,
    wallPierce,
    explosive: false,
    blastRadius: 0,
    hitCdRefund: ((role === 'assassin' && empowered) ? (cfg.empoweredCdRefund || 0.4) : 0) + sbCdRefund,
    hitCdExcludeSlot: 2, // Never refund ult cooldown
    style: empowered ? (cfg.empoweredStyle || 'aa_heavy') : (cfg.style || 'aa_bolt'),
    pierceDecoy: false,
    isBasicAttack: true,
    aaRole: role,
    aaHero: caster.ownSkill,
    aaHeroIdx: hero.idx,
    empowered,
    spellblade: hasSpellblade,
    ambush: isAmbush,
    splashR: cfg.empoweredSplashR || 78,
    execThreshold: cfg.empoweredExecThreshold || 0.45,
    execMult: cfg.empoweredExecMult || 1.45,
    allyHealR: cfg.empoweredHealR || 300,
    allyHeal: cfg.empoweredAllyHeal || 8,
    allyHaste: cfg.empoweredAllyHaste || 0.6,
    spellbladeAllyHeal: sbAllyHeal,
    spellbladeAllyHealR: sbAllyHealR,
    owner: caster.id,
    ownerIdx,
    ownerTeam: team,
    color,
  });
  while (world.barrageArrows.length > 64) world.barrageArrows.shift();

  if (nearLocal) {
    world.pushSound(role === 'marksman' || role === 'assassin' ? 'arrow' : 'graze');
  }
  return true;
}
