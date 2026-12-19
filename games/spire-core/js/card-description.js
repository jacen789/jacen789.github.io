/**
 * Describe a card with live effective values (structured parts for UI highlighting + plain string).
 */
export function buildCardDescription(spec, eff) {
  const fx = spec.effects;
  const parts = [];

  if (fx.thermalVent) {
    const dmg = eff.thermalDamage ?? 0;
    const blk = eff.thermalBlock ?? 0;
    parts.push({
      text: `每层过载对全体造成 ${fx.thermalVent.dmgPerCharge} 伤、获 ${fx.thermalVent.blockPerCharge} 格挡（当前全体 `,
      tone: 'normal',
    });
    parts.push({ text: `${dmg}`, tone: dmg > 0 ? 'boosted' : 'normal' });
    parts.push({ text: ' 伤 / ', tone: 'normal' });
    parts.push({ text: `${blk}`, tone: blk > 0 ? 'boosted' : 'normal' });
    parts.push({ text: ' 盾），过载减半。', tone: 'normal' });
    return parts;
  }

  if (fx.doubleBlock) {
    parts.push({ text: '当前格挡翻倍（立即 +', tone: 'normal' });
    parts.push({ text: `${eff.block ?? 0}`, tone: (eff.block ?? 0) > 0 ? 'boosted' : 'normal' });
    parts.push({ text: ' 格挡）。', tone: 'normal' });
    return parts;
  }

  if (fx.upgradeCombatAll) {
    parts.push({ text: '本场战斗中所有手牌、抽牌堆与弃牌堆卡牌临时升格(+)。', tone: 'normal' });
    return parts;
  }

  if (fx.block !== undefined || fx.chargeBlockPer) {
    parts.push({ text: '获得 ', tone: 'normal' });
    parts.push({ text: `${eff.block}`, tone: eff.blockState });
    parts.push({ text: ' 格挡', tone: 'normal' });
    if (fx.chargeBlockPer) {
      parts.push({ text: `（含过载×${fx.chargeBlockPer}）`, tone: 'muted' });
    }
    parts.push({ text: '。', tone: 'normal' });
  }

  if (fx.bodySlam) {
    parts.push({ text: '造成等同当前格挡的 ', tone: 'normal' });
    parts.push({ text: `${eff.damage}`, tone: eff.damageState });
    parts.push({ text: ' 点伤害。', tone: 'normal' });
  } else if (fx.finisherDamage) {
    parts.push({ text: '本回合每打出 1 张攻击牌造成 ', tone: 'normal' });
    parts.push({ text: `${eff.damage}`, tone: eff.damageState });
    parts.push({ text: ` 伤（当前 ${eff.hits} 次 = ${eff.totalDamage}）。`, tone: 'normal' });
  } else if (fx.damage !== undefined) {
    const scope = spec.target === 'all_enemies' ? '对全体敌人造成 ' : '造成 ';
    parts.push({ text: scope, tone: 'normal' });
    parts.push({ text: `${eff.damage}`, tone: eff.damageState });
    if ((eff.hits || 1) > 1) {
      parts.push({ text: `×${eff.hits}`, tone: eff.damageState });
    }
    parts.push({ text: ' 伤害', tone: 'normal' });
    if (fx.strMult && fx.strMult > 1) {
      parts.push({ text: `（力量×${fx.strMult}）`, tone: 'muted' });
    }
    if (fx.chargeDamagePer) {
      parts.push({ text: `（每层过载+${fx.chargeDamagePer}）`, tone: 'muted' });
    }
    parts.push({ text: '。', tone: 'normal' });
  }

  if (fx.vulnerable) {
    parts.push({
      text: `${spec.target === 'all_enemies' ? '全体' : '施加'} ${fx.vulnerable} 层易伤。`,
      tone: 'normal',
    });
  }
  if (fx.weak) {
    parts.push({
      text: `${spec.target === 'all_enemies' ? '全体' : '施加'} ${fx.weak} 层虚弱。`,
      tone: 'normal',
    });
  }
  if (fx.poison) {
    parts.push({ text: '施加 ', tone: 'normal' });
    parts.push({ text: `${eff.poison}`, tone: eff.poison > fx.poison ? 'boosted' : 'normal' });
    parts.push({ text: ' 层剧毒。', tone: 'normal' });
  }
  if (fx.poisonMult) {
    parts.push({ text: `使目标当前剧毒变为 ${fx.poisonMult} 倍。`, tone: 'normal' });
  }
  if (fx.addShivs) {
    parts.push({ text: `将 ${fx.addShivs} 张 0 费「影光短刃」加入手牌。`, tone: 'normal' });
  }
  if (fx.charge) {
    parts.push({ text: `获得 ${fx.charge} 层过载。`, tone: 'normal' });
  }
  if (fx.strength) {
    parts.push({ text: `获得 +${fx.strength} 力量。`, tone: 'normal' });
  }
  if (fx.dexterity) {
    parts.push({ text: `获得 +${fx.dexterity} 敏捷。`, tone: 'normal' });
  }
  if (fx.metallicize) {
    parts.push({ text: `回合结束自动获得 ${fx.metallicize} 格挡。`, tone: 'normal' });
  }
  if (fx.barricade) {
    parts.push({ text: '回合开始时格挡不再清零。', tone: 'normal' });
  }
  if (fx.poisonPerTurn) {
    parts.push({ text: `每回合开始对全体施加 ${fx.poisonPerTurn} 层剧毒。`, tone: 'normal' });
  }
  if (fx.shivBonus) {
    parts.push({ text: `所有「影光短刃」伤害 +${fx.shivBonus}。`, tone: 'normal' });
  }
  if (fx.chargePerTurn) {
    parts.push({ text: `每回合开始自动获得 +${fx.chargePerTurn} 层过载。`, tone: 'normal' });
  }
  if (fx.echoPerTurn) {
    parts.push({ text: `每回合打出的第 1 张攻击/技能牌触发两次。`, tone: 'normal' });
  }
  if (fx.energy) {
    parts.push({ text: `获得 +${fx.energy} 能量。`, tone: 'normal' });
  }
  if (fx.nextTurnEnergy) {
    parts.push({ text: `下回合额外 +${fx.nextTurnEnergy} 能量。`, tone: 'normal' });
  }
  if (fx.draw) {
    parts.push({ text: `抽 ${fx.draw} 张牌。`, tone: 'normal' });
  }
  if (fx.cleanse) {
    parts.push({ text: '清除自身易伤/虚弱。', tone: 'normal' });
  }
  if (fx.heal) {
    parts.push({ text: `回复 ${fx.heal} HP。`, tone: 'normal' });
  }
  if (spec.exhaust) {
    parts.push({ text: '消耗。', tone: 'muted' });
  }

  return parts;
}
