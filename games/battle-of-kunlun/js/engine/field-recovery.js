import {
  AI_READY_HP_RATIO, COMBAT_DEPTH_CONFIG, CORE_MODULES, MINION_ALERT_RADIUS, MOBA_BUFF_CONFIG,
  SKILL_CONFIG, currentBasicAttack, meleeReach, nextBasicRange,
} from '../core/constants.js';
import { leaveCampToAlly } from '../core/battle-guide.js';
import { lineBlockedByWalls } from '../core/math.js';
import { windReach } from '../core/river-weather.js';
import { getMechTier } from '../core/roster.js';
import { hiddenInAir } from '../core/team-sight.js';
import { WILD_STRIKES } from '../core/wild-strike.js';
import { drainRate } from './lifesteal.js';
import { minionReach } from './minions.js';
import { wildHit } from './neutrals.js';
import { canStartRecall } from './recall.js';

const visible = (world, me, other) =>
  world.hasSight?.(me.team, other) !== false && !hiddenInAir(world, other, me.team);

const regenRate = unit => SKILL_CONFIG.outOfCombatRegen * (CORE_MODULES[unit.coreMod]?.regenMult || 1);

// Compare the next swing with one answering blow. Don't wake a whole
// family for a single bite or claim a camp a teammate is already clearing.
function retaliation(world, me, prey, gap, lethal, flight) {
  if (prey.kind === 'minion') {
    let damage = 0;
    for (const other of world.minions) {
      if (!other.alive || other.team !== prey.team || other.lane !== prey.lane ||
          (other === prey && lethal && other.cooldown >= flight) || other.cooldown > .65 ||
          (other.x - prey.x) ** 2 + (other.y - prey.y) ** 2 > MINION_ALERT_RADIUS ** 2 ||
          (other.x - me.x) ** 2 + (other.y - me.y) ** 2 > (minionReach(other) + 40) ** 2 ||
          !visible(world, me, other)) continue;
      damage += other.ranged ? 5 : 3;
    }
    return damage;
  }
  if (prey.isBoss || prey.parentId || prey.strike || prey.returning || leaveCampToAlly(prey, me)) return Infinity;
  for (const other of world.neutrals) {
    if (other.parentId === prey.id && other.alive && visible(world, me, other)) return Infinity;
  }
  const strike = WILD_STRIKES[prey.kind];
  if (!strike) return Infinity;
  if (lethal && flight < prey.atkCd + strike.windup) return 0;
  return gap > strike.reach + strike.radius + 60 || prey.atkCd > .7 ? 0 : prey.atkDmg;
}

