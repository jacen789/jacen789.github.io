/**
 * PULSE BEAT · Deterministic Rhythm Engine (100% Node-safe).
 * Generates musical beat-locked 4-lane charts, evaluates timing accuracy,
 * manages Fever Overdrive, grades, and daily remix seeds.
 */

import { clamp } from '../../../shared/app-kit.js';
import { createRngToolkit, formatUtcDateKey, hashSeed } from '../../../shared/rng.js';

export const STORAGE_KEY = 'pulse_beat_v1';
export const LANE_COUNT = 4;
export const LEAD_IN_SEC = 1.6;
export const TAIL_OUT_SEC = 1.6;

export const JUDGE_WINDOWS_MS = {
  perfect: 48,
  great: 92,
  good: 138,
};

export const JUDGE_POINTS = {
  perfect: 300,
  great: 200,
  good: 100,
  miss: 0,
};

export const JUDGE_WEIGHT = {
  perfect: 1,
  great: 0.75,
  good: 0.45,
  miss: 0,
};

export const TRACKS = [
  {
    id: 'orbit-cruise',
    name: '星港漫游',
    subtitle: 'ORBIT CRUISE',
    difficulty: '标准',
    stars: 2,
    bpm: 108,
    bars: 24,
    rootHz: 261.63, // C4
    chordRoots: [0, 3, 4, 2],
    density: 0.56,
    chordChance: 0.12,
    seed: 'orbit-cruise-v1',
  },
  {
    id: 'neon-drive',
    name: '霓虹疾驰',
    subtitle: 'NEON DRIVE',
    difficulty: '进阶',
    stars: 3,
    bpm: 124,
    bars: 28,
    rootHz: 293.66, // D4
    chordRoots: [0, 2, 4, 3],
    density: 0.72,
    chordChance: 0.22,
    seed: 'neon-drive-v1',
  },
  {
    id: 'supernova',
    name: '超新星爆发',
    subtitle: 'SUPERNOVA',
    difficulty: '大师',
    stars: 5,
    bpm: 138,
    bars: 32,
    rootHz: 220.0, // A3
    chordRoots: [0, 4, 3, 2],
    density: 0.86,
    chordChance: 0.30,
    seed: 'supernova-v1',
  },
];

export function createDailyTrack(dateKey = formatUtcDateKey()) {
  const rng = createRngToolkit(hashSeed(`pulse-beat-daily:${dateKey}`));
  const bpm = 114 + rng.int(0, 12) * 2;
  const roots = [220, 246.94, 261.63, 293.66, 329.63];
  return {
    id: 'daily',
    name: '每日混音',
    subtitle: `DAILY ${dateKey.slice(5)}`,
    difficulty: '每日',
    stars: 4,
    bpm,
    bars: 26,
    rootHz: rng.pick(roots),
    chordRoots: [0, rng.int(2, 4), rng.int(1, 4), rng.int(2, 4)],
    density: 0.76,
    chordChance: 0.24,
    seed: `daily:${dateKey}`,
    dailyDate: dateKey,
  };
}

export function getTrackById(trackId, dateKey = formatUtcDateKey()) {
  if (trackId === 'daily') return createDailyTrack(dateKey);
  return TRACKS.find((t) => t.id === trackId) || TRACKS[0];
}

export function estimateTrackDurationSec(track, speedMultiplier = 1) {
  const speed = clamp(Number(speedMultiplier) || 1, 0.85, 1.35);
  const stepSec = 60 / (track.bpm * speed) / 2;
  return LEAD_IN_SEC + track.bars * 8 * stepSec + TAIL_OUT_SEC;
}

