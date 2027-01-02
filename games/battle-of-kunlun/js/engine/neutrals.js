import { IMPACT, markImpact, canShowHitNumber, witnessed } from '../core/pilot-impact.js';
import { screenSubject, watchingActor } from '../core/director.js';
import { growPlants } from './vegetation.js';
import { advanceFieldImpulse } from './impulse.js';
import { creditBoss, creditDamage, creditFang } from './contribution.js';
import { enterCombat } from '../core/team-sight.js';
import { recordHunt } from '../core/battle-log.js';
import { recordRetaliation, advanceStrike, alertNest, engage, moveAnimal, placeAtNest, prolongGround, swimBend, watchTerritory } from './wild-hunt.js';
import { WILD_SHOCK_SECONDS, WILD_SHOCK_WINDUP } from '../core/wild-strike.js';
import { stepRoutine } from './wild-routine.js';
import { settleFooting } from '../core/footing.js';
import { lineBlockedByWalls } from '../core/math.js';
import { teamPalette } from '../core/roster.js';
import { CAMP_LABELS, fangControl } from '../core/battle-guide.js';
import { damageMinion, pushFieldTarget, pushMinion, pushNeutral, slowMinion } from './minions.js';
import {
  ARENA_WILDLIFE,
  BOSS_WARNING_SECONDS,
  CORE_MODULES,
  FANG_DROP_SECONDS,
  FANG_SECONDS,
  MOBA_BUFF_CONFIG,
  TEAM_BLUE,
  TEAM_RED,
  WILD_BLESSING_SECONDS,
} from '../core/constants.js';
import { isMechIntangible, queuePulseKnockback } from './unit.js';
import { shareExperience } from './progression.js';
import { leadsTeam } from './farming.js';
import { drainLife } from './lifesteal.js';
import { damageMech, growMech, healMech, refundCasterCd } from './combat.js';

export { pushFieldTarget, pushNeutral };

function settleHeroesAroundNeutrals(world) {
  for (const hero of world.mechs || []) {
    if (!hero || hero.dead) continue;
    const prevX = hero.x, prevY = hero.y;
    settleFooting(world, hero);
    const sdx = hero.x - prevX, sdy = hero.y - prevY;
    if (sdx || sdy) {
      for (const seg of hero.body || []) {
        seg.x += sdx;
        seg.y += sdy;
      }
      hero.trail?.shiftAll?.(sdx, sdy);
    }
  }
}

export function initArenaNeutrals(world) {
  const camps = (ARENA_WILDLIFE || []).map((camp) => {
    const firstSpawn = camp.firstSpawn || 0;
    return {
      ...camp,
      homeX: camp.x,
      homeY: camp.y,
      hp: firstSpawn > 0 ? 0 : camp.maxHp,
      alive: firstSpawn <= 0,
      respawnTimer: firstSpawn,
      aggroTargetId: null,
      habit: null,
      habitTime: 0,
      chasing: false,
      returning: false,
      settleTimer: 0,
      replyRadius: 0,
      strike: null,
      atkCd: 0,
      aoeCdBase: camp.aoeCd || 7.5,
      aoeCd: camp.aoeCd || 7.5,
      aoeWindup: 0,
      aoeFlashTimer: 0,
      hitFlashTimer: 0,
      combatDelay: 0,
      warnSent: false,
      dropTime: 0,
      hunterTeam: null,
      lastHitByTeam: -1,
      pushX: 0,
      pushY: 0,
      pushTime: 0,
    };
  });
  if (world) world.neutrals = camps;
  return camps;
}

export function showWildReward(world, unit, wing) {
  const color = wing ? '#bae6fd' : '#ffd398';
  world.spawnBurst(unit.x, unit.y, color, 10);
  world.pushSound('pickup');
  world.addPopup(unit.x, unit.y, CAMP_LABELS[wing ? 'blue_buff' : 'red_buff'], color, 1, 1.2);
}

