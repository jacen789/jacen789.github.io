// Evidence left by an actual contact, in the short-lived stroke list.
// The renderer, clients and replay can paint it but never simulate it.
export const CUE_STYLES = Object.freeze([
  'slide', 'sink', 'trample', 'transfer', 'lostLock', 'spread', 'retaliation', 'reversal',
]);
export const CUE_LIMIT = 4;
export const CUE_LIFE = .82;
export const isFieldCue = arc => CUE_STYLES.includes(arc.style);

// Visibility at contact is irreversible. Recheck both ends on subsequent
// frames: a nearby effect or a later scout must not lift the first mask.
export function visibleCue(world, team, arc) {
  if (team !== 0 && team !== 1) return false;
  if (!(arc.witnesses & (1 << team))) return false;
  if (!world.hasSight) return true;
  return world.hasSight(team, { x: arc.x1, y: arc.y1 }) &&
    world.hasSight(team, { x: arc.x2, y: arc.y2 });
}

export function appendCue(arcs, style, x1, y1, x2, y2, witnesses, life = CUE_LIFE) {
  const arc = { style, x1, y1, x2, y2, witnesses, life, maxLife: CUE_LIFE };
  arcs.push(arc);
  return arc;
}

// The director and the editor name the same observed change. Only a
// completed turn earns a live line. The quieter ones need a fight in
// the frame and are best read on the second viewing.
export const TURNS = Object.freeze({
  reversal: { weight: 98, line: '白汽藏身 · 出雾破敌', lead: '藏身白汽', result: '出雾破敌' },
  lostLock: { weight: 92, line: '白汽漫门 · 追光已断', lead: '追光逼近', result: '借雾断锁' },
  unbrace: { weight: 88, line: '阵脚一散 · 门前无援', lead: '门前有援', result: '一撞解围' },
  spread: { weight: 68, line: '风送飞星 · 苇岸相燃', lead: '上风起火', result: '飞星点苇' },
  retaliation: { weight: 75, line: '误惊兽巢 · 反扑骤至', lead: '闯进巢边', result: '野兽回击' },
  ram: { weight: 70, line: '相撞未停 · 余势直抵硬壁', lead: '迎面相撞', result: '余势撞壁' },
  opening: { weight: 68, line: '穿丛而过 · 倒草开路', lead: '草深可藏', result: '一撞草伏' },
  transfer: { weight: 31, lead: '一击震退', result: '余势撞人' },
  trample: { weight: 23, lead: '草深可藏', result: '落地草伏' },
  slide: { weight: 22, lead: '脚下是湿泥', result: '一推滑远' },
  sink: { weight: 20, lead: '脚下是松沙', result: '沙阻退势' },
});
