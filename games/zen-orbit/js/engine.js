/**
 * ZEN ORBIT · Pure Newtonian Orbital Slingshot Physics Engine (Node-safe, ~180 lines).
 * World space is normalized 1000×560 so every viewport renders identical gravity curves.
 */

import { clamp } from '../../../shared/app-kit.js';
import { createRngToolkit, formatUtcDateKey, hashSeed } from '../../../shared/rng.js';

export const STORAGE_KEY = 'zen_orbit_v1';
export const WORLD_W = 1000;
export const WORLD_H = 560;
export const PROBE_R = 7;
export const MAX_LAUNCH_SPEED = 460;
const GRAV_K = 460000;

// 15 minimalist handcrafted stages: positive mass = gravity well, negative mass = repulsor
export const STAGES = [
  { id: 1, name: '初弦', start: [140, 280], goal: [850, 280], bodies: [{ x: 500, y: 390, r: 44, m: 120 }], stars: [[500, 225]] },
  { id: 2, name: '弧光', start: [130, 420], goal: [860, 150], bodies: [{ x: 490, y: 280, r: 50, m: 165 }], stars: [[360, 175], [640, 145]] },
  { id: 3, name: '双子星', start: [120, 280], goal: [880, 280], bodies: [{ x: 420, y: 170, r: 38, m: 115 }, { x: 590, y: 390, r: 38, m: 115 }], stars: [[505, 280], [720, 235]] },
  { id: 4, name: '斥力帆', start: [130, 320], goal: [860, 240], bodies: [{ x: 470, y: 290, r: 36, m: -115 }, { x: 690, y: 400, r: 40, m: 130 }], stars: [[470, 155], [700, 245]] },
  { id: 5, name: '星门回环', start: [160, 160], goal: [180, 420], bodies: [{ x: 510, y: 285, r: 56, m: 230 }], stars: [[510, 120], [720, 285], [510, 445]] },
  { id: 6, name: '拉格朗日', start: [110, 280], goal: [890, 280], bodies: [{ x: 500, y: 155, r: 42, m: 150 }, { x: 500, y: 405, r: 42, m: 150 }], stars: [[340, 280], [500, 280], [660, 280]] },
  { id: 7, name: '折跃风洞', start: [120, 440], goal: [870, 120], bodies: [{ x: 350, y: 300, r: 34, m: -105 }, { x: 650, y: 270, r: 46, m: 175 }], stars: [[275, 190], [550, 130], [770, 250]] },
  { id: 8, name: '三星协奏', start: [115, 280], goal: [885, 280], bodies: [{ x: 330, y: 385, r: 34, m: 110 }, { x: 520, y: 175, r: 36, m: 120 }, { x: 700, y: 385, r: 34, m: 110 }], stars: [[330, 235], [520, 325], [700, 235]] },
  { id: 9, name: '排斥走廊', start: [120, 140], goal: [870, 430], bodies: [{ x: 380, y: 240, r: 34, m: -95 }, { x: 620, y: 330, r: 34, m: -95 }, { x: 500, y: 120, r: 32, m: 115 }], stars: [[280, 330], [505, 275], [730, 240]] },
  { id: 10, name: '深渊巨星', start: [130, 280], goal: [870, 280], bodies: [{ x: 500, y: 280, r: 66, m: 280 }], stars: [[500, 110], [500, 450]] },
  { id: 11, name: '引力芭蕾', start: [125, 430], goal: [865, 430], bodies: [{ x: 320, y: 220, r: 42, m: 155 }, { x: 680, y: 220, r: 42, m: 155 }, { x: 500, y: 410, r: 30, m: -105 }], stars: [[320, 100], [500, 245], [680, 100]] },
  { id: 12, name: '奇点终章', start: [110, 280], goal: [890, 280], bodies: [{ x: 340, y: 190, r: 34, m: 130 }, { x: 520, y: 360, r: 44, m: 185 }, { x: 690, y: 185, r: 34, m: -120 }], stars: [[340, 330], [520, 195], [720, 340]] },
  { id: 13, name: '虫洞初鸣', start: [120, 420], goal: [870, 150], bodies: [{ x: 500, y: 280, r: 58, m: 210 }], portals: [[330, 175], [680, 390]], stars: [[245, 295], [785, 270]] },
  { id: 14, name: '折跃星门', start: [115, 280], goal: [885, 280], bodies: [{ x: 420, y: 280, r: 44, m: -130 }, { x: 640, y: 165, r: 38, m: 155 }], portals: [[310, 130], [660, 415]], stars: [[245, 190], [745, 360], [820, 225]] },
  { id: 15, name: '银河终曲', start: [115, 150], goal: [875, 420], bodies: [{ x: 350, y: 320, r: 42, m: 165 }, { x: 520, y: 160, r: 36, m: -120 }, { x: 700, y: 310, r: 44, m: 175 }], portals: [[260, 420], [610, 130]], stars: [[205, 300], [510, 305], [780, 230]] },
];

const PHYSICS_DT = 1 / 240;
const STAR_BODY_CLEARANCE = PROBE_R + 30;

