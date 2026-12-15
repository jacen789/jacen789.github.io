import {
  ARENA_BASES,
  ARENA_FOUNTAINS,
  ARENA_NEUTRAL_CAMPS,
  ARENA_TURRETS,
  CORE_MODULES,
  MECHA_PICKUP_TYPES,
  MOBA_BUFF_CONFIG,
  TEAM_BLUE,
  TEAM_RED,
} from '../core/constants.js';
import { isSnakeIntangible, queuePulseKnockback } from './unit.js';
import { damageSnake, growSnake, healSnake } from './combat.js';

export function initArenaStructures(world) {
  const defs = [...(ARENA_BASES || []), ...(ARENA_TURRETS || [])];
  const structures = defs.map((def) => ({
    ...def,
    hp: def.maxHp,
    destroyed: false,
    atkCd: 0,
    combatDelay: 0,
    underAttackCd: 0,
    hitFlashTimer: 0,
    laserBeamTimer: 0,
    laserTargetX: def.x,
    laserTargetY: def.y,
    lastTargetId: null,
  }));
  if (world) world.structures = structures;
  return structures;
}

export function initArenaNeutrals(world) {
  const camps = (ARENA_NEUTRAL_CAMPS || []).map((camp) => {
    const firstSpawn = camp.firstSpawn || 0;
    return {
      ...camp,
      hp: firstSpawn > 0 ? 0 : camp.maxHp,
      alive: firstSpawn <= 0,
      respawnTimer: firstSpawn,
      aggroTargetId: null,
      atkCd: 0,
      aoeCdBase: camp.aoeCd || 7.5,
      aoeCd: camp.aoeCd || 7.5,
      aoeWindup: 0,
      aoeFlashTimer: 0,
      hitFlashTimer: 0,
      combatDelay: 0,
      warnSent: false,
      lastHitByTeam: -1,
    };
  });
  if (world) world.neutrals = camps;
  return camps;
}

export function getTeamBase(world, team) {
  if (!world?.structures) return null;
  const targetTeam = team === TEAM_RED ? TEAM_RED : TEAM_BLUE;
  return world.structures.find((s) => s.kind === 'base' && s.team === targetTeam) || null;
}

export function getTeamTurret(world, team) {
  if (!world?.structures) return null;
  const targetTeam = team === TEAM_RED ? TEAM_RED : TEAM_BLUE;
  return world.structures.find((s) => s.kind === 'turret' && s.team === targetTeam) || null;
}

export function isBaseShielded(world, team) {
  const turret = getTeamTurret(world, team);
  return Boolean(turret && !turret.destroyed && turret.hp > 0);
}