export function generateChart(track, speedMultiplier = 1) {
  const speed = clamp(Number(speedMultiplier) || 1, 0.85, 1.35);
  const effectiveBpm = track.bpm * speed;
  const beatSec = 60 / effectiveBpm;
  const stepSec = beatSec / 2; // 8th-note grid for crisp arcade rhythm
  const totalSteps = track.bars * 8;
  const rng = createRngToolkit(hashSeed(track.seed));

  const notes = [];
  const audioSteps = [];
  let prevLane = rng.int(0, LANE_COUNT - 1);
  let noteId = 1;

  const chorusStart = Math.floor(track.bars * 0.35);
  const chorusEnd = Math.floor(track.bars * 0.82);

  for (let step = 0; step < totalSteps; step += 1) {
    const bar = Math.floor(step / 8);
    const stepInBar = step % 8;
    const isIntro = bar < 2;
    const isDownbeat = stepInBar === 0;
    const isQuarter = stepInBar % 2 === 0;
    const isChorus = bar >= chorusStart && bar < chorusEnd;
    const isPreChorusBreath = bar === chorusStart - 1 && stepInBar >= 6;
    const timeSec = LEAD_IN_SEC + step * stepSec;

    const chordDeg = track.chordRoots[bar % track.chordRoots.length];
    const leadStep = isChorus
      ? chordDeg + ((stepInBar * 2 + bar) % 5)
      : chordDeg + (stepInBar % 4);

    audioSteps.push({
      step,
      timeSec,
      kick: stepInBar === 0 || stepInBar === 4 || (isChorus && stepInBar === 6),
      snare: stepInBar === 2 || stepInBar === 6,
      hat: true,
      bassDeg: isQuarter ? chordDeg : -1,
      leadDeg: isDownbeat || (isChorus && isQuarter) || (stepInBar === 3) ? leadStep : -1,
      padDeg: isDownbeat ? chordDeg : -1,
      arpDeg: isChorus && !isQuarter ? (chordDeg + ((stepInBar + bar) % 4)) : -1,
      chorus: isChorus,
    });

    // Musical phrasing: brief breath before chorus drop and final beat
    if (step === totalSteps - 1 || isPreChorusBreath) continue;

    // 1. Deterministic 4-lane staircases on selected verse/build bars
    const isStairBar = !isIntro && !isChorus && bar % 4 === 2;
    const stairAsc = (bar >> 2) % 2 === 0;
    if (isStairBar && ((track.stars >= 3 && stepInBar < 4) || (track.stars < 3 && isQuarter))) {
      const idx = track.stars >= 3 ? stepInBar : stepInBar / 2;
      const lane = stairAsc ? idx : (LANE_COUNT - 1 - idx);
      prevLane = lane;
      notes.push({
        id: noteId++,
        lane,
        timeSec,
        chord: false,
        pitchDeg: leadStep + idx,
        hit: false,
        missed: false,
        judge: null,
      });
      continue;
    }

    // 2. Alternating 2-lane trills on chorus peaks (3★+)
    const isTrillBar = isChorus && track.stars >= 3 && (bar - chorusStart) % 4 === 2;
    if (isTrillBar && stepInBar < 4) {
      const baseLane = (bar % 2 === 0) ? 1 : 0;
      const pairOffset = (bar % 2 === 0) ? 2 : 3; // inner (1-2) or outer (0-3) trill
      const lane = stepInBar % 2 === 0 ? baseLane : pairOffset;
      prevLane = lane;
      notes.push({
        id: noteId++,
        lane,
        timeSec,
        chord: false,
        pitchDeg: leadStep + (stepInBar % 2) * 2,
        hit: false,
        missed: false,
        judge: null,
      });
      continue;
    }

    const densityScale = isIntro ? 0.72 : (isChorus ? 1.15 : 0.88);
    const localDensity = clamp(track.density * densityScale, 0.3, 0.96);
    const shouldPlace = isDownbeat
      || (isQuarter && rng.next() < localDensity)
      || (!isQuarter && !isIntro && rng.next() < localDensity * (isChorus ? 0.52 : 0.28));

    if (!shouldPlace) continue;

    // Smooth hand-friendly lane traversal (avoid rapid accidental same-lane jacks)
    const delta = rng.pick([-2, -1, -1, 1, 1, 2]);
    let lane = (prevLane + delta + LANE_COUNT) % LANE_COUNT;
    if (lane === prevLane) lane = (lane + 1) % LANE_COUNT;
    prevLane = lane;

    const makeChord = !isIntro && (isDownbeat || (isChorus && isQuarter)) && rng.next() < track.chordChance;
    let secondLane = -1;
    if (makeChord) {
      // Allow symmetrical outer (0+3), inner (1+2), and cross-hand (0+2 / 1+3) chords
      const sym = LANE_COUNT - 1 - lane;
      const cross = (lane + (lane < 2 ? 2 : -2) + LANE_COUNT) % LANE_COUNT;
      secondLane = rng.next() < 0.55 ? sym : cross;
    }

    notes.push({
      id: noteId++,
      lane,
      timeSec,
      chord: makeChord,
      pitchDeg: leadStep,
      hit: false,
      missed: false,
      judge: null,
    });

    if (secondLane >= 0 && secondLane !== lane) {
      notes.push({
        id: noteId++,
        lane: secondLane,
        timeSec,
        chord: true,
        pitchDeg: leadStep + 2,
        hit: false,
        missed: false,
        judge: null,
      });
    }
  }

  const durationSec = LEAD_IN_SEC + totalSteps * stepSec + TAIL_OUT_SEC;
  return {
    track,
    effectiveBpm,
    beatSec,
    stepSec,
    durationSec,
    notes,
    audioSteps,
  };
}

export function computeAccuracy(counts) {
  const total = counts.perfect + counts.great + counts.good + counts.miss;
  if (total === 0) return 100;
  const weighted = counts.perfect * JUDGE_WEIGHT.perfect
    + counts.great * JUDGE_WEIGHT.great
    + counts.good * JUDGE_WEIGHT.good;
  return Math.round((weighted / total) * 1000) / 10;
}

