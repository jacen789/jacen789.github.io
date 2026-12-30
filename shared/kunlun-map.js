export const VALLEY_MARGIN = 400;
export const WORLD_W = 3600;
export const WORLD_H = 3600;
export const TEAM_BLUE = 0;
export const TEAM_RED = 1;

// u follows the river NW -> SE, v is across it. Odd bends and even widths
// keep the two approaches identical under a half turn.
// The stone crossing sits upstream of the fish pool. Carry its bank
// profile around the bend, easing into both the lair and the cascade.
function channel(u) {
  const d = Math.abs(u);
  if (d < 1200 || d > 2490) return u;
  const t = Math.min(1, (d - 1200) / 415, (2490 - d) / 468);
  return u + Math.sign(u) * 85 * t * t * (3 - 2 * t);
}

export function riverBend(along) {
  const u = channel(along);
  return 65 * Math.sin(u / 205) + 24 * Math.sin(u / 91);
}

// The two pools have a broad shelf. Water then squeezes between the
// rock teeth at the lip. The renderer and the current use the same section.
function shoulder(v) {
  const t = Math.max(0, 1 - Math.abs(v));
  return t * t * (3 - 2 * t);
}

export function riverWidth(along) {
  const u = channel(along), d = Math.abs(along);
  const bank = 138 + 28 * Math.cos(u / 146) + 16 * Math.cos(u / 53);
  return bank + 27 * shoulder((d - 982) / 176) + 17 * shoulder((d - 1685) / 195)
    - 14 * shoulder((d - 1394) / 98);
}

function rise(n, from, to) {
  const t = Math.min(1, Math.max(0, (n - from) / (to - from)));
  return t * t * (3 - 2 * t);
}

// Both headwaters drain toward the central ford. Height is measured
// above the middle pool. A half turn exchanges the two watersheds.
export const RIVER_STEPS = Object.freeze([494, 1394, 2110]);

export function bedHeight(u) {
  const d = Math.abs(u);
  let h = d * .012;
  for (const lip of RIVER_STEPS) h += 27 * rise(d, lip - 85, lip + 85);
  return h;
}

export function groundHeight(x, y) {
  const u = (x + y - WORLD_W) * Math.SQRT1_2;
  const v = (y - x) * Math.SQRT1_2;
  const bank = Math.abs(v - riverBend(u)) - riverWidth(u);
  const slope = Math.abs(v);
  return bedHeight(u) + 16 * rise(bank, 0, 72) + 38 * rise(slope, 261, 446)
    + 59 * rise(slope, 584, 837) + 77 * rise(slope, 980, 1280) + 72 * rise(slope, 1440, 1690);
}

export function riverPoint(u, offset = 0, out = {}) {
  const v = riverBend(u) + offset;
  out.x = WORLD_W / 2 + (u - v) * Math.SQRT1_2;
  out.y = WORLD_H / 2 + (u + v) * Math.SQRT1_2;
  return out;
}

export function isInRiver(x, y) {
  const u = (x + y - (WORLD_W + WORLD_H) / 2) * Math.SQRT1_2;
  return Math.abs((y - WORLD_H / 2 - (x - WORLD_W / 2)) * Math.SQRT1_2 - riverBend(u)) <= riverWidth(u);
}

// The portal, minimap and fallback terrain trace the same closed shoreline.
const bankSteps = Math.ceil((Math.hypot(WORLD_W, WORLD_H) / 2 + 120) / 24);
export const RIVER_BANKS = Object.freeze([1, -1].flatMap(side =>
  Array.from({ length: 2 * bankSteps + 1 }, (_, i) => {
    const u = (i - bankSteps) * 24 * side;
    return Object.freeze(riverPoint(u, side * riverWidth(u)));
  })
));

// The two gates face the river bosses. IDs follow the map, never the camera.
export const ARENA_PORTALS = Object.freeze([
  Object.freeze({ id: 0, x: 1160, y: 995, r: 106, color: '#ffc063', lair: '烛龙' }),
  Object.freeze({ id: 1, x: WORLD_W - 1160, y: WORLD_H - 995, r: 106, color: '#50ebff', lair: '穷奇' }),
]);

export const ARENA_FOUNTAINS = Object.freeze([
  Object.freeze({ id: 0, team: TEAM_BLUE, x: 161, y: 3439, r: 140, healRate: 95, laserDmg: 65 }),
  Object.freeze({ id: 1, team: TEAM_RED, x: 3439, y: 161, r: 140, healRate: 95, laserDmg: 65 }),
]);