function grantWildReward(world, unit, camp, team) {
  const since = (world.simTime || 0) - 6;
  const allies = (world.mechs || []).filter(ally => ally.team === team && !ally.dead &&
    (ally === unit || (camp.hunters?.get(ally.id) >= since &&
      (ally.x - camp.x) ** 2 + (ally.y - camp.y) ** 2 <= 520 ** 2)));
  const soloLead = allies.length === 1 && leadsTeam(world, allies[0]);
  shareExperience(world, allies, unit, (camp.experience ?? 5) * (soloLead ? .5 : 1));
  camp.hunters?.clear();
  if (!unit || unit.dead || (camp.kind !== 'blue_buff' && camp.kind !== 'red_buff')) return;
  const wing = camp.kind === 'blue_buff';
  if (wing) {
    unit.voltStunTimer = unit.woundTimer = 0;
    unit.blueBuffTimer = WILD_BLESSING_SECONDS;
    refundCasterCd(unit, 1.5);
  } else {
    unit.redBuffTimer = WILD_BLESSING_SECONDS;
  }
  if (watchingActor(world, unit)) showWildReward(world, unit, wing);
}

function takeFang(world, camp) {
  const { carrier } = fangControl(camp, world.mechs);
  if (!carrier) return;
  camp.dropTime = 0;
  creditFang(world, carrier);
  carrier.overlordBuffTimer = FANG_SECONDS;
  recordHunt(world, camp, carrier.team, carrier, true);
  announceBoss(world, camp, 'fang', carrier.team);
}

// Minions share hit detection with camps, never their buffs or respawn rules.
export function* fieldTargets(world, team) {
  for (const unit of world.minions || []) if (unit.alive && unit.team !== team) yield unit;
  yield* world.neutrals || [];
}

export function damageFieldTarget(world, target, amount, attackerId, opts) {
  if (target.kind !== 'minion') return damageNeutral(world, target, amount, attackerId, opts);
  const attacker = world.getMechById?.(attackerId);
  const basic = opts?.dmgSource === 'basic';
  const contact = basic && attacker?.id === world.localMechId && witnessed(world, attacker, target);
  const dmg = damageMinion(world, target, amount, opts?.ownerTeam ?? attacker?.team, attacker);
  if (basic) drainLife(world, attacker, target, dmg, contact);
  return { killed: !target.alive, dmg };
}

function announceBoss(world, camp, phase, team = null) {
  if (world.practice?.roam) return;
  const data = { index: world.neutrals.indexOf(camp), phase, team, enraged: Boolean(camp.overdrive) };
  if (world.duelMode) world.pushNetFx('boss', -1, camp.x, camp.y, data);
  showBossEvent(world, camp, data);
}

export function showBossEvent(world, camp, { phase, team, enraged }) {
  if (!camp) return;
  if (phase === 'soon') {
    world.showBanner?.(`${camp.name}将在 ${BOSS_WARNING_SECONDS} 秒后现身`, camp.accent, 2);
  } else if (phase === 'spawn') {
    world.cinema?.awaken(camp);
    world.pushSound?.('bossSpawn');
    world.addMinimapPing?.(camp.x, camp.y, camp.color, 34, 1.8);
    world.showBanner?.(`${enraged ? '狂怒' : ''}${camp.name}已现身`, camp.accent, 2.2);
  } else if (phase === 'claim') {
    const winner = teamPalette(team, screenSubject(world)?.team);
    const effect = camp.kind === 'tyrant' ? '全队加速增伤' : '进金圈夺牙';
    world.showBanner?.(`${winner.name}击败${camp.name} · ${effect}`, winner.light, 2.4);
  } else if (phase === 'fang') {
    const side = teamPalette(team, screenSubject(world)?.team);
    world.spawnBurst?.(camp.x, camp.y, '#ffd268', 18);
    world.pushSound?.('pickup');
    world.showBanner?.(side.name + '夺牙 · 近处小兵攻城翻倍', side.light, 2.6);
  }
}

// The same estimate decides whether a bite lands before a wild counter.
export function wildHit(attacker, amount) {
  const mod = CORE_MODULES[attacker?.coreMod]?.dmgMult || 1;
  const tyrant = attacker?.tyrantBuffTimer > 0 ? MOBA_BUFF_CONFIG.tyrantDmgMult : 1;
  return Math.max(1, Math.round(amount * mod * tyrant));
}

