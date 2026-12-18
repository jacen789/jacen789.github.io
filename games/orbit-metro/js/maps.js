/**
 * 《星轨地铁 · ORBIT METRO》地图几何、水系交叉数学、线路色板与确定性随机工具
 * 纯 ES Module，无任何 DOM 依赖，可供引擎、渲染器与 Node 测试共同导入。
 */

export const WORLD_WIDTH = 1200;
export const WORLD_HEIGHT = 750;
export const WORLD_CENTER = Object.freeze({ x: WORLD_WIDTH / 2, y: WORLD_HEIGHT / 2 });

export const LINE_PALETTE = Object.freeze([
  Object.freeze({
    id: 0,
    name: '黄铜 1 号线',
    shortName: '1号线',
    color: '#e2a84b',
    glow: 'rgba(226, 168, 75, 0.42)',
    dark: '#8a5d16',
    text: '#11161f',
  }),
  Object.freeze({
    id: 1,
    name: '冰蓝 2 号线',
    shortName: '2号线',
    color: '#38bdf8',
    glow: 'rgba(56, 189, 248, 0.42)',
    dark: '#0369a1',
    text: '#09111a',
  }),
  Object.freeze({
    id: 2,
    name: '翠玉 3 号线',
    shortName: '3号线',
    color: '#2dd4bf',
    glow: 'rgba(45, 212, 191, 0.42)',
    dark: '#0f766e',
    text: '#081515',
  }),
  Object.freeze({
    id: 3,
    name: '珊瑚 4 号线',
    shortName: '4号线',
    color: '#f43f5e',
    glow: 'rgba(244, 63, 94, 0.42)',
    dark: '#9f1239',
    text: '#ffffff',
  }),
  Object.freeze({
    id: 4,
    name: '琥珀 5 号线',
    shortName: '5号线',
    color: '#f59e0b',
    glow: 'rgba(245, 158, 11, 0.42)',
    dark: '#92400e',
    text: '#12100b',
  }),
  Object.freeze({
    id: 5,
    name: '星银 6 号线',
    shortName: '6号线',
    color: '#cbd5e1',
    glow: 'rgba(203, 213, 225, 0.42)',
    dark: '#475569',
    text: '#0f172a',
  }),
]);

export const STATION_SHAPES = Object.freeze([
  Object.freeze({ id: 'circle', name: '圆形站', shortName: '圆', symbol: '●', weight: 42, unlockDay: 1, rarity: 'common' }),
  Object.freeze({ id: 'triangle', name: '三角站', shortName: '三角', symbol: '▲', weight: 30, unlockDay: 1, rarity: 'common' }),
  Object.freeze({ id: 'square', name: '方形站', shortName: '方', symbol: '■', weight: 16, unlockDay: 1, rarity: 'uncommon' }),
  Object.freeze({ id: 'diamond', name: '菱形站', shortName: '菱', symbol: '◆', weight: 7, unlockDay: 5, rarity: 'rare' }),
  Object.freeze({ id: 'star', name: '星形站', shortName: '星', symbol: '★', weight: 5, unlockDay: 10, rarity: 'rare' }),
  Object.freeze({ id: 'cross', name: '十字站', shortName: '十字', symbol: '✚', weight: 4, unlockDay: 16, rarity: 'rare' }),
]);

export const SHAPE_MAP = Object.freeze(
  Object.fromEntries(STATION_SHAPES.map((s) => [s.id, s]))
);