export const ARENA_BASES = Object.freeze([
  Object.freeze({
    id: 'blue_base',
    team: TEAM_BLUE,
    kind: 'base',
    name: '昆仑木禾',
    x: 377,
    y: 3223,
    r: 74,
    maxHp: 1200,
    attackRange: 310,
    attackDmg: 26,
    attackInterval: 0.95,
    regenRate: 6,
    healRate: 38,
  }),
  Object.freeze({
    id: 'red_base',
    team: TEAM_RED,
    kind: 'base',
    name: '昆仑木禾',
    x: 3223,
    y: 377,
    r: 74,
    maxHp: 1200,
    attackRange: 310,
    attackDmg: 26,
    attackInterval: 0.95,
    regenRate: 6,
    healRate: 38,
  }),
]);

// Lanes have one world-space identity. Only the displayed names change
// when a player starts in the north-east and looks down a rotated map.
export const LANES = Object.freeze(['mid', 'top', 'bottom']);
export function viewLane(lane, team) {
  if (!lane || team !== TEAM_RED || lane === 'mid') return lane;
  return lane === 'top' ? 'bottom' : 'top';
}

export function laneName(lane, team) {
  return ({ top: '上路', mid: '中路', bottom: '下路' })[viewLane(lane, team)] || '';
}

// Each side road joins two different approaches at the stone ford.
// A half-turn exchanges the teams and the lanes, keeping each wing intact.
const jade = [
  [286, 3223], [222, 3140], [214, 2540, 'high'], [310, 2260],
  [410, 2040], [426, 1770, 'inner'], [382, 1490], [240, 1156],
  [183, 936, 'outer'], [234, 688], [306, 534],
];
const grove = [
  [3223, 286], [3140, 210], [2840, 168], [2550, 226, 'high'],
  [2210, 352], [1808, 184, 'inner'], [1450, 218], [1160, 252],
  [940, 190, 'outer'], [675, 252], [544, 313],
];
const spine = [
  [790, 2810, 'high'], [1251, 2550, 'inner'], [1484, 2084, 'outer'], [1610, 1990],
];

function turn(steps) {
  return steps.map(([x, y, role]) => [WORLD_W - x, WORLD_H - y, role]);
}
const upper = [...jade, [405, 400], ...grove.slice().reverse()];
const roads = {
  mid: [...spine, ...turn(spine).reverse()],
  top: upper,
  bottom: turn(upper).reverse(),
};

function road(steps) {
  return measurePath([ARENA_BASES[0], ...steps.map(([x, y]) => ({ x, y })), ARENA_BASES[1]]);
}

// Worn tracks between the outer and high gates. The diagram and
// visibility graph share these corners. They carry neither wave nor
// siege rights, and the travel cost is still the actual ground distance.
const cliff = [[324, 1360], [155, 1435], [81, 1516], [79, 2014], [253, 2118], [360, 2150]];
const woods = [[1354, 230], [1354, 611], [1560, 571], [1740, 607], [1911, 752], [2013, 592], [2096, 310]];
export const RIDGE_TRAILS = Object.freeze([cliff, woods, turn(cliff), turn(woods)]
  .map(steps => measurePath(steps.map(([x, y]) => ({ x, y })))));

function measurePath(points) {
  let distance = 0;
  return Object.freeze(points.map(({ x, y }, i) => {
    if (i) distance += Math.hypot(x - points[i - 1].x, y - points[i - 1].y);
    return Object.freeze({ x, y, distance });
  }));
}

export const LANE_PATHS = Object.freeze(Object.fromEntries(LANES.map(lane => [lane, road(roads[lane])])));

// Front to back, in pairs related by a half-turn. Snapshots, the portal
// and objective selection use this same order.
const defenses = {
  outer: { name: '外门', r: 45, maxHp: 3000, attackRange: 265, attackDmg: 19 },
  inner: { name: '内门', r: 48, maxHp: 900, attackRange: 245, attackDmg: 21 },
  high: { name: '高地门', r: 52, maxHp: 780, attackRange: 245, attackDmg: 23 },
};

function towers(lane, role, px, py) {
  return [TEAM_BLUE, TEAM_RED].map(team => {
    const path = viewLane(lane, team);
    return Object.freeze({
      id: (team === TEAM_BLUE ? 'blue_' : 'red_') + path + '_' + role + '_turret',
      team, kind: 'turret', lane: path, role, ...defenses[role],
      x: team === TEAM_BLUE ? px : WORLD_W - px,
      y: team === TEAM_BLUE ? py : WORLD_H - py,
      attackInterval: .95,
    });
  });
}

