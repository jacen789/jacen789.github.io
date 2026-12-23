/**
 * SUNSET CIRCUIT · Deterministic Spline Circuit, Counter-Steer Drift Physics & Ghost Codec (Node-safe).
 * Features Catmull-Rom closed circuits with signed curvature, deterministic skyline architecture,
 * yaw-inertia counter-steer powerslides, true inner-apex clipping, S-curve drift chains,
 * demo autopilot, and compressed zero-backend URL Ghost Challenge codec.
 */

import {
  clamp, compressToUrlToken, decompressFromUrlToken, lerp,
} from '../../../shared/app-kit.js';
import { createRngToolkit, formatUtcDateKey, hashSeed } from '../../../shared/rng.js';

export const STORAGE_KEY = 'apex_drift_v1';
export const TOTAL_LAPS = 2;
export const CAMERA_MODES = ['chase25d', 'overhead'];
const SAMPLES_PER_SEG = 20;
const GHOST_SAMPLE_SEC = 0.08;

/** All displays use the same inclusive time boundary as the medal calculation. */
export function sunlight(circuit, elapsed) {
  const remaining = circuit.goldSec - elapsed;
  return {
    fraction: clamp(elapsed / circuit.goldSec, 0, 1),
    day: remaining >= 0,
    label: remaining >= 0 ? `日落前 ${Math.ceil(remaining)} 秒` : '日已落',
  };
}

export const MEDAL_NAMES = { GOLD: '金牌', SILVER: '银牌', BRONZE: '铜牌' };

const MAX_GHOST_FRAMES = 720;
const MAX_SHARE_GHOST_FRAMES = 140;

export const ITEM_TYPES = {
  turbo: { id: 'turbo', name: '驭风', icon: '风', hint: '氮气冲刺', color: '#fef08a' },
  shield: { id: 'shield', name: '玄盾', icon: '盾', hint: '抵挡攻击', color: '#38bdf8' },
  missile: { id: 'missile', name: '逐影箭', icon: '箭', hint: '追击前车', color: '#f472b6' },
  oil: { id: 'oil', name: '流沙', icon: '沙', hint: '身后布障', color: '#a78bfa' },
  magnet: { id: 'magnet', name: '引星', icon: '星', hint: '稳道吸附', color: '#34d399' },
};

export const RIVAL_PROFILES = [
  { id: 'cyan', name: '苍穹', color: '#38bdf8', rim: '#bae6fd', pace: 0.94, lane: -54, gridStep: -2 },
  { id: 'crimson', name: '绯刃', color: '#fb7185', rim: '#fecdd3', pace: 0.98, lane: 54, gridStep: -4 },
  { id: 'emerald', name: '翡翠', color: '#34d399', rim: '#a7f3d0', pace: 1.02, lane: -54, gridStep: -6 },
  { id: 'violet', name: '紫电', color: '#a78bfa', rim: '#ddd6fe', pace: 1.06, lane: 54, gridStep: -8 },
];

export const CIRCUITS = [
  {
    id: 'neon-oval',
    name: '云岭大道',
    subtitle: '向着初阳出发，借长直道加速。',
    difficulty: '标准',
    roadHalfWidth: 132,
    goldSec: 80,
    silverSec: 98,
    points: [
      [-1100, -1620], [1150, -1620], [2480, -1380], [3120, -640],
      [3040, 420], [2380, 1280], [1120, 1620], [-40, 1220],
      [-1220, 1660], [-2460, 1340], [-3120, 520], [-3060, -540],
      [-2420, -1360], [-1820, -1580],
    ],
  },
  {
    id: 'harbor-hairpins',
    name: '滨河双湾',
    subtitle: '入连续急弯前，先贴外侧起漂。',
    difficulty: '进阶',
    roadHalfWidth: 122,
    goldSec: 94,
    silverSec: 114,
    points: [
      [-1200, -1800], [1250, -1800], [2720, -1520], [3360, -820],
      [2920, -80], [3320, 740], [2680, 1520], [1360, 1840],
      [180, 1340], [-980, 1860], [-2420, 1580], [-3280, 880],
      [-2860, 100], [-3240, -760], [-2560, -1520], [-1920, -1760],
    ],
  },
  {
    id: 'skyway-chicane',
    name: '松林山道',
    subtitle: '松林窄道，贴内弯补充氮气。',
    difficulty: '大师',
    roadHalfWidth: 114,
    goldSec: 106,
    silverSec: 128,
    points: [
      [-1250, -1900], [950, -1900], [2480, -1680], [3400, -1040],
      [2960, -240], [3420, 560], [2920, 1340], [1840, 1880],
      [620, 1460], [-420, 1940], [-1720, 1820], [-2920, 1340],
      [-3420, 620], [-2940, -120], [-3400, -920], [-2820, -1580],
      [-2120, -1840], [-1680, -1900],
    ],
  },
];

