/**
 * APEX DRIFT · 2.5D Sculpted Chase-Perspective & Persistent Tire-Skid Canvas Renderer.
 * - Default 'chase25d': forward-aligned orthographic 2.5D tilt with lower-third car framing,
 *   elevated viaduct thickness, depth-sorted 3D minimalist skyline, overhead timing gantries,
 *   layered 3D sports car with front steering wheels, rising tire smoke, and ground charge arc.
 * - Optional 'overhead': classic north-up top-down view sharing the same pre-baked track & skid layers.
 * - Zero ctx.roundRect (uses shared/canvas-path.js) for restricted legacy Canvas resilience.
 */

import { clamp, lerp } from '../../../shared/app-kit.js';
import { fillRoundedRect, strokeRoundedRect } from '../../../shared/canvas-path.js';
import { ITEM_TYPES, findClosestSample, formatRaceTime, sampleGhostAt, wrapAngle } from './engine.js';

function createOffscreenCanvas(w, h) {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(w));
  c.height = Math.max(1, Math.round(h));
  return c;
}

export class DriftRenderer {
  constructor(canvas, juice) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.juice = juice;
    this.w = 800;
    this.h = 450;
    this.dpr = 1;
    this.cameraMode = 'chase25d'; // 'chase25d' | 'overhead'
    this.camX = 0;
    this.camY = 0;
    this.camAngle = -Math.PI / 2;
    this.camZoom = 1;
    this.camReady = false;
    this.reducedMotion = false;

    // Offscreen pre-baked track + persistent 3-lap skid canvas cache
    this._cacheKey = '';
    this._cacheBounds = null;
    this._cacheScale = 1;
    this._trackUnderside = null;
    this._trackTop = null;
    this._skidCanvas = null;
    this._skidCtx = null;