// Each gate is a station on its road. Traversal order from the
// defending tree is the reverse of the stable wire order.
export const ARENA_TURRETS = Object.freeze(LANES.flatMap(lane =>
  roads[lane].filter(p => p[2]).slice(0, 3).reverse()
    .flatMap(([x, y, role]) => towers(lane, role, x, y))
));

// The stone verge is part of the road. Only the central road widens
// around its tower platforms. The terrain bake samples this profile.
const plazas = ARENA_TURRETS.filter(t => t.team === TEAM_BLUE && t.lane === 'mid')
  .map(t => Math.abs(t.x - t.y) * Math.SQRT1_2);
export const LANE_HALF_LIMIT = Object.freeze({ mid: 160, top: 96, bottom: 96 });

export function laneHalfWidth(lane, point) {
  return lane === 'mid' ? middleHalfWidth(point.x, point.y) : LANE_HALF_LIMIT[lane];
}

export function middleHalfWidth(x, y) {
  const along = Math.abs(x - y) * Math.SQRT1_2;
  let gap = Infinity;
  for (const position of plazas) gap = Math.min(gap, Math.abs(along - position));
  return Math.max(130, LANE_HALF_LIMIT.mid - gap * .2);
}

// Each row describes a pair of different features on the north-west
// half of the map, first Qingqiu, then Zhaoyao. Keep the slot order of
// the eight independent seams when rotating the two approaches.
export const EYE_HEIGHT = 48;

function walls(rows) {
  const result = [];
  function wall(x1, y1, x2, y2, r, height = 80) {
    result.push(Object.freeze({
      id: result.length, kind: 'wall', r, height, x1, y1, x2, y2,
      x: (x1 + x2) / 2, y: (y1 + y2) / 2,
    }));
  }
  const opposite = ([x, y, u, v, r, h]) => wall(WORLD_W - x, WORLD_H - y, WORLD_W - u, WORLD_H - v, r, h);
  for (const [a, b] of rows) {
    wall(...a);
    opposite(a);
    opposite(b);
    wall(...b);
  }
  return Object.freeze(result);
}

export const ARENA_OBSTACLES = walls([
  [[392, 2890, 502, 2814, 34], [2848, 410, 2810, 518, 34]],  // walls on the way out
  [[484, 852, 496, 1200, 34], [852, 484, 1200, 496, 34]],   // river seams
  [[685, 1560, 668, 1822, 23, 38], [1477, 496, 1720, 450, 34]], // banks of the two family dens
  [[832, 1260, 789, 1392, 35], [1210, 795, 1390, 834, 32]],
  [[1078, 2015, 1236, 1814, 47, 136], [1898, 1112, 2006, 1186, 23, 38]], // middle ramparts
  [[639, 730, 710, 850, 40, 136], [817, 700, 933, 719, 22, 38]], // two jaws of the lair
  [[789, 1392, 936, 1337, 33], [1390, 834, 1470, 986, 30]],
  [[480, 2410, 466, 2632, 34], [2450, 506, 2626, 544, 34]], // high ground
  [[654, 2160, 780, 2280, 42, 136], [2054, 980, 1898, 1112, 40, 136]], // scree and woods
  [[780, 2280, 1026, 2386, 32], [2159, 578, 2287, 815, 32]], // inland seams
  [[1061, 1693, 1082, 1477, 43, 136], [1690, 1062, 1615, 945, 32]],
  [[1226, 1632, 1336, 1522, 21, 38], [1632, 1226, 1522, 1336, 21, 38]],
  [[170, 1544, 164, 1966, 38, 136], [1842, 554, 1720, 450, 33]], // cliff path and grove hook
  [[123, 415, 152, 259, 38, 136], [325, 114, 480, 105, 21, 38]],    // outside of the ford
]);

// Slots follow the mountain relief sheet. A cut across an outer ridge
// can connect its watercourse to the road. The inner four stay upland.
export const PASS_WALL_IDS = Object.freeze([4, 5, 6, 7, 36, 37, 38, 39]);

