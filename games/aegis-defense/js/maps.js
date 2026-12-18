export const GRID_COLS = 16;
export const GRID_ROWS = 10;
export const TILE_SIZE = 50;
export const WORLD_W = GRID_COLS * TILE_SIZE; // 800
export const WORLD_H = GRID_ROWS * TILE_SIZE; // 500

export function tileKey(col, row) {
  return `${col},${row}`;
}

export function tileToWorld(col, row) {
  return {
    x: (col + 0.5) * TILE_SIZE,
    y: (row + 0.5) * TILE_SIZE,
  };
}

export function worldToTile(x, y) {
  return {
    col: Math.floor(x / TILE_SIZE),
    row: Math.floor(y / TILE_SIZE),
  };
}

/**
 * Expand orthogonal waypoint coordinates into an ordered list of grid tiles
 * plus exact world-space waypoints and cumulative segment lengths.
 */
export function buildPathGeometry(waypoints) {
  const pathTiles = [];
  const pathSet = new Set();
  const points = [];
  const segLengths = [];
  let totalLength = 0;

  for (let i = 0; i < waypoints.length; i++) {
    const wp = waypoints[i];
    const worldPt = tileToWorld(wp.col, wp.row);
    points.push(worldPt);

    if (i === 0) {
      const key = tileKey(wp.col, wp.row);
      pathSet.add(key);
      pathTiles.push({ col: wp.col, row: wp.row });
      continue;
    }

    const prev = waypoints[i - 1];
    const dc = Math.sign(wp.col - prev.col);
    const dr = Math.sign(wp.row - prev.row);
    const steps = Math.max(Math.abs(wp.col - prev.col), Math.abs(wp.row - prev.row));

    for (let s = 1; s <= steps; s++) {
      const c = prev.col + dc * s;
      const r = prev.row + dr * s;
      const key = tileKey(c, r);
      if (!pathSet.has(key)) {
        pathSet.add(key);
        pathTiles.push({ col: c, row: r });
      }
    }

    const prevPt = points[i - 1];
    const len = Math.hypot(worldPt.x - prevPt.x, worldPt.y - prevPt.y);
    segLengths.push(len);
    totalLength += len;
  }

  return { pathTiles, pathSet, points, segLengths, totalLength };
}

function computePrimePads(pathSet) {
  const pads = [];
  const padSet = new Set();
  const dirs = [
    [1, 0], [-1, 0], [0, 1], [0, -1],
    [1, 1], [1, -1], [-1, 1], [-1, -1],
  ];

  for (let row = 0; row < GRID_ROWS; row++) {
    for (let col = 0; col < GRID_COLS; col++) {
      const key = tileKey(col, row);
      if (pathSet.has(key)) continue;

      let orthoAdj = 0;
      let diagAdj = 0;
      for (let i = 0; i < dirs.length; i++) {
        const [dc, dr] = dirs[i];
        if (pathSet.has(tileKey(col + dc, row + dr))) {
          if (i < 4) orthoAdj++;
          else diagAdj++;
        }
      }
      // Highlight prime choke positions adjacent to bends or multiple path flanks
      if (orthoAdj >= 2 || (orthoAdj >= 1 && diagAdj >= 2)) {
        pads.push({ col, row });
        padSet.add(key);
      }
    }
  }
  return { pads, padSet };
}

function createMapDef(raw) {
  const geom = buildPathGeometry(raw.waypoints);
  const { pads, padSet } = computePrimePads(geom.pathSet);
  return Object.freeze({
    id: raw.id,
    name: raw.name,
    subtitle: raw.subtitle,
    difficulty: raw.difficulty,
    difficultyLabel: raw.difficultyLabel,
    startCredits: raw.startCredits,
    startLives: raw.startLives,
    theme: Object.freeze({ ...raw.theme }),
    waypoints: Object.freeze(raw.waypoints.map((w) => Object.freeze({ ...w }))),
    pathTiles: Object.freeze(geom.pathTiles.map((t) => Object.freeze(t))),
    pathSet: geom.pathSet,
    points: Object.freeze(geom.points.map((p) => Object.freeze(p))),
    segLengths: Object.freeze(geom.segLengths),
    totalLength: geom.totalLength,
    primePads: Object.freeze(pads.map((p) => Object.freeze(p))),
    primePadSet: padSet,
    spawnTile: Object.freeze({ ...raw.waypoints[0] }),
    baseTile: Object.freeze({ ...raw.waypoints[raw.waypoints.length - 1] }),
    props: Object.freeze(raw.props || []),
  });
}

