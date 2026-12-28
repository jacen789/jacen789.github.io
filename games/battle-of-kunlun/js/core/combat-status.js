import {
  FANG_SECONDS, HERO_ROSTER, MOBA_BUFF_CONFIG, SKILL_CONFIG, SKILL_TYPES, WILD_BLESSING_SECONDS,
} from './constants.js';
import { hiddenFrom } from './team-sight.js';

const bonus = factor => Math.round((factor - 1) * 100) + '%';
const loss = factor => Math.round((1 - factor) * 100) + '%';
const { tyrantDmgMult, tyrantSpeedMult, strideSpeedMult, wingCdRateMult } = MOBA_BUFF_CONFIG;
const effects = [
  // A quick decision about the next hit takes precedence over a long buff.
  { key: 'woundTimer', name: '重伤', duration: 2.5, color: '#ff9789', mark: '伤',
    detail: '受到的治疗减少 ' + loss(SKILL_CONFIG.woundHealMult) },
  { key: 'graceTimer', name: '延年', duration: 2.4, color: '#ffdc74', mark: '生', detail: '抵住一次致命伤' },
  { key: 'shieldTimer', name: '护盾', duration: 5.5, color: '#96daff', mark: '盾', detail: '抵挡伤害' },
  { key: 'ghostTimer', name: '虚化', duration: 4, color: '#d6bcff', mark: '虚', detail: '能看见，暂时无法选中，可穿身' },
  { key: 'voltStunTimer', name: '减速', duration: 1, color: '#aee8fd', mark: '缓', detail: '移速降低，恢复可解除' },
  { key: 'recoverTimer', name: '恢复', duration: 3.5, color: '#63e793', mark: '+', detail: '持续回复生命' },
  { key: 'spawnProtectTimer', name: '保护', duration: 2, color: '#b1dbff', detail: '暂时无法选中' },
  { key: 'hasteTimer', name: '加速', duration: 2, color: '#84f5e8', detail: '短时提高移速' },
  { key: 'overlordBuffTimer', name: '穷奇牙', duration: FANG_SECONDS, color: '#ffd268', mark: '牙',
    detail: '强化身旁的己方小兵' },
  { key: 'tyrantBuffTimer', name: '烛龙', duration: 40, color: '#ffbd58',
    detail: '伤害 +' + bonus(tyrantDmgMult) + '，移速 +' + bonus(tyrantSpeedMult) },
  { key: 'blueBuffTimer', name: '回气', duration: WILD_BLESSING_SECONDS, color: '#69c9ff',
    detail: '持续回血，冷却恢复 +' + bonus(wingCdRateMult) },
  { key: 'redBuffTimer', name: '疾行', duration: WILD_BLESSING_SECONDS, color: '#ffbc68',
    detail: '移速 +' + bonus(strideSpeedMult) },
];

const publicMarks = ['ghostTimer', 'graceTimer', 'shieldTimer', 'woundTimer',
  'voltStunTimer', 'overlordBuffTimer', 'recoverTimer'].map(key => effects.find(e => e.key === key));

// Keep private skill clocks off enemy nameplates and out of the public list.
export const OWN_EFFECTS = [...effects, ...Object.values(SKILL_TYPES)
  .filter(meta => !meta.aim && !effects.some(e => e.key === meta.id + 'Timer'))
  .map(meta => ({ key: meta.id + 'Timer', name: meta.name, color: meta.color, duration: meta.duration }))];

export function activeEffect(unit, effect) {
  if (!(unit[effect.key] > 0)) return false;
  if (effect.key === 'voltStunTimer') return !(unit.ghostTimer > 0);
  return true;
}

export function publicMark(unit) {
  if (!unit || unit.dead || unit.spawnProtectTimer > 0) return null;
  for (const effect of publicMarks) if (activeEffect(unit, effect)) return effect;
  return null;
}

export function timeLeft(seconds) {
  return seconds >= 10 ? String(Math.ceil(seconds)) : (Math.ceil(seconds * 10) / 10).toFixed(1);
}

export function visibleStatuses(world) {
  const local = world.getLocalMech();
  const rows = [];
  if (!local) return rows;
  for (const unit of world.mechs) {
    if (!unit || unit.dead || hiddenFrom(world, unit, local.team)) continue;
    const isLocal = unit === local;
    const allied = unit.team === local.team;
    for (const effect of effects) {
      if (!activeEffect(unit, effect)) continue;
      const charges = Math.max(1, unit.shieldCharges || 0);
      const detail = effect.key === 'shieldTimer'
        ? (unit.ownSkill === 'shield' ? '挡伤并反弹直射飞弹' : '抵挡伤害') + ' ×' + charges
        : effect.detail;
      rows.push({
        side: allied ? 'ally' : 'enemy', isLocal, hero: HERO_ROSTER[unit.heroIdx]?.name || '神兽',
        effect, detail, time: timeLeft(unit[effect.key]),
      });
    }
  }
  return rows.sort((a, b) => Number(b.isLocal) - Number(a.isLocal) ||
    Number(b.side === 'ally') - Number(a.side === 'ally'));
}