// Stations run from the guardian pool to the reeds, with a shorter fork
// into the outer pass. Round banks keep the way clear of both abutments.
function branches(arm, cut) {
  const paths = [];
  for (let slot = 0; slot < 4; slot++) {
    const turn = slot === 1 || slot === 2;
    const swap = slot >= 2;
    function trace(stations) {
      return measurePath(stations.map(([x, y]) => {
        if (swap) [x, y] = [y, x];
        return turn ? { x: WORLD_W - x, y: WORLD_H - y } : { x, y };
      }));
    }
    const stem = trace(arm);
    const fork = trace(cut);
    const junction = stem.find(p => p.x === fork[0].x && p.y === fork[0].y);
    paths.push(Object.freeze({ points: stem, turn, swap, radius: 51, offset: 0, bit: 0 }),
      Object.freeze({ points: fork, turn, swap, radius: 38, offset: junction.distance,
        lip: fork[2].distance, bit: 1 << slot }));
  }
  return Object.freeze(paths);
}

export const RIVER_BRANCHES = branches([
  [904, 1016], [824, 1045], [767, 1084], [704, 1100], [643, 1146],
  [600, 1213], [548, 1282], [474, 1305], [414, 1299], [359, 1262],
], [
  [704, 1100], [647, 1055], [566, 1036], [490, 1026], [417, 1040], [355, 1011],
]);

// Leave the ford and both lairs calm. Narrow headraces only run
// between the shoulders of the rock. Their round ends stay in water.
function race(lip, radius, count, step) {
  return [1, -1].map(side => Object.freeze({
    points: measurePath(Array.from({ length: count }, (_, i) => riverPoint(side * (lip - step * i)))),
    radius,
  }));
}
export const RIVER_RACES = Object.freeze([
  ...race(1090, 72, 19, 46),
  ...race(RIVER_STEPS[1] + 24, 36, 6, 30),
  ...race(RIVER_STEPS[2] + 36, 42, 6, 31),
]);

// A stand of reeds can have multiple overlapping roots. Burning one
// removes that patch of cover only. The remaining roots stay in place.
const reeds = [
  [1562, 1674, 85], [260, 1390, 76],
  [1390, 260, 76], [710, 1962, 78],
  [1750, 2828, 78], [380, 372, 82],
  [422, 2221, 90], [2176, 284, 90],
  [359, 1248, 51], [1248, 359, 51],
  [511, 2142, 74], [578, 2056, 61],
  [648, 2014, 66], [1956, 703, 72],
  [2005, 598, 70], [2064, 493, 70],
  [157, 1424, 58], [1304, 301, 54],
  // Fruiting understorey on both approaches to each family. Keep the
  // den open and let the outer boughs meet the old stands of reeds.
  [850, 1757, 74, true], [794, 1872, 72, true],
  [947, 1483, 58, true], [791, 1515, 54, true],
  [1696, 730, 62, true], [1820, 746, 82, true],
  [1410, 649, 82, true], [1371, 514, 53, true],
];

export const ARENA_BUSHES = Object.freeze(reeds.flatMap(([x, y, r, wood = false], i) => [
  Object.freeze({ id: i * 2, x, y, r, wood }),
  Object.freeze({ id: i * 2 + 1, x: WORLD_W - x, y: WORLD_H - y, r, wood }),
]));