function pickSafeStar(rng, minX, maxX, bodies, existingStars) {
  for (let attempt = 0; attempt < 48; attempt += 1) {
    const sx = rng.int(minX, maxX);
    const sy = rng.int(100, WORLD_H - 100);
    const clearBodies = bodies.every((b) => Math.hypot(sx - b.x, sy - b.y) >= b.r + STAR_BODY_CLEARANCE);
    const clearStars = existingStars.every(([ox, oy]) => Math.hypot(sx - ox, sy - oy) >= 72);
    if (clearBodies && clearStars) return [sx, sy];
  }
  // Deterministic safe fallback above/below the nearest body
  const ref = bodies[0];
  const fy = ref.y > WORLD_H * 0.5 ? Math.max(96, ref.y - ref.r - STAR_BODY_CLEARANCE - 24) : Math.min(WORLD_H - 96, ref.y + ref.r + STAR_BODY_CLEARANCE + 24);
  return [Math.round((minX + maxX) * 0.5), Math.round(fy)];
}

export function createDailyStage(dateKey = formatUtcDateKey()) {
  const rng = createRngToolkit(hashSeed(`zen-orbit-daily:${dateKey}`));
  const bodies = [
    { x: rng.int(340, 440), y: rng.int(170, 390), r: rng.int(34, 46), m: rng.int(115, 175) },
    { x: rng.int(560, 680), y: rng.int(160, 400), r: rng.int(32, 44), m: rng.next() < 0.45 ? -rng.int(95, 130) : rng.int(110, 165) },
  ];
  const stars = [];
  stars.push(pickSafeStar(rng, 290, 470, bodies, stars));
  stars.push(pickSafeStar(rng, 520, 740, bodies, stars));
  return {
    id: 'daily',
    name: `每日星轨 · ${dateKey.slice(5)}`,
    start: [125, rng.int(160, 400)],
    goal: [875, rng.int(160, 400)],
    bodies,
    stars,
    dailyDate: dateKey,
  };
}

export function getStage(stageId, dateKey = formatUtcDateKey()) {
  if (stageId === 'daily') return createDailyStage(dateKey);
  return STAGES.find((s) => s.id === Number(stageId)) || STAGES[0];
}

export function createOrbitState(stageId = 1, dateKey = formatUtcDateKey()) {
  const stage = getStage(stageId, dateKey);
  return {
    stage,
    phase: 'aim', // 'aim' | 'flying' | 'won' | 'crashed'
    shots: 0,
    flightSec: 0,
    warpCooldown: 0,
    accumSec: 0,
    probe: { x: stage.start[0], y: stage.start[1], vx: 0, vy: 0 },
    trail: [],
    lastTrail: [],
    stars: stage.stars.map(([x, y], i) => ({ id: i, x, y, collected: false })),
    goalR: 26,
    events: [],
  };
}

function gravityAccel(x, y, bodies) {
  let ax = 0;
  let ay = 0;
  for (const b of bodies) {
    const dx = b.x - x;
    const dy = b.y - y;
    const distSq = dx * dx + dy * dy;
    const minDist = Math.max(b.r + 6, Math.sqrt(distSq));
    const force = (GRAV_K * b.m) / (minDist * minDist * minDist);
    ax += dx * force;
    ay += dy * force;
  }
  return { ax, ay };
}

function tryPortalWarp(x, y, portals) {
  if (!Array.isArray(portals) || portals.length < 2) return null;
  const [[ax, ay], [bx, by]] = portals;
  if (Math.hypot(x - ax, y - ay) <= 22) return { fromX: ax, fromY: ay, toX: bx, toY: by };
  if (Math.hypot(x - bx, y - by) <= 22) return { fromX: bx, fromY: by, toX: ax, toY: ay };
  return null;
}

export function launchProbe(state, vx, vy) {
  const speed = Math.hypot(vx, vy);
  if (speed < 25) return false;
  const scale = speed > MAX_LAUNCH_SPEED ? MAX_LAUNCH_SPEED / speed : 1;
  if (state.trail.length > 2) state.lastTrail = state.trail.slice();
  state.probe.x = state.stage.start[0];
  state.probe.y = state.stage.start[1];
  state.probe.vx = vx * scale;
  state.probe.vy = vy * scale;
  state.trail = [[state.probe.x, state.probe.y]];
  state.stars.forEach((s) => { s.collected = false; });
  state.flightSec = 0;
  state.warpCooldown = 0;
  state.accumSec = 0;
  state.shots += 1;
  state.phase = 'flying';
  return true;
}

