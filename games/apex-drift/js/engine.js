/**
 * APEX DRIFT · Deterministic Spline Circuit, Counter-Steer Drift Physics & Ghost Codec (Node-safe).
 * Features Catmull-Rom closed circuits with signed curvature, deterministic skyline architecture,
 * yaw-inertia counter-steer powerslides, true inner-apex clipping, S-curve drift chains,
 * demo autopilot, and compressed zero-backend URL Ghost Challenge codec.
 */

import {
  clamp, compressToUrlToken, decompressFromUrlToken, lerp,
} from '../../../shared/app-kit.js';
import { createRngToolkit, formatUtcDateKey, hashSeed } from '../../../shared/rng.js';

export const STORAGE_KEY = 'apex_drift_v1';
export const TOTAL_LAPS = 3;
export const CAMERA_MODES = ['chase25d', 'overhead'];
const SAMPLES_PER_SEG = 20;
const GHOST_SAMPLE_SEC = 0.08;
const MAX_GHOST_FRAMES = 320;
const MAX_SHARE_GHOST_FRAMES = 140;

export const CIRCUITS = [
  {
    id: 'neon-oval',
    name: '星环高速',
    subtitle: 'NEON OVAL',
    difficulty: '标准',
    roadHalfWidth: 74,
    goldSec: 36,
    silverSec: 44,
    points: [
      [0, -280], [340, -280], [560, -140], [520, 140],
      [280, 260], [20, 170], [-240, 280], [-520, 160],
      [-550, -120], [-320, -280],
    ],
  },
  {
    id: 'harbor-hairpins',
    name: '港湾发卡',
    subtitle: 'HARBOR HAIRPINS',
    difficulty: '进阶',
    roadHalfWidth: 68,
    goldSec: 44,
    silverSec: 54,
    points: [
      [0, -320], [420, -320], [620, -180], [440, -20],
      [620, 160], [400, 340], [40, 220], [-200, 340],
      [-560, 260], [-420, 40], [-610, -140], [-380, -320],
    ],
  },
  {
    id: 'skyway-chicane',
    name: '天穹魔弯',
    subtitle: 'SKYWAY CHICANE',
    difficulty: '大师',
    roadHalfWidth: 64,
    goldSec: 48,
    silverSec: 59,
    points: [
      [-100, -340], [280, -340], [590, -240], [640, -40],
      [380, 30], [540, 240], [240, 360], [20, 160],
      [-180, 340], [-520, 300], [-640, 80], [-380, -10],
      [-600, -210], [-360, -340],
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
  const count = 12;
  const pts = [];
  for (let i = 0; i < count; i += 1) {
    const angle = (i / count) * Math.PI * 2 - Math.PI / 2;
    const wobble = i % 3 === 0 ? rng.range(0.68, 0.92) : rng.range(0.95, 1.28);
    const rx = 500 * wobble;
    const ry = 310 * wobble;
    pts.push([Math.round(Math.cos(angle) * rx), Math.round(Math.sin(angle) * ry)]);
  }
  return {
    id: 'daily',
    name: `每日赛道 · ${dateKey.slice(5)}`,
    subtitle: `DAILY CIRCUIT ${dateKey}`,
    difficulty: '每日同图',
    roadHalfWidth: 68,
    goldSec: 42,
    silverSec: 52,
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
  const margin = 240;
  const minX = bounds.minX - margin;
  const maxX = bounds.maxX + margin;
  const minY = bounds.minY - margin;
  const maxY = bounds.maxY + margin;
  const accents = ['#5cc8ff', '#d9a74a', '#94a3b8'];

  for (let attempt = 0; attempt < 220 && buildings.length < 34; attempt += 1) {
    const w = Math.round(rng.range(48, 118));
    const d = Math.round(rng.range(48, 110));
    const h = Math.round(rng.range(38, 148));
    const x = Math.round(rng.range(minX, maxX));
    const y = Math.round(rng.range(minY, maxY));
    const footprintRadius = Math.hypot(w, d) * 0.5;
    const minRoadClearance = roadHalfWidth + footprintRadius + 46;

    // Ensure building never overlaps the track ribbon or stays too far away to be seen
    let nearestSq = Infinity;
    for (let i = 0; i < samples.length; i += 2) {
      const dx = x - samples[i].x;
      const dy = y - samples[i].y;
      const d2 = dx * dx + dy * dy;
      if (d2 < nearestSq) nearestSq = d2;
    }
    const nearest = Math.sqrt(nearestSq);
    if (nearest < minRoadClearance || nearest > roadHalfWidth + 320) continue;

    // Keep clean spacing between buildings
    let overlaps = false;
    for (let i = 0; i < buildings.length; i += 1) {
      const other = buildings[i];
      const minGap = footprintRadius + Math.hypot(other.w, other.d) * 0.5 + 22;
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
    { id: 'start', label: 'START', index: 0, color: '#f5b942' },
    { id: 's1', label: 'S1', index: Math.floor(samples.length * 0.30), color: '#5cc8ff' },
    { id: 's2', label: 'S2', index: Math.floor(samples.length * 0.60), color: '#5cc8ff' },
  ];

  return {
    circuit,
    samples,
    totalLength,
    roadHalfWidth: circuit.roadHalfWidth,
    bounds,
    buildings,
    gates,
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

export function createRaceSession(circuitId = CIRCUITS[0].id, options = {}) {
  const {
    ghostFrames = null,
    dateKey = formatUtcDateKey(),
    challenge = null,
    isDemo = false,
  } = options;
  const circuit = getCircuitById(circuitId, dateKey);
  const geometry = buildTrackGeometry(circuit);
  const start = geometry.samples[0];
  const activeGhost = Array.isArray(challenge?.frames)
    ? challenge.frames
    : (Array.isArray(ghostFrames) ? ghostFrames : null);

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
    car: {
      x: start.x,
      y: start.y,
      vx: isDemo ? Math.cos(start.heading) * 260 : 0,
      vy: isDemo ? Math.sin(start.heading) * 260 : 0,
      heading: start.heading,
      yawVel: 0,
      steerVisual: 0,
      speed: isDemo ? 260 : 0,
      slipAngle: 0,
      drifting: false,
      driftDir: 0, // -1 left | 0 none | +1 right
      driftTier: 0, // 0..3
      driftHoldSec: 0,
      driftChain: 0,
      chainWindowSec: 0,
      nitro: 45, // 0..100
      nitroActiveSec: 0,
      offTrack: false,
      lastSkid: null,
    },
    skids: [],
    newSkids: [],
    ghostPlayback: activeGhost,
    ghostSectorTimes: computeGhostSectorTimes(geometry, activeGhost),
    currentLapGhost: [],
    bestLapGhost: null,
    nextGhostSampleSec: 0,
    lastSplitDeltaSec: null,
    liveSplit: null,
    usedAi: false,
    events: [],
  };
}

/**
 * Race-grade lookahead spline driver powering both the live 2.5D lobby showcase
 * and in-race AI Autopilot Assist (hugs inner apex curbs, counter-steers slides,
 * releases drift for exit slingshots, fires nitro on straights, and recovers cleanly).
 */
export function computeAiDriverInput(session) {
  const { geometry, car } = session;
  const samples = geometry.samples;
  const n = samples.length;
  const closest = findClosestSample(geometry, car.x, car.y);
  const lookAhead = Math.round(clamp(6 + car.speed / 60, 7, 13));
  const aim = samples[(closest.index + lookAhead) % n];
  const near = samples[(closest.index + 4) % n];

  // Scan upcoming curvature to anticipate tight hairpins & chicanes cleanly
  let peakCurv = 0;
  let peakSigned = 0;
  for (let k = 2; k <= 10; k += 1) {
    const sc = samples[(closest.index + k) % n].smoothCurvature;
    if (Math.abs(sc) > peakCurv) {
      peakCurv = Math.abs(sc);
      peakSigned = sc;
    }
  }

  // Hug true inner apex on curves; stay centered on straights or when recovering from off-track
  const innerBias = !car.offTrack && peakCurv >= 0.036
    ? Math.sign(peakSigned) * geometry.roadHalfWidth * 0.44
    : 0;
  const tx = aim.x + aim.nx * innerBias;
  const ty = aim.y + aim.ny * innerBias;
  const err = wrapAngle(Math.atan2(ty - car.y, tx - car.x) - car.heading);

  const enteringTightBend = peakCurv >= 0.044 || Math.abs(err) > 0.27;
  const exitingToStraight = peakCurv < 0.032 && Math.abs(near.smoothCurvature) < 0.03 && Math.abs(err) < 0.22;
  const recovering = car.offTrack || Math.abs(err) > 1.15;

  let wantDrift = false;
  if (!recovering && car.speed > 155) {
    if (car.drifting) {
      // Hold drift through the apex, then release right as the exit straight opens for Slingshot!
      wantDrift = !exitingToStraight && (peakCurv >= 0.034 || Math.abs(err) > 0.16);
    } else {
      wantDrift = enteringTightBend && car.speed > 175;
    }
  }

  let left = err < -0.07;
  let right = err > 0.07;
  if (car.drifting && wantDrift && car.driftDir !== 0) {
    // Use real counter-steer when nose turns too far inside the bend!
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
    && car.nitro >= 42
    && peakCurv < 0.034
    && Math.abs(err) < 0.18;

  return {
    throttle: true,
    left,
    right,
    brake: Math.abs(err) > 1.35 && car.speed > 260,
    drift: wantDrift,
    nitro: fireNitro,
  };
}

export const computeDemoInput = computeAiDriverInput;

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
  if (session.liveSplit) {
    session.liveSplit.age += dt;
    if (session.liveSplit.age > 2.4) session.liveSplit = null;
  }

  const car = session.car;
  const steer = clamp((input.right ? 1 : 0) - (input.left ? 1 : 0), -1, 1);
  const brake = Boolean(input.brake);
  const throttle = brake ? 0 : (input.throttle !== false ? 1 : 0);
  const wantDrift = Boolean(input.drift) && car.speed > (car.drifting ? 95 : 125);

  // Activate Apex Nitro when requested and >= 25 charge
  if (input.nitro && car.nitro >= 25 && car.nitroActiveSec <= 0.05) {
    car.nitroActiveSec = Math.min(2.2, 0.85 + (car.nitro / 100) * 1.3);
    car.nitro = Math.max(0, car.nitro - 45);
    session.events.push({ type: 'nitro' });
  }

  if (car.nitroActiveSec > 0) {
    car.nitroActiveSec = Math.max(0, car.nitroActiveSec - dt);
  }
  if (car.chainWindowSec > 0) {
    car.chainWindowSec = Math.max(0, car.chainWindowSec - dt);
    if (car.chainWindowSec === 0 && !car.drifting) car.driftChain = 0;
  }

  const boostMult = car.nitroActiveSec > 0 ? 1.38 : 1.0;
  const offTrackDrag = car.offTrack ? 0.72 : 1.0;

  // Steering & Counter-Steer Drift Dynamics with Yaw Inertia
  const wasDrifting = car.drifting;
  if (!wasDrifting) {
    if (wantDrift && Math.abs(steer) > 0.05) {
      car.drifting = true;
      car.driftDir = steer > 0 ? 1 : -1;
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
  } else if (!wantDrift) {
    car.drifting = false;
  }

  const speedTurnFactor = clamp(car.speed / 120, 0.35, 1.15);
  let targetYawRate;
  if (car.drifting) {
    // Counter-steering widens/straightens the slide without breaking the drift!
    const steerAlign = steer * car.driftDir; // +1 into bend, 0 neutral, -1 counter-steer
    if (steerAlign > 0.05) targetYawRate = car.driftDir * 3.4;
    else if (steerAlign < -0.05) targetYawRate = car.driftDir * 0.45;
    else targetYawRate = car.driftDir * 1.65;
  } else {
    targetYawRate = steer * 2.4;
  }

  const yawResponse = 1 - Math.exp(-(car.drifting ? 11.5 : 14.5) * dt);
  car.yawVel = lerp(car.yawVel, targetYawRate * speedTurnFactor, yawResponse);
  car.heading = wrapAngle(car.heading + car.yawVel * dt);
  car.steerVisual = lerp(car.steerVisual, steer * 0.48, 1 - Math.exp(-16 * dt));

  // Release drift -> Mini-turbo slingshot if charged, opening S-curve chain window!
  if (wasDrifting && !car.drifting) {
    car.lastSkid = null;
    if (car.driftHoldSec >= 0.42) {
      const chainMult = 1 + Math.min(4, Math.max(0, car.driftChain - 1)) * 0.25;
      const bonus = clamp(car.driftHoldSec * 0.46 + (car.driftChain - 1) * 0.08, 0.28, 0.95);
      car.nitroActiveSec = Math.max(car.nitroActiveSec, bonus);
      const pts = Math.round(car.driftHoldSec * 220 * chainMult);
      session.driftScore += pts;
      car.chainWindowSec = 1.45;
      session.events.push({
        type: 'slingshot',
        points: pts,
        tier: car.driftTier,
        chain: car.driftChain,
      });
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
    const chainMult = 1 + Math.min(4, Math.max(0, car.driftChain - 1)) * 0.25;
    session.driftScore += Math.round(dt * 140 * chainMult);
  } else {
    car.driftHoldSec = 0;
    car.driftTier = 0;
    car.lastSkid = null;
  }

  const fwdX = Math.cos(car.heading);
  const fwdY = Math.sin(car.heading);

  // Decompose velocity into forward & lateral components for tactile arcade slip angle
  const vFwd = car.vx * fwdX + car.vy * fwdY;
  const vLat = -car.vx * fwdY + car.vy * fwdX;

  const accel = (throttle * 435 * boostMult - (brake ? 460 : 0)) * offTrackDrag;
  const maxSpeed = 440 * boostMult * offTrackDrag;
  let nextFwd = vFwd + accel * dt;
  nextFwd *= Math.pow(car.offTrack ? 0.56 : 0.86, dt);
  nextFwd = clamp(nextFwd, -110, maxSpeed);

  // Low lateral grip during drift creates wide controllable powerslides
  const lateralGrip = car.drifting ? 2.25 : 7.8;
  const nextLat = vLat * Math.exp(-lateralGrip * dt);

  car.vx = fwdX * nextFwd - fwdY * nextLat;
  car.vy = fwdY * nextFwd + fwdX * nextLat;
  car.x += car.vx * dt;
  car.y += car.vy * dt;
  car.speed = Math.hypot(car.vx, car.vy);
  car.slipAngle = car.speed > 30 ? Math.atan2(nextLat, Math.max(40, nextFwd)) : 0;

  // Track boundary check & smooth outer guardrail bounce (never traps car)
  const closest = findClosestSample(session.geometry, car.x, car.y);
  const halfW = session.geometry.roadHalfWidth;
  car.offTrack = closest.dist > halfW;
  const wallLimit = halfW + 10;
  if (closest.dist > wallLimit) {
    const sign = closest.signedOffset >= 0 ? 1 : -1;
    const outNx = closest.sample.nx * sign;
    const outNy = closest.sample.ny * sign;
    car.x = closest.sample.x + outNx * wallLimit;
    car.y = closest.sample.y + outNy * wallLimit;
    const tx = Math.cos(closest.sample.heading);
    const ty = Math.sin(closest.sample.heading);
    const vOut = car.vx * outNx + car.vy * outNy;
    const vTan = car.vx * tx + car.vy * ty;
    const bouncedOut = vOut > 0 ? -vOut * 0.28 : vOut;
    const nextTan = vTan * 0.86;
    car.vx = tx * nextTan + outNx * bouncedOut;
    car.vy = ty * nextTan + outNy * bouncedOut;
    car.speed = Math.hypot(car.vx, car.vy);
    const tangentDiff = wrapAngle(closest.sample.heading - car.heading);
    if (Math.abs(tangentDiff) > 0.35) {
      car.heading = wrapAngle(car.heading + tangentDiff * 0.22);
    }
    car.driftChain = 0;
    car.chainWindowSec = 0;
    session.apexStreak = 0;
    session.events.push({ type: 'wall' });
  }

  // True Inner Apex Clipping Bonus: must hug the INSIDE curb of a high-curvature bend!
  const signedCurv = closest.sample.signedCurvature;
  const innerSide = signedCurv >= 0 ? 1 : -1;
  const innerOffset = closest.signedOffset * innerSide;
  if (
    car.drifting
    && !car.offTrack
    && car.speed > 135
    && closest.sample.curvature >= 0.05
    && innerOffset >= halfW * 0.28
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

  // Record twin tire skid segments while drifting (for both persistent canvas stamping & state)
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

  // Ghost recording for current lap (skipped for lobby demo sessions)
  const lapElapsed = session.raceTimeSec - session.lapStartSec;
  if (!session.isDemo && lapElapsed >= session.nextGhostSampleSec && session.currentLapGhost.length < MAX_GHOST_FRAMES) {
    session.currentLapGhost.push([
      Math.round(lapElapsed * 100) / 100,
      Math.round(car.x),
      Math.round(car.y),
      Math.round(car.heading * 100) / 100,
    ]);
    session.nextGhostSampleSec += GHOST_SAMPLE_SEC;
  }

  // Checkpoint progression, live ghost sector split & Lap completion
  const totalSamples = session.geometry.samples.length;
  const progress = closest.index / totalSamples;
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

  // Detect crossing start/finish line forward after hitting all 3 checkpoints
  if (session.furthestCheckpoint === 3 && session.lastSampleIdx > totalSamples * 0.8 && closest.index < totalSamples * 0.2) {
    const lapSec = session.raceTimeSec - session.lapStartSec;
    if (session.isDemo) {
      session.lapStartSec = session.raceTimeSec;
      session.furthestCheckpoint = 0;
      session.lastSampleIdx = closest.index;
      return;
    }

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
    session.currentLapGhost = [];
    session.nextGhostSampleSec = 0;
    session.furthestCheckpoint = 0;

    if (session.lap >= session.totalLaps) {
      session.phase = 'finished';
      session.events.push({ type: 'finish', lapSec });
    } else {
      session.lap += 1;
      // Preserve challenger ghost throughout a shared challenge; otherwise upgrade PB ghost only if faster!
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
  session.lastSampleIdx = closest.index;
}

export function formatRaceTime(sec) {
  if (!Number.isFinite(sec) || sec < 0) return '--:--.--';
  const totalMs = Math.round(sec * 1000);
  const mins = Math.floor(totalMs / 60000);
  const secs = Math.floor((totalMs % 60000) / 1000);
  const cs = Math.floor((totalMs % 1000) / 10);
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${String(cs).padStart(2, '0')}`;
}

export function summarizeRace(session) {
  const totalSec = session.raceTimeSec;
  const medal = totalSec <= session.circuit.goldSec
    ? 'GOLD'
    : totalSec <= session.circuit.silverSec
      ? 'SILVER'
      : 'BRONZE';
  const timeBonus = Math.max(0, Math.round((90 - totalSec) * 120));
  const medalBonus = medal === 'GOLD' ? 3000 : medal === 'SILVER' ? 1500 : 500;
  const score = Math.max(100, timeBonus + medalBonus + session.driftScore);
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

export function applyRaceResult(records, summary) {
  const todayKey = summary.dailyDate || formatUtcDateKey();
  const next = normalizeRecords(records, todayKey);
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
    if (summary.bestLapGhost && summary.bestLapGhost.length > 4) {
      next.ghosts[summary.circuitId] = summary.bestLapGhost;
    }
  }
  if (summary.dailyDate) {
    if (next.dailyDate !== summary.dailyDate || !next.dailyBestSec || summary.totalSec < next.dailyBestSec) {
      next.dailyDate = summary.dailyDate;
      next.dailyBestSec = Math.round(summary.totalSec * 1000) / 1000;
    }
  }
  return { records: next, isNewTrackBest };
}
