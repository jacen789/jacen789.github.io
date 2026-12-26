export const VALLEY_MARGIN = 400;
export const WORLD_W = 2800;
export const WORLD_H = 2800;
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

export function riverPoint(u, offset = 0) {
  const v = riverBend(u) + offset;
  return {
    x: WORLD_W / 2 + (u - v) * Math.SQRT1_2,
    y: WORLD_H / 2 + (u + v) * Math.SQRT1_2,
  };
}

export function isInRiver(x, y) {
  const u = (x + y - (WORLD_W + WORLD_H) / 2) * Math.SQRT1_2;
  return Math.abs((y - WORLD_H / 2 - (x - WORLD_W / 2)) * Math.SQRT1_2 - riverBend(u)) <= riverWidth(u);
}

// The portal, minimap and fallback terrain trace the same closed shoreline.
export const RIVER_BANKS = Object.freeze([1, -1].flatMap(side =>
  Array.from({ length: 176 }, (_, i) => {
    const u = (i * 24 - 2100) * side;
    return Object.freeze(riverPoint(u, side * riverWidth(u)));
  })
));

// The two gates face the river bosses. IDs follow the map, never the camera.
export const ARENA_PORTALS = Object.freeze([
  Object.freeze({ id: 0, x: 965, y: 820, r: 106, color: '#ffc063', lair: '烛龙' }),
  Object.freeze({ id: 1, x: WORLD_W - 965, y: WORLD_H - 820, r: 106, color: '#50ebff', lair: '穷奇' }),
]);

export const ARENA_FOUNTAINS = Object.freeze([
  Object.freeze({ id: 0, team: TEAM_BLUE, x: 161, y: 2639, r: 140, healRate: 95, laserDmg: 65 }),
  Object.freeze({ id: 1, team: TEAM_RED, x: 2639, y: 161, r: 140, healRate: 95, laserDmg: 65 }),
]);