export function damageStructure(world, struct, amount, attackerId = null, opts = {}) {
  if (!world || !struct || struct.destroyed || !(amount > 0)) {
    return { destroyed: false, dmg: 0 };
  }
  const attacker = attackerId ? world.getSnakeById?.(attackerId) : null;
  if (attacker && attacker.team === struct.team) {
    return { destroyed: false, dmg: 0 };
  }
  if (!attacker && Number.isInteger(opts.ownerTeam) && opts.ownerTeam === struct.team) {
    return { destroyed: false, dmg: 0 };
  }

  const modDmgMult = attacker ? (CORE_MODULES[attacker.coreMod]?.dmgMult || 1) : 1;
  const overdriveMult = (attacker?.overdriveTimer || 0) > 0 ? (MECHA_PICKUP_TYPES.overdrive?.dmgMult || 1.25) : 1;
  const tyrantMult = (attacker?.tyrantBuffTimer || 0) > 0 ? (MOBA_BUFF_CONFIG?.tyrantDmgMult || 1.22) : 1;
  const overlordSiegeMult = (attacker?.overlordBuffTimer || 0) > 0 ? (MOBA_BUFF_CONFIG?.overlordSiegeMult || 1.55) : 1;

  let scaled = amount * modDmgMult * overdriveMult * tyrantMult * overlordSiegeMult;
  let shielded = false;
  if (struct.kind === 'base' && isBaseShielded(world, struct.team)) {
    shielded = true;
    const dmgScale = (attacker?.overlordBuffTimer || 0) > 0
      ? (MOBA_BUFF_CONFIG?.overlordShieldDr ?? 0.80)
      : (MOBA_BUFF_CONFIG?.baseShieldDr ?? 0.60);
    scaled *= Math.max(0.1, dmgScale);
  }

  const dmg = Math.max(1, Math.round(scaled));
  struct.hp = Math.max(0, struct.hp - dmg);
  struct.hitFlashTimer = 0.22;
  struct.combatDelay = 6.0;

  if (attacker) {
    attacker.combatDelay = Math.max(attacker.combatDelay || 0, 2.0);
    attacker.damageDealt = (attacker.damageDealt || 0) + dmg;
    if (Number.isInteger(attacker.heroIdx)) {
      const dst = world.getHeroStat?.(attacker.team, attacker.heroIdx) || world.heroStats?.[attacker.heroIdx];
      if (dst) dst.damageDealt = (dst.damageDealt || 0) + dmg;
    }
    if (attacker.id === world.localSnakeId) {
      world.pushSound?.(shielded ? 'hit' : 'hitHeavy');
      world.addPopup?.(
        struct.x + (Math.random() - 0.5) * 18,
        struct.y - (struct.r || 36) - 10,
        shielded ? `-${dmg} 🛡️减伤` : `-${dmg}`,
        shielded ? '#94a3b8' : '#fbbf24',
        1.05,
        0.72
      );
    }
  }

  if ((struct.underAttackCd || 0) <= 0) {
    struct.underAttackCd = 8.0;
    const localSnake = world.getLocalSnake?.();
    if (localSnake && localSnake.team === struct.team) {
      const msg = struct.kind === 'base'
        ? '🚨 警报：我方基地水晶正遭攻击，火速回防！'
        : '⚠️ 我方中路守护塔正遭攻击！';
      world.showBanner?.(msg, '#fb7185', 2.0);
    }
  }

  if (struct.hp <= 0) {
    struct.hp = 0;
    struct.destroyed = true;
    const color = struct.team === TEAM_BLUE ? '#38bdf8' : '#fb7185';
    const blastR = struct.kind === 'base' ? 280 : 195;
    world.spawnBurst?.(struct.x, struct.y, color, struct.kind === 'base' ? 36 : 24, 1.35);
    if (typeof world.addShockwave === 'function') {
      world.addShockwave(struct.x, struct.y, blastR, color, 'ring');
    } else if (Array.isArray(world.shockwaves)) {
      world.shockwaves.push({ x: struct.x, y: struct.y, radius: 18, maxRadius: blastR, color, alpha: 0.96 });
    }
    world.pushShake?.(struct.kind === 'base' ? 14 : 9, 0.35);

    const winTeam = struct.team === TEAM_BLUE ? TEAM_RED : TEAM_BLUE;
    if (struct.kind === 'turret') {
      if (attacker && !attacker.dead) {
        growSnake(world, attacker, 3, 2);
      }
      for (const ally of world.snakes || []) {
        if (ally && !ally.dead && ally !== attacker && ally.team === winTeam) {
          growSnake(world, ally, 2, 2);
        }
      }
      const winName = winTeam === TEAM_BLUE ? '蓝方' : '红方';
      const loseName = struct.team === TEAM_BLUE ? '蓝方' : '红方';
      world.showBanner?.(`🗼 ${winName}摧毁${loseName}中路守护塔！${loseName}基地护盾解除`, '#fde047', 2.4);
    } else if (struct.kind === 'base') {
      world.triggerBaseVictory?.(winTeam);
    }
  }

  return { destroyed: struct.destroyed, dmg };
}

