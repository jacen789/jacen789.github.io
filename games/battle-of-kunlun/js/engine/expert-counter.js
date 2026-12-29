import { HEAD_R, HERO_ROSTER } from '../core/constants.js';
import { inTowerRing } from '../core/lanes.js';
import { lineBlockedByWalls, pointToSegmentDistSq } from '../core/math.js';
import { planArt } from '../core/art-targets.js';
import { dashEnd, dashRange, isOnWater, zoneContains } from '../core/valley.js';

// A healthy hunter can trade one hit to stay in reach. A second
// visible attacker, an invulnerable target or a stun changes that bet.
function keepPressure(unit, enemy, warning, threats) {
  if (warning.stuns || unit.hp < unit.maxHp * .68 || enemy.intangible || enemy.shield ||
      threats.enemies.some(other => other !== enemy && !other.intangible && other.dist < 440)) return false;
  if (warning.rain) return true;
  if (unit.role !== 'assassin') return false;
  const kit = HERO_ROSTER[unit.heroIdx].skills;
  const cooldowns = unit.skillCooldowns;
  for (let slot = 0; slot < 2; slot++) {
    const art = kit[slot];
    if (cooldowns[slot] > 0 || !art.dashDist || enemy.dist > art.dashDist) continue;
    if (art.impact && art.dmg > 0) return true;
    // A shade may cross the caster instead of jumping out of reach.
    if (art.kind === 'stealth_dash' && art.ghostDur > warning.time && cooldowns[1] > 0) return true;
  }
  return false;
}

// Test the front of an actual missile, not the infinite line of its aim.
// Cover, the end of the flight, and a wave already past the unit are safe.
function crossing(world, unit, arrow) {
  const { shot, stream, x, y } = arrow;
  if (!shot && !stream) return;
  const skill = shot || stream.skill;
  if (!(skill.slowDur >= .5 || skill.push || skill.dmg >= unit.hp || skill.drainCd)) return;
  if (world.hasSight?.(unit.team, { x, y }) === false) return;
  const dx = arrow.nx2 - x, dy = arrow.ny2 - y;
  const length = Math.hypot(dx, dy);
  if (!length) return;
  const ux = dx / length, uy = dy / length;
  const side = (unit.x - x) * uy - (unit.y - y) * ux;
  const radius = (skill.radius || skill.r || 11) + HEAD_R;
  if (Math.abs(side) >= radius) return;
  const dist = (unit.x - x) * ux + (unit.y - y) * uy - Math.sqrt(radius ** 2 - side ** 2);
  const left = stream?.remaining ?? ((shot.stopDist ?? shot.maxRange ?? length) - (shot.dist || 0));
  if (dist <= 0 || dist > length || dist > left) return;
  if (shot && !shot.wallPierce && lineBlockedByWalls(x, y, x + ux * dist, y + uy * dist, world.obstacles || [], skill.radius)) return;
  return { id: shot || stream, time: dist / (skill.speed || 740), active: true, locked: true,
    angle: Math.atan2(uy, ux) + Math.PI / 2 };
}

function incoming(world, unit, threats) {
  let first;
  for (const enemy of threats.enemies) {
    // The long hook hits immediately when released. Read a visible,
    // facing wind-up only, never the player's future input.
    if (enemy.hook && enemy.winding > 0 && !enemy.frosted && enemy.dist > 0 &&
        (unit.x - enemy.x) * enemy.dirX + (unit.y - enemy.y) * enemy.dirY > .94 * enemy.dist) {
      const time = Math.max(.035, .5 - enemy.winding);
      if (!first || time < first.time) first = { id: enemy.id, time, active: true, locked: true,
        angle: Math.atan2(enemy.dirY, enemy.dirX) + Math.PI / 2 };
    }
    const z = enemy.blast;
    if (z && enemy.dist < z.radius + HEAD_R && (!first || z.time < first.time) &&
        !keepPressure(unit, enemy, z, threats)) {
      first = { ...z, id: enemy.id, angle: Math.atan2(unit.y - z.y, unit.x - z.x) };
    }
  }
  for (const r of threats.sniperRays) {
    if (!r.active || !(r.time > 0) || (first && r.time >= first.time) ||
        pointToSegmentDistSq(unit.x, unit.y, r.x1, r.y1, r.x2, r.y2) >= (r.w - 17) ** 2) continue;
    first = { ...r, id: r.owner, angle: Math.atan2(r.y2 - r.y1, r.x2 - r.x1) + Math.PI / 2 };
  }
  for (const zone of threats.bossAoes || []) {
    const { source, tell, x, y } = zone;
    const time = source?.aoeWindup ?? tell?.delay;
    const radius = source ? source.aoeRadius || 165 : zone.r + HEAD_R;
    if (!(time > 0) || (first && time >= first.time) || Math.hypot(unit.x - x, unit.y - y) > radius) continue;
    if (source && lineBlockedByWalls(x, y, unit.x, unit.y, world.obstacles || [])) continue;
    first = { id: source || tell, time, x, y, radius, angle: Math.atan2(unit.y - y, unit.x - x) };
  }
  for (const arrow of threats.arrows || []) {
    const hit = crossing(world, unit, arrow);
    if (hit && (!first || hit.time < first.time)) first = hit;
  }
  return first;
}

