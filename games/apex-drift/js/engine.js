/**
 * APEX DRIFT · Deterministic Spline Circuit & Slip-Angle Drift Physics Engine (Node-safe).
 * Features Catmull-Rom closed circuits, 3 handcrafted + daily procedural track,
 * slip-angle drift nitro charging, checkpoint-verified 3-lap time attack, and Ghost Replay.
 */

import { clamp, lerp } from '../../../shared/app-kit.js';
import { createRngToolkit, formatUtcDateKey, hashSeed } from '../../../shared/rng.js';

export const STORAGE_KEY = 'apex_drift_v1';
export const TOTAL_LAPS = 3;
const SAMPLES_PER_SEG = 20;
const GHOST_SAMPLE_SEC = 0.08;
const MAX_GHOST_FRAMES = 320;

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
    cur.nx = -cur.ty;
    cur.ny = cur.tx;
    cur.heading = Math.atan2(cur.ty, cur.tx);

    // Local curvature for highlighting tight apex curbs
    const ax = cur.x - prev.x;
    const ay = cur.y - prev.y;
    const bx = next.x - cur.x;
    const by = next.y - cur.y;
    const cross = Math.abs(ax * by - ay * bx);
    const segLen = (Math.hypot(ax, ay) * Math.hypot(bx, by)) || 1;
    cur.curvature = cross / segLen;

    if (i > 0) totalLength += Math.hypot(cur.x - prev.x, cur.y - prev.y);
    cur.dist = totalLength;
    if (cur.x < minX) minX = cur.x;
    if (cur.x > maxX) maxX = cur.x;
    if (cur.y < minY) minY = cur.y;
    if (cur.y > maxY) maxY = cur.y;
  }

  return {
    circuit,
    samples,
    totalLength,
    roadHalfWidth: circuit.roadHalfWidth,
    bounds: { minX, maxX, minY, maxY },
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
      let da = b[3] - a[3];
      while (da > Math.PI) da -= Math.PI * 2;
      while (da < -Math.PI) da += Math.PI * 2;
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

export function createRaceSession(circuitId = CIRCUITS[0].id, { ghostFrames = null, dateKey = formatUtcDateKey() } = {}) {
  const circuit = getCircuitById(circuitId, dateKey);
  const geometry = buildTrackGeometry(circuit);
  const start = geometry.samples[0];
  const ghostPlayback = Array.isArray(ghostFrames) ? ghostFrames : null;
  return {
    circuit,
    geometry,
    phase: 'countdown', // 'countdown' | 'racing' | 'paused' | 'finished'
    countdownSec: 2.4,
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
    apexCooldown: 0,
    car: {
      x: start.x,
      y: start.y,
      vx: 0,
      vy: 0,
      heading: start.heading,
      speed: 0,
      slipAngle: 0,
      drifting: false,
      driftTier: 0, // 0..3
      driftHoldSec: 0,
      nitro: 45, // 0..100
      nitroActiveSec: 0,
      offTrack: false,
    },
    skids: [],
    ghostPlayback,
    ghostSectorTimes: computeGhostSectorTimes(geometry, ghostPlayback),
    currentLapGhost: [],
    bestLapGhost: null,
    nextGhostSampleSec: 0,
    lastSplitDeltaSec: null,
    liveSplit: null,
    events: [],
  };
}

export function stepRace(session, dtSec, input = {}) {
  session.events = [];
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
  const wantDrift = Boolean(input.drift) && car.speed > 125;

  // Activate Apex Nitro when requested and >= 25 charge
  if (input.nitro && car.nitro >= 25 && car.nitroActiveSec <= 0.05) {
    car.nitroActiveSec = Math.min(2.2, 0.8 + (car.nitro / 100) * 1.3);
    car.nitro = Math.max(0, car.nitro - 45);
    session.events.push({ type: 'nitro' });
  }

  if (car.nitroActiveSec > 0) {
    car.nitroActiveSec = Math.max(0, car.nitroActiveSec - dt);
  }

  const boostMult = car.nitroActiveSec > 0 ? 1.38 : 1.0;
  const offTrackDrag = car.offTrack ? 0.72 : 1.0;

  // Steering & Drift Dynamics
  const wasDrifting = car.drifting;
  car.drifting = wantDrift && Math.abs(steer) > 0.05;

  const turnRate = car.drifting ? 3.25 : 2.35;
  const speedTurnFactor = clamp(car.speed / 120, 0.35, 1.15);
  car.heading += steer * turnRate * speedTurnFactor * dt;

  // Release drift -> Mini-turbo slingshot if charged!
  if (wasDrifting && !car.drifting && car.driftHoldSec >= 0.45) {
    const bonus = clamp(car.driftHoldSec * 0.45, 0.28, 0.85);
    car.nitroActiveSec = Math.max(car.nitroActiveSec, bonus);
    const pts = Math.round(car.driftHoldSec * 220);
    session.driftScore += pts;
    session.events.push({ type: 'slingshot', points: pts, tier: car.driftTier });
  }

  if (car.drifting) {
    car.driftHoldSec += dt;
    car.driftTier = car.driftHoldSec >= 1.4 ? 3 : car.driftHoldSec >= 0.8 ? 2 : 1;
    car.nitro = clamp(car.nitro + dt * 24, 0, 100);
    session.driftScore += Math.round(dt * 140);
  } else {
    car.driftHoldSec = 0;
    car.driftTier = 0;
  }

  const fwdX = Math.cos(car.heading);
  const fwdY = Math.sin(car.heading);

  // Decompose velocity into forward & lateral components for crisp arcade slip angle
  const vFwd = car.vx * fwdX + car.vy * fwdY;
  const vLat = -car.vx * fwdY + car.vy * fwdX;

  const accel = (throttle * 430 * boostMult - (brake ? 460 : 0)) * offTrackDrag;
  const maxSpeed = 435 * boostMult * offTrackDrag;
  let nextFwd = vFwd + accel * dt;
  nextFwd *= Math.pow(car.offTrack ? 0.56 : 0.86, dt);
  nextFwd = clamp(nextFwd, -110, maxSpeed);

  // Low lateral grip during drift creates wide controllable powerslides!
  const lateralGrip = car.drifting ? 2.4 : 7.6;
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
  const wallLimit = halfW + 30;
  if (closest.dist > wallLimit) {
    const sign = closest.signedOffset >= 0 ? 1 : -1;
    car.x = closest.sample.x + closest.sample.nx * sign * wallLimit;
    car.y = closest.sample.y + closest.sample.ny * sign * wallLimit;
    car.vx *= 0.72;
    car.vy *= 0.72;
    session.events.push({ type: 'wall' });
  }

  // Apex Clipping Bonus: tight drift kissing the curb of a high-curvature corner
  if (
    car.drifting
    && !car.offTrack
    && car.speed > 140
    && closest.sample.curvature >= 0.055
    && closest.dist >= halfW * 0.32
    && session.apexCooldown <= 0
  ) {
    car.nitro = clamp(car.nitro + 25, 0, 100);
    session.driftScore += 150;
    session.apexClips += 1;
    session.apexCooldown = 1.4;
    session.events.push({ type: 'apex', x: car.x, y: car.y, points: 150 });
  }

  // Record twin tire skid marks while drifting
  if (car.drifting && car.speed > 130) {
    const rearX = car.x - fwdX * 14;
    const rearY = car.y - fwdY * 14;
    const sideX = -fwdY * 7;
    const sideY = fwdX * 7;
    session.skids.push({
      x1: rearX + sideX,
      y1: rearY + sideY,
      x2: rearX - sideX,
      y2: rearY - sideY,
      tier: car.driftTier,
      alpha: 0.75,
    });
    if (session.skids.length > 150) session.skids.shift();
  }

  // Ghost recording for current lap
  const lapElapsed = session.raceTimeSec - session.lapStartSec;
  if (lapElapsed >= session.nextGhostSampleSec && session.currentLapGhost.length < MAX_GHOST_FRAMES) {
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
      session.liveSplit = { sector, deltaSec, age: 0 };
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
      // Only replace ghostPlayback if no ghost exists yet or this lap beat the active ghost's lap time!
      const playbackSec = Array.isArray(session.ghostPlayback) && session.ghostPlayback.length > 0
        ? session.ghostPlayback[session.ghostPlayback.length - 1][0]
        : Infinity;
      if (beatSessionBest && session.bestLapGhost && (!session.ghostPlayback || lapSec < playbackSec)) {
        session.ghostPlayback = session.bestLapGhost;
        session.ghostSectorTimes = computeGhostSectorTimes(session.geometry, session.ghostPlayback);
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