export function wrapAngle(rad) {
  let a = rad;
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

export function createDailyCircuit(dateKey = formatUtcDateKey()) {
  const rng = createRngToolkit(hashSeed(`apex-drift-daily:${dateKey}`));
  const count = 16;
  const pts = [];
  for (let i = 0; i < count; i += 1) {
    const angle = (i / count) * Math.PI * 2 - Math.PI / 2;
    const wobble = i % 4 === 0 ? rng.range(0.90, 0.96) : rng.range(0.96, 1.06);
    const rx = 2780 * wobble;
    const ry = 1780 * wobble;
    pts.push([Math.round(Math.cos(angle) * rx), Math.round(Math.sin(angle) * ry)]);
  }
  return {
    id: 'daily',
    name: `每日 · ${dateKey.slice(5).replace('-', '/')}`,
    subtitle: `${dateKey} · 所有车手使用同一张赛道图。`,
    difficulty: '每日',
    roadHalfWidth: 122,
    goldSec: 88,
    silverSec: 106,
    points: pts,
    dailyDate: dateKey,
  };
}

export function getCircuitById(id, dateKey = formatUtcDateKey()) {
  if (id === 'daily') return createDailyCircuit(dateKey);
  return CIRCUITS.find((c) => c.id === id) || CIRCUITS[0];
}

function catmullRom(p0, p1, p2, p3, t) {
  const t2 = t * t;
  const t3 = t2 * t;
  return 0.5 * (
    (2 * p1)
    + (-p0 + p2) * t
    + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2
    + (-p0 + 3 * p1 - 3 * p2 + p3) * t3
  );
}

function generateCircuitBuildings(circuit, samples, bounds, roadHalfWidth) {
  const rng = createRngToolkit(hashSeed(`apex-drift-arch:${circuit.id}:${circuit.dailyDate || 'std'}`));
  const buildings = [];
  const margin = 520;
  const minX = bounds.minX - margin;
  const maxX = bounds.maxX + margin;
  const minY = bounds.minY - margin;
  const maxY = bounds.maxY + margin;
  const accents = ['#5cc8ff', '#d9a74a', '#94a3b8'];

  for (let attempt = 0; attempt < 460 && buildings.length < 76; attempt += 1) {
    const w = Math.round(rng.range(110, 260));
    const d = Math.round(rng.range(110, 240));
    const h = Math.round(rng.range(70, 240));
    const x = Math.round(rng.range(minX, maxX));
    const y = Math.round(rng.range(minY, maxY));
    const footprintRadius = Math.hypot(w, d) * 0.5;
    const minRoadClearance = roadHalfWidth + footprintRadius + 84;

    // Ensure building never overlaps the track ribbon or stays too far away to be seen
    let nearestSq = Infinity;
    for (let i = 0; i < samples.length; i += 1) {
      const dx = x - samples[i].x;
      const dy = y - samples[i].y;
      const d2 = dx * dx + dy * dy;
      if (d2 < nearestSq) nearestSq = d2;
    }
    const nearest = Math.sqrt(nearestSq);
    if (nearest < minRoadClearance || nearest > roadHalfWidth + 780) continue;

    // Keep clean spacing between buildings
    let overlaps = false;
    for (let i = 0; i < buildings.length; i += 1) {
      const other = buildings[i];
      const minGap = footprintRadius + Math.hypot(other.w, other.d) * 0.5 + 90;
      if (Math.hypot(x - other.x, y - other.y) < minGap) {
        overlaps = true;
        break;
      }
    }
    if (overlaps) continue;

    buildings.push({
      x,
      y,
      w,
      d,
      h,
      accent: accents[buildings.length % accents.length],
      tone: rng.range(0, 1),
    });
  }
  return buildings;
}

export function buildTrackGeometry(circuit) {
  const ctrl = circuit.points;
  const n = ctrl.length;
  const samples = [];

  for (let i = 0; i < n; i += 1) {
    const p0 = ctrl[(i - 1 + n) % n];
    const p1 = ctrl[i];
    const p2 = ctrl[(i + 1) % n];
    const p3 = ctrl[(i + 2) % n];
    for (let s = 0; s < SAMPLES_PER_SEG; s += 1) {
      const t = s / SAMPLES_PER_SEG;
      samples.push({
        x: catmullRom(p0[0], p1[0], p2[0], p3[0], t),
        y: catmullRom(p0[1], p1[1], p2[1], p3[1], t),
      });
    }
  }

  let totalLength = 0;
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;

  for (let i = 0; i < samples.length; i += 1) {
    const prev = samples[(i - 1 + samples.length) % samples.length];
    const cur = samples[i];
    const next = samples[(i + 1) % samples.length];
    const dx = next.x - prev.x;
    const dy = next.y - prev.y;
    const len = Math.hypot(dx, dy) || 1;
    cur.tx = dx / len;
    cur.ty = dy / len;
    // Right-hand normal in Y-down world coordinates
    cur.nx = -cur.ty;
    cur.ny = cur.tx;
    cur.heading = Math.atan2(cur.ty, cur.tx);

    // Signed local curvature: positive = right turn (inner curb at +nx/+ny), negative = left turn (-nx/-ny)
    const ax = cur.x - prev.x;
    const ay = cur.y - prev.y;
    const bx = next.x - cur.x;
    const by = next.y - cur.y;
    const rawCross = ax * by - ay * bx;
    const segLen = (Math.hypot(ax, ay) * Math.hypot(bx, by)) || 1;
    cur.signedCurvature = rawCross / segLen;
    cur.curvature = Math.abs(cur.signedCurvature);

    if (i > 0) totalLength += Math.hypot(cur.x - prev.x, cur.y - prev.y);
    cur.dist = totalLength;
    if (cur.x < minX) minX = cur.x;
    if (cur.x > maxX) maxX = cur.x;
    if (cur.y < minY) minY = cur.y;
    if (cur.y > maxY) maxY = cur.y;
  }

  // Smoothed signed curvature over a 3-sample window for clean inner curbs & entry cues
  for (let i = 0; i < samples.length; i += 1) {
    const a = samples[(i - 1 + samples.length) % samples.length].signedCurvature;
    const b = samples[i].signedCurvature;
    const c = samples[(i + 1) % samples.length].signedCurvature;
    samples[i].smoothCurvature = (a + b * 2 + c) * 0.25;
  }

  const bounds = { minX, maxX, minY, maxY };
  const buildings = generateCircuitBuildings(circuit, samples, bounds, circuit.roadHalfWidth);
  const gates = [
    { id: 'start', label: '起点', index: 0, color: '#f5b942' },
    { id: 's1', label: 'S1', index: Math.floor(samples.length * 0.22) + 1, color: '#5cc8ff' },
    { id: 's2', label: 'S2', index: Math.floor(samples.length * 0.48) + 1, color: '#5cc8ff' },
  ];

  // Track boost pads placed on straight/exit zones avoiding sharpest apexes
  const pickCalmSample = (frac) => {
    const base = Math.floor(samples.length * frac) % samples.length;
    let best = base;
    let bestCurv = Infinity;
    for (let d = -4; d <= 4; d += 1) {
      const idx = (base + d + samples.length) % samples.length;
      if (Math.abs(samples[idx].smoothCurvature) < bestCurv) {
        bestCurv = Math.abs(samples[idx].smoothCurvature);
        best = idx;
      }
    }
    return best;
  };

  const padFracs = [0.06, 0.19, 0.34, 0.49, 0.64, 0.79, 0.92];
  const boostPads = padFracs.map((frac, idx) => {
    const sampleIdx = pickCalmSample(frac);
    const s = samples[sampleIdx];
    return {
      id: `pad-${idx}`,
      index: sampleIdx,
      x: s.x,
      y: s.y,
      heading: s.heading,
      offset: 0,
      width: circuit.roadHalfWidth * 0.52,
      length: 88,
    };
  });

  // 6 rows x 3 lanes = 18 mystery item boxes spaced evenly across the grand circuit
  const itemFracs = [0.12, 0.27, 0.43, 0.58, 0.74, 0.88];
  const laneOffsets = [-circuit.roadHalfWidth * 0.48, 0, circuit.roadHalfWidth * 0.48];
  const itemZones = [];
  itemFracs.forEach((frac, rowIdx) => {
    const sampleIdx = pickCalmSample(frac);
    const s = samples[sampleIdx];
    laneOffsets.forEach((lat, laneIdx) => {
      itemZones.push({
        id: `box-${rowIdx}-${laneIdx}`,
        sampleIdx,
        x: s.x + s.nx * lat,
        y: s.y + s.ny * lat,
      });
    });
  });

  return {
    circuit,
    samples,
    totalLength,
    roadHalfWidth: circuit.roadHalfWidth,
    bounds,
    buildings,
    gates,
    boostPads,
    itemZones,
  };
}

export function findClosestSample(geometry, x, y) {
  const samples = geometry.samples;
  let bestIdx = 0;
  let bestDistSq = Infinity;
  for (let i = 0; i < samples.length; i += 1) {
    const dx = x - samples[i].x;
    const dy = y - samples[i].y;
    const d2 = dx * dx + dy * dy;
    if (d2 < bestDistSq) {
      bestDistSq = d2;
      bestIdx = i;
    }
  }
  const s = samples[bestIdx];
  const dist = Math.sqrt(bestDistSq);
  const signedOffset = (x - s.x) * s.nx + (y - s.y) * s.ny;
  return { index: bestIdx, sample: s, dist, signedOffset };
}

function ghostFrame(car, elapsed) {
  return [Math.round(elapsed * 100) / 100, Math.round(car.x), Math.round(car.y), Math.round(car.heading * 100) / 100];
}

export function sampleGhostAt(frames, timeSec) {
  if (!Array.isArray(frames) || frames.length === 0) return null;
  if (timeSec <= frames[0][0]) return { x: frames[0][1], y: frames[0][2], heading: frames[0][3] };
  const last = frames[frames.length - 1];
  if (timeSec >= last[0]) return { x: last[1], y: last[2], heading: last[3] };
  for (let i = 0; i < frames.length - 1; i += 1) {
    const a = frames[i];
    const b = frames[i + 1];
    if (timeSec >= a[0] && timeSec <= b[0]) {
      const span = Math.max(0.0001, b[0] - a[0]);
      const t = (timeSec - a[0]) / span;
      const da = wrapAngle(b[3] - a[3]);
      return {
        x: lerp(a[1], b[1], t),
        y: lerp(a[2], b[2], t),
        heading: a[3] + da * t,
      };
    }
  }
  return null;
}

export function computeGhostSectorTimes(geometry, ghostFrames) {
  if (!geometry?.samples?.length || !Array.isArray(ghostFrames) || ghostFrames.length < 3) return null;
  const total = geometry.samples.length;
  let s1 = null;
  let s2 = null;
  for (const frame of ghostFrames) {
    if (!Array.isArray(frame) || frame.length < 3) continue;
    const closest = findClosestSample(geometry, frame[1], frame[2]);
    const progress = closest.index / total;
    if (s1 === null && progress > 0.22 && progress < 0.45) {
      s1 = frame[0];
    } else if (s1 !== null && s2 === null && progress > 0.48 && progress < 0.72) {
      s2 = frame[0];
      break;
    }
  }
  return s1 !== null || s2 !== null ? { 1: s1, 2: s2 } : null;
}

const ITEM_KEYS = ['turbo', 'shield', 'missile', 'oil', 'magnet'];

function rollItemForRank(rng, rank) {
  const r = rng.next();
  if (rank <= 1) {
    if (r < 0.32) return 'shield';
    if (r < 0.64) return 'oil';
    if (r < 0.88) return 'turbo';
    return 'magnet';
  }
  if (rank <= 3) {
    if (r < 0.28) return 'turbo';
    if (r < 0.52) return 'missile';
    if (r < 0.72) return 'shield';
    if (r < 0.86) return 'oil';
    return 'magnet';
  }
  if (r < 0.30) return 'magnet';
  if (r < 0.60) return 'turbo';
  if (r < 0.88) return 'missile';
  return 'shield';
}

function makeRacerCar(sample, options = {}) {
  const {
    id = 'player',
    name = 'YOU',
    color = '#d9a74a',
    rim = '#fef3c7',
    isPlayer = false,
    pace = 1,
    latOffset = 0,
    initialSpeed = 0,
    sampleIdx = 0,
  } = options;
  return {
    id,
    name,
    color,
    rim,
    isPlayer,
    pace,
    x: sample.x + sample.nx * latOffset,
    y: sample.y + sample.ny * latOffset,
    vx: Math.cos(sample.heading) * initialSpeed,
    vy: Math.sin(sample.heading) * initialSpeed,
    heading: sample.heading,
    yawVel: 0,
    steerSmooth: 0,
    steerVisual: 0,
    speed: initialSpeed,
    slipAngle: 0,
    drifting: false,
    driftDir: 0, // -1 left | 0 none | +1 right
    driftTier: 0, // 0..3
    driftHoldSec: 0,
    driftChain: 0,
    chainWindowSec: 0,
    nitro: isPlayer ? 45 : 35, // 0..100
    nitroActiveSec: 0,
    offTrack: false,
    lastSkid: null,
    // Item & race-position state
    heldItem: null,
    lastRolledItem: null,
    rouletteSec: 0,
    rouletteDisplay: null,
    shieldSec: 0,
    magnetSec: 0,
    stunSec: 0,
    padBoostCooldown: 0,
    itemUseCooldown: 0,
    aiItemDelaySec: 0,
    lap: 1,
    furthestCheckpoint: 0,
    lastSampleIdx: sampleIdx,
    progressIdx: sampleIdx,
    finished: false,
    finishTimeSec: Infinity,
  };
}

export function createRaceSession(circuitId = CIRCUITS[0].id, options = {}) {
  const {
    ghostFrames = null,
    dateKey = formatUtcDateKey(),
    challenge = null,
    isDemo = false,
  } = options;
  const circuit = getCircuitById(circuitId, dateKey);
  const geometry = buildTrackGeometry(circuit);
  const samples = geometry.samples;
  const n = samples.length;
  const start = samples[0];
  const activeGhost = Array.isArray(challenge?.frames)
    ? challenge.frames
    : (Array.isArray(ghostFrames) ? ghostFrames : null);
  const rng = createRngToolkit(hashSeed(`apex-drift-race:${circuit.id}:${dateKey}:${challenge ? 'chal' : 'std'}`));

  const startSpeed = isDemo ? 260 : 0;
  const car = makeRacerCar(start, {
    id: 'player',
    name: '你',
    color: '#ed4325',
    rim: '#fef3c7',
    isPlayer: true,
    pace: 1,
    latOffset: 0,
    initialSpeed: startSpeed,
    sampleIdx: 0,
  });

  // Staggered off-center grid keeps player's center lane clear ahead at start
  const rivals = RIVAL_PROFILES.map((profile) => {
    const idx = (profile.gridStep + n) % n;
    const s = samples[idx];
    return makeRacerCar(s, {
      id: profile.id,
      name: profile.name,
      color: profile.color,
      rim: profile.rim,
      isPlayer: false,
      pace: profile.pace,
      latOffset: profile.lane,
      initialSpeed: isDemo ? 245 * profile.pace : 0,
      sampleIdx: idx,
    });
  });

  const itemBoxes = (geometry.itemZones || []).map((z) => ({
    id: z.id,
    sampleIdx: z.sampleIdx,
    x: z.x,
    y: z.y,
    respawnSec: 0,
  }));

  return {
    circuit,
    geometry,
    isDemo: Boolean(isDemo),
    challenge: challenge || null,
    phase: isDemo ? 'racing' : 'countdown', // 'countdown' | 'racing' | 'paused' | 'finished'
    countdownSec: isDemo ? 0 : 2.4,
    raceTimeSec: 0,
    lapStartSec: 0,
    lap: 1,
    totalLaps: TOTAL_LAPS,
    lapTimes: [],
    bestLapSec: Infinity,
    furthestCheckpoint: 0,
    lastSampleIdx: 0,
    driftScore: 0,
    apexClips: 0,
    apexStreak: 0,
    apexCooldown: 0,
    car,
    rivals,
    itemBoxes,
    projectiles: [],
    hazards: [],
    playerRank: 1,
    totalRacers: rivals.length + 1,
    incomingWarningSec: 0,
    itemsUsed: 0,
    rivalsHit: 0,
    skids: [],
    newSkids: [],
    ghostPlayback: activeGhost,
    ghostSectorTimes: computeGhostSectorTimes(geometry, activeGhost),
    currentLapGhost: [],
    bestLapGhost: null,
    ghostInterval: GHOST_SAMPLE_SEC,
    nextGhostSampleSec: 0,
    lastSplitDeltaSec: null,
    liveSplit: null,
    usedAi: false,
    events: [],
    _rng: rng,
    _nextId: 1,
  };
}

/**
 * Race-grade lookahead spline driver powering the live 2.5D lobby showcase,
 * in-race AI Autopilot Assist, Magnet overdrive, and all 4 AI rivals.
 */
export function computeAiDriverInput(session, car = session.car, targetLane = 0) {
  const { geometry } = session;
  const samples = geometry.samples;
  const n = samples.length;
  const closest = findClosestSample(geometry, car.x, car.y);
  const lookAhead = Math.round(clamp(4 + car.speed / 100, 4, 8));
  const aim = samples[(closest.index + lookAhead) % n];
  const near = samples[(closest.index + 3) % n];

  // Scan upcoming curvature to anticipate tight hairpins & chicanes cleanly
  let peakCurv = 0;
  let peakSigned = 0;
  for (let k = 1; k <= 7; k += 1) {
    const sc = samples[(closest.index + k) % n].smoothCurvature;
    if (Math.abs(sc) > peakCurv) {
      peakCurv = Math.abs(sc);
      peakSigned = sc;
    }
  }

  // Hug true inner apex safely; pull away from guardrails when drifting close to either edge
  let innerBias = !car.offTrack && peakCurv >= 0.032
    ? Math.sign(peakSigned) * geometry.roadHalfWidth * 0.26
    : targetLane * geometry.roadHalfWidth * 0.3;
  if (Math.abs(closest.signedOffset) > geometry.roadHalfWidth * 0.62) {
    innerBias = -Math.sign(closest.signedOffset) * geometry.roadHalfWidth * 0.25;
  }
  let tx = aim.x + aim.nx * innerBias;
  let ty = aim.y + aim.ny * innerBias;

  // On straights with no held item, actively steer toward nearest active mystery box ahead
  if (!car.offTrack && peakCurv < 0.032 && !car.heldItem && car.rouletteSec <= 0 && session.itemBoxes?.length) {
    const fx = Math.cos(car.heading);
    const fy = Math.sin(car.heading);
    let bestBox = null;
    let bestDist = Infinity;
    for (let i = 0; i < session.itemBoxes.length; i += 1) {
      const box = session.itemBoxes[i];
      if (box.respawnSec > 0) continue;
      const dx = box.x - car.x;
      const dy = box.y - car.y;
      const d = Math.hypot(dx, dy);
      if (d < 120 || d > 520) continue;
      const dot = (dx * fx + dy * fy) / d;
      if (dot > 0.72 && d < bestDist) {
        bestDist = d;
        bestBox = box;
      }
    }
    if (bestBox) {
      tx = bestBox.x;
      ty = bestBox.y;
    }
  }

  // Spread rivals laterally when another rival is directly ahead to reduce clumping
  if (!car.isPlayer && session.rivals?.length) {
    const fx = Math.cos(car.heading);
    const fy = Math.sin(car.heading);
    const rx = -fy;
    const ry = fx;
    for (let i = 0; i < session.rivals.length; i += 1) {
      const other = session.rivals[i];
      if (other === car) continue;
      const dx = other.x - car.x;
      const dy = other.y - car.y;
      const fwd = dx * fx + dy * fy;
      const lat = dx * rx + dy * ry;
      if (fwd > 0 && fwd < 110 && Math.abs(lat) < 38) {
        const dodge = lat >= 0 ? -32 : 32;
        tx += aim.nx * dodge;
        ty += aim.ny * dodge;
        break;
      }
    }
  }

  const err = wrapAngle(Math.atan2(ty - car.y, tx - car.x) - car.heading);

  const enteringTightBend = peakCurv >= 0.036 || Math.abs(err) > 0.26;
  const exitingToStraight = peakCurv < 0.03 && Math.abs(near.smoothCurvature) < 0.028 && Math.abs(err) < 0.2;
  const recovering = car.offTrack || Math.abs(err) > 1.15;

  let wantDrift = false;
  if (!recovering && car.speed > 155) {
    if (car.drifting) {
      wantDrift = !exitingToStraight && (peakCurv >= 0.032 || Math.abs(err) > 0.16);
    } else {
      wantDrift = enteringTightBend && car.speed > 175;
    }
  }

  let left = err < -0.07;
  let right = err > 0.07;
  if (car.drifting && wantDrift && car.driftDir !== 0) {
    const alignedErr = err * car.driftDir;
    if (alignedErr < -0.14) {
      left = car.driftDir > 0;
      right = car.driftDir < 0;
    } else if (alignedErr > 0.1) {
      left = car.driftDir < 0;
      right = car.driftDir > 0;
    } else {
      left = false;
      right = false;
    }
  }

  const fireNitro = !recovering
    && !wantDrift
    && car.nitro >= 40
    && peakCurv < 0.032
    && Math.abs(err) < 0.18;

  return {
    throttle: true,
    left,
    right,
    brake: (Math.abs(err) > 1.35 && car.speed > 260) || (peakCurv >= 0.16 && car.speed > 320 && !car.drifting),
    drift: wantDrift,
    nitro: fireNitro,
  };
}

export const computeDemoInput = computeAiDriverInput;

function getRacerProgressKey(car, totalSamples) {
  if (car.finished) return 1e9 - car.finishTimeSec;
  if (car.lap === 1 && car.furthestCheckpoint === 0 && car.progressIdx > totalSamples * 0.8) {
    return car.progressIdx - totalSamples;
  }
  return (car.lap - 1) * totalSamples + car.progressIdx;
}

function getAllRacers(session) {
  return [session.car, ...(session.rivals || [])];
}

function getRankOf(session, targetCar) {
  const n = session.geometry.samples.length;
  const sorted = getAllRacers(session).sort((a, b) => getRacerProgressKey(b, n) - getRacerProgressKey(a, n));
  return Math.max(1, sorted.indexOf(targetCar) + 1);
}

function findAheadTarget(session, shooter) {
  const n = session.geometry.samples.length;
  const myScore = getRacerProgressKey(shooter, n);
  let best = null;
  let bestDelta = Infinity;
  for (const r of getAllRacers(session)) {
    if (r === shooter || r.finished) continue;
    const score = getRacerProgressKey(r, n);
    if (score > myScore && score - myScore < bestDelta) {
      bestDelta = score - myScore;
      best = r;
    }
  }
  return best;
}

function activateItem(session, car, itemId) {
  if (!itemId || !ITEM_TYPES[itemId]) return false;
  car.heldItem = null;
  car.itemUseCooldown = 0.25;
  if (car.isPlayer) session.itemsUsed += 1;

  if (itemId === 'turbo') {
    car.nitroActiveSec = Math.max(car.nitroActiveSec, 2.4);
    car.nitro = clamp(car.nitro + 25, 0, 100);
  } else if (itemId === 'shield') {
    car.shieldSec = 6.0;
  } else if (itemId === 'magnet') {
    car.magnetSec = 4.5;
  } else if (itemId === 'oil') {
    const ox = car.x - Math.cos(car.heading) * 34;
    const oy = car.y - Math.sin(car.heading) * 34;
    session.hazards.push({
      id: `oil-${session._nextId++}`,
      ownerId: car.id,
      x: ox,
      y: oy,
      radius: 34,
      lifeSec: 18,
      armSec: 0.45,
    });
    if (session.hazards.length > 12) session.hazards.shift();
  } else if (itemId === 'missile') {
    const target = findAheadTarget(session, car);
    const startClosest = findClosestSample(session.geometry, car.x, car.y);
    session.projectiles.push({
      id: `mis-${session._nextId++}`,
      ownerId: car.id,
      targetId: target ? target.id : null,
      x: car.x + Math.cos(car.heading) * 24,
      y: car.y + Math.sin(car.heading) * 24,
      heading: car.heading,
      speed: 740,
      sampleIdx: startClosest.index,
      lifeSec: 5.5,
    });
    if (target?.isPlayer) {
      session.incomingWarningSec = Math.max(session.incomingWarningSec, 1.5);
    }
  }

  if (car.isPlayer || Math.hypot(car.x - session.car.x, car.y - session.car.y) < 900) {
    session.events.push({ type: 'itemUse', itemId, ownerId: car.id, isPlayer: car.isPlayer });
  }
  return true;
}

function applyDisruptionHit(session, victim, ownerId, stunDuration) {
  if (victim.shieldSec > 0) {
    victim.shieldSec = 0;
    if (victim.isPlayer || Math.hypot(victim.x - session.car.x, victim.y - session.car.y) < 900) {
      session.events.push({ type: 'shieldBlock', targetId: victim.id, isPlayer: victim.isPlayer });
    }
    return;
  }
  victim.stunSec = Math.max(victim.stunSec, stunDuration);
  victim.vx *= 0.62;
  victim.vy *= 0.62;
  victim.speed = Math.hypot(victim.vx, victim.vy);
  victim.driftChain = 0;
  victim.chainWindowSec = 0;
  if (ownerId === 'player' && !victim.isPlayer) session.rivalsHit += 1;
  if (victim.isPlayer) {
    session.events.push({ type: 'playerHit', ownerId });
  } else if (ownerId === 'player' || Math.hypot(victim.x - session.car.x, victim.y - session.car.y) < 900) {
    session.events.push({ type: 'hit', targetId: victim.id, targetName: victim.name, ownerId });
  }
}

function stepCarPhysics(session, car, dt, input, { recordPlayer = false, speedMult = 1 } = {}) {
  const samples = session.geometry.samples;
  const halfW = session.geometry.roadHalfWidth;
  const preClosest = findClosestSample(session.geometry, car.x, car.y);

  // Decrement item/status timers
  if (car.nitroActiveSec > 0) car.nitroActiveSec = Math.max(0, car.nitroActiveSec - dt);
  if (car.shieldSec > 0) car.shieldSec = Math.max(0, car.shieldSec - dt);
  if (car.magnetSec > 0) car.magnetSec = Math.max(0, car.magnetSec - dt);
  if (car.stunSec > 0) car.stunSec = Math.max(0, car.stunSec - dt);
  if (car.padBoostCooldown > 0) car.padBoostCooldown = Math.max(0, car.padBoostCooldown - dt);
  if (car.itemUseCooldown > 0) car.itemUseCooldown = Math.max(0, car.itemUseCooldown - dt);
  if (car.chainWindowSec > 0) {
    car.chainWindowSec = Math.max(0, car.chainWindowSec - dt);
    if (car.chainWindowSec === 0 && !car.drifting) car.driftChain = 0;
  }

  // Mystery-box roulette countdown
  if (car.rouletteSec > 0) {
    car.rouletteSec = Math.max(0, car.rouletteSec - dt);
    const spinIdx = Math.floor(session.raceTimeSec * 18) % ITEM_KEYS.length;
    car.rouletteDisplay = ITEM_KEYS[spinIdx];
    if (car.rouletteSec === 0) {
      car.rouletteDisplay = null;
      if (car.isPlayer && car.heldItem) {
        session.events.push({ type: 'itemPickup', itemId: car.heldItem });
      }
    }
  }

  // Item trigger (player or AI)
  if (input.useItem && car.heldItem && car.rouletteSec <= 0 && car.itemUseCooldown <= 0) {
    activateItem(session, car, car.heldItem);
  }

  // Magnet Autopilot blends spline steering smoothly unless player manually overrides
  let effInput = input;
  const manualSteer = Boolean(input.left) || Boolean(input.right);
  if (car.magnetSec > 0 && car.isPlayer && !manualSteer) {
    const aiGuide = computeAiDriverInput(session, car, 0);
    effInput = { ...input, left: aiGuide.left, right: aiGuide.right, brake: false, throttle: true };
  }

  const steer = clamp((effInput.right ? 1 : 0) - (effInput.left ? 1 : 0), -1, 1);
  const brake = Boolean(effInput.brake);
  const throttle = brake ? 0 : (effInput.throttle !== false ? 1 : 0);
  const wantDrift = Boolean(effInput.drift) && car.stunSec <= 0 && car.speed > (car.drifting ? 95 : 125);

  // Activate Nitro when requested and >= 25 charge
  if (effInput.nitro && car.nitro >= 25 && car.nitroActiveSec <= 0.05) {
    car.nitroActiveSec = Math.min(2.2, 0.85 + (car.nitro / 100) * 1.3);
    car.nitro = Math.max(0, car.nitro - 45);
    if (recordPlayer) session.events.push({ type: 'nitro' });
  }

  const shieldActive = car.shieldSec > 0;
  const magnetMult = car.magnetSec > 0 ? 1.22 : 1.0;
  const stunMult = car.stunSec > 0 ? 0.58 : 1.0;
  const boostMult = (car.nitroActiveSec > 0 ? 1.32 : 1.0) * magnetMult * stunMult;
  const offTrackDrag = car.offTrack && !shieldActive ? 0.84 : 1.0;

  // Progressive steering ramp so binary keys feel smooth instead of twitchy
  const steerRate = Math.abs(steer) > 0.05 ? 10.5 : 16;
  car.steerSmooth = lerp(car.steerSmooth || 0, steer, 1 - Math.exp(-steerRate * dt));

  // Steering & Counter-Steer Drift Dynamics with Yaw Inertia + One-Button Auto-Direction Drift
  const wasDrifting = car.drifting;
  if (!wasDrifting) {
    if (wantDrift) {
      let nextDir = 0;
      if (Math.abs(steer) > 0.05) {
        nextDir = steer > 0 ? 1 : -1;
      } else {
        let peakCurv = 0;
        let peakSigned = 0;
        for (let k = 3; k <= 10; k += 1) {
          const sc = samples[(preClosest.index + k) % samples.length].smoothCurvature;
          if (Math.abs(sc) > peakCurv) {
            peakCurv = Math.abs(sc);
            peakSigned = sc;
          }
        }
        if (Math.abs(peakSigned) >= 0.025) nextDir = Math.sign(peakSigned);
      }

      if (nextDir !== 0) {
        car.drifting = true;
        car.driftDir = nextDir;
        if (car.chainWindowSec > 0) {
          car.driftChain = Math.min(6, car.driftChain + 1);
        } else {
          car.driftChain = 1;
        }
        car.chainWindowSec = 0;
      } else {
        car.drifting = false;
        car.driftDir = 0;
      }
    } else {
      car.drifting = false;
      car.driftDir = 0;
    }
  } else if (!wantDrift) {
    car.drifting = false;
  }

  const speedTurnFactor = clamp(car.speed / 120, 0.35, 1.15);
  let targetYawRate;
  if (car.stunSec > 0) {
    targetYawRate = Math.sin(session.raceTimeSec * 28) * 1.4;
  } else if (car.drifting) {
    const steerAlign = steer * car.driftDir; // +1 into bend, 0 neutral, -1 counter-steer
    if (steerAlign > 0.05) targetYawRate = car.driftDir * 2.65;
    else if (steerAlign < -0.05) targetYawRate = car.driftDir * -0.45;
    else targetYawRate = car.driftDir * 1.22;
  } else if (Math.abs(steer) > 0.05) {
    targetYawRate = car.steerSmooth * 1.95;
  } else if (effInput.assist !== false && car.speed > 70 && Math.abs(preClosest.sample.smoothCurvature) < 0.022) {
    // Gentle straight-line lane-flow stabilization (releases control in corners so players must steer)
    const ahead = samples[(preClosest.index + 5) % samples.length];
    const roadErr = wrapAngle(ahead.heading - car.heading);
    if (Math.abs(roadErr) < 0.55) {
      const centerBias = -clamp(preClosest.signedOffset / (halfW * 1.5), -0.45, 0.45) * 0.36;
      const alignErr = wrapAngle(ahead.heading + centerBias - car.heading);
      targetYawRate = clamp(alignErr * 1.15, -0.28, 0.28);
    } else {
      targetYawRate = 0;
    }
  } else {
    targetYawRate = 0;
  }

  const yawResponse = 1 - Math.exp(-(car.drifting ? 8.5 : 11.0) * dt);
  car.yawVel = lerp(car.yawVel, targetYawRate * speedTurnFactor, yawResponse);
  car.heading = wrapAngle(car.heading + car.yawVel * dt);
  car.steerVisual = lerp(car.steerVisual, car.steerSmooth * 0.48, 1 - Math.exp(-16 * dt));

  // Release drift -> Mini-turbo slingshot if charged
  if (wasDrifting && !car.drifting) {
    car.lastSkid = null;
    if (car.driftHoldSec >= 0.36) {
      const chainMult = 1 + Math.min(4, Math.max(0, car.driftChain - 1)) * 0.25;
      const bonus = clamp(car.driftHoldSec * 0.46 + (car.driftChain - 1) * 0.08, 0.28, 0.95);
      car.nitroActiveSec = Math.max(car.nitroActiveSec, bonus);
      if (recordPlayer) {
        const pts = Math.round(car.driftHoldSec * 220 * chainMult);
        session.driftScore += pts;
        car.chainWindowSec = 1.45;
        session.events.push({
          type: 'slingshot',
          points: pts,
          tier: car.driftTier,
          chain: car.driftChain,
        });
      }
    } else {
      car.driftChain = 0;
      car.chainWindowSec = 0;
    }
    car.driftDir = 0;
  }

  if (car.drifting) {
    car.driftHoldSec += dt;
    car.driftTier = car.driftHoldSec >= 1.35 ? 3 : car.driftHoldSec >= 0.72 ? 2 : 1;
    const slipBoost = 1 + clamp(Math.abs(car.slipAngle) * 1.1, 0, 0.45);
    car.nitro = clamp(car.nitro + dt * 24 * slipBoost, 0, 100);
    if (recordPlayer) {
      const chainMult = 1 + Math.min(4, Math.max(0, car.driftChain - 1)) * 0.25;
      session.driftScore += Math.round(dt * 140 * chainMult);
    }
  } else {
    car.driftHoldSec = 0;
    car.driftTier = 0;
    car.lastSkid = null;
  }

  const fwdX = Math.cos(car.heading);
  const fwdY = Math.sin(car.heading);
  const vFwd = car.vx * fwdX + car.vy * fwdY;
  const vLat = -car.vx * fwdY + car.vy * fwdX;

  const accel = (throttle * 425 * boostMult * speedMult - (brake ? 460 : 0)) * offTrackDrag;
  const maxSpeed = 415 * boostMult * speedMult * offTrackDrag;
  let nextFwd = vFwd + accel * dt;
  nextFwd *= Math.pow(car.offTrack && !shieldActive ? 0.56 : (car.drifting ? 0.78 : 0.86), dt);
  nextFwd = clamp(nextFwd, -110, maxSpeed);

  const lateralGrip = car.drifting ? 2.45 : 9.2;
  const nextLat = vLat * Math.exp(-lateralGrip * dt);

  car.vx = fwdX * nextFwd - fwdY * nextLat;
  car.vy = fwdY * nextFwd + fwdX * nextLat;
  car.x += car.vx * dt;
  car.y += car.vy * dt;
  car.speed = Math.hypot(car.vx, car.vy);
  car.slipAngle = car.speed > 30 ? Math.atan2(nextLat, Math.max(40, nextFwd)) : 0;

  // Track boundary check & smooth outer guardrail bounce (perpendicular clamp never stalls on curved hairpins)
  const closest = findClosestSample(session.geometry, car.x, car.y);
  const perpDist = Math.abs(closest.signedOffset);
  car.offTrack = perpDist > halfW;
  const wallLimit = halfW + 14;
  if (perpDist > wallLimit) {
    const sign = closest.signedOffset >= 0 ? 1 : -1;
    const outNx = closest.sample.nx * sign;
    const outNy = closest.sample.ny * sign;
    const pushBack = perpDist - wallLimit;
    car.x -= outNx * pushBack;
    car.y -= outNy * pushBack;
    const tx = Math.cos(closest.sample.heading);
    const ty = Math.sin(closest.sample.heading);
    const vOut = car.vx * outNx + car.vy * outNy;
    const vTan = car.vx * tx + car.vy * ty;
    const bouncedOut = vOut > 0 ? -vOut * 0.28 : vOut;
    const tanKeep = shieldActive ? 0.96 : 0.90;
    const nextTan = vTan > 0 ? Math.max(vTan * tanKeep, Math.min(vTan, 165)) : vTan * 0.85;
    car.vx = tx * nextTan + outNx * bouncedOut;
    car.vy = ty * nextTan + outNy * bouncedOut;
    car.speed = Math.hypot(car.vx, car.vy);
    const tangentDiff = wrapAngle(closest.sample.heading - car.heading);
    if (Math.abs(tangentDiff) > 0.35) {
      car.heading = wrapAngle(car.heading + tangentDiff * 0.32);
    }
    car.driftChain = 0;
    car.chainWindowSec = 0;
    if (recordPlayer) {
      session.apexStreak = 0;
      session.events.push({ type: 'wall' });
    }
  }

  // Boost pad collision
  if (car.padBoostCooldown <= 0 && session.geometry.boostPads?.length) {
    for (let i = 0; i < session.geometry.boostPads.length; i += 1) {
      const pad = session.geometry.boostPads[i];
      if (Math.hypot(car.x - pad.x, car.y - pad.y) <= 64) {
        car.nitroActiveSec = Math.max(car.nitroActiveSec, 1.15);
        car.nitro = clamp(car.nitro + 12, 0, 100);
        car.padBoostCooldown = 1.2;
        if (recordPlayer) session.events.push({ type: 'boostPad' });
        break;
      }
    }
  }

  // Mystery item box pickup
  const pickRadius = car.magnetSec > 0 ? 72 : 46;
  if (session.itemBoxes?.length) {
    for (let i = 0; i < session.itemBoxes.length; i += 1) {
      const box = session.itemBoxes[i];
      if (box.respawnSec > 0) continue;
      if (Math.hypot(car.x - box.x, car.y - box.y) <= pickRadius) {
        box.respawnSec = 6.0;
        if (!car.heldItem && car.rouletteSec <= 0) {
          const rank = getRankOf(session, car);
          let itemId = rollItemForRank(session._rng, rank);
          if (itemId === car.lastRolledItem) {
            itemId = rollItemForRank(session._rng, rank);
          }
          car.lastRolledItem = itemId;
          car.heldItem = itemId;
          if (car.isPlayer && !session.isDemo) {
            car.rouletteSec = 0.55;
            car.rouletteDisplay = ITEM_KEYS[0];
          } else {
            car.aiItemDelaySec = 1.2 + session._rng.next() * 2.2;
          }
        }
        break;
      }
    }
  }

  // True Inner Apex Clipping Bonus (player only)
  if (recordPlayer) {
    const signedCurv = closest.sample.signedCurvature;
    const innerSide = signedCurv >= 0 ? 1 : -1;
    const innerOffset = closest.signedOffset * innerSide;
    if (
      car.drifting
      && !car.offTrack
      && car.speed > 135
      && closest.sample.curvature >= 0.042
      && innerOffset >= halfW * 0.22
      && session.apexCooldown <= 0
    ) {
      session.apexClips += 1;
      session.apexStreak += 1;
      const pts = 150 + Math.min(4, session.apexStreak - 1) * 50;
      car.nitro = clamp(car.nitro + 25, 0, 100);
      session.driftScore += pts;
      session.apexCooldown = 1.35;
      session.events.push({
        type: 'apex',
        x: car.x,
        y: car.y,
        points: pts,
        combo: session.apexStreak,
      });
    }

    // Record twin tire skid segments while drifting
    if (car.drifting && car.speed > 125) {
      const rearX = car.x - fwdX * 14;
      const rearY = car.y - fwdY * 14;
      const sideX = -fwdY * 7.5;
      const sideY = fwdX * 7.5;
      const curPt = {
        x1: rearX + sideX,
        y1: rearY + sideY,
        x2: rearX - sideX,
        y2: rearY - sideY,
        tier: car.driftTier,
        alpha: 0.78,
      };
      if (car.lastSkid && Math.hypot(curPt.x1 - car.lastSkid.x1, curPt.y1 - car.lastSkid.y1) <= 44) {
        session.newSkids.push({
          px1: car.lastSkid.x1,
          py1: car.lastSkid.y1,
          px2: car.lastSkid.x2,
          py2: car.lastSkid.y2,
          x1: curPt.x1,
          y1: curPt.y1,
          x2: curPt.x2,
          y2: curPt.y2,
          tier: car.driftTier,
          slip: clamp(Math.abs(car.slipAngle), 0, 1.2),
        });
      }
      car.lastSkid = curPt;
      session.skids.push(curPt);
      if (session.skids.length > 180) session.skids.shift();
    }
  }

  // Update progress index for live ranking
  car.progressIdx = closest.index;
  return closest;
}

export function stepRace(session, dtSec, input = {}) {
  session.events = [];
  session.newSkids = [];
  if (session.phase === 'paused' || session.phase === 'finished') return;
  const dt = clamp(dtSec, 0, 0.05);

  if (session.phase === 'countdown') {
    const prevInt = Math.ceil(session.countdownSec);
    session.countdownSec -= dt;
    const nextInt = Math.ceil(session.countdownSec);
    if (nextInt !== prevInt && nextInt >= 1) {
      session.events.push({ type: 'countdown', value: nextInt });
    }
    if (session.countdownSec <= 0) {
      session.countdownSec = 0;
      session.phase = 'racing';
      session.events.push({ type: 'go' });
    }
    return;
  }

  session.raceTimeSec += dt;
  if (session.apexCooldown > 0) session.apexCooldown = Math.max(0, session.apexCooldown - dt);
  if (session.incomingWarningSec > 0) session.incomingWarningSec = Math.max(0, session.incomingWarningSec - dt);
  if (session.liveSplit) {
    session.liveSplit.age += dt;
    if (session.liveSplit.age > 2.4) session.liveSplit = null;
  }

  // Respawn mystery item boxes
  if (session.itemBoxes?.length) {
    for (let i = 0; i < session.itemBoxes.length; i += 1) {
      if (session.itemBoxes[i].respawnSec > 0) {
        session.itemBoxes[i].respawnSec = Math.max(0, session.itemBoxes[i].respawnSec - dt);
      }
    }
  }

  const samples = session.geometry.samples;
  const totalSamples = samples.length;
  const car = session.car;

  // Step player car
  const playerClosest = stepCarPhysics(session, car, dt, input, { recordPlayer: true, speedMult: 1 });

  // Step 4 AI rivals with gentle rubber-banding (±5%) and autonomous item usage
  const playerProgress = getRacerProgressKey(car, totalSamples);
  if (session.rivals?.length) {
    for (let i = 0; i < session.rivals.length; i += 1) {
      const rival = session.rivals[i];
      const rivalProgress = getRacerProgressKey(rival, totalSamples);
      const gapSamples = rivalProgress - playerProgress;
      const rubberBand = session.isDemo ? 1.0 : clamp(1 - gapSamples * 0.0012, 0.95, 1.05);
      const lanePref = [-0.58, 0.58, -0.22, 0.22][i % 4];
      const rivalInput = computeAiDriverInput(session, rival, lanePref);
      if (rival.heldItem && rival.rouletteSec <= 0) {
        rival.aiItemDelaySec -= dt;
        if (rival.aiItemDelaySec <= 0) rivalInput.useItem = true;
      }
      const rClosest = stepCarPhysics(session, rival, dt, rivalInput, {
        recordPlayer: false,
        speedMult: rival.pace * rubberBand,
      });
      const rProg = rClosest.index / totalSamples;
      if (rProg > 0.22 && rProg < 0.45 && rival.furthestCheckpoint === 0) rival.furthestCheckpoint = 1;
      else if (rProg > 0.48 && rProg < 0.72 && rival.furthestCheckpoint === 1) rival.furthestCheckpoint = 2;
      else if (rProg > 0.75 && rival.furthestCheckpoint === 2) rival.furthestCheckpoint = 3;
      if (rival.furthestCheckpoint === 3 && rival.lastSampleIdx > totalSamples * 0.8 && rClosest.index < totalSamples * 0.2) {
        rival.furthestCheckpoint = 0;
        if (!session.isDemo && !rival.finished) {
          if (rival.lap >= session.totalLaps) {
            rival.finished = true;
            rival.finishTimeSec = session.raceTimeSec;
          } else {
            rival.lap += 1;
          }
        }
      }
      rival.lastSampleIdx = rClosest.index;
    }
  }

  // Soft car-to-car separation among all racers (never traps or clips through walls)
  const racers = getAllRacers(session);
  const wallLimit = session.geometry.roadHalfWidth + 14;
  for (let i = 0; i < racers.length; i += 1) {
    for (let j = i + 1; j < racers.length; j += 1) {
      const a = racers[i];
      const b = racers[j];
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const dist = Math.hypot(dx, dy);
      if (dist > 0.001 && dist < 38) {
        const nx = dx / dist;
        const ny = dy / dist;
        const push = (38 - dist) * 0.5;
        a.x -= nx * push;
        a.y -= ny * push;
        b.x += nx * push;
        b.y += ny * push;
        const aBoost = a.shieldSec > 0 || a.nitroActiveSec > 0 ? 1.4 : 1.0;
        const bBoost = b.shieldSec > 0 || b.nitroActiveSec > 0 ? 1.4 : 1.0;
        a.vx -= nx * 32 * bBoost;
        a.vy -= ny * 32 * bBoost;
        b.vx += nx * 32 * aBoost;
        b.vy += ny * 32 * aBoost;
        // Clamp back inside guardrail if pushed past
        for (const r of [a, b]) {
          const rc = findClosestSample(session.geometry, r.x, r.y);
          if (rc.dist > wallLimit) {
            const sgn = rc.signedOffset >= 0 ? 1 : -1;
            r.x = rc.sample.x + rc.sample.nx * sgn * wallLimit;
            r.y = rc.sample.y + rc.sample.ny * sgn * wallLimit;
          }
        }
      }
    }
  }

  // Step homing missiles
  for (let i = session.projectiles.length - 1; i >= 0; i -= 1) {
    const p = session.projectiles[i];
    p.lifeSec -= dt;
    if (p.lifeSec <= 0) {
      session.projectiles.splice(i, 1);
      continue;
    }
    const target = p.targetId ? racers.find((r) => r.id === p.targetId) : null;
    let aimX;
    let aimY;
    if (target && Math.hypot(target.x - p.x, target.y - p.y) < 360) {
      aimX = target.x;
      aimY = target.y;
    } else {
      const nextIdx = (p.sampleIdx + 4) % totalSamples;
      aimX = samples[nextIdx].x;
      aimY = samples[nextIdx].y;
    }
    const wantHeading = Math.atan2(aimY - p.y, aimX - p.x);
    p.heading = wrapAngle(p.heading + clamp(wrapAngle(wantHeading - p.heading), -5.5 * dt, 5.5 * dt));
    p.x += Math.cos(p.heading) * p.speed * dt;
    p.y += Math.sin(p.heading) * p.speed * dt;
    p.sampleIdx = findClosestSample(session.geometry, p.x, p.y).index;

    let hitAny = false;
    for (let j = 0; j < racers.length; j += 1) {
      const r = racers[j];
      if (r.id === p.ownerId) continue;
      if (Math.hypot(r.x - p.x, r.y - p.y) <= 36) {
        applyDisruptionHit(session, r, p.ownerId, 1.4);
        hitAny = true;
        break;
      }
    }
    if (hitAny) session.projectiles.splice(i, 1);
  }

  // Step oil slick hazards
  for (let i = session.hazards.length - 1; i >= 0; i -= 1) {
    const h = session.hazards[i];
    h.lifeSec -= dt;
    if (h.armSec > 0) h.armSec = Math.max(0, h.armSec - dt);
    if (h.lifeSec <= 0) {
      session.hazards.splice(i, 1);
      continue;
    }
    let triggered = false;
    for (let j = 0; j < racers.length; j += 1) {
      const r = racers[j];
      if (h.armSec > 0 && r.id === h.ownerId) continue;
      if (Math.hypot(r.x - h.x, r.y - h.y) <= h.radius) {
        applyDisruptionHit(session, r, h.ownerId, 1.25);
        triggered = true;
        break;
      }
    }
    if (triggered) session.hazards.splice(i, 1);
  }

  // Ghost recording for current lap (skipped for lobby demo sessions)
  const lapElapsed = session.raceTimeSec - session.lapStartSec;
  if (!session.isDemo && lapElapsed >= session.nextGhostSampleSec) {
    // A first-time driver may need >57.6 s. Retain the entire lap in the same
    // storage budget by thinning earlier samples, never by clipping the finish.
    if (session.currentLapGhost.length >= MAX_GHOST_FRAMES - 1) {
      session.currentLapGhost = session.currentLapGhost.filter((_, i) => i % 2 === 0);
      session.ghostInterval *= 2;
    }
    session.currentLapGhost.push(ghostFrame(car, lapElapsed));
    session.nextGhostSampleSec += session.ghostInterval;
  }

  // Checkpoint progression, live ghost sector split & Lap completion (player)
  const progress = playerClosest.index / totalSamples;
  const recordSectorSplit = (sector) => {
    const refSec = session.ghostSectorTimes?.[sector];
    if (Number.isFinite(refSec)) {
      const deltaSec = Math.round((lapElapsed - refSec) * 100) / 100;
      session.liveSplit = {
        sector,
        deltaSec,
        age: 0,
        isChallenge: Boolean(session.challenge),
      };
      session.events.push({ type: 'split', sector, deltaSec });
    }
  };
  if (progress > 0.22 && progress < 0.45 && session.furthestCheckpoint === 0) {
    session.furthestCheckpoint = 1;
    recordSectorSplit(1);
  } else if (progress > 0.48 && progress < 0.72 && session.furthestCheckpoint === 1) {
    session.furthestCheckpoint = 2;
    recordSectorSplit(2);
  } else if (progress > 0.75 && session.furthestCheckpoint === 2) {
    session.furthestCheckpoint = 3;
  }
  car.furthestCheckpoint = session.furthestCheckpoint;

  // Detect crossing start/finish line forward after hitting all 3 checkpoints
  if (session.furthestCheckpoint === 3 && session.lastSampleIdx > totalSamples * 0.8 && playerClosest.index < totalSamples * 0.2) {
    const lapSec = session.raceTimeSec - session.lapStartSec;
    if (session.isDemo) {
      session.lapStartSec = session.raceTimeSec;
      session.furthestCheckpoint = 0;
      car.furthestCheckpoint = 0;
      session.lastSampleIdx = playerClosest.index;
      car.lastSampleIdx = playerClosest.index;
      session.playerRank = getRankOf(session, car);
      return;
    }

    const finish = ghostFrame(car, lapSec);
    const end = session.currentLapGhost.length - 1;
    if (session.currentLapGhost[end]?.[0] === finish[0]) session.currentLapGhost[end] = finish;
    else session.currentLapGhost.push(finish);
    session.lapTimes.push(lapSec);
    const beatSessionBest = lapSec < session.bestLapSec;
    if (beatSessionBest) {
      session.bestLapSec = lapSec;
      session.bestLapGhost = session.currentLapGhost.slice();
    }
    session.lastSplitDeltaSec = session.lapTimes.length > 1
      ? lapSec - session.lapTimes[session.lapTimes.length - 2]
      : null;

    session.lapStartSec = session.raceTimeSec;
    session.currentLapGhost = [ghostFrame(car, 0)];
    session.ghostInterval = GHOST_SAMPLE_SEC;
    session.nextGhostSampleSec = GHOST_SAMPLE_SEC;
    session.furthestCheckpoint = 0;
    car.furthestCheckpoint = 0;

    if (session.lap >= session.totalLaps) {
      car.finished = true;
      car.finishTimeSec = session.raceTimeSec;
      session.playerRank = getRankOf(session, car);
      session.phase = 'finished';
      session.events.push({ type: 'finish', lapSec, rank: session.playerRank });
    } else {
      session.lap += 1;
      car.lap = session.lap;
      if (!session.challenge) {
        const playbackSec = Array.isArray(session.ghostPlayback) && session.ghostPlayback.length > 0
          ? session.ghostPlayback[session.ghostPlayback.length - 1][0]
          : Infinity;
        if (beatSessionBest && session.bestLapGhost && (!session.ghostPlayback || lapSec < playbackSec)) {
          session.ghostPlayback = session.bestLapGhost;
          session.ghostSectorTimes = computeGhostSectorTimes(session.geometry, session.ghostPlayback);
        }
      }
      session.events.push({ type: 'lap', lap: session.lap, lapSec });
    }
  }
  session.lastSampleIdx = playerClosest.index;
  car.lastSampleIdx = playerClosest.index;
  car.lap = session.lap;
  session.playerRank = getRankOf(session, car);
}

export function formatRaceTime(sec) {
  if (!Number.isFinite(sec) || sec < 0) return '--:--.--';
  const ticks = Math.round(sec * 100);
  const mins = Math.floor(ticks / 6000);
  const secs = Math.floor(ticks / 100) % 60;
  const cs = ticks % 100;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${String(cs).padStart(2, '0')}`;
}

export function summarizeRace(session) {
  const totalSec = session.raceTimeSec;
  const rank = session.playerRank || 1;
  let medal = sunlight(session.circuit, totalSec).day
    ? 'GOLD'
    : totalSec <= session.circuit.silverSec
      ? 'SILVER'
      : 'BRONZE';
  if (rank === 1 && medal === 'BRONZE') medal = 'SILVER';
  const timeBonus = Math.max(0, Math.round((session.circuit.silverSec + 30 - totalSec) * 100));
  const medalBonus = medal === 'GOLD' ? 3000 : medal === 'SILVER' ? 1500 : 500;
  const rankBonus = Math.max(0, (6 - rank) * 400);
  const score = Math.max(100, timeBonus + medalBonus + rankBonus + session.driftScore);
  const challengeDeltaSec = Number.isFinite(session.challenge?.totalSec)
    ? Math.round((totalSec - session.challenge.totalSec) * 100) / 100
    : null;
  return {
    circuitId: session.circuit.id,
    circuitName: session.circuit.name,
    totalSec,
    bestLapSec: Number.isFinite(session.bestLapSec) ? session.bestLapSec : totalSec,
    lapTimes: [...session.lapTimes],
    driftScore: session.driftScore,
    apexClips: session.apexClips || 0,
    rank,
    totalRacers: session.totalRacers || 5,
    itemsUsed: session.itemsUsed || 0,
    rivalsHit: session.rivalsHit || 0,
    medal,
    score,
    bestLapGhost: session.bestLapGhost,
    dailyDate: session.circuit.dailyDate || null,
    challengeDeltaSec,
    usedAi: Boolean(session.usedAi),
  };
}

const CIRCUIT_CODES = ['neon-oval', 'harbor-hairpins', 'skyway-chicane', 'daily'];

/**
 * Uniformly resamples, delta-quantizes, and compresses a ghost lap into an ultra-compact URL token.
 * Full links use up to 140 frames (~450 chars); QR mode uses 12-18 frames fitting QR Version 10 Level M (<= 213 bytes).
 */
export async function encodeGhostChallenge(summary, { maxFrames = MAX_SHARE_GHOST_FRAMES, quantStep = 1 } = {}) {
  if (!summary || !Array.isArray(summary.bestLapGhost) || summary.bestLapGhost.length < 3) return null;
  const src = summary.bestLapGhost;
  const cIdx = CIRCUIT_CODES.indexOf(summary.circuitId);
  if (cIdx < 0) return null;

  const limit = clamp(Math.round(maxFrames), 8, MAX_SHARE_GHOST_FRAMES);
  const count = Math.min(src.length, limit);
  const durSec = Math.max(0.5, src[src.length - 1][0] - src[0][0]);
  const qStep = clamp(Math.round(quantStep), 1, 20);
  const hScale = qStep > 1 ? 16 : 50; // 0.06 rad in QR mode, 0.02 rad in full link mode

  const delta = [];
  let px = 0;
  let py = 0;
  let ph = 0;
  for (let i = 0; i < count; i += 1) {
    const t = src[0][0] + (count > 1 ? (i / (count - 1)) * durSec : 0);
    const pose = sampleGhostAt(src, t) || { x: src[0][1], y: src[0][2], heading: src[0][3] };
    const x = Math.round(pose.x / qStep);
    const y = Math.round(pose.y / qStep);
    const h = Math.round(wrapAngle(pose.heading) * hScale);
    if (i === 0) {
      delta.push(x, y, h);
    } else {
      const halfTurn = Math.round(Math.PI * hScale);
      const fullTurn = halfTurn * 2;
      let dh = h - ph;
      while (dh > halfTurn) dh -= fullTurn;
      while (dh < -halfTurn) dh += fullTurn;
      delta.push(x - px, y - py, dh);
    }
    px = x;
    py = y;
    ph = h;
  }

  // Compact positional array: [version, circuitIdx, dailyDate, totalCs, bestCs, medalChar, qStep, durCs, ...deltas]
  const payload = [
    2,
    cIdx,
    summary.dailyDate || '',
    Math.round(summary.totalSec * 100),
    Math.round(summary.bestLapSec * 100),
    String(summary.medal || 'B')[0],
    qStep,
    Math.round(durSec * 100),
    ...delta,
  ];
  return compressToUrlToken(payload);
}

/**
 * Validates and decodes a shared `#ghost=<token>` URL challenge back into playable ghost frames.
 */
export async function decodeGhostChallenge(token) {
  if (typeof token !== 'string' || !token) return null;
  const raw = await decompressFromUrlToken(token, 48 * 1024);
  if (!raw) return null;
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!Array.isArray(parsed) || parsed.length < 17 || parsed[0] !== 2) return null;
  const [, cIdx, dailyDate, totalCs, bestCs, medalChar, qStep, durCs] = parsed;
  const circuitId = CIRCUIT_CODES[cIdx];
  if (!circuitId) return null;
  if (circuitId === 'daily' && !/^\d{4}-\d{2}-\d{2}$/.test(String(dailyDate || ''))) return null;
  if (!Number.isFinite(totalCs) || totalCs <= 0 || totalCs > 360000) return null;
  if (!Number.isFinite(bestCs) || bestCs <= 0 || bestCs > 360000) return null;
  if (!Number.isFinite(qStep) || qStep < 1 || qStep > 20) return null;
  if (!Number.isFinite(durCs) || durCs <= 0 || durCs > 360000) return null;

  const flatLen = parsed.length - 8;
  if (flatLen < 9 || flatLen > MAX_GHOST_FRAMES * 3 || flatLen % 3 !== 0) return null;
  const count = flatLen / 3;
  const durSec = durCs / 100;
  const hScale = qStep > 1 ? 16 : 50;

  const frames = [];
  let x = 0;
  let y = 0;
  let h = 0;
  for (let i = 0; i < count; i += 1) {
    const baseIdx = 8 + i * 3;
    const dx = parsed[baseIdx];
    const dy = parsed[baseIdx + 1];
    const dh = parsed[baseIdx + 2];
    if (!Number.isFinite(dx) || !Number.isFinite(dy) || !Number.isFinite(dh)) return null;
    if (i === 0) {
      x = dx;
      y = dy;
      h = dh;
    } else {
      x += dx;
      y += dy;
      h += dh;
    }
    const wx = Math.round(x * qStep);
    const wy = Math.round(y * qStep);
    if (Math.abs(wx) > 10000 || Math.abs(wy) > 10000) return null;
    const tSec = count > 1 ? Math.round(((i / (count - 1)) * durSec) * 100) / 100 : 0;
    frames.push([tSec, wx, wy, Math.round(wrapAngle(h / hScale) * 100) / 100]);
  }
  const medalMap = { G: 'GOLD', S: 'SILVER', B: 'BRONZE' };
  return {
    circuitId,
    dailyDate: circuitId === 'daily' ? dailyDate : '',
    totalSec: totalCs / 100,
    bestLapSec: bestCs / 100,
    medal: medalMap[medalChar] || 'BRONZE',
    frames,
  };
}

export function createDefaultRecords() {
  return {
    bestScore: 0,
    races: 0,
    goldMedals: 0,
    bestDrift: 0,
    clearedCircuits: [],
    bestTimes: {},
    ghosts: {},
    dailyDate: '',
    dailyBestSec: 0,
    cameraMode: 'chase25d',
  };
}

export function normalizeRecords(raw, todayKey = formatUtcDateKey()) {
  const base = createDefaultRecords();
  if (!raw || typeof raw !== 'object') return base;
  const next = {
    bestScore: Number.isFinite(raw.bestScore) ? raw.bestScore : 0,
    races: Number.isFinite(raw.races) ? raw.races : 0,
    goldMedals: Number.isFinite(raw.goldMedals) ? raw.goldMedals : 0,
    bestDrift: Number.isFinite(raw.bestDrift) ? raw.bestDrift : 0,
    clearedCircuits: Array.isArray(raw.clearedCircuits) ? [...new Set(raw.clearedCircuits)] : [],
    bestTimes: raw.bestTimes && typeof raw.bestTimes === 'object' ? { ...raw.bestTimes } : {},
    ghosts: raw.ghosts && typeof raw.ghosts === 'object' ? { ...raw.ghosts } : {},
    dailyDate: typeof raw.dailyDate === 'string' ? raw.dailyDate : '',
    dailyBestSec: Number.isFinite(raw.dailyBestSec) ? raw.dailyBestSec : 0,
    cameraMode: CAMERA_MODES.includes(raw.cameraMode) ? raw.cameraMode : 'chase25d',
  };
  if (next.dailyDate && next.dailyDate !== todayKey) {
    delete next.bestTimes.daily;
    delete next.ghosts.daily;
    next.dailyBestSec = 0;
  }
  return next;
}

export function applyRaceResult(records, summary, todayKey = formatUtcDateKey()) {
  const next = normalizeRecords(records, todayKey);
  // A shared link can still replay an old daily course, but it must never
  // overwrite today's course, personal ghost or medal progress.
  if (summary.usedAi || (summary.dailyDate && summary.dailyDate !== todayKey)) {
    return { records: next, isNewTrackBest: false, practice: true };
  }
  next.races += 1;
  if (summary.score > next.bestScore) next.bestScore = summary.score;
  if (summary.driftScore > next.bestDrift) next.bestDrift = summary.driftScore;
  if (summary.medal === 'GOLD') next.goldMedals += 1;
  if (summary.circuitId !== 'daily' && !next.clearedCircuits.includes(summary.circuitId)) {
    next.clearedCircuits.push(summary.circuitId);
  }

  const prevBest = next.bestTimes[summary.circuitId];
  const isNewTrackBest = !prevBest || summary.totalSec < prevBest;
  if (isNewTrackBest) {
    next.bestTimes[summary.circuitId] = Math.round(summary.totalSec * 1000) / 1000;
  }
  const prevGhost = next.ghosts[summary.circuitId];
  const lastTime = prevGhost?.[prevGhost.length - 1]?.[0];
  if (summary.bestLapGhost?.length > 4 && (!Number.isFinite(lastTime) || summary.bestLapSec < lastTime)) {
    next.ghosts[summary.circuitId] = summary.bestLapGhost;
  }
  if (summary.dailyDate) {
    if (next.dailyDate !== summary.dailyDate || !next.dailyBestSec || summary.totalSec < next.dailyBestSec) {
      next.dailyDate = summary.dailyDate;
      next.dailyBestSec = Math.round(summary.totalSec * 1000) / 1000;
    }
  }
  return { records: next, isNewTrackBest };
}