export const WEEKLY_UPGRADES = Object.freeze([
  Object.freeze({
    id: 'new_line',
    title: '新线路',
    badge: '+1 轨道线 & +1 列车',
    icon: 'line',
    accent: '#e2a84b',
    description: '解锁一条全新彩色星轨并配发一列标准列车，快速分流高负载区域。',
  }),
  Object.freeze({
    id: 'express_train',
    title: '高速快车',
    badge: '+1 快车 · 1.65× 车速',
    icon: 'express',
    accent: '#38bdf8',
    description: '投放一列星轨超导快车（速度提升至 1.65 倍），自动派驻最繁忙线路或加入待命池。',
  }),
  Object.freeze({
    id: 'carriage',
    title: '加挂车厢',
    badge: '+1 扩容车厢 · +6 座',
    icon: 'carriage',
    accent: '#2dd4bf',
    description: '为最繁忙列车加挂额外客运车厢，单次载客上限提升 +6 人，缓解高峰积压。',
  }),
  Object.freeze({
    id: 'interchange',
    title: '枢纽扩建',
    badge: '双倍容量 12 · 双倍上下客',
    icon: 'interchange',
    accent: '#f59e0b',
    description: '将当前最繁忙站点扩建为黄金换乘枢纽：候车上限翻倍至 12 人，上下客速率加倍。',
  }),
  Object.freeze({
    id: 'tunnels',
    title: '跨河隧道',
    badge: '+2 跨河隧道',
    icon: 'tunnel',
    accent: '#cbd5e1',
    description: '增加 2 条深蓝航道跨河隧道配额，轻松连接河岸与群岛之间的新站点。',
  }),
]);

export const UPGRADE_MAP = Object.freeze(
  Object.fromEntries(WEEKLY_UPGRADES.map((u) => [u.id, u]))
);

export const MAPS = Object.freeze([
  Object.freeze({
    id: 'orbital',
    name: '星环都市',
    subtitle: 'ORBITAL RING',
    difficulty: '均衡规划',
    difficultyRank: 1,
    description: '对称星环城市布局，中央一道静谧蓝宝石运河穿城而过，适合初建多线换乘网与环线体验。',
    startingLines: 3,
    startingTrains: 3,
    startingTunnels: 3,
    spawnRateMultiplier: 1.0,
    stationIntervalMultiplier: 1.0,
    initialStations: Object.freeze([
      Object.freeze({ shape: 'circle', x: 470, y: 295 }),
      Object.freeze({ shape: 'triangle', x: 640, y: 265 }),
      Object.freeze({ shape: 'square', x: 585, y: 365 }),
    ]),
    channels: Object.freeze([
      Object.freeze({
        id: 'central_canal',
        name: '中央蓝宝石运河',
        halfWidth: 28,
        points: Object.freeze([
          Object.freeze({ x: -40, y: 470 }),
          Object.freeze({ x: 180, y: 460 }),
          Object.freeze({ x: 390, y: 440 }),
          Object.freeze({ x: 600, y: 445 }),
          Object.freeze({ x: 810, y: 470 }),
          Object.freeze({ x: 1020, y: 490 }),
          Object.freeze({ x: 1240, y: 475 }),
        ]),
      }),
    ]),
    orbitalRings: Object.freeze([160, 275, 390]),
  }),
  Object.freeze({
    id: 'rivers',
    name: '双岸河谷',
    subtitle: 'TWIN-BANK VALLEY',
    difficulty: '隧道博弈',
    difficultyRank: 2,
    description: '壮阔的 S 形星穹蓝河横贯东西，将南北两岸切分为半岛城区，精准分配隧道配额是制胜关键。',
    startingLines: 3,
    startingTrains: 3,
    startingTunnels: 3,
    spawnRateMultiplier: 1.08,
    stationIntervalMultiplier: 0.96,
    initialStations: Object.freeze([
      Object.freeze({ shape: 'circle', x: 440, y: 215 }),
      Object.freeze({ shape: 'triangle', x: 595, y: 235 }),
      Object.freeze({ shape: 'square', x: 730, y: 295 }),
    ]),
    channels: Object.freeze([
      Object.freeze({
        id: 's_river',
        name: '星穹 S 河谷',
        halfWidth: 32,
        points: Object.freeze([
          Object.freeze({ x: -40, y: 515 }),
          Object.freeze({ x: 155, y: 510 }),
          Object.freeze({ x: 295, y: 440 }),
          Object.freeze({ x: 425, y: 330 }),
          Object.freeze({ x: 565, y: 345 }),
          Object.freeze({ x: 690, y: 445 }),
          Object.freeze({ x: 830, y: 420 }),
          Object.freeze({ x: 965, y: 290 }),
          Object.freeze({ x: 1110, y: 235 }),
          Object.freeze({ x: 1240, y: 240 }),
        ]),
      }),
    ]),
    orbitalRings: Object.freeze([150, 260, 380]),
  }),
  Object.freeze({
    id: 'archipelago',
    name: '群岛枢纽',
    subtitle: 'ARCHIPELAGO NEXUS',
    difficulty: '多岛换乘',
    difficultyRank: 3,
    description: '双海峡将城市分隔为西岛、核心中岛与东岛三大片区，开局配备额外隧道以打造跨海星轨枢纽。',
    startingLines: 3,
    startingTrains: 3,
    startingTunnels: 4,
    spawnRateMultiplier: 1.12,
    stationIntervalMultiplier: 0.94,
    initialStations: Object.freeze([
      Object.freeze({ shape: 'circle', x: 545, y: 305 }),
      Object.freeze({ shape: 'triangle', x: 660, y: 310 }),
      Object.freeze({ shape: 'square', x: 600, y: 425 }),
    ]),
    channels: Object.freeze([
      Object.freeze({
        id: 'west_strait',
        name: '西星海峡',
        halfWidth: 28,
        points: Object.freeze([
          Object.freeze({ x: 425, y: -40 }),
          Object.freeze({ x: 410, y: 170 }),
          Object.freeze({ x: 385, y: 375 }),
          Object.freeze({ x: 405, y: 575 }),
          Object.freeze({ x: 430, y: 790 }),
        ]),
      }),
      Object.freeze({
        id: 'east_strait',
        name: '东星海峡',
        halfWidth: 28,
        points: Object.freeze([
          Object.freeze({ x: 775, y: -40 }),
          Object.freeze({ x: 800, y: 185 }),
          Object.freeze({ x: 815, y: 385 }),
          Object.freeze({ x: 790, y: 580 }),
          Object.freeze({ x: 765, y: 790 }),
        ]),
      }),
    ]),
    orbitalRings: Object.freeze([140, 255, 375]),
  }),
]);

