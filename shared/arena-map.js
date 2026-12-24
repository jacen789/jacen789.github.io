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

export const ARENA_FOUNTAINS = Object.freeze([
  Object.freeze({ id: 0, team: TEAM_BLUE, x: 200, y: 2600, r: 140, healRate: 95, laserDmg: 65 }),
  Object.freeze({ id: 1, team: TEAM_RED, x: 2600, y: 200, r: 140, healRate: 95, laserDmg: 65 }),
]);

export const ARENA_BASES = Object.freeze([
  Object.freeze({
    id: 'blue_base',
    team: TEAM_BLUE,
    kind: 'base',
    name: '基地灵玉',
    x: 520,
    y: 2280,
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
    x: 2280,
    y: 520,
    r: 74,
    maxHp: 2400,
    attackRange: 310,
    attackDmg: 26,
    attackInterval: 0.95,
    regenRate: 6,
    healRate: 38,
  }),
]);

export const ARENA_TURRETS = Object.freeze([
  Object.freeze({
    id: 'blue_turret',
    team: TEAM_BLUE,
    kind: 'turret',
    name: '守护塔',
    x: 960,
    y: 1840,
    r: 44,
    maxHp: 950,
    attackRange: 270,
    attackDmg: 20,
    attackInterval: 0.95,
  }),
  Object.freeze({
    id: 'red_turret',
    team: TEAM_RED,
    kind: 'turret',
    name: '守护塔',
    x: 1840,
    y: 960,
    r: 44,
    maxHp: 950,
    attackRange: 270,
    attackDmg: 20,
    attackInterval: 0.95,
  }),
]);

const makeWall = (id, x1, y1, x2, y2, r = 34) =>
  Object.freeze({
    id,
    x1,
    y1,
    x2,
    y2,
    x: Math.round((x1 + x2) * 0.5),
    y: Math.round((y1 + y2) * 0.5),
    r,
    kind: 'wall',
  });

export const ARENA_OBSTACLES = Object.freeze([
  // Base high-ground walls (symmetrical)
  makeWall(0, 340, 1980, 620, 1980, 34),
  makeWall(1, 2460, 820, 2180, 820, 34),
  makeWall(2, 820, 2180, 820, 2460, 34),
  makeWall(3, 1980, 620, 1980, 340, 34),
  // Mid river flanking walls (symmetrical)
  makeWall(4, 940, 1280, 1120, 1100, 32),
  makeWall(5, 1860, 1520, 1680, 1700, 32),
  // Jungle Blue & Red buff alcove walls (symmetrical)
  makeWall(6, 520, 1460, 520, 1140, 34),
  makeWall(7, 2280, 1340, 2280, 1660, 34),
  makeWall(8, 1340, 2280, 1660, 2280, 34),
  makeWall(9, 1460, 520, 1140, 520, 34),
  // Boss pit curved back-walls open toward River (symmetrical)
  makeWall(10, 500, 520, 760, 480, 32),
  makeWall(11, 2300, 2280, 2040, 2320, 32),
  makeWall(12, 480, 760, 520, 500, 32),
  makeWall(13, 2320, 2040, 2280, 2300, 32),
]);

export const ARENA_BUSHES = Object.freeze([
  Object.freeze({ id: 0, x: 1190, y: 1330, r: 85 }),
  Object.freeze({ id: 1, x: 1610, y: 1470, r: 85 }),
  Object.freeze({ id: 2, x: 260, y: 1400, r: 92 }),
  Object.freeze({ id: 3, x: 2540, y: 1400, r: 92 }),
  Object.freeze({ id: 4, x: 1400, y: 260, r: 92 }),
  Object.freeze({ id: 5, x: 1400, y: 2540, r: 92 }),
]);

export const ARENA_NEUTRAL_CAMPS = Object.freeze([
  Object.freeze({
    id: 'blue_buff_0', kind: 'blue_buff', isBoss: false, name: '玄水石灵',
    x: 720, y: 1320, r: 26, maxHp: 420, firstSpawn: 4, respawnCd: 45,
    atkDmg: 12, atkRange: 180, atkInterval: 1.3, leashDist: 260, color: '#38bdf8', accent: '#bae6fd', buffDur: 35,
  }),
  Object.freeze({
    id: 'blue_buff_1', kind: 'blue_buff', isBoss: false, name: '玄水石灵',
    x: 2080, y: 1480, r: 26, maxHp: 420, firstSpawn: 4, respawnCd: 45,
    atkDmg: 12, atkRange: 180, atkInterval: 1.3, leashDist: 260, color: '#38bdf8', accent: '#bae6fd', buffDur: 35,
  }),
  Object.freeze({
    id: 'red_buff_0', kind: 'red_buff', isBoss: false, name: '赤焰石灵',
    x: 1480, y: 2080, r: 26, maxHp: 420, firstSpawn: 4, respawnCd: 45,
    atkDmg: 14, atkRange: 140, atkInterval: 1.25, leashDist: 260, color: '#ef4444', accent: '#fca5a5', buffDur: 35,
  }),
  Object.freeze({
    id: 'red_buff_1', kind: 'red_buff', isBoss: false, name: '赤焰石灵',
    x: 1320, y: 720, r: 26, maxHp: 420, firstSpawn: 4, respawnCd: 45,
    atkDmg: 14, atkRange: 140, atkInterval: 1.25, leashDist: 260, color: '#ef4444', accent: '#fca5a5', buffDur: 35,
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
    leashDist: 290, color: '#22d3ee', accent: '#a5f3fc', buffDur: 45,
  }),
]);
