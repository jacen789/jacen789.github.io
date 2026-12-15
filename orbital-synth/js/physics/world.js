import {
  DEFAULT_G,
  DEFAULT_SOFTENING,
  computeSystemTelemetry,
  stepYoshida4,
} from './integrator.js';
import { BODY_PALETTE, getPreset, radiusForMass } from './presets.js';
import {
  createString,
  detectStringCrossings,
  pointToSegmentDist,
  stepStrings,
} from './strings.js';

const MAX_TRAIL_POINTS = 160;
const MAX_HISTORY = 35;
const MAX_ENERGY_HISTORY = 96;

export class OrbitalWorld {
  constructor() {
    this.nextBodyId = 1;
    this.nextStringId = 1;

    this.bodies = [];
    this.strings = [];
    this.trails = new Map();
    this.shockwaves = [];
    this.particles = [];
    this.floatingNotes = [];
    this.cooldownMap = new Map();
    this.periapsisState = new Map();
    this.energyHistory = [];
    this.history = [];

    this.G = DEFAULT_G;
    this.softening = DEFAULT_SOFTENING;
    this.mergers = false;
    this.periapsisChimes = true;
    this.timeScale = 1.0;
    this.paused = false;

    this.presetId = 'laplace';
    this.simTime = 0;
    this.absTime = 0;
    this.noteCount = 0;
    this.mergerCount = 0;

    this.initialEnergy = 0;
    this.energyDrift = 0;
    this.telemetry = computeSystemTelemetry([], this.G, this.softening);

    this._scratch = { ax: [], ay: [] };
  }

  _cloneBodies(list) {
    return list.map((b) => ({ ...b }));
  }

  _cloneStrings(list) {
    return list.map((s) => ({ ...s }));
  }

  snapshotForUndo() {
    this.history.push({
      bodies: this._cloneBodies(this.bodies),
      strings: this._cloneStrings(this.strings),
      G: this.G,
      softening: this.softening,
      mergers: this.mergers,
      simTime: this.simTime,
      nextBodyId: this.nextBodyId,
      nextStringId: this.nextStringId,
    });
    if (this.history.length > MAX_HISTORY) {
      this.history.shift();
    }
  }

  undo() {
    const snap = this.history.pop();
    if (!snap) return false;
    this.bodies = snap.bodies;
    this.strings = snap.strings;
    this.G = snap.G;
    this.softening = snap.softening;
    this.mergers = snap.mergers;
    this.simTime = snap.simTime;
    this.nextBodyId = snap.nextBodyId;
    this.nextStringId = snap.nextStringId;
    this.trails.clear();
    this.periapsisState.clear();
    this.cooldownMap.clear();
    this.energyHistory = [];
    this.resetEnergyBaseline();
    return true;
  }

  resetEnergyBaseline() {
    this.telemetry = computeSystemTelemetry(this.bodies, this.G, this.softening);
    this.initialEnergy = this.telemetry.total;
    this.energyDrift = 0;
    this.energyHistory = [
      {
        k: this.telemetry.kinetic,
        u: this.telemetry.potential,
        total: this.telemetry.total,
        drift: 0,
      },
    ];
  }

  _prewarmTrails(steps = 36, stepDt = 1 / 60) {
    if (this.bodies.length === 0) return;
    const ghosts = this.bodies.map((b) => ({
      id: b.id,
      x: b.x,
      y: b.y,
      vx: b.fixed ? 0 : b.vx,
      vy: b.fixed ? 0 : b.vy,
      mass: b.mass,
      fixed: Boolean(b.fixed),
    }));

    const backPoints = new Map();
    for (const g of ghosts) {
      if (!g.fixed) {
        backPoints.set(g.id, [{ x: g.x, y: g.y, speed: Math.hypot(g.vx, g.vy) }]);
      }
    }

    const scratch = { ax: new Array(ghosts.length), ay: new Array(ghosts.length) };
    for (let i = 0; i < steps; i++) {
      stepYoshida4(ghosts, -stepDt, this.G, this.softening, scratch);
      for (const g of ghosts) {
        if (g.fixed) continue;
        backPoints.get(g.id).push({ x: g.x, y: g.y, speed: Math.hypot(g.vx, g.vy) });
      }
    }

    for (const [id, pts] of backPoints) {
      pts.reverse();
      this.trails.set(id, pts);
    }
  }