// Prefer a basic barrier. Some ults grant a shield directly in the
// executor. Save those for a wounded hero without a cheaper answer.
function barrier(kit, cd, unit) {
  return kit.findIndex((sk, i) => cd[i] <= 0 && !sk.dashDist &&
    (sk.shieldDur || (i === 2 && unit.hp <= unit.maxHp * .55 && ['shield', 'frenzy', 'blaze'].includes(sk.id))));
}


// Read a visible tell for a beat. Reserve one ready counter, but keep
// walking and attacking. If walking clears the footprint, spend nothing.
export function readCounter(world, unit, threats, state, warned) {
  const now = world.simTime;
  const hit = incoming(world, unit, threats);
  if (!hit) {
    state.tell = null;
    return;
  }
  let tell = state.tell;
  if (!tell || tell.id !== hit.id || tell.line !== hit.active || now - tell.last > .11 ||
      now < tell.last || hit.time > tell.left + .05) {
    tell = state.tell = { id: hit.id, line: hit.active, since: now };
  }
  tell.last = now;
  tell.left = hit.time;
  if (now - tell.since < .14 || unit.dashTimer > 0 || unit.voltStunTimer > 0 ||
      unit.ghostTimer >= hit.time || (!hit.rain && unit.shieldTimer >= hit.time) || unit.spawnProtectTimer >= hit.time) return;
  const kit = HERO_ROSTER[unit.heroIdx].skills;
  const cd = unit.skillCooldowns;
  const guard = hit.rain ? -1 : barrier(kit, cd, unit);
  if (guard >= 0) {
    if (hit.time > .22) return { reserve: guard };
    const key = guard === 2 ? 'phase' : 'skill' + (guard + 1);
    return { [key]: true, angle: unit.angle, throttle: 0, reason: '听势护身' };
  }
  const slot = kit.findIndex((sk, i) => i < 2 && sk.dashDist && cd[i] <= 0);
  if (slot < 0) return;
  const sk = kit[slot];
  if ((hit.active && !hit.locked) || hit.time > (sk.dashDur || .28) + (sk.windup || 0) + .08) return { reserve: slot };
  const distance = dashRange(world, unit, sk);
  const angles = (hit.active ? [0, Math.PI] : [0, .62, -.62, 1, -1]).map(offset => hit.angle + offset);
  // Dash shields depend on the actual landing. Never stand still waiting
  // for a water shield on dry land, or a stone shield far from a bank.
  if (sk.shieldDur && sk.wetHeal) {
    for (const enemy of threats.enemies) {
      if (!enemy.intangible && !enemy.shield && enemy.dist < distance && isOnWater(world, enemy)) {
        angles.unshift(Math.atan2(enemy.y - unit.y, enemy.x - unit.x));
      }
    }
  }
  let fallback;
  for (const angle of angles) {
    const end = sk.aim ? planArt(world, unit, slot, angle, true, distance).end
      : dashEnd(world, unit, angle, distance, sk, true);
    if (!end || warned(end, threats) || (hit.radius && Math.hypot(hit.x - end.x, hit.y - end.y) < hit.radius + HEAD_R) ||
        world.structures?.some(s => !s.destroyed && s.team !== unit.team && inTowerRing(s, end)) ||
        threats.enemies.some(e => e.id !== hit.id && !e.intangible && Math.hypot(e.x - end.x, e.y - end.y) < 120)) continue;
    const move = { angle, reason: '避开蓄势', ['skill' + (slot + 1)]: true,
      ['skillAim' + (slot + 1)]: angle, ['skillDistance' + (slot + 1)]: distance };
    if (!sk.shieldDur || (sk.wetHeal
      ? threats.enemies.some(e => !e.intangible && !e.shield && Math.hypot(e.x - end.x, e.y - end.y) <= sk.radius && isOnWater(world, e))
      : world.zones?.some(z => z.kind === 'bank' && (z.team === unit.team || z.team === -1) && zoneContains(z, end)))) return move;
    fallback ??= move;
  }
  return fallback;
}
