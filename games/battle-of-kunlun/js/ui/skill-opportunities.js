import { HEAD_R, SKILL_CONFIG } from '../core/constants.js';
import { rainAt } from '../core/water-surface.js';
import { glideSource, predictKnockback, isOnWater, zoneContains } from '../core/valley.js';
import { hiddenFrom } from '../core/team-sight.js';
import { MOUNTAIN_PASSES, blocksRepair } from '../core/mountain-passes.js';
import { gapAt } from '../core/riverbed.js';
import { riverReach } from '../core/river-current.js';
import { dryReeds } from '../core/reeds.js';
import { artContacts, planArt } from '../core/art-targets.js';
import { canFlyOverWall, canReflectShot, fireSteps, getSkillAimSpec, isMechIntangible, planCast, salvoTarget } from '../core/skill-targeting.js';
import { evolvedArt } from '../core/beast-arts.js';
import { getMechTier } from '../core/roster.js';
import { lineBlockedByWalls, rayCircleEntry } from '../core/math.js';

const distance2 = (a, b) => (a.x - b.x) ** 2 + (a.y - b.y) ** 2;
const inside = (a, b, r) => distance2(a, b) <= r * r;

// The screen clears an area. A shield instead needs an incoming shot
// whose remaining flight would actually reach the pilot.
function incomingArrow(world, me, radius, reflect) {
  for (const shot of world.barrageArrows || []) {
    if (shot.ownerTeam == null || shot.ownerTeam === me.team || !inside(shot, me, radius)) continue;
    if (reflect && !canReflectShot(shot)) continue;
    const dx = shot.dirX ?? Math.cos(shot.angle), dy = shot.dirY ?? Math.sin(shot.angle);
    if (!((me.x - shot.x) * dx + (me.y - shot.y) * dy > 0) || world.hasSight?.(me.team, shot) === false) continue;
    if (reflect) {
      const reach = (shot.stopDist ?? shot.maxRange ?? radius) - (shot.dist || 0);
      const size = HEAD_R + (shot.radius || SKILL_CONFIG.barrageRadius) + (shot.isBasicAttack ? 3 : 0);
      if (!Number.isFinite(rayCircleEntry(shot.x, shot.y, dx, dy, me.x, me.y, size, reach))) continue;
    }
    if (shot.wallPierce || !lineBlockedByWalls(me.x, me.y, shot.x, shot.y, world.obstacles)) return true;
  }
  return false;
}

// Spend a geometry query only after a visible candidate enters the move's reach.
function closePlay(world, me, sk) {
  const radius = sk.focus ? sk.focus + 24 : Math.round(sk.radius * getMechTier(me).scale);
  for (const foe of world.mechs || []) {
    if (foe.team === me.team || isMechIntangible(foe) || foe.shieldTimer > 0 ||
        !inside(me, foe, radius) || hiddenFrom(world, foe, me.team)) continue;
    if (sk.id === 'frost_e') {
      if (!isOnWater(world, foe, null, me.team)) continue;
      const end = predictKnockback(world, foe, me, sk.push, radius, me.team);
      if (end && !inside(foe, end, sk.push)) return '推远';
    } else if (sk.id === 'decoy_e') {
      for (const d of world.decoys) {
        if (d.owner === me.id && inside(d, foe, radius)) return '叠影';
      }
    } else if (sk.focus && distance2(me, foe) >= (sk.focus - 24) ** 2 &&
        !lineBlockedByWalls(me.x, me.y, foe.x, foe.y, world.obstacles)) {
      const { angle } = planCast(world, me, sk);
      if (Math.hypot(foe.x - me.x - Math.cos(angle) * sk.focus,
          foe.y - me.y - Math.sin(angle) * sk.focus) <= 24) return '交点';
    }
  }
  return '';
}

function followUp(world, me, skill) {
  const { id } = skill;
  if (id === 'frenzy_e' && world.barrageArrows?.length &&
      incomingArrow(world, me, Math.round(skill.radius * getMechTier(me).scale), false)) return '截箭';
  if (id === 'shield_e' && incomingArrow(world, me, 235, true)) return '反弹';
  if (id === 'greed_e' && world.mechs && planCast(world, me, skill).relay) return '接力';
  if (id === 'quill' || id === 'dance_q') {
    const pin = id === 'quill';
    for (const z of world.zones || []) {
      if (z.team === me.team && (!z.caster || z.caster === me) &&
          z.kind === (pin ? 'pin' : 'dance') && z.life > (pin ? skill.delay : 0)) return pin ? '收毫' : '踏拍';
    }
  }
  if (id === 'hunt' && world.mechs) {
    for (const foe of world.mechs) {
      if (foe.team === me.team || isMechIntangible(foe) || foe.hp > foe.maxHp / 2 ||
          !inside(me, foe, evolvedArt(skill, getMechTier(me)).dashDist) || hiddenFrom(world, foe, me.team)) continue;
      const { target, end, sk } = planArt(world, me, skill.slot, null, true);
      if (target && target.hp <= target.maxHp / 2 && !(target.shieldTimer > sk.dashDur) &&
          inside(target, end, sk.radius)) return '再扑';
      break;
    }
  }
  if (id === 'warden_e' || id === 'longevity_e') {
    const reach = evolvedArt(skill, getMechTier(me)).teamRadius;
    for (const ally of world.mechs || []) {
      if (ally.team !== me.team || ally.dead || !inside(me, ally, reach)) continue;
      if (id === 'warden_e' && ally !== me && ally.combatDelay > 0) return '护阵';
      if (id === 'longevity_e' && ally.hp < ally.maxHp * .42) return '护命';
    }
  }
  return '';
}