export function computeGrade(accuracy, misses) {
  if (accuracy >= 97 && misses === 0) return 'S+';
  if (accuracy >= 94) return 'S';
  if (accuracy >= 85) return 'A';
  if (accuracy >= 72) return 'B';
  return 'C';
}

export function createSession(trackId = TRACKS[0].id, {
  speed = 1, noteSpeed = 1.25, offsetMs = 0, mirror = false, hidden = false, dateKey = formatUtcDateKey(),
} = {}) {
  const track = getTrackById(trackId, dateKey);
  const chart = generateChart(track, speed);
  if (mirror) {
    for (const note of chart.notes) note.lane = LANE_COUNT - 1 - note.lane;
  }
  const modMult = 1 + (mirror ? 0.1 : 0) + (hidden ? 0.2 : 0);
  return {
    track,
    chart,
    speed: clamp(Number(speed) || 1, 0.85, 1.35),
    noteSpeed: clamp(Number(noteSpeed) || 1.25, 0.85, 2.0),
    offsetSec: clamp(Number(offsetMs) || 0, -120, 120) / 1000,
    mods: { mirror: Boolean(mirror), hidden: Boolean(hidden), mult: modMult },
    phase: 'playing', // 'playing' | 'paused' | 'finished'
    elapsedSec: 0,
    nextAudioIdx: 0,
    score: 0,
    combo: 0,
    maxCombo: 0,
    fever: false,
    counts: { perfect: 0, great: 0, good: 0, miss: 0 },
    deltaSumMs: 0,
    deltaCount: 0,
    recentDeltas: [],
    lastJudge: null,
    lastDeltaMs: 0,
    lanePulse: [0, 0, 0, 0],
    laneHeld: [false, false, false, false],
    beatEnergy: 0,
    usedAi: false,
  };
}

/**
 * Returns lane indices whose earliest unhit note has arrived in the AI PERFECT strike window.
 */
export function collectAiDueLanes(session) {
  if (!session || session.phase !== 'playing') return [];
  const songTime = session.elapsedSec - session.offsetSec;
  const lanes = [];
  const seen = new Set();
  for (const note of session.chart.notes) {
    if (note.hit || note.missed) continue;
    if (note.timeSec > songTime + 0.006) break;
    if (songTime - note.timeSec <= JUDGE_WINDOWS_MS.good / 1000 && !seen.has(note.lane)) {
      seen.add(note.lane);
      lanes.push(note.lane);
    }
  }
  return lanes;
}

export function judgeLaneHit(session, lane) {
  if (session.phase !== 'playing') return null;
  if (lane < 0 || lane >= LANE_COUNT) return null;

  const songTime = session.elapsedSec - session.offsetSec;
  const maxWinSec = JUDGE_WINDOWS_MS.good / 1000;

  let bestNote = null;
  let bestAbs = Infinity;
  let bestDeltaSec = 0;

  for (const note of session.chart.notes) {
    if (note.hit || note.missed || note.lane !== lane) continue;
    const delta = songTime - note.timeSec;
    const abs = Math.abs(delta);
    if (abs <= maxWinSec && abs < bestAbs) {
      bestAbs = abs;
      bestDeltaSec = delta;
      bestNote = note;
    }
    if (note.timeSec - songTime > maxWinSec) break;
  }

  session.lanePulse[lane] = 1;
  if (!bestNote) return null;

  const absMs = bestAbs * 1000;
  let judge = 'good';
  if (absMs <= JUDGE_WINDOWS_MS.perfect) judge = 'perfect';
  else if (absMs <= JUDGE_WINDOWS_MS.great) judge = 'great';

  bestNote.hit = true;
  bestNote.judge = judge;
  session.counts[judge] += 1;
  session.combo += 1;
  if (session.combo > session.maxCombo) session.maxCombo = session.combo;
  session.fever = session.combo >= 15;

  const feverMult = session.fever ? 2 : 1;
  const comboBonus = Math.min(120, Math.floor(session.combo / 5) * 15);
  const gained = Math.round((JUDGE_POINTS[judge] + comboBonus) * feverMult * (session.mods?.mult || 1));
  session.score += gained;
  session.lastJudge = judge;
  session.lastDeltaMs = Math.round(bestDeltaSec * 1000);
  session.deltaSumMs += session.lastDeltaMs;
  session.deltaCount += 1;
  if (!Array.isArray(session.recentDeltas)) session.recentDeltas = [];
  session.recentDeltas.push(session.lastDeltaMs);
  if (session.recentDeltas.length > 14) session.recentDeltas.shift();

  return {
    judge,
    gained,
    deltaMs: session.lastDeltaMs,
    note: bestNote,
    fever: session.fever,
    combo: session.combo,
  };
}