export const MAP_BY_ID = Object.freeze(
  Object.fromEntries(MAPS.map((m) => [m.id, m]))
);

export function getMapById(mapId) {
  return MAP_BY_ID[mapId] || MAPS[0];
}

/**
 * FNV-1a 32-bit 字符串/数字种子哈希
 */
export function hashSeed(input) {
  const str = String(input ?? 'orbit-metro');
  let h = 2166136261 >>> 0;
  for (let i = 0; i < str.length; i += 1) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h || 1;
}

/**
 * 确定性 Mulberry32 伪随机数生成器
 */
export function createRng(seedInput) {
  let state = typeof seedInput === 'number' && Number.isFinite(seedInput)
    ? (seedInput >>> 0) || 1
    : hashSeed(seedInput);

  const next = () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };

  return {
    next,
    range(min, max) {
      return min + next() * (max - min);
    },
    int(min, max) {
      return Math.floor(min + next() * (max - min + 1));
    },
    pick(list) {
      if (!list || list.length === 0) return undefined;
      return list[Math.floor(next() * list.length)];
    },
    shuffle(list) {
      const copy = [...list];
      for (let i = copy.length - 1; i > 0; i -= 1) {
        const j = Math.floor(next() * (i + 1));
        [copy[i], copy[j]] = [copy[j], copy[i]];
      }
      return copy;
    },
  };
}

/**
 * 返回每日挑战确定性键值：orbit-metro-daily-YYYY-MM-DD
 */
export function getDailyKey(date = new Date()) {
  const d = date instanceof Date ? date : new Date(date);
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `orbit-metro-daily-${year}-${month}-${day}`;
}

/**
 * 每日挑战固定地图轮转（基于日期键值确定性选择）
 */
export function getDailyMapId(date = new Date()) {
  const key = getDailyKey(date);
  const idx = hashSeed(key) % MAPS.length;
  return MAPS[idx].id;
}

// ============================================================================
// 几何与水系交叉计算工具
// ============================================================================

export function distance(a, b) {
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  return Math.hypot(dx, dy);
}

/**
 * 点到线段的最短距离
 */
export function pointToSegmentDistance(p, a, b) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lenSq = dx * dx + dy * dy;
  if (lenSq <= 1e-9) return Math.hypot(p.x - a.x, p.y - a.y);
  let t = ((p.x - a.x) * dx + (p.y - a.y) * dy) / lenSq;
  t = Math.max(0, Math.min(1, t));
  const px = a.x + t * dx;
  const py = a.y + t * dy;
  return Math.hypot(p.x - px, p.y - py);
}