// Reuse the tap plan, including intervening walls and visible blockers.
// No hint from a concealed or invulnerable opponent.
function wetContact(world, local, skill) {
  let plan;
  for (const enemy of world.mechs || []) {
    if (enemy.team === local.team || isMechIntangible(enemy)) continue;
    const reach = (skill.dashDist || skill.range || 0) + skill.radius;
    if (Math.hypot(enemy.x - local.x, enemy.y - local.y) > reach ||
        hiddenFrom(world, enemy, local.team) || !isOnWater(world, enemy, null, local.team)) continue;
    plan ||= planArt(world, local, skill.slot, null, true);
    const hits = point => !(enemy.shieldTimer > (point.delay || skill.dashDur || 0)) &&
      artContacts(enemy, plan.sk.radius, point, plan.lines);
    if (plan.end ? hits(plan.end) : plan.points.some(hits)) return true;
  }
  return false;
}

// Trade the icon for one short, actionable cue inside the same button.
// The original name, key, hit box and cooldown all remain in place.
export function skyCue(world, local, skill) {
  if (skill.id === 'sniper_q' && canFlyOverWall(world, local, skill)) return '越墙';
  if (skill.id === 'sniper' && world.mechs) {
    const target = salvoTarget(world, local, getSkillAimSpec(local, 2, world).range, true);
    if (target && (target.voltStunTimer > 0 || isOnWater(world, target, null, local.team))) return '拉回';
  }
  if (skill.id === 'blaze_e' && world.mechs) {
    const { angle } = planCast(world, local, skill);
    if (fireSteps(world, local, skill, angle).some(p => dryReeds(world, p, local.team))) return '烧草';
  }
  if (skill.id === 'stone_q' && world.openPasses && MOUNTAIN_PASSES.some(pass =>
    (world.openPasses & pass.bit) && Math.hypot(pass.x - local.x, pass.y - local.y) <= skill.range &&
    world.hasSight?.(local.team, pass) && !world.mechs.some(m => !m.dead &&
      !hiddenFrom(world, m, local.team) && blocksRepair(pass, m)))) return '补山';
  if (skill.id === 'stone_q') {
    const gap = gapAt(world, local, local.team, skill.range);
    if (gap) return gap.artId === 'notch' ? '补梁' : '补堤';
  }
  if (skill.id === 'stone' && world.zones?.length) {
    for (const bar of world.zones) {
      if (bar.artId !== 'sandbar' || !inside(local, bar, skill.range) ||
          world.hasSight?.(local.team, bar) === false) continue;
      const aim = Math.atan2(bar.y - local.y, bar.x - local.x);
      const crossing = planArt(world, local, skill.slot, aim, true).crossing;
      if (!crossing) continue;
      const middle = crossing.stones[1];
      const reach = riverReach(middle.x, middle.y);
      return reach && (world.dryBanks | reach) === 3 ? '合龙' : reach ? '筑堤' : '架桥';
    }
  }
  if (skill.id === 'stone_e' && world.zones?.some(z => z.kind === 'bank')) {
    const { target, end } = planArt(world, local, skill.slot, null, true);
    if (target && target.life > skill.dashDur && zoneContains(target, end)) return '石盾';
  }
  if (skill.id === 'drought_e' && wetContact(world, local, skill)) return '蒸伤';
  if (skill.id === 'flood_q' && wetContact(world, local, skill)) return '水盾';
  if (skill.id === 'venom_e' && wetContact(world, local, skill)) return '强拉';
  if (skill.id === 'venom' && wetContact(world, local, skill)) return '增伤';
  if (skill.id === 'barrage_e') {
    const source = glideSource(world, local);
    return source === 'night' ? '夜飞' : source === 'water' ? '借水' : '';
  }
  if (skill.id === 'frost_q' && rainAt(world, local, local.team)) return '蓄水';
  if (skill.id === 'flood_e' && rainAt(world, planArt(world, local, 1, null, true).points[0] ?? local, local.team)) return '蓄水';
  if (skill.id === 'pulse_e' && !local.landing && rainAt(world, local, local.team) && !(local.skillCooldowns?.[0] > 0)) return '借雨';
  if (skill.id === 'pulse_q' && local.landing?.skill.id === 'pulse_e' && !local.landing.charged) return '接鼓';
  if (skill.id === 'frost_e' || skill.id === 'ghost_e' ||
      (skill.id === 'decoy_e' && world.decoys?.length)) return closePlay(world, local, skill);
  return followUp(world, local, skill);
}
