export const DEFAULT_G = 4500;
export const DEFAULT_SOFTENING = 2.0;

// Exact 4th-order Yoshida symplectic integrator coefficients
const CBRT2 = Math.cbrt(2);
const W1 = 1 / (2 - CBRT2);
const W0 = -CBRT2 / (2 - CBRT2);

export const YOSHIDA_C = [W1 / 2, (W0 + W1) / 2, (W0 + W1) / 2, W1 / 2];
export const YOSHIDA_D = [W1, W0, W1];

/**
 * Compute pairwise softened Newtonian gravitational accelerations.
 * Fixed bodies exert gravity on others while remaining stationary.
 */
export function computeAccelerations(bodies, G = DEFAULT_G, softening = DEFAULT_SOFTENING, ax = [], ay = []) {
  const n = bodies.length;
  for (let i = 0; i < n; i++) {
    ax[i] = 0;
    ay[i] = 0;
  }

  const eps2 = softening * softening;
  for (let i = 0; i < n; i++) {
    const bi = bodies[i];
    for (let j = i + 1; j < n; j++) {
      const bj = bodies[j];
      const dx = bj.x - bi.x;
      const dy = bj.y - bi.y;
      const r2 = dx * dx + dy * dy + eps2;
      const invR = 1 / Math.sqrt(r2);
      const factor = G * invR * invR * invR;

      if (!bi.fixed) {
        const ai = factor * bj.mass;
        ax[i] += ai * dx;
        ay[i] += ai * dy;
      }
      if (!bj.fixed) {
        const aj = factor * bi.mass;
        ax[j] -= aj * dx;
        ay[j] -= aj * dy;
      }
    }
  }
  return { ax, ay };
}

/**
 * Advance bodies by dt using canonical 4th-order Yoshida symplectic integration.
 * Supports negative dt for exact algebraic time-reversal.
 */
export function stepYoshida4(bodies, dt, G = DEFAULT_G, softening = DEFAULT_SOFTENING, scratch = null) {
  const n = bodies.length;
  if (n === 0 || dt === 0) return;

  const ax = scratch?.ax || new Array(n);
  const ay = scratch?.ay || new Array(n);

  for (let stage = 0; stage < 3; stage++) {
    const cDt = YOSHIDA_C[stage] * dt;
    for (let i = 0; i < n; i++) {
      const b = bodies[i];
      if (!b.fixed) {
        b.x += b.vx * cDt;
        b.y += b.vy * cDt;
      }
    }

    computeAccelerations(bodies, G, softening, ax, ay);
    const dDt = YOSHIDA_D[stage] * dt;
    for (let i = 0; i < n; i++) {
      const b = bodies[i];
      if (!b.fixed) {
        b.vx += ax[i] * dDt;
        b.vy += ay[i] * dDt;
      }
    }
  }

  const finalDt = YOSHIDA_C[3] * dt;
  for (let i = 0; i < n; i++) {
    const b = bodies[i];
    if (!b.fixed) {
      b.x += b.vx * finalDt;
      b.y += b.vy * finalDt;
    }
  }
}

/**
 * Compute conserved quantities and center-of-mass kinematics for the system.
 */
export function computeSystemTelemetry(bodies, G = DEFAULT_G, softening = DEFAULT_SOFTENING) {
  let kinetic = 0;
  let potential = 0;
  let angularMomentum = 0;
  let totalMass = 0;
  let weightedX = 0;
  let weightedY = 0;
  let momentumX = 0;
  let momentumY = 0;

  const n = bodies.length;
  const eps2 = softening * softening;

  for (let i = 0; i < n; i++) {
    const b = bodies[i];
    totalMass += b.mass;
    weightedX += b.mass * b.x;
    weightedY += b.mass * b.y;
    if (!b.fixed) {
      const v2 = b.vx * b.vx + b.vy * b.vy;
      kinetic += 0.5 * b.mass * v2;
      momentumX += b.mass * b.vx;
      momentumY += b.mass * b.vy;
      angularMomentum += b.mass * (b.x * b.vy - b.y * b.vx);
    }

    for (let j = i + 1; j < n; j++) {
      const bj = bodies[j];
      const dx = bj.x - b.x;
      const dy = bj.y - b.y;
      const dist = Math.sqrt(dx * dx + dy * dy + eps2);
      potential -= (G * b.mass * bj.mass) / dist;
    }
  }

  const invMass = totalMass > 0 ? 1 / totalMass : 1;
  return {
    kinetic,
    potential,
    total: kinetic + potential,
    angularMomentum,
    totalMass,
    comX: totalMass > 0 ? weightedX * invMass : 0,
    comY: totalMass > 0 ? weightedY * invMass : 0,
    comVx: totalMass > 0 ? momentumX * invMass : 0,
    comVy: totalMass > 0 ? momentumY * invMass : 0,
  };
}

/**
 * Find the strongest gravitational anchor near (x, y) and compute exact circular velocity.
 */
