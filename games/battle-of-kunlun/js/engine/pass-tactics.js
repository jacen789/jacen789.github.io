import { HEAD_R, getHeroKit } from '../core/constants.js';
import { acrossPass, blocksRepair, MOUNTAIN_PASSES, passSide, seamAt } from '../core/mountain-passes.js';
import { lineBlockedByWalls } from '../core/math.js';
import { planArt, wetSeam } from '../core/art-targets.js';
import { dashEnd } from '../core/valley.js';

const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const angleTo = (a, b) => Math.atan2(b.y - a.y, b.x - a.x);

// Estimate the least distance around either original end. The planned
// route must cross the fault, and there must be space on the other side.
function usefulCut(world, unit, goal, pass) {
  if (world.obstacles?.[pass.wall.id] !== pass.wall || distance(unit, pass) > 270) return false;
  const near = passSide(pass, unit), far = passSide(pass, goal);
  if (near * far >= 0 || Math.abs(far) < 90 || Math.abs(near) < 48) return false;
  const lip = acrossPass(pass, Math.sign(near) * 56);
  const exit = acrossPass(pass, Math.sign(far) * 96);
  if (lineBlockedByWalls(unit.x, unit.y, lip.x, lip.y, world.obstacles, HEAD_R)) return false;
  if (world.structures?.some(s => !s.destroyed && s.team !== unit.team &&
    distance(s, exit) < s.attackRange + 55)) return false;
  if (world.mechs.some(m => m.team === unit.team && m !== unit && !m.dead && distance(m, exit) < 85)) return false;
  const edge = Math.hypot(pass.wall.x2 - pass.x, pass.wall.y2 - pass.y) + pass.wall.r + HEAD_R;
  const around = side => {
    const corner = acrossPass(pass, 0, side * edge);
    return distance(unit, corner) + distance(goal, corner);
  };
  return Math.min(around(1), around(-1)) - distance(unit, pass) - distance(pass, goal) > 82;
}

// An independent bot may spend movement on a shortcut. Never commit
// a human's abilities, jump into a live tower or set up under attack.
export function openShortcut(world, unit, strategy, threats) {
  const { target: goal, blockedByWall, nearestOppDist } = strategy;
  const drum = unit.ownSkill === 'pulse';
  if (unit.kind !== 'bot' || !(drum || unit.ownSkill === 'flood') || !unit.skillCooldowns) return;
  const [q, e, f] = unit.skillCooldowns;
  if (drum && unit.landing?.skill.id === 'pulse_e' && (unit.landing.charged || q <= 0) &&
      seamAt(world, unit.landing, false)) {
    return { angle: unit.angle, skill1: !unit.landing.charged, throttle: 0, target: goal, reason: '合鼓开山' };
  }
  if (!goal || !blockedByWall || goal.inPosition || goal.kind === 'fountain' ||
      strategy.kiting || unit.dashTimer > 0 || unit.voltStunTimer > 0 ||
      nearestOppDist < 365 || threats.bossAoes.length || threats.sniperRays.length || threats.arrows.length) return;
  if (!drum && f > 0) {
    const wave = world.zones?.find(z => z.caster === unit && z.contact && z.delay > 0);
    if (wave && usefulCut(world, unit, goal, wave.contact.pass)) {
      return { angle: angleTo(unit, wave.contact.pass), throttle: 0, target: goal, reason: '等水破壁' };
    }
    return;
  }
  if (drum ? q > 0 || e > 0 : goal.kind !== 'defend_tower' && goal.kind !== 'defend_base') return;
  if (drum && unit.combatDelay > 0) return;
  const pass = MOUNTAIN_PASSES.find(p => usefulCut(world, unit, goal, p));
  if (!pass) return;
  const angle = angleTo(unit, pass);
  const plan = { target: goal, angle, throttle: 0 };
  if (drum) {
    const sk = getHeroKit(unit.heroIdx)[1];
    const reach = Math.min(sk.dashDist, distance(unit, pass) + 56);
    const end = dashEnd(world, unit, angle, reach, sk);
    if (seamAt(world, end, false) !== pass) {
      if (distance(unit, pass) > sk.dashDist) {
        return { ...plan, throttle: 1, reason: '靠近石脉' };
      }
      return;
    }
    return { ...plan, skill2: true, skillAim2: angle, skillDistance2: reach, reason: '跃向石脉' };
  }
  // Only spend the stag's long cooldown for an urgent defence. A spring
  // needs to hit the bank first. Recheck the water before starting F.
  const spring = world.zones.find(z => z.caster === unit && z.artId === 'flood_e' && distance(z, pass) < 68);
  // E itself starts the combat clock. Don't mistake the spring just
  // placed at the seam for an interruption by an opponent.
  if (unit.combatDelay > 0 && !spring) return;
  const wave = planArt(world, unit, 2, angle);
  const contact = wave.points.at(-1)?.contact;
  if (contact?.pass !== pass) return;
  if (wetSeam(world, contact)) return { ...plan, phase: true, ultAim: angle, reason: '冲开山口' };
  if (e <= 0) return { ...plan, skill2: true, skillAim2: angle, skillDistance2: distance(unit, pass), reason: '引泉浸石' };
  if (spring?.delay > 0) {
    return { ...plan, reason: '候涌泉' };
  }
}

// Use only a pursuer already seen by the team. Keep moving to safety
// and don't cut off allies who have yet to complete the same retreat.
export function closeBehind(world, unit, threat) {
  if (!world.openPasses || unit.ownSkill !== 'stone' || unit.kind !== 'bot' ||
      !threat || threat.intangible || threat.dist > 410 || unit.skillCooldowns[0] > 0 ||
      unit.dashTimer > 0 || unit.voltStunTimer > 0) return;
  for (const pass of MOUNTAIN_PASSES) {
    if (!(world.openPasses & pass.bit) || distance(unit, pass) > 215 || distance(threat, pass) > 280) continue;
    const side = passSide(pass, unit);
    if (side * passSide(pass, threat) >= 0 || blocksRepair(pass, unit) || blocksRepair(pass, threat)) continue;
    if (lineBlockedByWalls(unit.x, unit.y, threat.x, threat.y, world.obstacles, HEAD_R)) continue;
    if (world.mechs.some(m => m !== unit && !m.dead && m.team === unit.team && distance(m, pass) < 304 &&
      (blocksRepair(pass, m) || passSide(pass, m) * side < 0))) continue;
    return { skill1: true, skillAim1: angleTo(unit, pass), skillDistance1: distance(unit, pass), reason: '补山断追' };
  }
}
