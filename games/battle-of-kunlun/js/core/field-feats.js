// These are readings of confirmed battle notes. A cast, a nearby effect
// or an attempt at the same technique is never enough to award a feat.
export const FIELD_FEATS = Object.freeze({
  echo: { icon: '⚡', name: '隔岸闻雷', desc: '夔的余雷沿水路击中鼓声范围外的对手', line: '余雷沿水击中圈外' },
  feather: { icon: '🪶', name: '一翎越山', desc: '蛊雕涉水出翎，越过山墙命中对手', line: '涉水穿墙命中' },
  scatter: { icon: '🐾', name: '一声惊群', desc: '驳扑中对手，同时惊散附近的小兵或野兽', line: '虎扑震开兽群' },
  mound: { icon: '⛰️', name: '借土归山', desc: '精卫借狸力拱出的土坡折返', line: '踏狸力土坡折返' },
  twig: { icon: '🌿', name: '衔木成堤', desc: '精卫在同一片水面垒出带有木枝的石堤', line: '再填同一片水' },
  lostLock: { icon: '☁️', name: '雾隐门前', desc: '借热雾断开开明门的锁定', line: '热雾截断追光' },
  reversal: { icon: '🌫️', name: '出雾破敌', desc: '借热雾藏身后出手击败对手', line: '藏身后反击得手' },
  ground: { icon: '🌊', name: '一地之差', desc: '借地形增伤，击败原本能扛住这一击的对手', line: '增伤破敌' },
});

export function fieldFeat(event, ground) {
  if (event === 'wetted' || event === 'dried') {
    return ground && ground.damage >= ground.hp && ground.normal < ground.hp ? 'ground' : null;
  }
  return event !== 'ground' && Object.hasOwn(FIELD_FEATS, event) ? event : null;
}

export function personalFeats(world, actor) {
  const result = new Set();
  if (!actor || actor.id !== world.localMechId || actor.kind === 'bot' || actor.aiAuto ||
      world.cinema || world.practice || world.soloBlessing || world.aiEnabled || world.usedAIThisRun) return result;
  for (const row of world.battleLogs?.[actor.team] || []) {
    if (row.kind !== 'note' || row.team !== actor.team || row.actor !== actor.heroIdx) continue;
    const key = fieldFeat(row.target, row.ground);
    if (key) result.add(key);
  }
  return result;
}
