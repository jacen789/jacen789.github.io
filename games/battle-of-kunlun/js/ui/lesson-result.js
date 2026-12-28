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
  // The payoff can be room to escape or a friend still standing. A
  // damage total alone can't tell whether a disengage actually worked.
  if (subject === 'counter' || subject === 'special') {
    const beforeGap = Math.hypot(before.x - before.foeX, before.y - before.foeY);
    const gap = Math.hypot(pilot.x - rival.x, pilot.y - rival.y);
    const space = Math.round(gap - beforeGap);
    if (skill === 'barrage' && fan) {
      const travel = space > 0 ? '拉开 ' + space : '飞出 ' + moved;
      return travel + ' · Q 中 ' + (fan.get(rival.id) || 0) + ' 箭';
    }
    if (skill === 'stone' && moved && pilot.featHits) return '撤出 ' + moved + ' · 取盾';
    if (skill === 'ghost' && subject === 'counter') return '退 ' + moved + ' · 中 ' + hits + ' 刃';
    if (skill === 'decoy' && subject === 'counter' && enemy &&
        (rival.x - before.foeX) * (pilot.team ? -1 : 1) < 0) return '绕后推回 ' + enemy + ' 步';
    if (skill === 'hunt') {
      if (subject === 'counter' && pilot.featHits) return '截箭 · ' + hurt;
      if (subject === 'special' && hp > 0) return '回血 ' + hp + ' · ' + hurt;
    }
    if (skill === 'shield' && patient?.shieldTimer > 0 && patient.hp > before.allyHp) {
      return '同伴回血 ' + Math.round(patient.hp - before.allyHp) + ' · 有盾';
    }
    if (skill === 'flood' && hp > 0) return '回血 ' + hp + ' · ' + hurt;
    if (skill === 'quill' && space > 0) return '拉开 ' + space + ' · ' + hits + ' 击';
    if (skill === 'blaze' && pilot.featHits) return '足火爆开 · ' + hurt;
    if (enemy && !pilot.allyHealing && ['sniper', 'frost', 'venom', 'coil', 'warden', 'pulse'].includes(skill)) return push;
  }
  if (skill === 'shield' && subject === 'E' && pilot.featHits) return '反箭 · ' + hurt;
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