/**
 * 点到折线的最短距离
 */
export function pointToPolylineDistance(p, points) {
  if (!points || points.length === 0) return Infinity;
  if (points.length === 1) return distance(p, points[0]);
  let minD = Infinity;
  for (let i = 0; i < points.length - 1; i += 1) {
    const d = pointToSegmentDistance(p, points[i], points[i + 1]);
    if (d < minD) minD = d;
  }
  return minD;
}

/**
 * 判定两线段 (p1-p2) 与 (q1-q2) 是否相交，返回 { hit, t, u, x, y } 或 null
 */
export function segmentIntersection(p1, p2, q1, q2) {
  const rX = p2.x - p1.x;
  const rY = p2.y - p1.y;
  const sX = q2.x - q1.x;
  const sY = q2.y - q1.y;
  const denom = rX * sY - rY * sX;
  const qpX = q1.x - p1.x;
  const qpY = q1.y - p1.y;

  if (Math.abs(denom) < 1e-9) {
    // 平行或共线
    const cross = qpX * rY - qpY * rX;
    if (Math.abs(cross) > 1e-6) return null;
    const rLenSq = rX * rX + rY * rY;
    if (rLenSq < 1e-9) return null;
    const t0 = (qpX * rX + qpY * rY) / rLenSq;
    const t1 = ((q2.x - p1.x) * rX + (q2.y - p1.y) * rY) / rLenSq;
    const lo = Math.max(0, Math.min(t0, t1));
    const hi = Math.min(1, Math.max(t0, t1));
    if (lo <= hi) {
      const t = (lo + hi) * 0.5;
      return { hit: true, t, u: 0.5, x: p1.x + t * rX, y: p1.y + t * rY };
    }
    return null;
  }

  const t = (qpX * sY - qpY * sX) / denom;
  const u = (qpX * rY - qpY * rX) / denom;
  if (t >= -1e-7 && t <= 1 + 1e-7 && u >= -1e-7 && u <= 1 + 1e-7) {
    const clampedT = Math.max(0, Math.min(1, t));
    return {
      hit: true,
      t: clampedT,
      u: Math.max(0, Math.min(1, u)),
      x: p1.x + clampedT * rX,
      y: p1.y + clampedT * rY,
    };
  }
  return null;
}

export function segmentsIntersect(p1, p2, q1, q2) {
  return Boolean(segmentIntersection(p1, p2, q1, q2));
}

/**
 * 判定坐标是否位于任意水道（含岸边安全距离）内
 */
export function isPointInWater(point, map, clearance = 26) {
  const m = typeof map === 'string' ? getMapById(map) : map;
  if (!m || !m.channels) return false;
  for (const channel of m.channels) {
    const d = pointToPolylineDistance(point, channel.points);
    if (d < channel.halfWidth + clearance) return true;
  }
  return false;
}

/**
 * 计算一条折线路径穿过地图水道的精确交点列表（自动合并折线拐点处的重复计数）
 */
export function getPolylineWaterCrossings(pathPoints, map) {
  const m = typeof map === 'string' ? getMapById(map) : map;
  if (!m || !m.channels || !pathPoints || pathPoints.length < 2) return [];

  const crossings = [];
  for (const channel of m.channels) {
    const rawHits = [];
    let accLen = 0;
    for (let i = 0; i < pathPoints.length - 1; i += 1) {
      const a = pathPoints[i];
      const b = pathPoints[i + 1];
      const segLen = distance(a, b);
      for (let j = 0; j < channel.points.length - 1; j += 1) {
        const hit = segmentIntersection(a, b, channel.points[j], channel.points[j + 1]);
        if (hit) {
          rawHits.push({
            channelId: channel.id,
            x: hit.x,
            y: hit.y,
            along: accLen + hit.t * segLen,
          });
        }
      }
      accLen += segLen;
    }

    rawHits.sort((u, v) => u.along - v.along);
    const dedupThreshold = Math.max(24, channel.halfWidth * 0.9);
    for (const hit of rawHits) {
      const prev = crossings.find(
        (c) => c.channelId === hit.channelId && Math.abs(c.along - hit.along) < dedupThreshold
      );
      if (!prev) {
        crossings.push(hit);
      }
    }
  }

  return crossings;
}