export function damageNeutral(world, camp, amount, attackerId = null, opts = {}) {
  if (!world || !camp || !camp.alive || !(amount > 0)) {
    return { killed: false, dmg: 0 };
  }
  const attacker = attackerId ? world.getSnakeById?.(attackerId) : null;
  const modDmgMult = attacker ? (CORE_MODULES[attacker.coreMod]?.dmgMult || 1) : 1;
  const overdriveMult = (attacker?.overdriveTimer || 0) > 0 ? (MECHA_PICKUP_TYPES.overdrive?.dmgMult || 1.25) : 1;
  const redMult = (attacker?.redBuffTimer || 0) > 0 ? (MOBA_BUFF_CONFIG?.redDmgMult || 1.20) : 1;
  const tyrantMult = (attacker?.tyrantBuffTimer || 0) > 0 ? (MOBA_BUFF_CONFIG?.tyrantDmgMult || 1.22) : 1;

  const dmg = Math.max(1, Math.round(amount * modDmgMult * overdriveMult * redMult * tyrantMult));
  camp.hp = Math.max(0, camp.hp - dmg);
  camp.hitFlashTimer = 0.2;
  camp.combatDelay = 4.5;

  if (attacker && !attacker.dead) {
    camp.aggroTargetId = attacker.id;
    camp.lastHitByTeam = attacker.team;
    attacker.combatDelay = Math.max(attacker.combatDelay || 0, 2.0);
    attacker.damageDealt = (attacker.damageDealt || 0) + dmg;
    if (attacker.id === world.localSnakeId) {
      world.pushSound?.('hit');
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
    camp.respawnTimer = camp.respawnCd || (camp.kind === 'tyrant' || camp.kind === 'overlord' ? 65 : 45);
    camp.aggroTargetId = null;
    camp.aoeWindup = 0;
    camp.warnSent = false;

    const killerTeam = attacker ? attacker.team : (Number.isInteger(opts.ownerTeam) ? opts.ownerTeam : camp.lastHitByTeam);
    const isBoss = camp.kind === 'tyrant' || camp.kind === 'overlord';
    world.spawnBurst?.(camp.x, camp.y, camp.color || '#38bdf8', isBoss ? 28 : 16);
    if (typeof world.addShockwave === 'function') {
      world.addShockwave(camp.x, camp.y, isBoss ? 190 : 120, camp.color || '#38bdf8', 'ring');
    }

    if (camp.kind === 'blue_buff' && attacker && !attacker.dead) {
      attacker.blueBuffTimer = Math.max(attacker.blueBuffTimer || 0, camp.buffDur || 35);
      growSnake(world, attacker, 3, 2);
      healSnake(world, attacker, 24, '#38bdf8', attacker);
      if (attacker.id === world.localSnakeId) {
        world.addPopup?.(attacker.x, attacker.y - 32, '💙 苍蓝之力：+35%冷却 / 持续回血', '#38bdf8', 1.15, 1.3);
      }
    } else if (camp.kind === 'red_buff' && attacker && !attacker.dead) {
      attacker.redBuffTimer = Math.max(attacker.redBuffTimer || 0, camp.buffDur || 35);
      growSnake(world, attacker, 3, 2);
      healSnake(world, attacker, 24, '#fb7185', attacker);
      if (attacker.id === world.localSnakeId) {
        world.addPopup?.(attacker.x, attacker.y - 32, '❤️ 绯红之力：+20%伤害 / 灼烧重伤', '#fb7185', 1.15, 1.3);
      }
    } else if (camp.kind === 'tyrant' && (killerTeam === TEAM_BLUE || killerTeam === TEAM_RED)) {
      const dur = camp.buffDur || 40;
      const energy = MOBA_BUFF_CONFIG?.tyrantStarBonus ?? 5;
      for (const s of world.snakes || []) {
        if (s && !s.dead && s.team === killerTeam) {
          s.tyrantBuffTimer = Math.max(s.tyrantBuffTimer || 0, dur);
          growSnake(world, s, energy, 2);
          healSnake(world, s, 25, '#f59e0b', attacker || s);
        }
      }
      const teamName = killerTeam === TEAM_BLUE ? '蓝方' : '红方';
      world.showBanner?.(`🐲 ${teamName}击杀星核暴君！全队获暴君之怒 (+伤害/+移速/+${energy}星能)`, '#f59e0b', 2.4);
    } else if (camp.kind === 'overlord' && (killerTeam === TEAM_BLUE || killerTeam === TEAM_RED)) {
      const dur = camp.buffDur || 45;
      const energy = MOBA_BUFF_CONFIG?.overlordStarBonus ?? 6;
      for (const s of world.snakes || []) {
        if (s && !s.dead && s.team === killerTeam) {
          s.overlordBuffTimer = Math.max(s.overlordBuffTimer || 0, dur);
          growSnake(world, s, energy, 2);
          healSnake(world, s, 35, '#38bdf8', attacker || s);
        }
      }
      const teamName = killerTeam === TEAM_BLUE ? '蓝方' : '红方';
      world.showBanner?.(`👑 ${teamName}击杀暗影主宰！全队获主宰攻城之力 (+55%拆塔/+${energy}星能)`, '#38bdf8', 2.4);
    }
  }

  return { killed: !camp.alive, dmg };
}

export function stepStructuresAndNeutrals(world, dt) {
  if (!world || world.state !== 'playing' || !(dt > 0)) return;

  // 1. Fountain zones: ally high-speed regen + debuff cleanse; enemy fountain high-DPS defense laser
  const fountains = ARENA_FOUNTAINS || [];
  for (const snake of [...(world.snakes || [])]) {
    if (!snake || snake.dead || !world.snakes.includes(snake)) continue;
    let inEnemyFountain = false;
    for (let i = 0; i < fountains.length; i++) {
      const f = fountains[i];
      if (!f) continue;
      const dx = snake.x - f.x;
      const dy = snake.y - f.y;
      const r = f.r ?? 140;
      const healRate = f.healRate ?? 95;
      const laserDps = f.laserDmg ?? 65;
      if (dx * dx + dy * dy <= r * r) {
        if (snake.team === f.team) {
          if (snake.hp < snake.maxHp) {
            const before = snake.hp;
            snake.hp = Math.min(snake.maxHp, before + healRate * dt);
            snake.healingDone = (snake.healingDone || 0) + Math.max(0, snake.hp - before);
          }
          snake.voltStunTimer = 0;
          snake.woundTimer = 0;
        } else {
          inEnemyFountain = true;
          snake._fountainLaserAcc = (snake._fountainLaserAcc || 0) + dt;
          if (snake._fountainLaserAcc >= 0.25) {
            const ticks = Math.floor(snake._fountainLaserAcc / 0.25);
            snake._fountainLaserAcc -= ticks * 0.25;
            const dmg = Math.max(1, Math.round(laserDps * 0.25 * ticks));
            damageSnake(world, snake, dmg, null, '强闯敌方泉水遭激光击毁', {
              ownerTeam: f.team,
              ignoreBurstCap: true,
              bypassShield: true,
              color: '#ef4444',
            });
            if (world.state !== 'playing') return;
          }
        }
      }
    }
    if (!inEnemyFountain) {
      snake._fountainLaserAcc = 0;
    }
  }

  // 2. Turrets & Bases: slow out-of-combat regen on Base + defense laser targeting
  if (Array.isArray(world.structures)) {
    for (let i = 0; i < world.structures.length; i++) {
      const s = world.structures[i];
      if (!s) continue;
      if (s.hitFlashTimer > 0) s.hitFlashTimer = Math.max(0, s.hitFlashTimer - dt);
      if (s.underAttackCd > 0) s.underAttackCd = Math.max(0, s.underAttackCd - dt);
      if (s.laserBeamTimer > 0) s.laserBeamTimer = Math.max(0, s.laserBeamTimer - dt);
      if (s.combatDelay > 0) s.combatDelay = Math.max(0, s.combatDelay - dt);
      if (s.atkCd > 0) s.atkCd = Math.max(0, s.atkCd - dt);
      if (s.destroyed) continue;

      if (s.kind === 'base' && s.combatDelay <= 0 && s.hp < s.maxHp) {
        const regen = s.regenRate ?? 6;
        s.hp = Math.min(s.maxHp, s.hp + regen * dt);
      }

      if (s.atkCd <= 0) {
        const range = s.attackRange || (s.kind === 'base' ? 310 : 270);
        const r2 = range * range;
        let target = null;
        let bestScore = Infinity;
        for (const e of world.snakes || []) {
          if (!e || e.dead || e.team === s.team || isSnakeIntangible(e)) continue;
          const dx = e.x - s.x;
          const dy = e.y - s.y;
          const d2 = dx * dx + dy * dy;
          if (d2 <= r2) {
            const stickBonus = e.id === s.lastTargetId ? 0.55 : 1.0;
            const score = d2 * stickBonus;
            if (score < bestScore) {
              bestScore = score;
              target = e;
            }
          }
        }
        if (target) {
          const dmg = s.attackDmg || (s.kind === 'base' ? 26 : 20);
          s.laserTargetX = target.x;
          s.laserTargetY = target.y;
          s.laserBeamTimer = 0.22;
          s.lastTargetId = target.id;
          s.atkCd = s.attackInterval || 0.95;
          damageSnake(
            world,
            target,
            dmg,
            null,
            s.kind === 'base' ? '被敌方基地防御激光击毁' : '被敌方守护塔激光击毁',
            { ownerTeam: s.team, ignoreBurstCap: true, color: '#fb7185' }
          );
          if (world.state !== 'playing') return;
        } else {
          s.lastTargetId = null;
        }
      }
    }
  }

  // 3. Neutral Buff Camps & River Bosses
  if (Array.isArray(world.neutrals)) {
    for (let i = 0; i < world.neutrals.length; i++) {
      const camp = world.neutrals[i];
      if (!camp) continue;
      if (camp.hitFlashTimer > 0) camp.hitFlashTimer = Math.max(0, camp.hitFlashTimer - dt);
      if (camp.aoeFlashTimer > 0) camp.aoeFlashTimer = Math.max(0, camp.aoeFlashTimer - dt);
      if (camp.combatDelay > 0) camp.combatDelay = Math.max(0, camp.combatDelay - dt);
      if (camp.atkCd > 0) camp.atkCd = Math.max(0, camp.atkCd - dt);
      if (camp.aoeCd > 0) camp.aoeCd = Math.max(0, camp.aoeCd - dt);

      if (!camp.alive) {
        camp.respawnTimer = Math.max(0, (camp.respawnTimer || 0) - dt);
        const isBoss = camp.kind === 'tyrant' || camp.kind === 'overlord';
        if (isBoss && !camp.warnSent && camp.respawnTimer > 0 && camp.respawnTimer <= 10) {
          camp.warnSent = true;
          world.showBanner?.(`⏱️ ${camp.name} 将在 10 秒后降临河道！`, '#f59e0b', 2.0);
        }
        if (camp.respawnTimer === 0) {
          camp.alive = true;
          camp.hp = camp.maxHp;
          camp.aggroTargetId = null;
          camp.aoeWindup = 0;
          camp.warnSent = false;
          if (isBoss) {
            world.showBanner?.(`${camp.kind === 'tyrant' ? '🐲' : '👑'} ${camp.name} 已降临河道！`, camp.color || '#f59e0b', 2.2);
          }
        }
        continue;
      }

      let aggroTarget = camp.aggroTargetId ? world.getSnakeById?.(camp.aggroTargetId) : null;
      const leash = camp.leashDist || (camp.kind === 'tyrant' || camp.kind === 'overlord' ? 290 : 250);
      if (!aggroTarget || aggroTarget.dead || Math.hypot(aggroTarget.x - camp.x, aggroTarget.y - camp.y) > leash) {
        camp.aggroTargetId = null;
        aggroTarget = null;
      }

      if (!aggroTarget) {
        if (camp.aoeWindup > 0) camp.aoeWindup = 0;
        if (camp.combatDelay <= 0 && camp.hp < camp.maxHp) {
          camp.hp = Math.min(camp.maxHp, camp.hp + camp.maxHp * 0.18 * dt);
        }
        continue;
      }

      const isBoss = camp.kind === 'tyrant' || camp.kind === 'overlord';
      if (isBoss) {
        if (camp.aoeWindup > 0) {
          camp.aoeWindup = Math.max(0, camp.aoeWindup - dt);
          if (camp.aoeWindup === 0) {
            const aoeR = camp.aoeRadius || 165;
            const aoeDmg = camp.aoeDmg || 28;
            camp.aoeFlashTimer = 0.28;
            camp.aoeCd = camp.aoeCdBase || 7.5;
            if (typeof world.addShockwave === 'function') {
              world.addShockwave(camp.x, camp.y, aoeR, camp.color || '#f59e0b', 'ring');
            }
            for (const hero of [...(world.snakes || [])]) {
              if (!hero || hero.dead || isSnakeIntangible(hero) || !world.snakes.includes(hero)) continue;
              if (Math.hypot(hero.x - camp.x, hero.y - camp.y) <= aoeR) {
                queuePulseKnockback(hero, camp, 110, aoeR, null);
                damageSnake(world, hero, aoeDmg, null, `遭 ${camp.name} 震荡波击杀`, {
                  ignoreBurstCap: true,
                  color: camp.color || '#f59e0b',
                });
              }
            }
          }
          continue;
        }
        if (camp.aoeCd <= 0) {
          camp.aoeWindup = camp.aoeWindupDur || 0.85;
          continue;
        }
      }

      const atkRange = camp.atkRange || ((camp.r || 28) + 125);
      if (camp.atkCd <= 0 && !isSnakeIntangible(aggroTarget) && Math.hypot(aggroTarget.x - camp.x, aggroTarget.y - camp.y) <= atkRange) {
        camp.atkCd = camp.atkInterval || 1.25;
        damageSnake(world, aggroTarget, camp.atkDmg || 16, null, `遭 ${camp.name} 击倒`, {
          ignoreBurstCap: true,
          color: camp.color || '#f59e0b',
        });
      }
    }
  }
}