// One short opportunity per skirmish. A safe bite on the lane can keep a
// wounded unit above the retreat threshold. A miss never starts a chase.
const feedingOrders = new Set(['fountain', 'lane_push', 'escort', 'clear_wave', 'neutral_buff', 'bush']);
export function fieldMeal(world, me, state, strat) {
  const aa = currentBasicAttack(me);
  if ((!aa.drain && !aa.heal) || !feedingOrders.has(strat.target?.kind) ||
      me.hp < me.maxHp * .16 || strat.nearestOppDist < 520 ||
      (me.returningToSpring && strat.target.dist < 490) || me.recallTimer > 0 || !canStartRecall(me) ||
      (state.feedUntil == null ? me.attackCd > 0 : world.simTime + me.attackCd >= state.feedUntil) ||
      world.isMechStealthedFrom?.(me, 1 - me.team) ||
      world.structures?.some(s => !s.destroyed && s.team !== me.team &&
        (s.x - me.x) ** 2 + (s.y - me.y) ** 2 <= (s.attackRange + 35) ** 2)) return;
  const range = nextBasicRange(me, aa);
  const reach = aa.melee ? meleeReach(range) : range;
  const third = me.attackCombo >= 2;
  const bonus = me.spellbladeTimer > 0;
  const damage = Math.round(aa.dmg * getMechTier(me).basicMult *
    (third ? aa.empoweredMult ?? 1 : 1) * (bonus ? COMBAT_DEPTH_CONFIG.spellbladeDmgMult : 1));
  const fixed = aa.heal ? (third ? aa.empoweredHeal : aa.heal) +
    (bonus ? COMBAT_DEPTH_CONFIG.spellbladeRoleBonus.warriorHeal : 0) : 0;
  const wound = me.woundTimer > 0 ? SKILL_CONFIG.woundHealMult : 1;
  let best = 0, meal, aim;
  for (let i = 0; i < 2; i++) {
    const group = i ? world.neutrals : world.minions;
    if (!group?.length) continue;
    for (const prey of group) {
      if (!prey.alive || prey.team === me.team || prey.isBoss) continue;
      const dx = prey.x - me.x, dy = prey.y - me.y;
      const gap = Math.hypot(dx, dy);
      if (gap > reach + (prey.r || 0) || !visible(world, me, prey) ||
          lineBlockedByWalls(me.x, me.y, prey.x, prey.y, world.obstacles)) continue;
      const angle = Math.atan2(dy, dx);
      if (aa.windborne && gap > windReach(world.weather, me, angle, range) + prey.r) continue;
      const flight = (me.attackCd || 0) + (aa.melee ? 0 : gap / aa.speed);
      const loss = Math.min(i ? wildHit(me, damage) : damage, prey.hp);
      const cost = retaliation(world, me, prey, gap, loss >= prey.hp, flight);
      const gain = fixed || loss * drainRate(world, me, prey, me.team);
      const net = gain * wound - cost;
      // Don't throw away a quiet recovery for a few HP from a last hit.
      if (me.combatDelay < 1.8 && me.hp + net < me.maxHp * AI_READY_HP_RATIO &&
          net < (SKILL_CONFIG.outOfCombatDelay - me.combatDelay) * regenRate(me) * wound) continue;
      if (net <= best) continue;
      best = net;
      meal = prey;
      aim = angle;
    }
  }
  if (!meal) return;
  // One immediate hit and at most the next attack beat. Leave as soon
  // as the next blow would fall outside the window.
  state.feedUntil ??= world.simTime + aa.cd + .12;
  return { angle: me.angle, throttle: 0, attack: true, attackAim: aim, target: strat.target,
    reason: meal.kind === 'minion' ? '借兵回血' : '猎野回血' };
}

// Under a friendly gate or in concealment a few extra seconds are cheaper
// than walking back up the lane. Exposed passive recovery is easy to reset.
export function recoveringInTime(world, unit) {
  const sheltered = world.isMechStealthedFrom?.(unit, 1 - unit.team) ||
    world.structures?.some(g => !g.destroyed && g.team === unit.team &&
      (g.x - unit.x) ** 2 + (g.y - unit.y) ** 2 <= g.attackRange ** 2);
  const active = unit.recoverTimer > 0 || unit.blueBuffTimer > 0;
  const recall = SKILL_CONFIG.recallSeconds;
  const seconds = sheltered ? recall + 1 : active ? recall : recall / 2;
  const ready = (sheltered || unit.combatDelay > 0) && unit.recoverCd <= 1 && unit.hp <= unit.maxHp * .32;
  const ticks = ready ? Math.min(seconds - unit.recoverCd, SKILL_CONFIG.recoverDuration)
    : Math.min(seconds, unit.recoverTimer || 0);
  const firstAid = (ready ? SKILL_CONFIG.recoverInstantHp : 0) + ticks * SKILL_CONFIG.recoverTickHeal;
  const wing = Math.min(seconds, unit.blueBuffTimer || 0) * MOBA_BUFF_CONFIG.wingRegen;
  const rest = Math.max(0, seconds - unit.combatDelay) * regenRate(unit);
  const gain = (firstAid + wing + rest) * (unit.woundTimer > 0 ? SKILL_CONFIG.woundHealMult : 1);
  return unit.hp + gain >= unit.maxHp * AI_READY_HP_RATIO;
}