export function damageNeutral(world, camp, amount, attackerId = null, opts = {}) {
  if (!world || !camp || !camp.alive || !(amount > 0)) {
    return { killed: false, dmg: 0 };
  }
  const attacker = attackerId ? world.getMechById?.(attackerId) : null;
  const dmg = Math.min(camp.hp, wildHit(attacker, amount));
  camp.hp = Math.max(0, camp.hp - dmg);
  camp.hitFlashTimer = 0.2;
  camp.habit = null;
  camp.combatDelay = 4.5;
  camp.settleTimer = 0;

  if (attacker && !attacker.dead) {
    // The first hit already broke concealment. The nearby family
    // must check sight after that transition, not one strike later.
    enterCombat(attacker);
    alertNest(world, camp, attacker);
    camp.lastHitByTeam = attacker.team;
    (camp.hunters ??= new Map()).set(attacker.id, world.simTime || 0);
    creditDamage(world, attacker, dmg, 'wildDamage');
    const contact = witnessed(world, attacker, camp);
    if (opts.dmgSource === 'basic') drainLife(world, attacker, camp, dmg, contact);
    if (contact) markImpact(world, attacker, camp.hp <= 0 ? IMPACT.CLEAR : IMPACT.HIT);
    if (canShowHitNumber(world, attacker, camp, contact)) {
      world.addPopup?.(
        camp.x + (Math.random() - 0.5) * 14,
        camp.y - (camp.r || 28) - 10,
        `-${dmg}`,
        '#fde047',
        0.96,
        0.65
      );
    }
  } else if (Number.isInteger(opts.ownerTeam)) {
    camp.lastHitByTeam = opts.ownerTeam;
  }

  if (camp.hp <= 0) {
    camp.hp = 0;
    camp.alive = false;
    camp.respawnTimer = camp.parentId ? 0 : (camp.respawnCd || (camp.isBoss ? 65 : 45));
    resetHunt(camp);
    camp.warnSent = false;
    camp.pushX = 0;
    camp.pushY = 0;
    camp.pushTime = 0;
    camp.impulse = null;
    camp.intrusionUntil = 0;

    const killerTeam = attacker ? attacker.team : (Number.isInteger(opts.ownerTeam) ? opts.ownerTeam : camp.lastHitByTeam);
    recordHunt(world, camp, killerTeam, attacker);
    const isBoss = camp.kind === 'tyrant' || camp.kind === 'overlord';
    if (isBoss) world.cinema?.mark(camp, camp.kind === 'tyrant' ? '烛龙伏首 · 乘风而行' : '穷奇倒地 · 谁人夺牙', 50, true);
    if (isBoss) creditBoss(world, camp, killerTeam, attacker);
    world.spawnBurst?.(camp.x, camp.y, camp.color || '#38bdf8', isBoss ? 28 : camp.parentId ? 5 : 16);
    if (!camp.parentId && typeof world.addShockwave === 'function') {
      world.addShockwave(camp.x, camp.y, isBoss ? 190 : 120, camp.color || '#38bdf8', 'ring');
    }
    if (camp.kind === 'overlord' && Number.isFinite(camp.homeX) && Number.isFinite(camp.homeY)) {
      camp.x = camp.homeX;
      camp.y = camp.homeY;
    }
    if (isBoss) {
      world.addGroundDecal?.(camp.x, camp.y, 64, 'scorch', camp.color || '#f59e0b', 10.0);
      world.addMinimapPing?.(camp.x, camp.y, camp.color || '#f59e0b', 32, 1.8);
    }

    if (!isBoss) {
      prolongGround(world, camp);
      grantWildReward(world, attacker, camp, killerTeam);
    } else if (camp.kind === 'tyrant' && (killerTeam === TEAM_BLUE || killerTeam === TEAM_RED)) {
      const dur = (camp.buffDur || 40) + (camp.overdrive ? 10 : 0);
      const energy = (MOBA_BUFF_CONFIG?.tyrantStarBonus ?? 5) + (camp.overdrive ? 2 : 0);
      for (const s of world.mechs || []) {
        if (s && !s.dead && s.team === killerTeam) {
          s.tyrantBuffTimer = Math.max(s.tyrantBuffTimer || 0, dur);
          growMech(world, s, energy, 2);
          healMech(world, s, 25, '#f59e0b', attacker || s);
        }
      }
      announceBoss(world, camp, 'claim', killerTeam);
    } else if (camp.kind === 'overlord' && (killerTeam === TEAM_BLUE || killerTeam === TEAM_RED)) {
      camp.dropTime = FANG_DROP_SECONDS;
      const energy = (MOBA_BUFF_CONFIG?.overlordStarBonus ?? 6) + (camp.overdrive ? 2 : 0);
      for (const s of world.mechs || []) {
        if (s && !s.dead && s.team === killerTeam) {
          growMech(world, s, energy, 2);
          healMech(world, s, 35, '#38bdf8', attacker || s);
        }
      }
      announceBoss(world, camp, 'claim', killerTeam);
    }
  }

  return { killed: !camp.alive, dmg };
}