export const MAP_LIST = Object.freeze([
  createMapDef({
    id: 'canyon',
    name: '矿脉峡谷',
    subtitle: '经典 S 型峡谷，中央多处高地扼守点',
    difficulty: 1,
    difficultyLabel: '标准',
    startCredits: 165,
    startLives: 20,
    theme: {
      groundA: '#0d1522',
      groundB: '#121d2e',
      cliff: '#1a273b',
      roadFill: '#172131',
      roadEdge: '#324867',
      chevron: '#f5c16c',
      accent: '#38bdf8',
      padGlow: 'rgba(245, 193, 108, 0.22)',
      ambientFog: 'rgba(56, 189, 248, 0.05)',
    },
    waypoints: [
      { col: 0, row: 2 },
      { col: 4, row: 2 },
      { col: 4, row: 8 },
      { col: 8, row: 8 },
      { col: 8, row: 1 },
      { col: 12, row: 1 },
      { col: 12, row: 7 },
      { col: 15, row: 7 },
    ],
    props: [
      { kind: 'lamp', col: 1, row: 0 },
      { kind: 'lamp', col: 10, row: 0 },
      { kind: 'lamp', col: 2, row: 9 },
      { kind: 'lamp', col: 14, row: 9 },
      { kind: 'vent', col: 6, row: 0 },
      { kind: 'vent', col: 10, row: 9 },
    ],
  }),
  createMapDef({
    id: 'twin_bridge',
    name: '双子星桥',
    subtitle: '双折返通道与高架核心十字阵地',
    difficulty: 2,
    difficultyLabel: '进阶',
    startCredits: 175,
    startLives: 20,
    theme: {
      groundA: '#0b1423',
      groundB: '#101d32',
      cliff: '#162842',
      roadFill: '#132136',
      roadEdge: '#2e527a',
      chevron: '#38bdf8',
      accent: '#f5c16c',
      padGlow: 'rgba(56, 189, 248, 0.22)',
      ambientFog: 'rgba(245, 193, 108, 0.05)',
    },
    waypoints: [
      { col: 0, row: 2 },
      { col: 10, row: 2 },
      { col: 10, row: 5 },
      { col: 6, row: 5 },
      { col: 6, row: 8 },
      { col: 15, row: 8 },
    ],
    props: [
      { kind: 'lamp', col: 1, row: 0 },
      { kind: 'lamp', col: 12, row: 0 },
      { kind: 'lamp', col: 2, row: 9 },
      { kind: 'lamp', col: 14, row: 5 },
      { kind: 'vent', col: 14, row: 1 },
      { kind: 'vent', col: 1, row: 6 },
    ],
  }),
  createMapDef({
    id: 'magma_core',
    name: '熔岩枢纽',
    subtitle: '紧凑螺旋要塞，短兵相接高强度防线',
    difficulty: 3,
    difficultyLabel: '高压',
    startCredits: 190,
    startLives: 20,
    theme: {
      groundA: '#131117',
      groundB: '#1b171f',
      cliff: '#292128',
      roadFill: '#1e1920',
      roadEdge: '#6b3e2e',
      chevron: '#fb923c',
      accent: '#f5c16c',
      padGlow: 'rgba(251, 146, 60, 0.24)',
      ambientFog: 'rgba(251, 146, 60, 0.06)',
    },
    waypoints: [
      { col: 0, row: 5 },
      { col: 4, row: 5 },
      { col: 4, row: 2 },
      { col: 11, row: 2 },
      { col: 11, row: 7 },
      { col: 7, row: 7 },
      { col: 7, row: 5 },
    ],
    props: [
      { kind: 'lamp', col: 2, row: 0 },
      { kind: 'lamp', col: 13, row: 0 },
      { kind: 'lamp', col: 2, row: 9 },
      { kind: 'lamp', col: 13, row: 9 },
      { kind: 'vent', col: 14, row: 4 },
      { kind: 'vent', col: 1, row: 8 },
    ],
  }),
]);

export const MAP_BY_ID = Object.freeze(
  Object.fromEntries(MAP_LIST.map((m) => [m.id, m]))
);

export function getMapById(mapId) {
  return MAP_BY_ID[mapId] || MAP_LIST[0];
}

export function isInBounds(col, row) {
  return Number.isInteger(col) && Number.isInteger(row) &&
    col >= 0 && col < GRID_COLS && row >= 0 && row < GRID_ROWS;
}

export function isPathTile(map, col, row) {
  if (!isInBounds(col, row)) return false;
  return map.pathSet.has(tileKey(col, row));
}

export function isBuildableTile(map, col, row) {
  if (!isInBounds(col, row)) return false;
  return !map.pathSet.has(tileKey(col, row));
}

/**
 * Sample world position (x, y) and heading angle (radians) along a map path
 * for a given distance in pixels from the spawn gate.
 */
export function samplePathAtDistance(map, distance) {
  const { points, segLengths, totalLength } = map;
  if (distance <= 0) {
    const p0 = points[0];
    const p1 = points[1] || p0;
    return {
      x: p0.x,
      y: p0.y,
      angle: Math.atan2(p1.y - p0.y, p1.x - p0.x),
      progress: 0,
      finished: false,
    };
  }
  if (distance >= totalLength) {
    const last = points[points.length - 1];
    const prev = points[points.length - 2] || last;
    return {
      x: last.x,
      y: last.y,
      angle: Math.atan2(last.y - prev.y, last.x - prev.x),
      progress: 1,
      finished: true,
    };
  }

  let acc = 0;
  for (let i = 0; i < segLengths.length; i++) {
    const segLen = segLengths[i];
    if (distance <= acc + segLen) {
      const t = segLen > 0 ? (distance - acc) / segLen : 0;
      const a = points[i];
      const b = points[i + 1];
      return {
        x: a.x + (b.x - a.x) * t,
        y: a.y + (b.y - a.y) * t,
        angle: Math.atan2(b.y - a.y, b.x - a.x),
        progress: totalLength > 0 ? distance / totalLength : 0,
        finished: false,
      };
    }
    acc += segLen;
  }

  const last = points[points.length - 1];
  return { x: last.x, y: last.y, angle: 0, progress: 1, finished: true };
}