const bankCamps = Object.freeze([
  Object.freeze({
    id: 'blue_buff_0', kind: 'blue_buff', isBoss: false, name: '灌灌',
    x: 865, y: 1630, r: 26, maxHp: 196, firstSpawn: 0, respawnCd: 36, experience: 4, hasYoung: true,
    atkDmg: 8, atkRange: 210, atkInterval: 1.3, leashDist: 260, color: '#38bdf8', accent: '#bae6fd',
  }),
  Object.freeze({
    id: 'blue_buff_1', kind: 'blue_buff', isBoss: false, name: '灌灌',
    x: 2735, y: 1970, r: 26, maxHp: 196, firstSpawn: 0, respawnCd: 36, experience: 4, hasYoung: true,
    atkDmg: 8, atkRange: 210, atkInterval: 1.3, leashDist: 260, color: '#38bdf8', accent: '#bae6fd',
  }),
  Object.freeze({
    id: 'red_buff_0', kind: 'red_buff', isBoss: false, name: '狌狌',
    x: 2030, y: 2896, r: 26, maxHp: 196, firstSpawn: 0, respawnCd: 36, experience: 4, hasYoung: true,
    atkDmg: 9, atkRange: 190, atkInterval: 1.25, leashDist: 260, color: '#f89d43', accent: '#ffd398',
  }),
  Object.freeze({
    id: 'red_buff_1', kind: 'red_buff', isBoss: false, name: '狌狌',
    x: 1570, y: 704, r: 26, maxHp: 196, firstSpawn: 0, respawnCd: 36, experience: 4, hasYoung: true,
    atkDmg: 9, atkRange: 190, atkInterval: 1.25, leashDist: 260, color: '#f89d43', accent: '#ffd398',
  }),
  Object.freeze({
    id: 'boss_tyrant', kind: 'tyrant', isBoss: true, name: '烛龙',
    x: 925, y: 925, r: 44, maxHp: 1550, firstSpawn: 42, respawnCd: 65,
    atkDmg: 26, atkRange: 220, atkInterval: 1.45, aoeCd: 6.0, aoeRadius: 185, aoeDmg: 30,
    leashDist: 290, color: '#f59e0b', accent: '#fde68a', buffDur: 40,
  }),
  Object.freeze({
    id: 'boss_overlord', kind: 'overlord', isBoss: true, name: '穷奇',
    x: 2675, y: 2675, r: 48, maxHp: 1850, firstSpawn: 64, respawnCd: 75,
    atkDmg: 28, atkRange: 240, atkInterval: 1.40, aoeCd: 5.8, aoeRadius: 205, aoeDmg: 34,
    leashDist: 290, color: '#22d3ee', accent: '#a5f3fc',
  }),
  ...[0, 1].flatMap(side => [
    Object.freeze({
      id: 'flood_ape_' + side, kind: 'flood_ape', isBoss: false, name: '长右',
      x: side ? WORLD_W - 1360 : 1360, y: side ? WORLD_H - 1650 : 1650,
      r: 26, maxHp: 226, firstSpawn: 0, respawnCd: 40,
      atkDmg: 10, atkRange: 194, atkInterval: 1.67, leashDist: 226, color: '#4ac8b0', accent: '#bcffe3',
    }),
    Object.freeze({
      id: 'earth_boar_' + side, kind: 'earth_boar', isBoss: false, name: '狸力',
      x: side ? WORLD_W - 1650 : 1650, y: side ? WORLD_H - 1360 : 1360,
      r: 27, maxHp: 256, firstSpawn: 0, respawnCd: 40,
      atkDmg: 12, atkRange: 183, atkInterval: 1.72, leashDist: 226, color: '#e5b86b', accent: '#ffe2ab',
    }),
  ]),
]);

// Keep the shoals in the water, out of the way of the three stone roads,
// the two gate exits and both guardians. Opposing approaches are mirrored.
function shoalCenter(along) {
  const { x, y } = riverPoint(along);
  return { x: Math.round(x), y: Math.round(y) };
}

const shoals = [-1695, -755, 755, 1695].map((along, index) => Object.freeze({
  id: 'heluo_' + index, kind: 'heluo', isBoss: false, name: '何罗鱼',
  ...shoalCenter(along), r: 23, maxHp: 168, firstSpawn: 0, respawnCd: 36, experience: 4,
  atkDmg: 12, atkRange: 126, atkInterval: 1.92, leashDist: 226,
  color: '#71dafb', accent: '#b7f8ff',
}));

export const ARENA_NEUTRAL_CAMPS = Object.freeze([...bankCamps, ...shoals]);

// The map has one landmark per camp. In combat the original guardians
// keep their network slots, followed by each pair in the same order on
// both peers. The open side of the triangle faces the practice approach.
function youngAtNest(parent, index) {
  const bird = parent.kind === 'blue_buff';
  if (!parent.hasYoung) return [];
  const sign = parent.id.endsWith('_1') ? -1 : 1;
  const perches = bird ? [[-105, 30], [11, -88]] : [[-73, 53], [73, -53]];
  return perches.map(([dx, dy], slot) => Object.freeze({
    id: parent.id + '_young_' + slot, parentId: parent.id, parentIndex: index,
    kind: bird ? 'fledgling' : 'young_ape', name: '小' + parent.name, isBoss: false,
    x: parent.x + dx * sign, y: parent.y + dy * sign, r: 16,
    maxHp: bird ? 36 : 42, experience: .5, leashDist: parent.leashDist,
    atkDmg: bird ? 3 : 4, atkRange: bird ? 165 : 68,
    atkInterval: parent.atkInterval * 2, firstDelay: parent.atkInterval * (.55 + slot),
    color: parent.color, accent: parent.accent,
  }));
}

export const ARENA_WILDLIFE = Object.freeze([
  ...bankCamps,
  ...bankCamps.flatMap(youngAtNest),
  ...shoals,
]);