// Only a new life can gain the second-dawn bonus. A visitor may join
// while the creature is already wounded, so never infer the cap from HP.
export function setWildVitality(camp, strengthened) {
  const origin = ARENA_WILDLIFE.find(c => c.id === camp.id);
  const base = origin?.maxHp ?? camp.maxHp;
  camp.overdrive = Boolean(camp.isBoss && strengthened);
  camp.maxHp = camp.overdrive ? Math.round(base * 1.25) : base;
}

function reviveAnimal(world, camp) {
  camp.respawnTimer = 0;
  camp.hitFlashTimer = 0;
  camp.lastHitByTeam = -1;
  placeAtNest(world, camp);
  camp.pushX = 0;
  camp.pushY = 0;
  camp.pushTime = 0;
  camp.impulse = null;
  camp.intrusionUntil = 0;
  camp.alive = true;
  camp.dropTime = 0;
  camp.hunterTeam = null;
  setWildVitality(camp, world.overdrivePhaseActive);
  camp.hp = camp.maxHp;
  camp.hunters?.clear();
  resetHunt(camp);
  camp.aoeCd = camp.aoeCdBase;
  camp.warnSent = false;
}

export function stepNeutrals(world, dt) {
  growPlants(world, dt);
  if (!Array.isArray(world?.neutrals)) return;
  for (let i = 0; i < world.neutrals.length; i++) {
    const camp = world.neutrals[i];
    if (!camp) continue;
    if (camp.hitFlashTimer > 0) camp.hitFlashTimer = Math.max(0, camp.hitFlashTimer - dt);
    if (camp.aoeFlashTimer > 0) camp.aoeFlashTimer = Math.max(0, camp.aoeFlashTimer - dt);
    if (camp.settleTimer > 0) camp.settleTimer = Math.max(0, camp.settleTimer - dt);
    if (camp.combatDelay > 0) camp.combatDelay = Math.max(0, camp.combatDelay - dt);
    if (camp.atkCd > 0) camp.atkCd = Math.max(0, camp.atkCd - dt);
    if (camp.aoeCd > 0) camp.aoeCd = Math.max(0, camp.aoeCd - dt);

    if (!camp.alive) {
      // The adult owns the timer, regardless of which animal fell first.
      if (camp.parentId) continue;
      if (camp.kind === 'overlord' && camp.dropTime > 0) {
        camp.dropTime = Math.max(0, camp.dropTime - dt);
        if (camp.dropTime > 0) takeFang(world, camp);
      }
      camp.respawnTimer = Math.max(0, (camp.respawnTimer || 0) - dt);
      const isBoss = camp.kind === 'tyrant' || camp.kind === 'overlord';
      if (isBoss && !camp.warnSent && camp.respawnTimer > 0 && camp.respawnTimer <= BOSS_WARNING_SECONDS) {
        camp.warnSent = true;
        announceBoss(world, camp, 'soon');
      }
      if (camp.respawnTimer === 0) {
        reviveAnimal(world, camp);
        if (camp.hasYoung) {
          for (const child of world.neutrals) {
            if (child.parentId === camp.id && !child.alive) reviveAnimal(world, child);
          }
        }
        settleHeroesAroundNeutrals(world);
        if (isBoss) announceBoss(world, camp, 'spawn');
      }
      continue;
    }

    camp.chasing = false;
    if ((camp.pushTime || 0) > 0) {
      camp.habit = null;
      camp.strike = null;
      camp.aoeWindup = 0;
      advanceFieldImpulse(world, camp, dt, moveAnimal);
      settleHeroesAroundNeutrals(world);
    }

    const hx = Number.isFinite(camp.homeX) ? camp.homeX : camp.x;
    const hy = Number.isFinite(camp.homeY) ? camp.homeY : camp.y;
    const distFromHome = Math.hypot(camp.x - hx, camp.y - hy);
    const aggroTarget = watchTerritory(world, camp, distFromHome);
    if (camp.aggroTargetId !== aggroTarget?.id) camp.replyRadius = 0;
    camp.aggroTargetId = aggroTarget?.id ?? null;
    if (aggroTarget || camp.strike || camp.aoeWindup > 0) camp.habit = null;
    if (camp.tending && (!camp.habit || camp.returning || camp.combatDelay > 0)) camp.tending = null;
    if (camp.pushTime > 0) continue;
    if (camp.strike) {
      advanceStrike(world, camp, dt);
      continue;
    }
    if (camp.aoeWindup > 0) {
      stepShock(world, camp, dt);
      continue;
    }
    if (!aggroTarget) {
      const occupied = swimBend(world, camp, dt) || stepRoutine(world, camp, dt);
      if (!occupied) camp.habit = null;
      if (!occupied && distFromHome > 0.25) {
        const returnStep = Math.min(distFromHome, (camp.isBoss ? 140 : 185) * dt);
        moveAnimal(world, camp, (hx - camp.x) * returnStep / distFromHome, (hy - camp.y) * returnStep / distFromHome, false, distFromHome);
        settleHeroesAroundNeutrals(world);
      }
      if (camp.combatDelay <= 0 && camp.hp < camp.maxHp) {
        camp.hp = Math.min(camp.maxHp, camp.hp + camp.maxHp * 0.18 * dt);
        if (camp.hp === camp.maxHp) camp.hunters?.clear();
      }
      continue;
    }

    if (camp.isBoss && camp.aoeCd <= 0 &&
        Math.hypot(aggroTarget.x - camp.x, aggroTarget.y - camp.y) <= camp.aoeRadius) {
      camp.aoeWindup = camp.aoeWindupDur || WILD_SHOCK_WINDUP;
      continue;
    }
    engage(world, camp, aggroTarget, dt);
  }
}

