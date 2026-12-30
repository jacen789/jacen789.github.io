import { ARENA_NEUTRAL_CAMPS, ARENA_OBSTACLES, WORLD_W, WORLD_H } from './config.js';

// Look in from the clearing, outside the largest alert boundary.
// The hero can still step forward, use skills or start a real fight.
export const OBSERVATION_SITES = {
  blue_buff: [137, 165, 0],
  red_buff: [152, 152, 3],
  flood_ape: [152, 152, 1],
  earth_boar: [-186, 108, 0],
  tyrant: [100, 193, 3],
  overlord: [-100, -193, 0],
  heluo: [220, -10, 2],
};

export const viewingOrder = Object.keys(OBSERVATION_SITES);
export function observationKind(name) {
  if (name === '1') return viewingOrder[0];
  return ARENA_NEUTRAL_CAMPS.find(c => c.name === name && viewingOrder.includes(c.kind))?.kind;
}

// The flowers light the ground around the trunks, not the displaced
// silhouette of the canopy. Both banks belong to the same world plane.
export const BLOOM_RADIUS = 140;
export const MIGU_TREES = [10, 11, 14, 15, 26, 27, 42, 43].map(id => {
  const { x, y } = ARENA_OBSTACLES[id];
  return { x, y };
});

export function inBloomLight(point) {
  for (const tree of MIGU_TREES) {
    const dx = point.x - tree.x, dy = point.y - tree.y;
    if (dx * dx + dy * dy <= BLOOM_RADIUS ** 2) return true;
  }
  return false;
}

// Points are in the local player's drawing of the valley. The headwater
// is a single tree on that drawing. The inland outcrops occur in pairs.
export const LANDMARKS = {
  mulberry: {
    name: '汤谷', x: 102, y: 95, bearing: -2.77, reach: 460,
    book: '海外东经', quote: '汤谷上有扶桑，十日所浴……九日居下枝，一日居上枝。',
    seek: '到瀑布左岸，沿树枝数一数。等到黎明，看看哪一轮最先亮起来。',
    hint: '数数扶桑上的太阳',
  },
  jade: {
    name: '青丘', x: 806, y: 1542, bearing: 2.24, reach: 570, twin: true,
    book: '南山经', quote: '青丘之山，其阳多玉，其阴多青雘。',
    seek: '向阳面露白玉，阴面是青绿色的矿。循着落羽找灌灌。换夫诸，雷雨时点 F 破山。看水从哪里来，雨歇又往哪里去。',
    hint: '听灌灌幼鸟应声',
  },
  grove: {
    name: '招摇', x: 1590, y: 613, bearing: .92, reach: 525, twin: true,
    book: '南山经', quote: '有木焉，其状如榖而黑理，其华四照，其名曰迷穀，佩之不迷。',
    seek: '低头看细叶青花的祝余，再抬头找黑纹金枝的迷穀。在雨歇后的草丛旁停一会儿，再试着惊起流萤。',
    hint: '等夜里迷穀花亮',
  },
  crag: {
    name: '章莪', x: 822, y: 2191, bearing: .59, reach: 392, twin: true,
    book: '西山经', quote: '章莪之山，无草木，多瑶碧。',
    seek: '红褐石缝里长着青碧的玉。狰和毕方都出自这座山。走兽和飞鸟经过碎石，声音有何不同？换夔，点 E 后立刻点 Q 震开金纹。走出缺口，换精卫点 Q 补墙。',
    hint: '听脚下碎石响',
  },
  ford: {
    name: '弱水', x: 1680, y: 1758, bearing: .28, reach: 405,
    book: '大荒西经', quote: '其下有弱水之渊环之。',
    seek: '沿河找白石和浅沟。试试在水里和岸上各出一招，再用自己造的水、土或者旱地改变落点。',
    hint: '下水和上岸各试一招',
  },
  bend: {
    name: '河湾', x: 2496, y: 2205, bearing: 2.46, reach: 373, twin: true,
    book: '北山经', quote: '其中多何罗之鱼，一首而十身，其音如吠犬。',
    seek: '先找浅沟，等雨水漫过白石。雨刚停时，顺着水路看何罗鱼能不能游进潭里。',
    hint: '雨歇去浅沟看鱼',
  },
};

export const RANGE_NAMES = Object.keys(LANDMARKS);

export function landmarkAt(x, y) {
  let nearest = null;
  let distance = Infinity;
  for (const key of RANGE_NAMES) {
    const site = LANDMARKS[key];
    let dx = x - site.x, dy = y - site.y;
    let d = dx * dx + dy * dy;
    if (site.twin) {
      dx = WORLD_W - x - site.x;
      dy = WORLD_H - y - site.y;
      d = Math.min(d, dx * dx + dy * dy);
    }
    if (d < site.reach ** 2 && d < distance) {
      nearest = key;
      distance = d;
    }
  }
  return nearest;
}


// The two bare screes sit inside the green banks, away from the lanes.
export function onScree(x, y) {
  if (x + y > WORLD_W) { x = WORLD_W - x; y = WORLD_H - y; }
  return ((x - 830) * 1.04) ** 2 + (y - 2290) ** 2 < 365 ** 2 && x + y < WORLD_W - 205;
}
