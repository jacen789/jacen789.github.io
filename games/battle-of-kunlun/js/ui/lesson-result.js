import { isOnWater } from '../core/valley.js';

const distance = (unit, x, y) => Math.round(Math.hypot(unit.x - x, unit.y - y));

// Measure the exchange that just ran. The explanation stays true after
// moving a target, changing seals or tuning the simulation.
export function lessonResult(demo) {
  const { world, pilot, round, fan } = demo;
  const { rival, lesson, hits } = round;
  const { subject, before, patient } = lesson;
  const skill = pilot.ownSkill;
  const damage = Math.round(round.skill + round.basic);
  const moved = distance(pilot, before.x, before.y);
  const enemy = distance(rival, before.foeX, before.foeY);
  const hp = Math.round(pilot.hp - before.hp);
  const healed = '同伴回血 ' + Math.round(pilot.allyHealing || 0);
  const hurt = '伤害 ' + damage;
  const saved = patient && (patient.dead ? '同伴倒下' : '同伴剩 ' + Math.ceil(patient.hp) + ' 血');
  const push = enemy ? ((rival.x - before.foeX) * (pilot.team ? -1 : 1) > 0 ? '推远 ' : '拉近 ') + enemy + ' 步' : '没有移动';
  if (subject === 'trait') {
    switch (skill) {
      case 'frenzy': case 'greed': case 'dance': return healed;
      case 'shield': return hits ? '反箭打掉 ' + damage + ' 血' : '没反弹 · 自损 ' + Math.abs(hp);
      case 'ghost': return '命中 ' + hits + ' 道尾刃';
      case 'decoy': case 'frost': case 'coil': case 'sniper': return push;
      case 'warden': return '同伴移位 ' + distance(patient, before.allyX, before.allyY) + ' 步';
      case 'flood': return '自己回血 ' + Math.max(0, hp);
      case 'barrage': return '飞出 ' + moved + ' 步';
      case 'stone': return pilot.featHits ? '落地有护盾' : '落地没有护盾';
      case 'hunt': return pilot.skillCooldowns[0] > 0 ? '虎搏仍在冷却' : '虎搏可以再用';
      case 'longevity': return saved;
      case 'quill': return hits + ' 次命中 · ' + hurt;
      default: return hurt;
    }
  }
  if (skill === 'longevity' && subject === 'E') return saved;
  if (skill === 'longevity' && patient?.graceTimer > 0) return healed + ' · 仍有延年';
  if (skill === 'frost' && subject === 'F') return isOnWater(world, pilot) ? '脚下已有积水' : '脚下是干地';
  if (skill === 'hunt' && subject === 'E') return pilot.featHits ? '御兵截住来箭' : '没能截住来箭';
  if (skill === 'ghost' && subject === 'F' && hits) return '穿身命中 · ' + hurt;
  if (skill === 'ghost' && subject === 'E') return hits + ' 刃 · ' + hurt;
  if (fan) return 'Q 射中 ' + (fan.get(rival.id) || 0) + ' 箭';
  if (pilot.allyHealing > 0) return healed;
  if (patient?.shieldTimer > 0) return '同伴已有护盾';
  if (moved && (!hits || subject === 'E' && skill === 'barrage')) return '移动 ' + moved + ' 步';
  if (enemy && hits === 1) return push;
  return hits + ' 击 · ' + hurt;
}
