/**
 * Compute 2D swept segment-segment intersection between P1->P2 and P3->P4.
 * Returns { hit: true, t, u, x, y } where t in [0,1] along body path and u in [0,1] along string.
 */
export function segmentIntersection(x1, y1, x2, y2, x3, y3, x4, y4) {
  const dx1 = x2 - x1;
  const dy1 = y2 - y1;
  const dx2 = x4 - x3;
  const dy2 = y4 - y3;
  const denom = dx1 * dy2 - dy1 * dx2;
  if (Math.abs(denom) < 1e-9) return null;

  const qpx = x3 - x1;
  const qpy = y3 - y1;
  const t = (qpx * dy2 - qpy * dx2) / denom;
  const u = (qpx * dy1 - qpy * dx1) / denom;

  if (t >= 0 && t <= 1 && u >= 0 && u <= 1) {
    return {
      hit: true,
      t,
      u,
      x: x1 + t * dx1,
      y: y1 + t * dy1,
    };
  }
  return null;
}

export function stringLength(str) {
  return Math.hypot(str.x2 - str.x1, str.y2 - str.y1);
}

export function createString({ id, x1, y1, x2, y2, color = '#7dd3fc' }) {
  return {
    id,
    x1,
    y1,
    x2,
    y2,
    color,
    vibration: 0,
    phase: 0,
    pluckU: 0.5,
    glow: 0,
    lastNote: '',
  };
}

/**
 * Compute acoustic pluck brightness in [0.15, 1.0] from fractional pluck point u in [0, 1].
 * Plucking near an anchor endpoint excites bright metallic upper harmonics; center plucks are warm.
 */
export function computePluckBrightness(u) {
  const clamped = Math.max(0.05, Math.min(0.95, Number(u) || 0.5));
  const raw = 1 - Math.sin(Math.PI * clamped);
  return Math.max(0.15, Math.min(1.0, 0.15 + raw * 0.85));
}

/**
 * Evaluate 3-mode Fourier standing-wave displacement at normalized string coordinate s in [0, 1].
 */
export function evalStringDisplacement(str, s) {
  if (!str || str.vibration <= 0.002) return 0;
  const len = Math.max(1, stringLength(str));
  const amp = str.vibration * Math.min(26, len * 0.088);
  const u = Math.max(0.05, Math.min(0.95, str.pluckU ?? 0.5));

  let sum = 0;
  for (let n = 1; n <= 3; n++) {
    const modeWeight = Math.sin(n * Math.PI * u) / (n * n);
    sum += modeWeight * Math.sin(n * Math.PI * s) * Math.cos(n * str.phase);
  }
  return amp * sum;
}

export function pointToSegmentDist(px, py, x1, y1, x2, y2) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len2 = dx * dx + dy * dy;
  if (len2 < 1e-9) return Math.hypot(px - x1, py - y1);
  const t = Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / len2));
  return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
}

export function findStringEndpointNear(strings, wx, wy, maxDist = 16) {
  let best = null;
  let bestDist = maxDist;
  for (const str of strings) {
    const dA = Math.hypot(wx - str.x1, wy - str.y1);
    if (dA < bestDist) {
      bestDist = dA;
      best = { string: str, end: 'a', dist: dA };
    }
    const dB = Math.hypot(wx - str.x2, wy - str.y2);
    if (dB < bestDist) {
      bestDist = dB;
      best = { string: str, end: 'b', dist: dB };
    }
  }
  return best;
}

export function findStringNear(strings, wx, wy, maxDist = 14) {
  let best = null;
  let bestDist = maxDist;
  for (const str of strings) {
    const d = pointToSegmentDist(wx, wy, str.x1, str.y1, str.x2, str.y2);
    if (d < bestDist) {
      bestDist = d;
      best = { string: str, dist: d };
    }
  }
  return best;
}

/**
 * Detect swept intersections between moving bodies' step paths and cosmic harp strings.
 */
export function detectStringCrossings(
  bodies,
  prevPositions,
  strings,
  simTimeAbs,
  cooldownMap,
  minCooldown = 0.16
) {
  const events = [];
  if (!strings.length || !bodies.length) return events;

  for (let i = 0; i < bodies.length; i++) {
    const body = bodies[i];
    if (body.fixed) continue;
    const prev = prevPositions[i];
    if (!prev) continue;

    const stepDist = Math.hypot(body.x - prev.x, body.y - prev.y);
    if (stepDist < 1e-6) continue;

    for (const str of strings) {
      const hit = segmentIntersection(prev.x, prev.y, body.x, body.y, str.x1, str.y1, str.x2, str.y2);
      if (!hit) continue;

      const key = `${body.id}:${str.id}`;
      const lastHit = cooldownMap.get(key);
      if (lastHit !== undefined && simTimeAbs - lastHit < minCooldown) {
        continue;
      }
      cooldownMap.set(key, simTimeAbs);

      const speed = Math.hypot(body.vx, body.vy);
      const massFactor = Math.min(1.4, 0.55 + Math.log10(Math.max(4, body.mass)) * 0.35);
      const speedFactor = Math.min(1.0, Math.max(0.18, speed / 340));
      const intensity = Math.min(1.0, 0.25 + speedFactor * massFactor * 0.65);
      const brightness = computePluckBrightness(hit.u);

      str.vibration = Math.min(1.25, Math.max(str.vibration, intensity));
      str.glow = 1.0;
      str.pluckU = hit.u;

      events.push({
        body,
        string: str,
        x: hit.x,
        y: hit.y,
        u: hit.u,
        speed,
        intensity,
        brightness,
      });
    }
  }

  return events;
}

/**
 * Advance standing-wave phase and exponential damping for all strings.
 */
export function stepStrings(strings, absDt) {
  if (absDt <= 0) return;
  const vibDecay = Math.exp(-absDt * 3.1);
  const glowDecay = Math.exp(-absDt * 2.4);

  for (const str of strings) {
    const len = Math.max(60, stringLength(str));
    const omega = 38 + (320 / len) * 28;
    if (str.vibration > 0.002) {
      str.phase += absDt * omega;
      str.vibration *= vibDecay;
      if (str.vibration < 0.002) str.vibration = 0;
    }
    if (str.glow > 0.002) {
      str.glow *= glowDecay;
      if (str.glow < 0.002) str.glow = 0;
    }
  }
}