  loadPreset(presetId) {
    const preset = getPreset(presetId);
    this.presetId = preset.id;
    this.G = preset.G;
    this.softening = preset.softening;
    this.mergers = Boolean(preset.mergers);

    this.bodies = [];
    this.strings = [];
    this.trails.clear();
    this.shockwaves = [];
    this.particles = [];
    this.floatingNotes = [];
    this.cooldownMap.clear();
    this.periapsisState.clear();
    this.history = [];

    this.nextBodyId = 1;
    this.nextStringId = 1;
    this.simTime = 0;
    this.absTime = 0;
    this.noteCount = 0;
    this.mergerCount = 0;
    this.timeScale = Math.abs(this.timeScale) || 1.0;

    for (const spec of preset.bodies) {
      this.addBody(spec, { recordUndo: false });
    }
    for (const str of preset.strings) {
      this.addString(str, { recordUndo: false });
    }

    this._prewarmTrails(36, 1 / 60);
    this.resetEnergyBaseline();
    return preset;
  }

  loadSerializedScene(scene) {
    if (!scene || !Array.isArray(scene.bodies)) return false;
    this.presetId = 'custom';
    this.G = scene.G ?? DEFAULT_G;
    this.softening = scene.softening ?? DEFAULT_SOFTENING;
    this.mergers = Boolean(scene.mergers);

    this.bodies = [];
    this.strings = [];
    this.trails.clear();
    this.shockwaves = [];
    this.particles = [];
    this.floatingNotes = [];
    this.cooldownMap.clear();
    this.periapsisState.clear();
    this.history = [];
    this.nextBodyId = 1;
    this.nextStringId = 1;
    this.simTime = 0;
    this.absTime = 0;
    this.noteCount = 0;
    this.mergerCount = 0;

    for (const b of scene.bodies) {
      this.addBody(b, { recordUndo: false });
    }
    for (const s of scene.strings || []) {
      this.addString(s, { recordUndo: false });
    }

    this._prewarmTrails(24, 1 / 60);
    this.resetEnergyBaseline();
    return true;
  }

  addBody(spec, { recordUndo = true } = {}) {
    if (recordUndo) this.snapshotForUndo();
    const id = this.nextBodyId++;
    const mass = Math.max(1, Number(spec.mass) || 10);
    const body = {
      id,
      x: Number(spec.x) || 0,
      y: Number(spec.y) || 0,
      vx: spec.fixed ? 0 : Number(spec.vx) || 0,
      vy: spec.fixed ? 0 : Number(spec.vy) || 0,
      mass,
      r: Number(spec.r) || radiusForMass(mass),
      color: spec.color || BODY_PALETTE[id % BODY_PALETTE.length],
      fixed: Boolean(spec.fixed),
    };
    this.bodies.push(body);
    this.trails.set(id, [{ x: body.x, y: body.y, speed: Math.hypot(body.vx, body.vy) }]);
    if (recordUndo) this.resetEnergyBaseline();
    return body;
  }

  addString(spec, { recordUndo = true } = {}) {
    if (recordUndo) this.snapshotForUndo();
    const id = this.nextStringId++;
    const str = createString({
      id,
      x1: Number(spec.x1) || 0,
      y1: Number(spec.y1) || 0,
      x2: Number(spec.x2) || 0,
      y2: Number(spec.y2) || 0,
      color: spec.color || '#7dd3fc',
    });
    this.strings.push(str);
    return str;
  }

  moveStringEndpoint(stringId, end, x, y) {
    const str = this.strings.find((s) => s.id === stringId);
    if (!str) return null;
    if (end === 'a') {
      str.x1 = x;
      str.y1 = y;
    } else {
      str.x2 = x;
      str.y2 = y;
    }
    return str;
  }

  removeNear(x, y, maxRadius = 28) {
    let bestBodyIdx = -1;
    let bestBodyDist = Infinity;
    for (let i = 0; i < this.bodies.length; i++) {
      const b = this.bodies[i];
      const d = Math.hypot(b.x - x, b.y - y);
      if (d <= Math.max(maxRadius, b.r + 12) && d < bestBodyDist) {
        bestBodyDist = d;
        bestBodyIdx = i;
      }
    }

    if (bestBodyIdx >= 0) {
      this.snapshotForUndo();
      const [removed] = this.bodies.splice(bestBodyIdx, 1);
      this.trails.delete(removed.id);
      this.periapsisState.delete(removed.id);
      this.resetEnergyBaseline();
      return { type: 'body', item: removed };
    }

    let bestStrIdx = -1;
    let bestStrDist = maxRadius;
    for (let i = 0; i < this.strings.length; i++) {
      const s = this.strings[i];
      const d = pointToSegmentDist(x, y, s.x1, s.y1, s.x2, s.y2);
      if (d < bestStrDist) {
        bestStrDist = d;
        bestStrIdx = i;
      }
    }

    if (bestStrIdx >= 0) {
      this.snapshotForUndo();
      const [removed] = this.strings.splice(bestStrIdx, 1);
      return { type: 'string', item: removed };
    }

    return null;
  }