export const ARENA_BASES = Object.freeze([
  Object.freeze({
    id: 'blue_base',
    team: TEAM_BLUE,
    kind: 'base',
    name: '基地灵玉',
    x: 377,
    y: 2423,
    r: 74,
    maxHp: 2400,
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
    name: '基地灵玉',
    x: 2423,
    y: 377,
    r: 74,
    maxHp: 2400,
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

const home = ARENA_BASES[0].y;
const upper = [[286, home], [210, home - 76], [210, 412], [270, 270], [412, 210], [home - 76, 210], [home, 286]];
const lower = upper.map(([x, y]) => [WORLD_W - x, WORLD_H - y]).reverse();

function road(steps) {
  const points = [ARENA_BASES[0], ...steps.map(([x, y]) => ({ x, y })), ARENA_BASES[1]];
  let distance = 0;
  return Object.freeze(points.map(({ x, y }, i) => {
    if (i) distance += Math.hypot(x - points[i - 1].x, y - points[i - 1].y);
    return Object.freeze({ x, y, distance });
  }));
}

export const LANE_PATHS = Object.freeze({ mid: road([]), top: road(upper), bottom: road(lower) });

// Front to back, in pairs related by a half-turn. Snapshots, the portal
// and objective selection use this same order.
function towers(lane, role, px, py) {
  const outer = role === 'outer';
  return [TEAM_BLUE, TEAM_RED].map(team => {
    const path = viewLane(lane, team);
    return Object.freeze({
      id: (team === TEAM_BLUE ? 'blue_' : 'red_') + path + '_' + role + '_turret',
      team, kind: 'turret', lane: path, role, name: outer ? '外塔' : '内塔',
      x: team === TEAM_BLUE ? px : WORLD_W - px,
      y: team === TEAM_BLUE ? py : WORLD_H - py,
      r: outer ? 45 : 50, maxHp: outer ? 770 : 960,
      attackRange: outer ? 265 : 245, attackDmg: outer ? 19 : 23, attackInterval: .95,
    });
  });
}

// Leave a break in each successive firing line and two passing places
// at the central ford. A flank opens into the jungle between its towers.
export const ARENA_TURRETS = Object.freeze([
  ...towers('mid', 'outer', 1151, 1649),
  ...towers('mid', 'inner', 778, 2022),
  ...towers('top', 'outer', 210, 900),
  ...towers('top', 'inner', 210, 1770),
  ...towers('bottom', 'outer', 1900, 2590),
  ...towers('bottom', 'inner', 1030, 2590),
]);

// The stone verge is part of the road. Only the central road widens
// around its two tower platforms. The terrain bake samples this profile.
const plazas = ARENA_TURRETS.filter(t => t.team === TEAM_BLUE && t.lane === 'mid')
  .map(t => Math.abs(t.x - t.y) * Math.SQRT1_2);
export function laneHalfWidth(lane, point) {
  if (lane !== 'mid') return 96;
  const along = Math.abs(point.x - point.y) * Math.SQRT1_2;
  const gap = Math.min(Math.abs(along - plazas[0]), Math.abs(along - plazas[1]));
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
  [392, 2064, 510, 2028, 34],  // high ground
  [457, 900, 492, 1190, 34],   // outer tower along the river approach
  [484, 1518, 466, 1770, 34],  // inner tower along the home approach
  [789, 1212, 755, 1428, 32],  // recessed screen, room to turn either way
  [826, 1627, 982, 1471, 32],   // far side of the ridge clears the outer tower
  [530, 530, 700, 554, 32],    // back of the river lair
  [755, 1428, 863, 1320, 30],   // second exit between the two ridges
]);

export const ARENA_BUSHES = Object.freeze([
  Object.freeze({ id: 0, x: 1162, y: 1274, r: 85 }),
  Object.freeze({ id: 1, x: 1638, y: 1526, r: 85 }),
  Object.freeze({ id: 2, x: 260, y: 1400, r: 92 }),
  Object.freeze({ id: 3, x: 2540, y: 1400, r: 92 }),
  Object.freeze({ id: 4, x: 1400, y: 260, r: 92 }),
  Object.freeze({ id: 5, x: 1400, y: 2540, r: 92 }),
  Object.freeze({ id: 6, x: 606, y: 1725, r: 78 }),
  Object.freeze({ id: 7, x: 2194, y: 1075, r: 78 }),
  Object.freeze({ id: 8, x: 1075, y: 2194, r: 78 }),
  Object.freeze({ id: 9, x: 1725, y: 606, r: 78 }),
  Object.freeze({ id: 10, x: 315, y: 315, r: 82 }),
  Object.freeze({ id: 11, x: 2485, y: 2485, r: 82 }),
]);

export const ARENA_NEUTRAL_CAMPS = Object.freeze([
  Object.freeze({
    id: 'blue_buff_0', kind: 'blue_buff', isBoss: false, name: '灌灌',
    x: 634, y: 1590, r: 26, maxHp: 245, firstSpawn: 0, respawnCd: 36,
    atkDmg: 8, atkRange: 210, atkInterval: 1.3, leashDist: 260, color: '#38bdf8', accent: '#bae6fd',
  }),
  Object.freeze({
    id: 'blue_buff_1', kind: 'blue_buff', isBoss: false, name: '灌灌',
    x: 2166, y: 1210, r: 26, maxHp: 245, firstSpawn: 0, respawnCd: 36,
    atkDmg: 8, atkRange: 210, atkInterval: 1.3, leashDist: 260, color: '#38bdf8', accent: '#bae6fd',
  }),
  Object.freeze({
    id: 'red_buff_0', kind: 'red_buff', isBoss: false, name: '狌狌',
    x: 1210, y: 2166, r: 26, maxHp: 245, firstSpawn: 0, respawnCd: 36,
    atkDmg: 9, atkRange: 190, atkInterval: 1.25, leashDist: 260, color: '#f89d43', accent: '#ffd398',
  }),
  Object.freeze({
    id: 'red_buff_1', kind: 'red_buff', isBoss: false, name: '狌狌',
    x: 1590, y: 634, r: 26, maxHp: 245, firstSpawn: 0, respawnCd: 36,
    atkDmg: 9, atkRange: 190, atkInterval: 1.25, leashDist: 260, color: '#f89d43', accent: '#ffd398',
  }),
  Object.freeze({
    id: 'boss_tyrant', kind: 'tyrant', isBoss: true, name: '烛龙',
    x: 720, y: 720, r: 44, maxHp: 1550, firstSpawn: 25, respawnCd: 65,
    atkDmg: 26, atkRange: 220, atkInterval: 1.45, aoeCd: 6.0, aoeRadius: 185, aoeDmg: 30,
    leashDist: 290, color: '#f59e0b', accent: '#fde68a', buffDur: 40,
  }),
  Object.freeze({
    id: 'boss_overlord', kind: 'overlord', isBoss: true, name: '穷奇',
    x: 2080, y: 2080, r: 48, maxHp: 1850, firstSpawn: 45, respawnCd: 75,
    atkDmg: 28, atkRange: 240, atkInterval: 1.40, aoeCd: 5.8, aoeRadius: 205, aoeDmg: 34,
    leashDist: 290, color: '#22d3ee', accent: '#a5f3fc',
  }),
]);