export function predictTrajectory(stage, vx, vy, steps = 90) {
  const speed = Math.hypot(vx, vy);
  if (speed < 25) return [];
  const scale = speed > MAX_LAUNCH_SPEED ? MAX_LAUNCH_SPEED / speed : 1;
  let x = stage.start[0];
  let y = stage.start[1];
  let curVx = vx * scale;
  let curVy = vy * scale;
  let warpCd = 0;
  const pts = [[x, y]];
  // Integrate with the exact same PHYSICS_DT substeps as stepOrbit so preview matches flight at any refresh rate.
  const substepsPerDot = 6; // 6 * (1/240) = 0.025s per preview dot
  for (let i = 0; i < steps; i += 1) {
    let warped = false;
    let ended = false;
    for (let s = 0; s < substepsPerDot; s += 1) {
      warpCd = Math.max(0, warpCd - PHYSICS_DT);
      const { ax, ay } = gravityAccel(x, y, stage.bodies);
      curVx += ax * PHYSICS_DT;
      curVy += ay * PHYSICS_DT;
      x += curVx * PHYSICS_DT;
      y += curVy * PHYSICS_DT;
      if (warpCd <= 0 && stage.portals) {
        const warp = tryPortalWarp(x, y, stage.portals);
        if (warp) {
          x = warp.toX;
          y = warp.toY;
          warpCd = 0.25;
          warped = true;
        }
      }
      if (x < -80 || x > WORLD_W + 80 || y < -80 || y > WORLD_H + 80) {
        ended = true;
        break;
      }
      if (stage.bodies.some((b) => Math.hypot(x - b.x, y - b.y) <= b.r + PROBE_R)) {
        ended = true;
        break;
      }
    }
    pts.push(warped ? [x, y, true] : [x, y]);
    if (ended) break;
  }
  return pts;
}

export function stepOrbit(state, dtSec) {
  state.events = [];
  if (state.phase !== 'flying') return;
  const totalDt = clamp(dtSec, 0, 0.05);
  state.accumSec = (state.accumSec || 0) + totalDt;
  const p = state.probe;
  let warpedThisStep = false;
  let stepped = false;

  while (state.accumSec >= PHYSICS_DT) {
    state.accumSec -= PHYSICS_DT;
    stepped = true;
    state.flightSec += PHYSICS_DT;
    state.warpCooldown = Math.max(0, state.warpCooldown - PHYSICS_DT);
    const { ax, ay } = gravityAccel(p.x, p.y, state.stage.bodies);
    p.vx += ax * PHYSICS_DT;
    p.vy += ay * PHYSICS_DT;
    p.x += p.vx * PHYSICS_DT;
    p.y += p.vy * PHYSICS_DT;

    if (state.warpCooldown <= 0 && state.stage.portals) {
      const warp = tryPortalWarp(p.x, p.y, state.stage.portals);
      if (warp) {
        p.x = warp.toX;
        p.y = warp.toY;
        state.warpCooldown = 0.25;
        warpedThisStep = true;
        state.events.push({ type: 'warp', ...warp });
      }
    }

    for (const star of state.stars) {
      if (!star.collected && Math.hypot(p.x - star.x, p.y - star.y) <= 22) {
        star.collected = true;
        state.events.push({ type: 'star', x: star.x, y: star.y, count: state.stars.filter((it) => it.collected).length });
      }
    }

    for (const b of state.stage.bodies) {
      if (Math.hypot(p.x - b.x, p.y - b.y) <= b.r + PROBE_R) {
        state.phase = 'crashed';
        state.lastTrail = state.trail.slice();
        state.events.push({ type: 'crash', x: p.x, y: p.y });
        return;
      }
    }

    const [gx, gy] = state.stage.goal;
    if (Math.hypot(p.x - gx, p.y - gy) <= state.goalR + PROBE_R) {
      const allStars = state.stars.every((it) => it.collected);
      if (allStars) {
        state.phase = 'won';
        const score = Math.max(200, Math.round(1500 - (state.shots - 1) * 260 + state.stars.length * 300));
        state.events.push({ type: 'win', x: gx, y: gy, score, oneShot: state.shots === 1 });
        return;
      }
    }

    if (p.x < -120 || p.x > WORLD_W + 120 || p.y < -120 || p.y > WORLD_H + 120 || state.flightSec > 12) {
      state.phase = 'crashed';
      state.lastTrail = state.trail.slice();
      state.events.push({ type: 'lost', x: clamp(p.x, 20, WORLD_W - 20), y: clamp(p.y, 20, WORLD_H - 20) });
      return;
    }
  }

  if (stepped) {
    state.trail.push(warpedThisStep ? [p.x, p.y, true] : [p.x, p.y]);
    if (state.trail.length > 220) state.trail.shift();
  }
}

export function createDefaultRecords() {
  return { bestScore: 0, clearedStages: [], oneShotClears: 0, totalClears: 0, dailyDate: '', dailyBest: 0 };
}

export function applyClearToRecords(records, stage, score, oneShot) {
  const next = {
    ...createDefaultRecords(),
    ...(records || {}),
    clearedStages: Array.isArray(records?.clearedStages) ? [...records.clearedStages] : [],
  };
  next.totalClears += 1;
  if (score > next.bestScore) next.bestScore = score;
  if (oneShot) next.oneShotClears += 1;
  if (stage.id !== 'daily' && !next.clearedStages.includes(stage.id)) next.clearedStages.push(stage.id);
  if (stage.dailyDate) {
    if (next.dailyDate !== stage.dailyDate || score > next.dailyBest) {
      next.dailyDate = stage.dailyDate;
      next.dailyBest = score;
    }
  }
  return next;
}