/**
 * 计算两站点之间的八向（0°/45°/90°）标准地铁折线节点
 * 保证 (a -> b) 与 (b -> a) 轨迹完全对称重合，且优先选择跨河更少、贴合星环外张曲线的折角。
 */
export function computeOctilinearPoints(a, b, map = null) {
  const swapped = a.x > b.x || (a.x === b.x && a.y > b.y);
  const p1 = swapped ? { x: b.x, y: b.y } : { x: a.x, y: a.y };
  const p2 = swapped ? { x: a.x, y: a.y } : { x: b.x, y: b.y };

  const dx = p2.x - p1.x;
  const dy = p2.y - p1.y;
  const adx = Math.abs(dx);
  const ady = Math.abs(dy);

  let pts;
  if (adx <= 6 || ady <= 6 || Math.abs(adx - ady) <= 6) {
    pts = [p1, p2];
  } else {
    let elbowA;
    let elbowB;
    if (adx > ady) {
      elbowA = { x: p1.x + Math.sign(dx) * ady, y: p2.y };
      elbowB = { x: p2.x - Math.sign(dx) * ady, y: p1.y };
    } else {
      elbowA = { x: p2.x, y: p1.y + Math.sign(dy) * adx };
      elbowB = { x: p1.x, y: p2.y - Math.sign(dy) * adx };
    }

    let chooseA = true;
    if (map) {
      const crossA = getPolylineWaterCrossings([p1, elbowA, p2], map).length;
      const crossB = getPolylineWaterCrossings([p1, elbowB, p2], map).length;
      if (crossA !== crossB) {
        chooseA = crossA < crossB;
      } else {
        // 相等时优先选离中心更舒展（外弧星轨感）的折点
        const radA = distance(elbowA, WORLD_CENTER);
        const radB = distance(elbowB, WORLD_CENTER);
        chooseA = radA >= radB;
      }
    } else {
      chooseA = distance(elbowA, WORLD_CENTER) >= distance(elbowB, WORLD_CENTER);
    }

    pts = [p1, chooseA ? elbowA : elbowB, p2];
  }

  return swapped ? pts.reverse() : pts;
}

/**
 * 计算两站点间轨道实际需要消耗的跨河隧道数
 */
export function countEdgeWaterCrossings(a, b, map) {
  const pts = computeOctilinearPoints(a, b, map);
  return getPolylineWaterCrossings(pts, map).length;
}

/**
 * 计算折线总长度，以及按归一化进度 t ∈ [0, 1] 采样位置和切向角度
 */
export function measurePolyline(points) {
  let total = 0;
  const lengths = [];
  for (let i = 0; i < points.length - 1; i += 1) {
    const len = distance(points[i], points[i + 1]);
    lengths.push(len);
    total += len;
  }
  return { total, lengths };
}

export function samplePolyline(points, t) {
  if (!points || points.length === 0) return { x: 0, y: 0, angle: 0 };
  if (points.length === 1) return { x: points[0].x, y: points[0].y, angle: 0 };

  const clamped = Math.max(0, Math.min(1, t));
  const { total, lengths } = measurePolyline(points);
  if (total <= 1e-6) {
    return { x: points[0].x, y: points[0].y, angle: 0 };
  }

  let targetDist = clamped * total;
  for (let i = 0; i < lengths.length; i += 1) {
    const segLen = lengths[i];
    if (targetDist <= segLen || i === lengths.length - 1) {
      const localT = segLen > 1e-6 ? Math.max(0, Math.min(1, targetDist / segLen)) : 0;
      const a = points[i];
      const b = points[i + 1];
      return {
        x: a.x + (b.x - a.x) * localT,
        y: a.y + (b.y - a.y) * localT,
        angle: Math.atan2(b.y - a.y, b.x - a.x),
      };
    }
    targetDist -= segLen;
  }

  const last = points[points.length - 1];
  const prev = points[points.length - 2];
  return {
    x: last.x,
    y: last.y,
    angle: Math.atan2(last.y - prev.y, last.x - prev.x),
  };
}