  clearAll() {
    if (this.bodies.length === 0 && this.strings.length === 0) return;
    this.snapshotForUndo();
    this.bodies = [];
    this.strings = [];
    this.trails.clear();
    this.shockwaves = [];
    this.particles = [];
    this.floatingNotes = [];
    this.cooldownMap.clear();
    this.periapsisState.clear();
    this.simTime = 0;
    this.absTime = 0;
    this.resetEnergyBaseline();
  }

  pluckAtSegment(x1, y1, x2, y2, pointerSpeed = 240) {
    const virtualBody = {
      id: 0,
      x: x2,
      y: y2,
      vx: pointerSpeed,
      vy: 0,
      mass: 24,
      fixed: false,
    };
    return detectStringCrossings(
      [virtualBody],
      [{ x: x1, y: y1 }],
      this.strings,
      this.absTime,
      this.cooldownMap,
      0.08
    );
  }

  addFloatingNote(x, y, label, color) {
    this.noteCount++;
    this.floatingNotes.push({
      x,
      y,
      vy: -24,
      label,
      color,
      life: 1.05,
      maxLife: 1.05,
    });
    if (this.floatingNotes.length > 36) {
      this.floatingNotes.shift();
    }
  }

  spawnCrossingRipple(x, y, color) {
    this.shockwaves.push({
      x,
      y,
      r: 3,
      maxR: 32,
      color,
      life: 0.42,
      maxLife: 0.42,
    });
  }

  _spawnBurst(x, y, color, count = 14, maxR = 90) {
    this.shockwaves.push({
      x,
      y,
      r: 8,
      maxR,
      color,
      life: 0.72,
      maxLife: 0.72,
    });
    for (let i = 0; i < count; i++) {
      const ang = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.25;
      const spd = 45 + Math.random() * 145;
      this.particles.push({
        x,
        y,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd,
        r: 1.5 + Math.random() * 2.2,
        color,
        life: 0.5 + Math.random() * 0.45,
        maxLife: 0.95,
      });
    }
  }

  _handleMergers(mergerEvents) {
    if (!this.mergers || this.bodies.length < 2) return false;
    let mergedAny = false;

    for (let i = 0; i < this.bodies.length; i++) {
      const a = this.bodies[i];
      if (!a) continue;
      for (let j = i + 1; j < this.bodies.length; j++) {
        const b = this.bodies[j];
        if (!b) continue;
        const dist = Math.hypot(b.x - a.x, b.y - a.y);
        if (dist > (a.r + b.r) * 0.88) continue;

        const keepA = a.fixed || (!b.fixed && a.mass >= b.mass);
        const primary = keepA ? a : b;
        const absorbed = keepA ? b : a;
        const absorbedIdx = keepA ? j : i;

        const totalMass = primary.mass + absorbed.mass;
        if (!primary.fixed) {
          primary.vx = (primary.mass * primary.vx + absorbed.mass * absorbed.vx) / totalMass;
          primary.vy = (primary.mass * primary.vy + absorbed.mass * absorbed.vy) / totalMass;
          primary.x = (primary.mass * primary.x + absorbed.mass * absorbed.x) / totalMass;
          primary.y = (primary.mass * primary.y + absorbed.mass * absorbed.y) / totalMass;
        }
        primary.mass = totalMass;
        primary.r = Math.min(36, Math.max(primary.r, radiusForMass(totalMass)));

        this.bodies.splice(absorbedIdx, 1);
        this.trails.delete(absorbed.id);
        this.periapsisState.delete(absorbed.id);
        this.mergerCount++;
        mergedAny = true;

        this._spawnBurst(primary.x, primary.y, primary.color, 16, Math.max(70, primary.r * 5));
        mergerEvents.push({
          body: primary,
          absorbedMass: absorbed.mass,
          x: primary.x,
          y: primary.y,
        });

        if (!keepA) {
          i--;
          break;
        } else {
          j--;
        }
      }
    }

    if (mergedAny) {
      this.resetEnergyBaseline();
    }
    return mergedAny;
  }

