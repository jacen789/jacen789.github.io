import { HEAD_R, HERO_ROSTER } from '../core/constants.js';
import { inTowerRing } from '../core/lanes.js';
import { pointToSegmentDistSq } from '../core/math.js';
import { planArt } from '../core/art-targets.js';
import { dashEnd, dashRange } from '../core/valley.js';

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

function incoming(unit, threats) {
  let first;
  for (const enemy of threats.enemies) {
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
  return first;
}

// Read a visible tell for a beat. Reserve one ready counter, but keep
// walking and attacking. If walking clears the footprint, spend nothing.
export function readCounter(world, unit, threats, state, warned) {
  const now = world.simTime;
  const hit = incoming(unit, threats);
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
  if (!hit.rain && kit[1].shieldDur && !kit[1].dashDist && cd[1] <= 0) {
    return hit.time > .22 ? { reserve: 1 } : { skill2: true, angle: unit.angle, throttle: 0, reason: '听势护身' };
  }
  const slot = kit.findIndex((sk, i) => i < 2 && sk.dashDist && cd[i] <= 0);
  if (slot < 0) return;
  const sk = kit[slot];
  if ((hit.active && !hit.locked) || hit.time > (sk.dashDur || .28) + (sk.windup || 0) + .08) return { reserve: slot };
  const distance = dashRange(world, unit, sk);
  for (const offset of hit.active ? [0, Math.PI] : [0, .62, -.62, 1, -1]) {
    const angle = hit.angle + offset;
    const end = sk.aim ? planArt(world, unit, slot, angle, true, distance).end
      : dashEnd(world, unit, angle, distance, sk, true);
    if (!end || warned(end, threats) || (hit.radius && Math.hypot(hit.x - end.x, hit.y - end.y) < hit.radius + HEAD_R) ||
        world.structures?.some(s => !s.destroyed && s.team !== unit.team && inTowerRing(s, end)) ||
        threats.enemies.some(e => e.id !== hit.id && !e.intangible && Math.hypot(e.x - end.x, e.y - end.y) < 120)) continue;
    return { angle, reason: '避开蓄势', ['skill' + (slot + 1)]: true,
      ['skillAim' + (slot + 1)]: angle, ['skillDistance' + (slot + 1)]: distance };
  }
}