export function stepSession(session, dtSec, onAudioStep = null, onMiss = null) {
  if (session.phase !== 'playing') return;
  const dt = clamp(dtSec, 0, 0.1);
  session.elapsedSec += dt;

  for (let i = 0; i < LANE_COUNT; i += 1) {
    session.lanePulse[i] = Math.max(0, session.lanePulse[i] - dt * 5.2);
  }
  session.beatEnergy = Math.max(0, session.beatEnergy - dt * 3.8);

  // Trigger audio steps slightly ahead (15ms) so Web Audio feels crisp
  const audioSteps = session.chart.audioSteps;
  while (session.nextAudioIdx < audioSteps.length && audioSteps[session.nextAudioIdx].timeSec <= session.elapsedSec + 0.015) {
    const step = audioSteps[session.nextAudioIdx++];
    if (step.kick) session.beatEnergy = 1;
    else if (step.snare) session.beatEnergy = Math.max(session.beatEnergy, 0.65);
    if (onAudioStep) onAudioStep(step);
  }

  // Mark late unhit notes as misses
  const songTime = session.elapsedSec - session.offsetSec;
  const missWindowSec = JUDGE_WINDOWS_MS.good / 1000;
  for (const note of session.chart.notes) {
    if (note.hit || note.missed) continue;
    if (songTime - note.timeSec > missWindowSec) {
      note.missed = true;
      note.judge = 'miss';
      session.counts.miss += 1;
      session.combo = 0;
      session.fever = false;
      session.lastJudge = 'miss';
      session.lastDeltaMs = 0;
      if (onMiss) onMiss(note);
    } else if (note.timeSec > songTime) {
      break;
    }
  }

  if (session.elapsedSec >= session.chart.durationSec) {
    session.phase = 'finished';
  }
}

export function summarizeSession(session) {
  const accuracy = computeAccuracy(session.counts);
  const fullCombo = session.counts.miss === 0 && session.chart.notes.length > 0;
  const grade = computeGrade(accuracy, session.counts.miss);
  const meanDeltaMs = session.deltaCount > 0 ? Math.round(session.deltaSumMs / session.deltaCount) : 0;
  const currentOffsetMs = Math.round(session.offsetSec * 1000);
  const recommendedOffsetMs = clamp(Math.round((currentOffsetMs + meanDeltaMs) / 5) * 5, -100, 100);
  return {
    trackId: session.track.id,
    trackName: session.track.name,
    score: session.score,
    maxCombo: session.maxCombo,
    accuracy,
    grade,
    fullCombo,
    counts: { ...session.counts },
    totalNotes: session.chart.notes.length,
    meanDeltaMs,
    recommendedOffsetMs,
    deltaCount: session.deltaCount,
    mods: { ...(session.mods || { mirror: false, hidden: false, mult: 1 }) },
    dailyDate: session.track.dailyDate || null,
    usedAi: Boolean(session.usedAi),
  };
}

export function createDefaultRecords() {
  return {
    bestScore: 0,
    bestCombo: 0,
    bestAccuracy: 0,
    fullCombos: 0,
    plays: 0,
    offsetMs: 0,
    noteSpeed: 1.25,
    clearedTracks: [],
    trackBests: {},
    dailyBest: 0,
    dailyDate: '',
  };
}

export function applyResultToRecords(records, summary) {
  const next = {
    ...createDefaultRecords(),
    ...(records || {}),
    clearedTracks: Array.isArray(records?.clearedTracks) ? [...records.clearedTracks] : [],
    trackBests: { ...(records?.trackBests || {}) },
  };
  next.plays += 1;
  const isNewBest = summary.score > next.bestScore;
  if (summary.score > next.bestScore) next.bestScore = summary.score;
  if (summary.maxCombo > next.bestCombo) next.bestCombo = summary.maxCombo;
  if (summary.accuracy > next.bestAccuracy) next.bestAccuracy = summary.accuracy;
  if (summary.fullCombo) next.fullCombos += 1;
  if (summary.grade !== 'C' && summary.trackId !== 'daily' && !next.clearedTracks.includes(summary.trackId)) {
    next.clearedTracks.push(summary.trackId);
  }
  const prevTrackBest = next.trackBests[summary.trackId];
  if (!prevTrackBest || summary.score > prevTrackBest.score) {
    next.trackBests[summary.trackId] = {
      score: summary.score,
      grade: summary.grade,
      accuracy: summary.accuracy,
      fullCombo: summary.fullCombo,
    };
  }
  if (summary.dailyDate) {
    const sameDay = next.dailyDate === summary.dailyDate;
    next.dailyDate = summary.dailyDate;
    next.dailyBest = sameDay ? Math.max(next.dailyBest, summary.score) : summary.score;
  }
  return { records: next, isNewBest };
}