    // Rising 3D drift smoke puffs & crisp upright screen-projected callouts
    this._smoke = [];
    this._callouts = [];
  }

  setReducedMotion(enabled) {
    this.reducedMotion = Boolean(enabled);
  }

  setCameraMode(mode) {
    this.cameraMode = mode === 'overhead' ? 'overhead' : 'chase25d';
  }

  resize(w, h, dpr) {
    this.w = w;
    this.h = h;
    this.dpr = dpr;
  }

  resetCamera(car) {
    this.camX = car.x;
    this.camY = car.y;
    this.camAngle = this.cameraMode === 'chase25d' ? car.heading : -Math.PI / 2;
    this.camZoom = 1;
    this.camReady = true;
  }

  clearEffects() {
    this._smoke.length = 0;
    this._callouts.length = 0;
    this.clearSkids();
  }

  clearSkids() {
    if (this._skidCtx && this._skidCanvas) {
      this._skidCtx.clearRect(0, 0, this._skidCanvas.width, this._skidCanvas.height);
    }
  }

  addCallout(wx, wy, text, color = '#fef08a') {
    if (this._callouts.length > 10) this._callouts.shift();
    this._callouts.push({ wx, wy, text, color, age: 0, life: 0.85 });
  }

  spawnSmoke(wx, wy, vx, vy, tier = 1) {
    if (this.reducedMotion || this._smoke.length > 56) return;
    this._smoke.push({
      x: wx + (Math.random() - 0.5) * 6,
      y: wy + (Math.random() - 0.5) * 6,
      z: 3,
      vx: vx * 0.14 + (Math.random() - 0.5) * 24,
      vy: vy * 0.14 + (Math.random() - 0.5) * 24,
      vz: 24 + Math.random() * 16,
      r: 5 + Math.random() * 3.5,
      age: 0,
      life: 0.42 + Math.random() * 0.24,
      tier,
    });
  }

  _ensureTrackCache(geometry) {
    const key = `${geometry.circuit.id}:${geometry.circuit.dailyDate || ''}:${geometry.samples.length}`;
    if (this._cacheKey === key && this._trackTop && this._skidCanvas) return;

    const hw = geometry.roadHalfWidth;
    const pad = hw + 96;
    const minX = geometry.bounds.minX - pad;
    const maxX = geometry.bounds.maxX + pad;
    const minY = geometry.bounds.minY - pad;
    const maxY = geometry.bounds.maxY + pad;
    const spanX = Math.max(100, maxX - minX);
    const spanY = Math.max(100, maxY - minY);
    const scale = Math.min(0.95, 3400 / Math.max(spanX, spanY));
    const uScale = scale * 0.5;
    const cw = Math.ceil(spanX * scale);
    const ch = Math.ceil(spanY * scale);

    this._cacheKey = key;
    this._cacheBounds = { minX, minY, spanX, spanY };
    this._cacheScale = scale;
    this._trackUnderside = createOffscreenCanvas(spanX * uScale, spanY * uScale);
    this._trackTop = createOffscreenCanvas(cw, ch);
    this._skidCanvas = createOffscreenCanvas(cw, ch);
    this._skidCtx = this._skidCanvas ? this._skidCanvas.getContext('2d') : null;

    if (!this._trackTop || !this._trackUnderside) return;
    const samples = geometry.samples;

    const setupWorld = (c, sFactor = scale) => {
      c.setTransform(sFactor, 0, 0, sFactor, -minX * sFactor, -minY * sFactor);
      c.lineJoin = 'round';
      c.lineCap = 'round';
    };

    const traceCenterline = (c) => {
      c.beginPath();
      for (let i = 0; i < samples.length; i += 1) {
        const s = samples[i];
        if (i === 0) c.moveTo(s.x, s.y);
        else c.lineTo(s.x, s.y);
      }
      c.closePath();
    };

    // 1. Pre-bake elevated viaduct structural underside at half-res (75% less memory)
    const uctx = this._trackUnderside.getContext('2d');
    setupWorld(uctx, uScale);
    traceCenterline(uctx);
    uctx.strokeStyle = 'rgba(2, 6, 14, 0.92)';
    uctx.lineWidth = hw * 2 + 26;
    uctx.stroke();
    traceCenterline(uctx);
    uctx.strokeStyle = '#182438';
    uctx.lineWidth = hw * 2 + 18;
    uctx.stroke();

    // 2. Pre-bake top sculpted asphalt deck, true inner-apex curbs & corner entry cues
    const tctx = this._trackTop.getContext('2d');
    setupWorld(tctx);

    // Outer ambient rim glow
    traceCenterline(tctx);
    tctx.strokeStyle = 'rgba(92, 200, 255, 0.14)';
    tctx.lineWidth = hw * 2 + 28;
    tctx.stroke();

    // Viaduct deck bevel border
    traceCenterline(tctx);
    tctx.strokeStyle = '#25334a';
    tctx.lineWidth = hw * 2 + 12;
    tctx.stroke();

    // Main matte titanium asphalt surface
    traceCenterline(tctx);
    tctx.strokeStyle = '#141c2b';
    tctx.lineWidth = hw * 2;
    tctx.stroke();

    // Subtle darker center rubber wear lane
    traceCenterline(tctx);
    tctx.strokeStyle = 'rgba(7, 11, 20, 0.42)';
    tctx.lineWidth = hw * 1.12;
    tctx.stroke();

    // Crisp dashed center guide
    traceCenterline(tctx);
    tctx.setLineDash([18, 24]);
    tctx.strokeStyle = 'rgba(148, 163, 184, 0.17)';
    tctx.lineWidth = 2;
    tctx.stroke();
    tctx.setLineDash([]);

    // Helper to build medial-axis-safe offset edge paths (zero bowties even on razor-sharp hairpins)
    const buildCleanEdgePoints = (side, offset) => {
      const pts = [];
      const n = samples.length;
      const minSq = Math.pow(Math.max(10, offset - 3.5), 2);
      for (let i = 0; i < n; i += 1) {
        const s = samples[i];
        const px = s.x + s.nx * side * offset;
        const py = s.y + s.ny * side * offset;
        let folded = false;
        for (let d = -14; d <= 14; d += 1) {
          if (d >= -1 && d <= 1) continue;
          const other = samples[(i + d + n) % n];
          const dx = px - other.x;
          const dy = py - other.y;
          if (dx * dx + dy * dy < minSq) {
            folded = true;
            break;
          }
        }
        if (folded) continue;
        if (pts.length > 0) {
          const prev = pts[pts.length - 1];
          if ((px - prev.x) * s.tx + (py - prev.y) * s.ty <= 1) continue;
        }
        pts.push({ x: px, y: py, sample: s });
      }
      return pts;
    };

    // Continuous outer edge guide rails (cusp-free)
    for (const side of [-1, 1]) {
      const edgePts = buildCleanEdgePoints(side, hw);
      tctx.beginPath();
      for (let i = 0; i < edgePts.length; i += 1) {
        const p = edgePts[i];
        if (i === 0) tctx.moveTo(p.x, p.y);
        else tctx.lineTo(p.x, p.y);
      }
      tctx.closePath();
      tctx.strokeStyle = side < 0 ? 'rgba(92, 200, 255, 0.62)' : 'rgba(217, 167, 74, 0.56)';
      tctx.lineWidth = 3;
      tctx.stroke();

      // TRUE INNER-APEX RUMBLE CURBS (strictly on the inner side of signed curvature, zero bowties!)
      const curbPts = buildCleanEdgePoints(side, hw - 4);
      let inCurb = false;
      tctx.beginPath();
      for (let i = 0; i < curbPts.length; i += 1) {
        const p = curbPts[i];
        const s = p.sample;
        const isInnerApex = Math.abs(s.smoothCurvature) >= 0.045 && Math.sign(s.smoothCurvature) === side;
        if (isInnerApex) {
          if (!inCurb) { tctx.moveTo(p.x, p.y); inCurb = true; }
          else tctx.lineTo(p.x, p.y);
        } else {
          inCurb = false;
        }
      }
      tctx.strokeStyle = '#e11d48';
      tctx.lineWidth = 6.5;
      tctx.stroke();

      // Alternating brass-gold apex segments over crimson curb
      tctx.setLineDash([11, 11]);
      tctx.strokeStyle = '#fde68a';
      tctx.lineWidth = 6;
      tctx.stroke();
      tctx.setLineDash([]);
    }

    // Subtle ground corner-entry chevron cues right before tight bends (zero-text sightline guide)
    for (let i = 0; i < samples.length; i += 1) {
      const prev = samples[(i - 1 + samples.length) % samples.length];
      const cur = samples[i];
      if (Math.abs(prev.smoothCurvature) < 0.048 && Math.abs(cur.smoothCurvature) >= 0.048) {
        const innerSide = cur.smoothCurvature >= 0 ? 1 : -1;
        for (let k = 1; k <= 3; k += 1) {
          const idx = (i - k * 3 + samples.length) % samples.length;
          const sp = samples[idx];
          tctx.save();
          tctx.translate(sp.x + sp.nx * innerSide * (hw * 0.24), sp.y + sp.ny * innerSide * (hw * 0.24));
          tctx.rotate(sp.heading);
          tctx.strokeStyle = `rgba(254, 240, 138, ${0.42 - k * 0.09})`;
          tctx.lineWidth = 3.2;
          tctx.beginPath();
          tctx.moveTo(-9, -15);
          tctx.lineTo(7, 0);
          tctx.lineTo(-9, 15);
          tctx.stroke();
          tctx.restore();
        }
      }
    }

    // Sector road lines (S1 & S2)
    for (const gate of geometry.gates) {
      if (gate.id === 'start') continue;
      const gs = samples[gate.index];
      tctx.save();
      tctx.translate(gs.x, gs.y);
      tctx.rotate(gs.heading);
      tctx.strokeStyle = 'rgba(92, 200, 255, 0.48)';
      tctx.lineWidth = 3;
      tctx.setLineDash([7, 7]);
      tctx.beginPath();
      tctx.moveTo(0, -hw + 2);
      tctx.lineTo(0, hw - 2);
      tctx.stroke();
      tctx.setLineDash([]);
      tctx.restore();
    }

    // Start/Finish Checkered Laser Line at sample[0]
    const s0 = samples[0];
    tctx.save();
    tctx.translate(s0.x, s0.y);
    tctx.rotate(s0.heading);
    const cells = 10;
    const cellH = (hw * 2) / cells;
    for (let c = 0; c < cells; c += 1) {
      tctx.fillStyle = c % 2 === 0 ? '#f8fafc' : '#0f172a';
      tctx.fillRect(-7, -hw + c * cellH, 7, cellH);
      tctx.fillStyle = c % 2 === 0 ? '#0f172a' : '#f5b942';
      tctx.fillRect(0, -hw + c * cellH, 7, cellH);
    }
    tctx.restore();

    // Pre-bake luminous highway Boost Pads (triple cyan/gold chevrons)
    if (geometry.boostPads?.length) {
      for (const pad of geometry.boostPads) {
        const pw = pad.width || hw * 0.52;
        const pl = pad.length || 88;
        tctx.save();
        tctx.translate(pad.x, pad.y);
        tctx.rotate(pad.heading);
        fillRoundedRect(tctx, -pl * 0.5, -pw * 0.5, pl, pw, 10, 'rgba(8, 32, 54, 0.92)');
        strokeRoundedRect(tctx, -pl * 0.5, -pw * 0.5, pl, pw, 10, 'rgba(56, 189, 248, 0.85)', 3);
        for (let k = -1; k <= 1; k += 1) {
          const cx = k * 22;
          tctx.strokeStyle = k === 1 ? '#fef08a' : '#5cc8ff';
          tctx.lineWidth = 5;
          tctx.lineCap = 'round';
          tctx.lineJoin = 'round';
          tctx.beginPath();
          tctx.moveTo(cx - 8, -pw * 0.28);
          tctx.lineTo(cx + 8, 0);
          tctx.lineTo(cx - 8, pw * 0.28);
          tctx.stroke();
        }
        tctx.restore();
      }
    }
  }

  stampSkids(newSkids) {
    if (!this._skidCtx || !this._cacheBounds || !newSkids?.length) return;
    const sctx = this._skidCtx;
    const { minX, minY } = this._cacheBounds;
    const sc = this._cacheScale;
    sctx.save();
    sctx.setTransform(sc, 0, 0, sc, -minX * sc, -minY * sc);
    sctx.lineCap = 'round';
    for (let i = 0; i < newSkids.length; i += 1) {
      const seg = newSkids[i];
      // Permanent dark rubber tire calligraphy
      sctx.strokeStyle = `rgba(3, 6, 12, ${0.52 + seg.slip * 0.28})`;
      sctx.lineWidth = 4.8;
      sctx.beginPath();
      sctx.moveTo(seg.px1, seg.py1);
      sctx.lineTo(seg.x1, seg.y1);
      sctx.moveTo(seg.px2, seg.py2);
      sctx.lineTo(seg.x2, seg.y2);
      sctx.stroke();

      // Luminous thermal core across drift arcs (shines on both live deck and exported art poster!)
      sctx.strokeStyle = seg.tier >= 3
        ? 'rgba(254, 240, 138, 0.56)'
        : seg.tier === 2
          ? 'rgba(92, 200, 255, 0.44)'
          : 'rgba(148, 163, 184, 0.22)';
      sctx.lineWidth = seg.tier >= 3 ? 2.4 : seg.tier === 2 ? 1.9 : 1.3;
      sctx.beginPath();
      sctx.moveTo(seg.px1, seg.py1);
      sctx.lineTo(seg.x1, seg.y1);
      sctx.moveTo(seg.px2, seg.py2);
      sctx.lineTo(seg.x2, seg.y2);
      sctx.stroke();
    }
    sctx.restore();
  }

  _drawBuilding3D(ctx, b, project, zoom, extrudeScale) {
    const hw = b.w * 0.5;
    const hd = b.d * 0.5;
    // Clockwise corners in Y-down world space: TL, TR, BR, BL
    const base = [
      project(b.x - hw, b.y - hd, 0),
      project(b.x + hw, b.y - hd, 0),
      project(b.x + hw, b.y + hd, 0),
      project(b.x - hw, b.y + hd, 0),
    ];
    const lift = b.h * zoom * extrudeScale;
    const roof = base.map((p) => ({ x: p.x, y: p.y - lift }));
    const accentColor = b.accent === '#5cc8ff'
      ? 'rgba(92, 200, 255, 0.72)'
      : b.accent === '#d9a74a'
        ? 'rgba(245, 185, 66, 0.72)'
        : 'rgba(148, 163, 184, 0.55)';
    const windowRgb = b.accent === '#5cc8ff'
      ? '125, 211, 252'
      : b.accent === '#d9a74a'
        ? '254, 240, 138'
        : '203, 213, 225';

    // Ground drop shadow offset away from light source
    const shX = 16 * zoom;
    const shY = 12 * zoom;
    ctx.fillStyle = 'rgba(2, 6, 14, 0.48)';
    ctx.beginPath();
    ctx.moveTo(base[0].x + shX, base[0].y + shY);
    ctx.lineTo(base[1].x + shX, base[1].y + shY);
    ctx.lineTo(base[2].x + shX, base[2].y + shY);
    ctx.lineTo(base[3].x + shX, base[3].y + shY);
    ctx.closePath();
    ctx.fill();

    // Draw front-facing vertical walls (clockwise polygon edge a->b faces south iff b.x < a.x)
    const rows = clamp(Math.floor(b.h / 26), 2, 7);
    const seed = Math.abs(Math.round(b.x * 7 + b.y * 13));
    for (let i = 0; i < 4; i += 1) {
      const a = base[i];
      const c = base[(i + 1) % 4];
      const dx = a.x - c.x;
      if (dx <= 0.3) continue;
      const ra = roof[i];
      const rc = roof[(i + 1) % 4];
      const len = Math.hypot(dx, a.y - c.y) || 1;
      const shade = clamp((dx / len) * 0.5 + 0.5, 0, 1);
      const lum = Math.round(14 + shade * 15 + b.tone * 5);
      ctx.fillStyle = `rgb(${lum}, ${lum + 8}, ${lum + 22})`;
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(c.x, c.y);
      ctx.lineTo(rc.x, rc.y);
      ctx.lineTo(ra.x, ra.y);
      ctx.closePath();
      ctx.fill();

      // Deterministic horizontal lit window stripes across each visible facade
      if (lift > 16 && len > 20) {
        const stripeH = Math.max(1.5, Math.min(3.5, lift / (rows * 3.4)));
        for (let r = 0; r < rows; r += 1) {
          const lit = ((seed + i * 5 + r * 3) % 3) !== 0;
          if (!lit) continue;
          const t = 0.16 + (r / rows) * 0.68;
          const y0 = lerp(a.y, ra.y, t);
          const y1 = lerp(c.y, rc.y, t);
          const x0 = lerp(a.x, c.x, 0.1);
          const x1 = lerp(a.x, c.x, 0.9);
          const sy0 = lerp(y0, y1, 0.1);
          const sy1 = lerp(y0, y1, 0.9);
          const alpha = (0.18 + ((seed + r) % 4) * 0.08) * (0.6 + shade * 0.4);
          ctx.strokeStyle = `rgba(${windowRgb}, ${alpha.toFixed(2)})`;
          ctx.lineWidth = stripeH;
          ctx.beginPath();
          ctx.moveTo(x0, sy0);
          ctx.lineTo(x1, sy1);
          ctx.stroke();
        }
      }

      // Architectural rim highlight line near roof
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.16)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(c.x, c.y);
      ctx.lineTo(rc.x, rc.y);
      ctx.lineTo(ra.x, ra.y);
      ctx.closePath();
      ctx.stroke();
    }

    // Roof cap
    const rLum = Math.round(25 + b.tone * 11);
    ctx.fillStyle = `rgb(${rLum}, ${rLum + 10}, ${rLum + 24})`;
    ctx.beginPath();
    ctx.moveTo(roof[0].x, roof[0].y);
    ctx.lineTo(roof[1].x, roof[1].y);
    ctx.lineTo(roof[2].x, roof[2].y);
    ctx.lineTo(roof[3].x, roof[3].y);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = b.accent === '#5cc8ff'
      ? 'rgba(92, 200, 255, 0.34)'
      : b.accent === '#d9a74a'
        ? 'rgba(217, 167, 74, 0.32)'
        : 'rgba(148, 163, 184, 0.24)';
    ctx.lineWidth = 1.25;
    ctx.stroke();

    // Inner rooftop penthouse frame + subtle accent beacon strip
    const cx = (roof[0].x + roof[2].x) * 0.5;
    const cy = (roof[0].y + roof[2].y) * 0.5;
    ctx.fillStyle = `rgb(${rLum + 7}, ${rLum + 16}, ${rLum + 30})`;
    ctx.beginPath();
    ctx.moveTo(lerp(cx, roof[0].x, 0.52), lerp(cy, roof[0].y, 0.52) - 3 * zoom);
    ctx.lineTo(lerp(cx, roof[1].x, 0.52), lerp(cy, roof[1].y, 0.52) - 3 * zoom);
    ctx.lineTo(lerp(cx, roof[2].x, 0.52), lerp(cy, roof[2].y, 0.52) - 3 * zoom);
    ctx.lineTo(lerp(cx, roof[3].x, 0.52), lerp(cy, roof[3].y, 0.52) - 3 * zoom);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.22)';
    ctx.lineWidth = 0.9;
    ctx.stroke();

    // Glowing rooftop beacon corner accent
    const bx = lerp(cx, roof[1].x, 0.36);
    const by = lerp(cy, roof[1].y, 0.36) - 4 * zoom;
    ctx.fillStyle = accentColor;
    ctx.beginPath();
    ctx.arc(bx, by, Math.max(1.8, 3 * zoom), 0, Math.PI * 2);
    ctx.fill();
  }

  _drawGantry3D(ctx, gate, geometry, project, zoom, extrudeScale) {
    const s = geometry.samples[gate.index];
    const span = geometry.roadHalfWidth + 10;
    const lx = s.x - s.nx * span;
    const ly = s.y - s.ny * span;
    const rx = s.x + s.nx * span;
    const ry = s.y + s.ny * span;
    const h = gate.id === 'start' ? 48 : 38;
    const lb = project(lx, ly, 0);
    const rb = project(rx, ry, 0);
    const lt = project(lx, ly, h);
    const rt = project(rx, ry, h);

    ctx.save();
    ctx.lineCap = 'round';
    // Twin vertical pylons
    ctx.strokeStyle = '#334155';
    ctx.lineWidth = Math.max(2.5, 4.5 * zoom);
    ctx.beginPath();
    ctx.moveTo(lb.x, lb.y);
    ctx.lineTo(lt.x, lt.y);
    ctx.moveTo(rb.x, rb.y);
    ctx.lineTo(rt.x, rt.y);
    ctx.stroke();

    // Overhead dark truss beam
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = Math.max(4, 7.5 * zoom);
    ctx.beginPath();
    ctx.moveTo(lt.x, lt.y);
    ctx.lineTo(rt.x, rt.y);
    ctx.stroke();

    // Glowing overhead laser strip
    ctx.strokeStyle = gate.color;
    ctx.lineWidth = Math.max(1.8, 2.8 * zoom);
    ctx.beginPath();
    ctx.moveTo(lt.x, lt.y);
    ctx.lineTo(rt.x, rt.y);
    ctx.stroke();

    // Gate marker text cleanly upright on beam center with dark pill backing
    if (extrudeScale > 0.1 && zoom > 0.55) {
      const mx = (lt.x + rt.x) * 0.5;
      const my = (lt.y + rt.y) * 0.5 - 11 * zoom;
      const fontSize = Math.max(10, Math.round(12 * zoom));
      ctx.font = `800 ${fontSize}px ui-monospace, SFMono-Regular, monospace`;
      const tw = ctx.measureText(gate.label).width;
      const pw = tw + 14;
      const ph = fontSize + 7;
      fillRoundedRect(ctx, mx - pw * 0.5, my - ph * 0.5, pw, ph, ph * 0.5, 'rgba(7, 11, 20, 0.9)');
      strokeRoundedRect(ctx, mx - pw * 0.5, my - ph * 0.5, pw, ph, ph * 0.5, gate.color, 1.3);
      ctx.fillStyle = gate.color;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(gate.label, mx, my + 0.5);
    }
    ctx.restore();
  }

  _drawCar25D(ctx, pose, opts, project, rot, zoom, tiltY, extrudeScale) {
    const {
      ghost = false,
      rival = false,
      nitro = false,
      drifting = false,
      tier = 0,
      steerVisual = 0,
      nitroCharge = 0,
      driftChain = 0,
      bodyColorOverride = null,
      rimColorOverride = null,
      shield = false,
      magnet = false,
      stun = false,
      timeSec = 0,
    } = opts;

    const base = project(pose.x, pose.y, 0);
    const carAngle = pose.heading + rot;
    const is25d = extrudeScale > 0.05;
    const carZoom = zoom * 1.15;

    const drawCarSlice = (zHeight, drawFn) => {
      const liftY = zHeight * carZoom * extrudeScale;
      ctx.save();
      ctx.translate(base.x, base.y - liftY);
      ctx.scale(carZoom, carZoom * tiltY);
      ctx.rotate(carAngle);
      drawFn(ctx);
      ctx.restore();
    };

    // Layer 0 (z = 0): Ground drop shadow, diegetic drift/nitro arc & volumetric headlights
    drawCarSlice(0, (c) => {
      if (ghost) {
        c.globalAlpha = 0.42;
      } else {
        // Diegetic ground telemetry ring behind rear bumper (reads drift tier + nitro readiness eyes-on-road!)
        if (drifting || nitroCharge >= 25) {
          c.save();
          const ringR = 29;
          c.lineWidth = drifting ? 3.2 : 2;
          c.lineCap = 'round';
          // Subtle base track
          c.strokeStyle = 'rgba(148, 163, 184, 0.18)';
          c.beginPath();
          c.arc(0, 0, ringR, Math.PI * 0.68, Math.PI * 1.32);
          c.stroke();

          // Filled arc for nitro or active drift tier
          const ratio = clamp(nitroCharge / 100, 0, 1);
          const span = (Math.PI * 0.64) * ratio;
          c.strokeStyle = drifting
            ? (tier >= 3 ? '#fef08a' : tier === 2 ? '#5cc8ff' : '#93c5fd')
            : (nitroCharge >= 25 ? 'rgba(245, 185, 66, 0.72)' : 'rgba(148, 163, 184, 0.3)');
          c.beginPath();
          c.arc(0, 0, ringR, Math.PI - span * 0.5, Math.PI + span * 0.5);
          c.stroke();
          c.restore();
        }

        // Volumetric headlight beam cones
        c.save();
        c.globalCompositeOperation = 'lighter';
        const cone = c.createLinearGradient(16, 0, 155, 0);
        cone.addColorStop(0, 'rgba(186, 230, 253, 0.36)');
        cone.addColorStop(0.55, 'rgba(92, 200, 255, 0.11)');
        cone.addColorStop(1, 'rgba(92, 200, 255, 0)');
        c.fillStyle = cone;
        c.beginPath();
        c.moveTo(16, -8);
        c.lineTo(155, -42);
        c.lineTo(155, 42);
        c.lineTo(16, 8);
        c.closePath();
        c.fill();
        c.restore();

        // Ground shadow
        fillRoundedRect(c, -21, -13, 42, 26, 8, 'rgba(0, 0, 0, 0.52)');
      }
    });

    // Layer 1 (z = 2): Four wheels with visibly steering front tires!
    if (!ghost) {
      drawCarSlice(2, (c) => {
        c.fillStyle = '#090d16';
        // Rear fixed wide slicks
        fillRoundedRect(c, -15, -12, 9, 4, 1.5, '#090d16');
        fillRoundedRect(c, -15, 8, 9, 4, 1.5, '#090d16');
        // Front articulated steering tires
        for (const wy of [-10, 10]) {
          c.save();
          c.translate(10, wy);
          c.rotate(steerVisual);
          fillRoundedRect(c, -4.5, -2, 9, 4, 1.5, '#090d16');
          c.restore();
        }
      });
    }

    // Layer 2 (z = 4.8): Lower wedge chassis + twin nitro flames + taillights
    drawCarSlice(is25d ? 4.8 : 0, (c) => {
      if (ghost) c.globalAlpha = 0.48;

      if (nitro && !ghost) {
        c.save();
        c.globalCompositeOperation = 'lighter';
        const flameLen = 24 + Math.random() * 18;
        for (const oy of [-5.5, 5.5]) {
          const g = c.createLinearGradient(-18, oy, -18 - flameLen, oy);
          g.addColorStop(0, '#fef08a');
          g.addColorStop(0.45, '#f59e0b');
          g.addColorStop(1, 'rgba(245, 158, 11, 0)');
          c.fillStyle = g;
          c.beginPath();
          c.moveTo(-17, oy - 3.2);
          c.lineTo(-18 - flameLen, oy);
          c.lineTo(-17, oy + 3.2);
          c.closePath();
          c.fill();
        }
        c.restore();
      }

      const bodyColor = ghost ? (rival ? '#f472b6' : '#5cc8ff') : (bodyColorOverride || '#d9a74a');
      const rimColor = ghost
        ? (rival ? '#fbcfe8' : '#e0f2fe')
        : (drifting ? (tier >= 3 ? '#fef08a' : '#5cc8ff') : (rimColorOverride || '#fef3c7'));

      // Sculpted aerodynamic GT silhouette
      c.beginPath();
      c.moveTo(-19, -9.5);
      c.lineTo(13, -10.2);
      c.lineTo(20, -6);
      c.lineTo(20, 6);
      c.lineTo(13, 10.2);
      c.lineTo(-19, 9.5);
      c.closePath();
      c.fillStyle = bodyColor;
      c.fill();
      c.strokeStyle = rimColor;
      c.lineWidth = 1.6;
      c.stroke();

      // Taillight & diffuser glow
      c.fillStyle = nitro ? '#fef08a' : (drifting ? '#fb7185' : '#f43f5e');
      c.fillRect(-19.5, -7.5, 2.6, 5);
      c.fillRect(-19.5, 2.5, 2.6, 5);

      // Front LED headlights
      c.fillStyle = '#e0f2fe';
      c.fillRect(17.5, -6.5, 2.2, 3.2);
      c.fillRect(17.5, 3.3, 2.2, 3.2);
    });

    // Layer 3 (z = 9.8): Raised cabin glass, racing stripe & GT rear spoiler (gives unmistakable 3D volume!)
    drawCarSlice(is25d ? 9.8 : 0, (c) => {
      if (ghost) c.globalAlpha = 0.56;
      // Sleek canopy cockpit
      fillRoundedRect(c, -8, -6.8, 17, 13.6, 4.5, ghost ? 'rgba(12, 24, 42, 0.72)' : '#0f172a');
      strokeRoundedRect(c, -8, -6.8, 17, 13.6, 4.5, ghost ? 'rgba(224,242,254,0.45)' : 'rgba(254,243,199,0.35)', 1);

      // Hood racing stripe accent
      c.fillStyle = ghost ? (rival ? '#fbcfe8' : '#bae6fd') : (rimColorOverride || '#fef08a');
      c.fillRect(9.5, -1.8, 7.5, 3.6);

      // Raised GT rear wing
      fillRoundedRect(c, -18.5, -10.5, 4.2, 21, 1.5, ghost ? (rival ? '#f472b6' : '#38bdf8') : '#1e293b');
      if (!ghost) {
        c.fillStyle = driftChain >= 2 ? '#fef08a' : (rimColorOverride || '#f5b942');
        c.fillRect(-17.8, -9.5, 1.8, 19);
      }
    });

    // Layer 4: Status Auras (Shield forcefield, Magnet overdrive rings, Stun sparks)
    if (!ghost && (shield || magnet || stun)) {
      const auraR = 29 * carZoom;
      const centerLift = (is25d ? 6 : 0) * carZoom * extrudeScale;
      ctx.save();
      if (shield) {
        ctx.fillStyle = 'rgba(56, 189, 248, 0.14)';
        ctx.strokeStyle = 'rgba(125, 211, 252, 0.88)';
        ctx.lineWidth = 2.4;
        ctx.beginPath();
        ctx.arc(base.x, base.y - centerLift, auraR, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }
      if (magnet) {
        const pulse = 1 + Math.sin(timeSec * 12) * 0.12;
        ctx.strokeStyle = 'rgba(52, 211, 153, 0.82)';
        ctx.lineWidth = 2.2;
        ctx.setLineDash([7, 6]);
        ctx.beginPath();
        ctx.arc(base.x, base.y - centerLift, auraR * 1.18 * pulse, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);
      }
      if (stun) {
        ctx.strokeStyle = '#fb7185';
        ctx.lineWidth = 2;
        for (let k = 0; k < 3; k += 1) {
          const ang = timeSec * 10 + k * (Math.PI * 2 / 3);
          const sx = base.x + Math.cos(ang) * auraR * 0.82;
          const sy = base.y - centerLift - 12 * carZoom + Math.sin(ang) * auraR * 0.36;
          ctx.beginPath();
          ctx.moveTo(sx - 4, sy);
          ctx.lineTo(sx + 4, sy);
          ctx.moveTo(sx, sy - 4);
          ctx.lineTo(sx, sy + 4);
          ctx.stroke();
        }
      }
      ctx.restore();
    }
  }

  _drawItemBox3D(ctx, box, project, zoom, extrudeScale, timeSec) {
    const bob = Math.sin(timeSec * 3.8 + box.x * 0.02 + box.y * 0.02) * 6;
    const base = project(box.x, box.y, 0);
    const lift = (18 + bob) * zoom * (extrudeScale > 0.05 ? extrudeScale : 0.35);
    const sz = Math.max(11, 18 * zoom);
    ctx.save();
    // Ground shadow
    ctx.fillStyle = 'rgba(0, 0, 0, 0.42)';
    ctx.beginPath();
    ctx.ellipse(base.x, base.y, sz * 0.8, sz * 0.45, 0, 0, Math.PI * 2);
    ctx.fill();
    // Floating glowing gold/cyan mystery cube
    const bx = base.x - sz * 0.5;
    const by = base.y - lift - sz * 0.5;
    fillRoundedRect(ctx, bx, by, sz, sz, 4, 'rgba(245, 185, 66, 0.92)');
    strokeRoundedRect(ctx, bx, by, sz, sz, 4, '#fef08a', 1.8);
    ctx.fillStyle = '#0f172a';
    ctx.font = `900 ${Math.round(sz * 0.72)}px system-ui, -apple-system, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('?', base.x, base.y - lift + 0.5);
    ctx.restore();
  }

  _drawOilHazard(ctx, oil, project, zoom, tiltY) {
    const p = project(oil.x, oil.y, 0);
    const rx = oil.radius * zoom * 0.92;
    const ry = oil.radius * zoom * 0.92 * tiltY;
    ctx.save();
    ctx.fillStyle = 'rgba(15, 10, 28, 0.88)';
    ctx.beginPath();
    ctx.ellipse(p.x, p.y, rx, ry, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(167, 139, 250, 0.65)';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.fillStyle = 'rgba(56, 189, 248, 0.28)';
    ctx.beginPath();
    ctx.ellipse(p.x - rx * 0.22, p.y - ry * 0.16, rx * 0.34, ry * 0.22, -0.3, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  _drawMissile(ctx, m, project, rot, zoom, extrudeScale) {
    const p = project(m.x, m.y, 10);
    const ang = m.heading + rot;
    const len = 18 * zoom;
    ctx.save();
    ctx.translate(p.x, p.y - (extrudeScale > 0.05 ? 4 : 0));
    ctx.rotate(ang);
    ctx.fillStyle = 'rgba(244, 114, 182, 0.35)';
    ctx.beginPath();
    ctx.ellipse(-len * 0.6, 0, len * 0.75, 5 * zoom, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#f472b6';
    ctx.beginPath();
    ctx.moveTo(len * 0.65, 0);
    ctx.lineTo(-len * 0.5, -5.5 * zoom);
    ctx.lineTo(-len * 0.3, 0);
    ctx.lineTo(-len * 0.5, 5.5 * zoom);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = '#fdf2f8';
    ctx.lineWidth = 1.2;
    ctx.stroke();
    ctx.restore();
  }

  _drawMinimap(ctx, session, ghostPose) {
    const geom = session.geometry;
    const b = geom.bounds;
    const compact = this.h < 420 || this.w < 740;
    const mapW = compact ? 98 : 124;
    const mapH = compact ? 60 : 78;
    const pad = compact ? 8 : 10;
    const mx = this.w - mapW - 12;
    const my = compact ? 58 : 68;
    if (this.w < 520 || this.h < 320) return;

    const spanX = Math.max(1, b.maxX - b.minX);
    const spanY = Math.max(1, b.maxY - b.minY);
    const scale = Math.min((mapW - pad * 2) / spanX, (mapH - pad * 2) / spanY);
    const ox = mx + mapW / 2 - ((b.minX + b.maxX) / 2) * scale;
    const oy = my + mapH / 2 - ((b.minY + b.maxY) / 2) * scale;

    fillRoundedRect(ctx, mx, my, mapW, mapH, 12, 'rgba(9, 13, 24, 0.76)');
    strokeRoundedRect(ctx, mx, my, mapW, mapH, 12, 'rgba(148, 163, 184, 0.24)', 1);

    ctx.beginPath();
    geom.samples.forEach((s, i) => {
      const px = ox + s.x * scale;
      const py = oy + s.y * scale;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    });
    ctx.closePath();
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.55)';
    ctx.lineWidth = 4;
    ctx.stroke();

    if (ghostPose) {
      ctx.fillStyle = session.challenge ? '#f472b6' : '#5cc8ff';
      ctx.beginPath();
      ctx.arc(ox + ghostPose.x * scale, oy + ghostPose.y * scale, 3.2, 0, Math.PI * 2);
      ctx.fill();
    }

    // AI rival dots on minimap
    if (session.rivals?.length) {
      for (let i = 0; i < session.rivals.length; i += 1) {
        const rv = session.rivals[i];
        ctx.fillStyle = rv.color || '#38bdf8';
        ctx.beginPath();
        ctx.arc(ox + rv.x * scale, oy + rv.y * scale, 3.1, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // Player dot + subtle heading cone on minimap
    const px = ox + session.car.x * scale;
    const py = oy + session.car.y * scale;
    ctx.save();
    ctx.translate(px, py);
    ctx.rotate(session.car.heading);
    ctx.fillStyle = 'rgba(245, 185, 66, 0.28)';
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(13, -6);
    ctx.lineTo(13, 6);
    ctx.closePath();
    ctx.fill();
    ctx.restore();

    ctx.fillStyle = '#f5b942';
    ctx.beginPath();
    ctx.arc(px, py, 4, 0, Math.PI * 2);
    ctx.fill();
  }

  render(session, dtSec) {
    const ctx = this.ctx;
    ctx.save();
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);

    // Deep dark titanium metropolitan backdrop
    ctx.fillStyle = '#070a12';
    ctx.fillRect(0, 0, this.w, this.h);

    if (!session) {
      ctx.restore();
      return;
    }

    const geom = session.geometry;
    this._ensureTrackCache(geom);
    if (session.newSkids?.length) this.stampSkids(session.newSkids);

    const car = session.car;
    if (!this.camReady) this.resetCamera(car);

    const is25d = this.cameraMode === 'chase25d';
    const tiltY = is25d ? 0.66 : 1.0;
    const extrudeScale = is25d ? Math.sqrt(1 - tiltY * tiltY) : 0;
    const anchorX = this.w * 0.5;
    const anchorY = session.isDemo
      ? this.h * 0.34
      : (is25d ? this.h * (this.h < 420 ? 0.66 : 0.72) : this.h * 0.5);

    // Camera tracking: smooth forward-facing chase in 2.5D, north-up in overhead
    const dt = clamp(dtSec, 0, 0.05);
    if (is25d) {
      const closest = findClosestSample(geom, car.x, car.y);
      const ahead = geom.samples[(closest.index + 12) % geom.samples.length];
      const velAngle = car.speed > 75 ? Math.atan2(car.vy, car.vx) : car.heading;
      const targetAngle = wrapAngle(ahead.heading + wrapAngle(velAngle - ahead.heading) * 0.22);
      const angSmooth = 1 - Math.exp(-(session.isDemo ? 2.2 : 2.6) * dt);
      this.camAngle = wrapAngle(this.camAngle + wrapAngle(targetAngle - this.camAngle) * angSmooth);
    } else {
      this.camAngle = -Math.PI / 2;
    }

    const fwdLead = is25d ? 115 : 0;
    const lookX = car.x + Math.cos(this.camAngle) * fwdLead + car.vx * (is25d ? 0.14 : 0.22);
    const lookY = car.y + Math.sin(this.camAngle) * fwdLead + car.vy * (is25d ? 0.14 : 0.22);
    const smooth = 1 - Math.exp(-8.5 * dt);
    this.camX = lerp(this.camX, lookX, smooth);
    this.camY = lerp(this.camY, lookY, smooth);

    const baseZoom = is25d
      ? clamp(Math.min(this.w / 1080, this.h / 620), 0.56, 0.96)
      : clamp(Math.min(this.w / 1240, this.h / 680), 0.50, 0.88);
    const speedFactor = car.nitroActiveSec > 0 ? 0.89 : (car.speed > 340 ? 0.96 : 1.0);
    const targetZoom = baseZoom * (this.reducedMotion ? 1.0 : speedFactor);
    this.camZoom = this.reducedMotion ? baseZoom : lerp(this.camZoom, targetZoom, 1 - Math.exp(-5 * dt));

    const shakeX = this.reducedMotion ? 0 : this.juice.shakeX;
    const shakeY = this.reducedMotion ? 0 : this.juice.shakeY;
    const rot = -this.camAngle - Math.PI / 2;
    const cosR = Math.cos(rot);
    const sinR = Math.sin(rot);
    const zoom = this.camZoom;

    const project = (wx, wy, z = 0) => {
      const dx = wx - this.camX;
      const dy = wy - this.camY;
      const rx = dx * cosR - dy * sinR;
      const ry = dx * sinR + dy * cosR;
      return {
        x: anchorX + shakeX + rx * zoom,
        y: anchorY + shakeY + ry * zoom * tiltY - z * zoom * extrudeScale,
        ry,
      };
    };

    // 1. World Ground Plane (blueprint grid + viaduct underside + pre-baked asphalt + persistent skids)
    ctx.save();
    ctx.translate(anchorX + shakeX, anchorY + shakeY);
    ctx.scale(zoom, zoom * tiltY);
    ctx.rotate(rot);
    ctx.translate(-this.camX, -this.camY);

    // Subtle world metropolitan grid
    const grid = 100;
    const viewSpan = Math.max(this.w, this.h) / Math.max(0.5, zoom) + 260;
    const gx0 = Math.floor((this.camX - viewSpan) / grid) * grid;
    const gy0 = Math.floor((this.camY - viewSpan) / grid) * grid;
    ctx.strokeStyle = 'rgba(92, 200, 255, 0.045)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let x = gx0; x <= this.camX + viewSpan; x += grid) {
      ctx.moveTo(x, this.camY - viewSpan);
      ctx.lineTo(x, this.camY + viewSpan);
    }
    for (let y = gy0; y <= this.camY + viewSpan; y += grid) {
      ctx.moveTo(this.camX - viewSpan, y);
      ctx.lineTo(this.camX + viewSpan, y);
    }
    ctx.stroke();
    ctx.restore();

    // Elevated Viaduct Underside (screen-down offset creates solid 3D highway deck thickness!)
    if (this._trackUnderside && this._cacheBounds && is25d) {
      const dropPx = 15 * zoom * extrudeScale;
      ctx.save();
      ctx.translate(anchorX + shakeX, anchorY + shakeY + dropPx);
      ctx.scale(zoom, zoom * tiltY);
      ctx.rotate(rot);
      ctx.translate(-this.camX, -this.camY);
      ctx.drawImage(
        this._trackUnderside,
        this._cacheBounds.minX,
        this._cacheBounds.minY,
        this._cacheBounds.spanX,
        this._cacheBounds.spanY,
      );
      ctx.restore();
    }

    // Main Top Track Deck + Permanent 3-Lap Tire Skid Layer + Ground Juice Rings/Sparks
    ctx.save();
    ctx.translate(anchorX + shakeX, anchorY + shakeY);
    ctx.scale(zoom, zoom * tiltY);
    ctx.rotate(rot);
    ctx.translate(-this.camX, -this.camY);

    if (this._trackTop && this._cacheBounds) {
      ctx.drawImage(
        this._trackTop,
        this._cacheBounds.minX,
        this._cacheBounds.minY,
        this._cacheBounds.spanX,
        this._cacheBounds.spanY,
      );
    }
    if (this._skidCanvas && this._cacheBounds) {
      ctx.drawImage(
        this._skidCanvas,
        this._cacheBounds.minX,
        this._cacheBounds.minY,
        this._cacheBounds.spanX,
        this._cacheBounds.spanY,
      );
    }
    // Render ground-plane Juice sparks & rings (texts are drawn upright in screen space below)
    this.juice.render(ctx, 0, 0);
    ctx.restore();

    // 2. Depth-Sorted 3D Entities (Minimalist Skyline Towers + Timing Gantries + Cars + Smoke)
    const lapElapsed = session.raceTimeSec - session.lapStartSec;
    const ghostPose = session.phase === 'racing' && !session.isDemo
      ? sampleGhostAt(session.ghostPlayback, lapElapsed)
      : null;

    // Step rising tire smoke particles
    for (let i = this._smoke.length - 1; i >= 0; i -= 1) {
      const p = this._smoke[i];
      p.age += dt;
      if (p.age >= p.life) {
        this._smoke.splice(i, 1);
        continue;
      }
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      p.r += 16 * dt;
    }

    const queue = [];
    const cullSpan = viewSpan * 0.95;

    if (is25d && geom.buildings) {
      for (let i = 0; i < geom.buildings.length; i += 1) {
        const b = geom.buildings[i];
        if (Math.abs(b.x - this.camX) > cullSpan || Math.abs(b.y - this.camY) > cullSpan) continue;
        const p = project(b.x, b.y, 0);
        queue.push({
          ry: p.ry,
          draw: () => this._drawBuilding3D(ctx, b, project, zoom, extrudeScale),
        });
      }
    }

    if (is25d && geom.gates) {
      for (let i = 0; i < geom.gates.length; i += 1) {
        const gate = geom.gates[i];
        const gs = geom.samples[gate.index];
        if (Math.abs(gs.x - this.camX) > cullSpan || Math.abs(gs.y - this.camY) > cullSpan) continue;
        const pl = project(gs.x - gs.nx * geom.roadHalfWidth, gs.y - gs.ny * geom.roadHalfWidth, 0);
        const pr = project(gs.x + gs.nx * geom.roadHalfWidth, gs.y + gs.ny * geom.roadHalfWidth, 0);
        queue.push({
          ry: Math.max(pl.ry, pr.ry) + 14,
          draw: () => this._drawGantry3D(ctx, gate, geom, project, zoom, extrudeScale),
        });
      }
    }

    // Active oil slick hazards on road plane
    if (session.hazards?.length) {
      for (let i = 0; i < session.hazards.length; i += 1) {
        const oil = session.hazards[i];
        if (Math.abs(oil.x - this.camX) > cullSpan || Math.abs(oil.y - this.camY) > cullSpan) continue;
        const op = project(oil.x, oil.y, 0);
        queue.push({
          ry: op.ry - 24,
          draw: () => this._drawOilHazard(ctx, oil, project, zoom, tiltY),
        });
      }
    }

    // Active mystery item boxes
    if (session.itemBoxes?.length) {
      for (let i = 0; i < session.itemBoxes.length; i += 1) {
        const box = session.itemBoxes[i];
        if (box.respawnSec > 0) continue;
        if (Math.abs(box.x - this.camX) > cullSpan || Math.abs(box.y - this.camY) > cullSpan) continue;
        const bp = project(box.x, box.y, 0);
        queue.push({
          ry: bp.ry,
          draw: () => this._drawItemBox3D(ctx, box, project, zoom, extrudeScale, session.raceTimeSec),
        });
      }
    }

    // Active homing missiles
    const lockedTargetIds = new Set();
    if (session.projectiles?.length) {
      for (let i = 0; i < session.projectiles.length; i += 1) {
        const m = session.projectiles[i];
        if (m.targetId) lockedTargetIds.add(m.targetId);
        if (Math.abs(m.x - this.camX) > cullSpan || Math.abs(m.y - this.camY) > cullSpan) continue;
        const mp = project(m.x, m.y, 10);
        queue.push({
          ry: mp.ry + 6,
          draw: () => this._drawMissile(ctx, m, project, rot, zoom, extrudeScale),
        });
      }
    }

    if (ghostPose) {
      const gp = project(ghostPose.x, ghostPose.y, 0);
      queue.push({
        ry: gp.ry,
        draw: () => this._drawCar25D(ctx, ghostPose, {
          ghost: true,
          rival: Boolean(session.challenge),
        }, project, rot, zoom, tiltY, extrudeScale),
      });
    }

    // 4 AI Rival cars
    if (session.rivals?.length) {
      for (let i = 0; i < session.rivals.length; i += 1) {
        const rv = session.rivals[i];
        if (Math.abs(rv.x - this.camX) > cullSpan || Math.abs(rv.y - this.camY) > cullSpan) continue;
        const rp = project(rv.x, rv.y, 0);
        queue.push({
          ry: rp.ry,
          draw: () => this._drawCar25D(ctx, rv, {
            nitro: rv.nitroActiveSec > 0,
            drifting: rv.drifting,
            tier: rv.driftTier,
            steerVisual: rv.steerVisual || 0,
            nitroCharge: rv.nitro,
            driftChain: rv.driftChain || 0,
            bodyColorOverride: rv.color,
            rimColorOverride: rv.rim,
            shield: rv.shieldSec > 0,
            magnet: rv.magnetSec > 0,
            stun: rv.stunSec > 0,
            timeSec: session.raceTimeSec,
          }, project, rot, zoom, tiltY, extrudeScale),
        });
      }
    }

    const cp = project(car.x, car.y, 0);
    queue.push({
      ry: cp.ry,
      draw: () => this._drawCar25D(ctx, car, {
        nitro: car.nitroActiveSec > 0,
        drifting: car.drifting,
        tier: car.driftTier,
        steerVisual: car.steerVisual || 0,
        nitroCharge: car.nitro,
        driftChain: car.driftChain || 0,
        shield: car.shieldSec > 0,
        magnet: car.magnetSec > 0,
        stun: car.stunSec > 0,
        timeSec: session.raceTimeSec,
      }, project, rot, zoom, tiltY, extrudeScale),
    });

    for (let i = 0; i < this._smoke.length; i += 1) {
      const p = this._smoke[i];
      const sp = project(p.x, p.y, p.z);
      queue.push({
        ry: sp.ry + 2,
        draw: () => {
          const alpha = (1 - p.age / p.life) * 0.28;
          ctx.fillStyle = p.tier >= 3
            ? `rgba(254, 240, 138, ${alpha})`
            : `rgba(203, 213, 225, ${alpha})`;
          ctx.beginPath();
          ctx.arc(sp.x, sp.y, p.r * zoom, 0, Math.PI * 2);
          ctx.fill();
        },
      });
    }

    queue.sort((a, b) => a.ry - b.ry);
    for (let i = 0; i < queue.length; i += 1) queue[i].draw();

    // Upright rival name pills & missile lock-on reticles
    if (!session.isDemo && session.rivals?.length) {
      ctx.save();
      ctx.font = '800 10.5px system-ui, -apple-system, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      for (let i = 0; i < session.rivals.length; i += 1) {
        const rv = session.rivals[i];
        if (Math.abs(rv.x - this.camX) > cullSpan || Math.abs(rv.y - this.camY) > cullSpan) continue;
        const p = project(rv.x, rv.y, 28);
        if (p.x < 10 || p.x > this.w - 10 || p.y < 50 || p.y > this.h - 20) continue;
        const label = rv.name;
        const pw = ctx.measureText(label).width + 12;
        fillRoundedRect(ctx, p.x - pw * 0.5, p.y - 9, pw, 18, 9, 'rgba(9, 13, 24, 0.78)');
        strokeRoundedRect(ctx, p.x - pw * 0.5, p.y - 9, pw, 18, 9, rv.color || '#38bdf8', 1.2);
        ctx.fillStyle = rv.rim || '#e2e8f0';
        ctx.fillText(label, p.x, p.y + 0.5);
        if (lockedTargetIds.has(rv.id)) {
          const lr = 24 + Math.sin(session.raceTimeSec * 16) * 3;
          ctx.strokeStyle = '#f472b6';
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.moveTo(p.x, p.y + 18 - lr);
          ctx.lineTo(p.x + lr, p.y + 18);
          ctx.lineTo(p.x, p.y + 18 + lr);
          ctx.lineTo(p.x - lr, p.y + 18);
          ctx.closePath();
          ctx.stroke();
        }
      }
      ctx.restore();
    }

    // 3. Subtle upper atmospheric depth vignette in 2.5D mode (enhances horizon feel cleanly)
    if (is25d) {
      const mist = ctx.createLinearGradient(0, 0, 0, this.h * 0.24);
      mist.addColorStop(0, 'rgba(7, 10, 18, 0.72)');
      mist.addColorStop(1, 'rgba(7, 10, 18, 0)');
      ctx.fillStyle = mist;
      ctx.fillRect(0, 0, this.w, this.h * 0.24);
    }

    // 4. Upright Screen-Projected Callouts (APEX CLIP, SLINGSHOT, LAP)
    for (let i = this._callouts.length - 1; i >= 0; i -= 1) {
      const c = this._callouts[i];
      c.age += dt;
      if (c.age >= c.life) {
        this._callouts.splice(i, 1);
        continue;
      }
      const p = project(c.wx, c.wy, 26);
      const t = c.age / c.life;
      ctx.save();
      ctx.globalAlpha = t > 0.65 ? (1 - t) / 0.35 : 1;
      ctx.font = '800 14px system-ui, -apple-system, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = 'rgba(7, 10, 18, 0.72)';
      ctx.fillText(c.text, p.x + 1, p.y - t * 28 + 1);
      ctx.fillStyle = c.color;
      ctx.fillText(c.text, p.x, p.y - t * 28);
      ctx.restore();
    }

    // 5. Screen-space Nitro Warp Streaks, Incoming Missile Alert, Sector Split Delta, Countdown & Minimap
    if (!this.reducedMotion && car.nitroActiveSec > 0 && session.phase === 'racing' && !session.isDemo) {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      const cx = this.w * 0.5;
      const cy = is25d ? this.h * 0.38 : this.h * 0.5;
      const rad = Math.hypot(this.w, this.h) * 0.6;
      const streakAlpha = Math.min(0.42, car.nitroActiveSec * 0.45);
      for (let i = 0; i < 16; i += 1) {
        const ang = (i / 16) * Math.PI * 2 + (session.raceTimeSec * 2.4 % 0.4);
        const r0 = rad * (0.58 + (i % 3) * 0.06);
        const r1 = rad * 1.04;
        ctx.strokeStyle = i % 2 === 0
          ? `rgba(125, 211, 252, ${streakAlpha})`
          : `rgba(254, 240, 138, ${streakAlpha * 0.85})`;
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.moveTo(cx + Math.cos(ang) * r0, cy + Math.sin(ang) * r0);
        ctx.lineTo(cx + Math.cos(ang) * r1, cy + Math.sin(ang) * r1);
        ctx.stroke();
      }
      ctx.restore();
    }

    if (car.rouletteSec > 0 && car.rouletteDisplay && session.phase === 'racing' && !session.isDemo) {
      const def = ITEM_TYPES[car.rouletteDisplay];
      if (def) {
        const rp = project(car.x, car.y, 38);
        const label = `${def.icon} ${def.name}`;
        ctx.save();
        ctx.font = '800 12.5px system-ui, -apple-system, sans-serif';
        const rw = ctx.measureText(label).width + 20;
        const rx = Math.round(rp.x - rw * 0.5);
        const ry = Math.round(rp.y - 24);
        fillRoundedRect(ctx, rx, ry, rw, 26, 13, 'rgba(9, 14, 26, 0.92)');
        strokeRoundedRect(ctx, rx, ry, rw, 26, 13, def.color || '#fef08a', 1.6);
        ctx.fillStyle = def.color || '#fef08a';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(label, rp.x, ry + 13.5);
        ctx.restore();
      }
    }

    if (session.incomingWarningSec > 0 && session.phase === 'racing' && !session.isDemo) {
      const warn = '⚠ 导弹来袭！按 ↑/E 开盾或漂移闪避';
      const pulse = 0.72 + Math.abs(Math.sin(session.raceTimeSec * 12)) * 0.28;
      ctx.save();
      ctx.globalAlpha = pulse;
      ctx.font = '800 13px system-ui, -apple-system, sans-serif';
      const ww = Math.min(this.w - 24, ctx.measureText(warn).width + 26);
      const wx = Math.round((this.w - ww) * 0.5);
      const wy = 102;
      fillRoundedRect(ctx, wx, wy, ww, 30, 15, 'rgba(136, 19, 55, 0.92)');
      strokeRoundedRect(ctx, wx, wy, ww, 30, 15, '#fb7185', 1.6);
      ctx.fillStyle = '#ffe4e6';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(warn, this.w * 0.5, wy + 15);
      ctx.restore();
    }

    if (session.liveSplit && session.liveSplit.age < 2.2 && session.phase === 'racing' && !session.isDemo) {
      const { sector, deltaSec, age, isChallenge } = session.liveSplit;
      const fade = age > 1.7 ? Math.max(0, (2.2 - age) / 0.5) : 1;
      const ahead = deltaSec <= 0;
      const prefix = isChallenge ? 'RIVAL ' : '';
      const label = `${prefix}S${sector} ${ahead ? '' : '+'}${deltaSec.toFixed(2)}s`;
      const bw = isChallenge ? 164 : 122;
      const bh = 28;
      const bx = Math.round((this.w - bw) * 0.5);
      const by = session.usedAi ? 96 : 58;
      ctx.save();
      ctx.globalAlpha = fade;
      fillRoundedRect(ctx, bx, by, bw, bh, 14, ahead ? 'rgba(6, 78, 59, 0.88)' : 'rgba(136, 19, 55, 0.88)');
      strokeRoundedRect(ctx, bx, by, bw, bh, 14, ahead ? '#34d399' : '#fb7185', 1.4);
      ctx.fillStyle = ahead ? '#a7f3d0' : '#fecdd3';
      ctx.font = '800 13px ui-monospace, SFMono-Regular, monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(label, this.w * 0.5, by + bh * 0.5 + 0.5);
      ctx.restore();
    }

    if (session.phase === 'countdown' && !session.isDemo) {
      const label = Math.max(1, Math.ceil(session.countdownSec));
      ctx.save();
      ctx.fillStyle = '#fef08a';
      ctx.font = '900 72px system-ui, -apple-system, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(String(label), this.w * 0.5, this.h * 0.42);
      ctx.restore();
    }

    if (!session.isDemo && !session.usedAi && session.phase === 'racing' && session.lap === 1 && session.driftScore === 0) {
      const closest = findClosestSample(session.geometry, car.x, car.y);
      const upcoming = session.geometry.samples[(closest.index + 8) % session.geometry.samples.length];
      if (session.raceTimeSec < 6 || upcoming.curvature >= 0.035) {
        const isTouch = typeof window !== 'undefined' && window.matchMedia?.('(pointer: coarse)')?.matches;
        const cue = isTouch
          ? '直道自动稳道 · 吃「?」随机道具 · 踩加速带超车！'
          : '直道自动稳道 · ←/→ 过弯 · ↑/E 放道具 · Space 漂移';
        ctx.save();
        ctx.font = '700 12.5px system-ui, -apple-system, sans-serif';
        const tw = ctx.measureText(cue).width;
        const pw = Math.min(this.w - 24, tw + 24);
        const px = Math.round((this.w - pw) * 0.5);
        const py = Math.round(this.h - (this.h < 430 ? 96 : 112));
        fillRoundedRect(ctx, px, py, pw, 28, 14, 'rgba(9, 14, 26, 0.86)');
        strokeRoundedRect(ctx, px, py, pw, 28, 14, 'rgba(245, 185, 66, 0.56)', 1);
        ctx.fillStyle = '#fef08a';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(cue, this.w * 0.5, py + 14);
        ctx.restore();
      }
    }

    if (!session.isDemo) {
      this._drawMinimap(ctx, session, ghostPose);
    }
    ctx.restore();
  }

  /**
   * Composites the pre-baked track deck + the player's actual 2-lap tire-skid calligraphy
   * into a crisp editorial PNG art poster (zero duplicate track geometry logic!).
   */
  exportPosterBlob(summary, geometry) {
    this._ensureTrackCache(geometry);
    const poster = createOffscreenCanvas(1200, 750);
    if (!poster || !this._trackTop) return Promise.resolve(null);
    const ctx = poster.getContext('2d');

    // Deep titanium gallery poster background
    const bg = ctx.createLinearGradient(0, 0, 1200, 750);
    bg.addColorStop(0, '#070b14');
    bg.addColorStop(1, '#101829');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, 1200, 750);

    // Subtle editorial border frame
    strokeRoundedRect(ctx, 28, 28, 1144, 694, 22, 'rgba(148, 163, 184, 0.22)', 1.5);

    // Fit track + 2-lap tire calligraphy centered in main gallery frame
    const boxW = 1040;
    const boxH = 470;
    const scale = Math.min(boxW / this._trackTop.width, boxH / this._trackTop.height);
    const dw = this._trackTop.width * scale;
    const dh = this._trackTop.height * scale;
    const dx = Math.round((1200 - dw) * 0.5);
    const dy = Math.round(132 + (boxH - dh) * 0.5);

    ctx.drawImage(this._trackTop, dx, dy, dw, dh);
    if (this._skidCanvas) {
      ctx.drawImage(this._skidCanvas, dx, dy, dw, dh);
    }

    // Header typography
    ctx.fillStyle = '#5cc8ff';
    ctx.font = '700 14px ui-monospace, SFMono-Regular, monospace';
    ctx.fillText('APEX DRIFT · 2-LAP DRIFT CALLIGRAPHY', 62, 74);

    ctx.fillStyle = '#f8fafc';
    ctx.font = '900 34px system-ui, -apple-system, sans-serif';
    ctx.fillText(summary.circuitName, 62, 114);

    // Medal badge top-right
    fillRoundedRect(ctx, 1002, 58, 136, 48, 14, 'rgba(217, 167, 74, 0.22)');
    strokeRoundedRect(ctx, 1002, 58, 136, 48, 14, '#d9a74a', 2);
    ctx.fillStyle = '#fef08a';
    ctx.font = '900 22px system-ui, -apple-system, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(summary.medal, 1070, 83);

    // Bottom telemetry strip
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    const stats = [
      ['2 圈总时', formatRaceTime(summary.totalSec)],
      ['最终名次', `第 ${summary.rank || 1} / ${summary.totalRacers || 5} 名`],
      ['最快单圈', formatRaceTime(summary.bestLapSec)],
      ['漂移积分', summary.driftScore.toLocaleString()],
    ];
    stats.forEach(([label, val], idx) => {
      const sx = 62 + idx * 276;
      ctx.fillStyle = '#94a3b8';
      ctx.font = '600 14px system-ui, -apple-system, sans-serif';
      ctx.fillText(label, sx, 650);
      ctx.fillStyle = idx === 0 ? '#fef08a' : '#f8fafc';
      ctx.font = '800 28px ui-monospace, SFMono-Regular, monospace';
      ctx.fillText(val, sx, 686);
    });

    return new Promise((resolve) => {
      poster.toBlob((blob) => resolve(blob), 'image/png');
    });
  }
}