function resetHunt(camp) {
  camp.nextSense = camp.reactingUntil = 0;
  camp.tending = null;
  camp.songUntil = 0;
  camp.habit = null;
  camp.habitTime = 0;
  camp.aggroTargetId = null;
  camp.strike = null;
  camp.chasing = false;
  camp.returning = false;
  camp.settleTimer = 0;
  camp.replyRadius = 0;
  camp.aoeWindup = 0;
  camp.aoeFlashTimer = 0;
  camp.atkCd = 0;
  camp.combatDelay = 0;
}

function stepShock(world, camp, dt) {
  camp.aoeWindup = Math.max(0, camp.aoeWindup - dt);
  if (camp.aoeWindup > 0) return;
  const aoeR = camp.aoeRadius || 165;
  const aoeDmg = camp.aoeDmg || 28;
  camp.aoeFlashTimer = WILD_SHOCK_SECONDS;
  camp.atkCd = Math.max(camp.atkCd, .45);
  camp.aoeCd = camp.aoeCdBase || 7.5;
  // The visible camp already carries the pulse. A second generic wave
  // would cross solid rock and outlast the impact.
  for (const hero of [...(world.mechs || [])]) {
    if (!hero || hero.dead || isMechIntangible(hero) || !world.mechs.includes(hero)) continue;
    if (Math.hypot(hero.x - camp.x, hero.y - camp.y) <= aoeR && !lineBlockedByWalls(camp.x, camp.y, hero.x, hero.y, world.obstacles)) {
      queuePulseKnockback(hero, camp, 110, aoeR, null, world);
      const hit = damageMech(world, hero, aoeDmg, null, `遭 ${camp.name} 震荡波击杀`, {
        ignoreBurstCap: true,
        dmgSource: 'env', fieldSource: 'wild', campKind: camp.kind,
        color: camp.color || '#f59e0b',
      });
      if (hit.dmg > 0) recordRetaliation(world, camp, hero);
    }
  }
  for (const minion of world.minions || []) {
    if (!minion || !minion.alive) continue;
    if (Math.hypot(minion.x - camp.x, minion.y - camp.y) <= aoeR + (minion.r || 16) &&
        !lineBlockedByWalls(camp.x, camp.y, minion.x, minion.y, world.obstacles)) {
      pushMinion(world, minion, camp, 110, aoeR + (minion.r || 16));
      slowMinion(minion, 0.7);
      damageMinion(world, minion, aoeDmg, -1);
    }
  }
  for (let di = (world.decoys?.length || 0) - 1; di >= 0; di--) {
    const dc = world.decoys[di];
    if (dc && Math.hypot(dc.x - camp.x, dc.y - camp.y) <= aoeR &&
        !lineBlockedByWalls(camp.x, camp.y, dc.x, dc.y, world.obstacles)) {
      world.destroyDecoy ? world.destroyDecoy(di, camp.color || '#f59e0b') : world.decoys.splice(di, 1);
    }
  }
}