export function computeCircularVelocity(x, y, bodies, G = DEFAULT_G, softening = DEFAULT_SOFTENING, clockwise = false) {
  let bestBody = null;
  let bestPull = -1;
  const eps2 = softening * softening;

  for (const b of bodies) {
    if (b.mass <= 0) continue;
    const dx = x - b.x;
    const dy = y - b.y;
    const r2 = dx * dx + dy * dy;
    if (r2 < 16) continue;
    const pull = b.mass / (r2 + eps2);
    if (pull > bestPull) {
      bestPull = pull;
      bestBody = b;
    }
  }

  if (!bestBody) {
    return { vx: 0, vy: 0, speed: 0, anchorBody: null };
  }

  const dx = x - bestBody.x;
  const dy = y - bestBody.y;
  const r = Math.hypot(dx, dy);
  if (r < 1e-4) {
    return { vx: 0, vy: 0, speed: 0, anchorBody: bestBody };
  }

  const rSoft = Math.sqrt(r * r + eps2);
  const speed = r * Math.sqrt((G * bestBody.mass) / (rSoft * rSoft * rSoft));
  const dir = clockwise ? 1 : -1;
  const tx = (dir * dy) / r;
  const ty = (-dir * dx) / r;

  const anchorVx = bestBody.fixed ? 0 : (bestBody.vx || 0);
  const anchorVy = bestBody.fixed ? 0 : (bestBody.vy || 0);

  return {
    vx: anchorVx + tx * speed,
    vy: anchorVy + ty * speed,
    speed,
    anchorBody: bestBody,
  };
}

function segCross(x1, y1, x2, y2, x3, y3, x4, y4) {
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
    return { x: x1 + t * dx1, y: y1 + t * dy1 };
  }
  return null;
}

/**
 * Predict future trajectory for a candidate body using Yoshida4 without mutating live bodies.
 */
export function predictOrbitPath(bodies, candidate, opts = {}) {
  const {
    G = DEFAULT_G,
    softening = DEFAULT_SOFTENING,
    steps = 220,
    dt = 1 / 48,
    strings = null,
  } = opts;

  const sim = bodies.map((b) => ({
    x: b.x,
    y: b.y,
    vx: b.fixed ? 0 : b.vx,
    vy: b.fixed ? 0 : b.vy,
    mass: b.mass,
    fixed: Boolean(b.fixed),
  }));

  const target = {
    x: candidate.x,
    y: candidate.y,
    vx: candidate.fixed ? 0 : candidate.vx,
    vy: candidate.fixed ? 0 : candidate.vy,
    mass: candidate.mass || 8,
    fixed: Boolean(candidate.fixed),
  };
  sim.push(target);

  // Pick dominant body to track periapsis & relative binding energy
  let anchorIdx = -1;
  let bestPull = -1;
  const eps2 = softening * softening;
  for (let i = 0; i < sim.length - 1; i++) {
    const b = sim[i];
    const dx = target.x - b.x;
    const dy = target.y - b.y;
    const pull = b.mass / (dx * dx + dy * dy + eps2);
    if (pull > bestPull) {
      bestPull = pull;
      anchorIdx = i;
    }
  }

  let anchorMass = 0;
  let anchorVx = 0;
  let anchorVy = 0;
  let potAtStart = 0;
  for (let i = 0; i < sim.length - 1; i++) {
    const b = sim[i];
    const dx = target.x - b.x;
    const dy = target.y - b.y;
    const dist = Math.sqrt(dx * dx + dy * dy + eps2);
    potAtStart -= (G * b.mass) / dist;
  }
  if (anchorIdx >= 0) {
    const anchor = sim[anchorIdx];
    anchorMass = anchor.mass;
    anchorVx = anchor.vx;
    anchorVy = anchor.vy;
  }

  const relVx0 = target.vx - anchorVx;
  const relVy0 = target.vy - anchorVy;
  const specificEnergy0 = 0.5 * (relVx0 * relVx0 + relVy0 * relVy0) + potAtStart;
  const bound = sim.length <= 1 ? true : specificEnergy0 < 0 && anchorMass >= 0;

  const points = [{ x: target.x, y: target.y }];
  const stringHits = [];
  let periapsis = null;
  let minAnchorDist = Infinity;

  const scratch = {
    ax: new Array(sim.length),
    ay: new Array(sim.length),
  };

  for (let step = 0; step < steps; step++) {
    const prevX = target.x;
    const prevY = target.y;
    stepYoshida4(sim, dt, G, softening, scratch);
    points.push({ x: target.x, y: target.y });

    if (anchorIdx >= 0) {
      const a = sim[anchorIdx];
      const d = Math.hypot(target.x - a.x, target.y - a.y);
      if (d < minAnchorDist) {
        minAnchorDist = d;
        periapsis = { x: target.x, y: target.y, dist: d };
      }
    }

    if (strings && strings.length > 0 && stringHits.length < 18) {
      for (const s of strings) {
        const hit = segCross(prevX, prevY, target.x, target.y, s.x1, s.y1, s.x2, s.y2);
        if (hit) {
          stringHits.push({ x: hit.x, y: hit.y, stringId: s.id });
        }
      }
    }
  }

  return {
    points,
    bound,
    specificEnergy: specificEnergy0,
    periapsis,
    stringHits,
  };
}
