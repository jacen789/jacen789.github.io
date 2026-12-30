export const VALLEY_MARGIN = 400;
export const WORLD_W = 3600;
export const WORLD_H = 3600;
export const TEAM_BLUE = 0;
export const TEAM_RED = 1;

// u follows the river NW -> SE, v is across it. Odd bends and even widths
// keep the two approaches identical under a half turn.
export function riverBend(u) {
  return 65 * Math.sin(u / 205) + 24 * Math.sin(u / 91);
}

export function riverWidth(u) {
  return 138 + 28 * Math.cos(u / 146) + 16 * Math.cos(u / 53);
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

const sideRoad = 210;
const home = ARENA_BASES[0].y;
const upper = [[286, home], [sideRoad, home - 76], [sideRoad, 412], [270, 270], [412, sideRoad], [home - 76, sideRoad], [home, 286]];
const lower = upper.map(([x, y]) => [WORLD_W - x, WORLD_H - y]).reverse();

function road(steps) {
  return measurePath([ARENA_BASES[0], ...steps.map(([x, y]) => ({ x, y })), ARENA_BASES[1]]);
}

function measurePath(points) {
  let distance = 0;
  return Object.freeze(points.map(({ x, y }, i) => {
    if (i) distance += Math.hypot(x - points[i - 1].x, y - points[i - 1].y);
    return Object.freeze({ x, y, distance });
  }));
}

export const LANE_PATHS = Object.freeze({ mid: road([]), top: road(upper), bottom: road(lower) });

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

// Leave a break in each successive firing line. Spacing along the
// outer roads lets either team flank between the steps of the siege.
const fronts = [
  ['outer', 1551, 932],
  ['inner', 1178, 1743],
  ['high', 805, 2572],
];
export const ARENA_TURRETS = Object.freeze(LANES.flatMap(lane =>
  fronts.flatMap(([role, mid, side]) => {
    if (lane === 'mid') return towers(lane, role, mid, WORLD_H - mid);
    if (lane === 'top') return towers(lane, role, sideRoad, side);
    return towers(lane, role, WORLD_W - side, WORLD_H - sideRoad);
  })
));

// The stone verge is part of the road. Only the central road widens
// around its tower platforms. The terrain bake samples this profile.
const plazas = ARENA_TURRETS.filter(t => t.team === TEAM_BLUE && t.lane === 'mid')
  .map(t => Math.abs(t.x - t.y) * Math.SQRT1_2);
export function laneHalfWidth(lane, point) {
  if (lane !== 'mid') return 96;
  const along = Math.abs(point.x - point.y) * Math.SQRT1_2;
  let gap = Infinity;
  for (const position of plazas) gap = Math.min(gap, Math.abs(along - position));
  return 130 + Math.max(0, 30 - gap * .2);
}

function walls(segments) {
  const result = [];
  function wall(x1, y1, x2, y2, r) {
    result.push(Object.freeze({
      id: result.length, kind: 'wall', r, x1, y1, x2, y2,
      x: (x1 + x2) / 2, y: (y1 + y2) / 2,
    }));
  }
  function pair(x1, y1, x2, y2, r) {
    wall(x1, y1, x2, y2, r);
    wall(WORLD_W - x1, WORLD_H - y1, WORLD_W - x2, WORLD_H - y2, r);
  }
  for (const [x1, y1, x2, y2, r] of segments) {
    pair(x1, y1, x2, y2, r);
    pair(WORLD_W - y1, WORLD_H - x1, WORLD_W - y2, WORLD_H - x2, r);
  }
  return Object.freeze(result);
}

// Each row defines one feature on the upper blue approach. Repeat it
// across mid, and rotate both halves for the opposing team.
export const ARENA_OBSTACLES = walls([
  [410, 2848, 518, 2810, 34],  // between the upper approach and the jade
  [484, 852, 496, 1200, 34],  // outer road, leave room to leave the tower ring
  [486, 1582, 468, 1930, 34],  // inner road
  [790, 1260, 752, 1468, 32],  // recessed ambush at the first bend
  [1226, 2027, 1382, 1871, 32],  // behind the central outer tower
  [689, 689, 890, 713, 32],  // shelter behind the river guardian
  [752, 1468, 860, 1360, 30],  // turn toward the river gate
  [480, 2330, 484, 2572, 34],  // high ground, with an exit on each end
  [742, 1995, 704, 2175, 32],  // second recessed passage into camp
  [825, 2428, 1010, 2243, 32],  // inner approach to the middle road
  [921, 1849, 1024, 1746, 32],  // between the jungle and the central ramp
  [1226, 1632, 1336, 1522, 30],  // the river gate opens to either bank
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

// A narrower race down the existing river leaves the shallows still.
// Keep the central ford and both lairs calm, even at full flood.
export const RIVER_RACES = Object.freeze([1, -1].map(side => Object.freeze({
  points: measurePath(Array.from({ length: 19 }, (_, i) => riverPoint(side * (1090 - 46 * i)))),
  radius: 72,
})));

export const ARENA_BUSHES = Object.freeze([
  Object.freeze({ id: 0, x: 1562, y: 1674, r: 85 }),
  Object.freeze({ id: 1, x: 2038, y: 1926, r: 85 }),
  Object.freeze({ id: 2, x: 260, y: 1390, r: 76 }),
  Object.freeze({ id: 3, x: 3340, y: 2210, r: 76 }),
  Object.freeze({ id: 4, x: 1390, y: 260, r: 76 }),
  Object.freeze({ id: 5, x: 2210, y: 3340, r: 76 }),
  Object.freeze({ id: 6, x: 679, y: 1838, r: 78 }),
  Object.freeze({ id: 7, x: 2921, y: 1762, r: 78 }),
  Object.freeze({ id: 8, x: 1762, y: 2921, r: 78 }),
  Object.freeze({ id: 9, x: 1838, y: 679, r: 78 }),
  Object.freeze({ id: 10, x: 315, y: 315, r: 82 }),
  Object.freeze({ id: 11, x: 3285, y: 3285, r: 82 }),
  Object.freeze({ id: 12, x: 260, y: 2150, r: 90 }),
  Object.freeze({ id: 13, x: 3340, y: 1450, r: 90 }),
  Object.freeze({ id: 14, x: 2150, y: 260, r: 90 }),
  Object.freeze({ id: 15, x: 1450, y: 3340, r: 90 }),
  Object.freeze({ id: 16, x: 359, y: 1248, r: 51 }),
  Object.freeze({ id: 17, x: 3241, y: 2352, r: 51 }),
  Object.freeze({ id: 18, x: 1248, y: 359, r: 51 }),
  Object.freeze({ id: 19, x: 2352, y: 3241, r: 51 }),
]);

const bankCamps = Object.freeze([
  Object.freeze({
    id: 'blue_buff_0', kind: 'blue_buff', isBoss: false, name: '灌灌',
    x: 704, y: 1660, r: 26, maxHp: 196, firstSpawn: 0, respawnCd: 36, experience: 4, hasYoung: true,
    atkDmg: 8, atkRange: 210, atkInterval: 1.3, leashDist: 260, color: '#38bdf8', accent: '#bae6fd',
  }),
  Object.freeze({
    id: 'blue_buff_1', kind: 'blue_buff', isBoss: false, name: '灌灌',
    x: 2896, y: 1940, r: 26, maxHp: 196, firstSpawn: 0, respawnCd: 36, experience: 4, hasYoung: true,
    atkDmg: 8, atkRange: 210, atkInterval: 1.3, leashDist: 260, color: '#38bdf8', accent: '#bae6fd',
  }),
  Object.freeze({
    id: 'red_buff_0', kind: 'red_buff', isBoss: false, name: '狌狌',
    x: 1940, y: 2896, r: 26, maxHp: 196, firstSpawn: 0, respawnCd: 36, experience: 4, hasYoung: true,
    atkDmg: 9, atkRange: 190, atkInterval: 1.25, leashDist: 260, color: '#f89d43', accent: '#ffd398',
  }),
  Object.freeze({
    id: 'red_buff_1', kind: 'red_buff', isBoss: false, name: '狌狌',
    x: 1660, y: 704, r: 26, maxHp: 196, firstSpawn: 0, respawnCd: 36, experience: 4, hasYoung: true,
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

const shoals = [-1780, -755, 755, 1780].map((along, index) => Object.freeze({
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
  const perches = bird ? [[-109, 38], [28, -87]] : [[-73, 53], [73, -53]];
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