  _detectPeriapsis(periEvents) {
    if (!this.periapsisChimes || this.bodies.length < 2) return;
    let dominant = this.bodies[0];
    for (const b of this.bodies) {
      if (b.mass > dominant.mass) dominant = b;
    }

    for (const b of this.bodies) {
      if (b === dominant || b.fixed) continue;
      const dx = b.x - dominant.x;
      const dy = b.y - dominant.y;
      const r = Math.hypot(dx, dy);
      if (r < 28) continue;
      const rvx = b.vx - (dominant.fixed ? 0 : dominant.vx);
      const rvy = b.vy - (dominant.fixed ? 0 : dominant.vy);
      const radialRate = (dx * rvx + dy * rvy) / r;

      let st = this.periapsisState.get(b.id);
      if (!st) {
        st = { approaching: radialRate < -22, lastTime: -99 };
        this.periapsisState.set(b.id, st);
        continue;
      }

      if (radialRate < -22) {
        st.approaching = true;
      } else if (st.approaching && radialRate >= 0) {
        st.approaching = false;
        if (this.absTime - st.lastTime > 0.65 && Math.hypot(rvx, rvy) > 95) {
          st.lastTime = this.absTime;
          periEvents.push({ body: b, radius: r, speed: Math.hypot(rvx, rvy) });
        }
      }
    }
  }

  step(realDt) {
    const clampedReal = Math.max(0, Math.min(0.05, realDt));
    const absDt = clampedReal * Math.abs(this.timeScale);
    const signedDt = clampedReal * this.timeScale;

    const stringEvents = [];
    const mergerEvents = [];
    const periEvents = [];

    if (!this.paused && absDt > 0) {
      const substeps = 4;
      const h = signedDt / substeps;

      for (let s = 0; s < substeps; s++) {
        const prevPositions = this.bodies.map((b) => ({ x: b.x, y: b.y }));
        stepYoshida4(this.bodies, h, this.G, this.softening, this._scratch);
        this.simTime += h;
        this.absTime += Math.abs(h);

        const hits = detectStringCrossings(
          this.bodies,
          prevPositions,
          this.strings,
          this.absTime,
          this.cooldownMap,
          0.16
        );
        if (hits.length > 0) stringEvents.push(...hits);
      }

      if (this.timeScale > 0) {
        this._handleMergers(mergerEvents);
        this._detectPeriapsis(periEvents);
      }

      for (const b of this.bodies) {
        if (b.fixed) continue;
        let trail = this.trails.get(b.id);
        if (!trail) {
          trail = [];
          this.trails.set(b.id, trail);
        }
        const speed = Math.hypot(b.vx, b.vy);
        const last = trail[trail.length - 1];
        if (!last || Math.hypot(b.x - last.x, b.y - last.y) >= 2.2) {
          trail.push({ x: b.x, y: b.y, speed });
          if (trail.length > MAX_TRAIL_POINTS) {
            trail.shift();
          }
        }
      }
    }

    const fxDt = this.paused ? 0 : clampedReal > 0 ? Math.max(0.004, clampedReal) : 0;
    if (fxDt > 0) {
      stepStrings(this.strings, fxDt);

      for (let i = this.shockwaves.length - 1; i >= 0; i--) {
        const sw = this.shockwaves[i];
        sw.life -= fxDt;
        const p = 1 - Math.max(0, sw.life) / sw.maxLife;
        sw.r = 4 + (sw.maxR - 4) * (1 - Math.pow(1 - p, 2));
        if (sw.life <= 0) this.shockwaves.splice(i, 1);
      }

      for (let i = this.particles.length - 1; i >= 0; i--) {
        const p = this.particles[i];
        p.x += p.vx * fxDt;
        p.y += p.vy * fxDt;
        p.vx *= 0.96;
        p.vy *= 0.96;
        p.life -= fxDt;
        if (p.life <= 0) this.particles.splice(i, 1);
      }

      for (let i = this.floatingNotes.length - 1; i >= 0; i--) {
        const fn = this.floatingNotes[i];
        fn.y += fn.vy * fxDt;
        fn.life -= fxDt;
        if (fn.life <= 0) this.floatingNotes.splice(i, 1);
      }
    }

    this.telemetry = computeSystemTelemetry(this.bodies, this.G, this.softening);
    const denom = Math.max(1, Math.abs(this.initialEnergy));
    this.energyDrift = Math.abs(this.telemetry.total - this.initialEnergy) / denom;

    if (!this.paused && absDt > 0) {
      this.energyHistory.push({
        k: this.telemetry.kinetic,
        u: this.telemetry.potential,
        total: this.telemetry.total,
        drift: this.energyDrift,
      });
      if (this.energyHistory.length > MAX_ENERGY_HISTORY) {
        this.energyHistory.shift();
      }
    }

    return { stringEvents, mergerEvents, periEvents };
  }
}
