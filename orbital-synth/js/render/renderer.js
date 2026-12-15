import { computeEquipotentialContours } from '../physics/field.js';
import { stringLength } from '../physics/strings.js';

function createStarfield(count = 135) {
  const stars = [];
  let s = 424242;
  const rand = () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
  const tints = ['rgba(248, 250, 252, ', 'rgba(125, 211, 252, ', 'rgba(240, 196, 116, '];
  for (let i = 0; i < count; i++) {
    stars.push({
      nx: rand() * 2 - 1,
      ny: rand() * 2 - 1,
      r: 0.6 + rand() * 1.35,
      alpha: 0.14 + rand() * 0.42,
      depth: 0.04 + rand() * 0.12,
      tint: tints[i % tints.length],
    });
  }
  return stars;
}

function velocityColor(speed, alpha) {
  // Interpolate Ice Cyan (#38bdf8) -> Emerald Teal (#2dd4bf) -> Brass Gold (#e2a84b) -> Amber (#fde68a)
  const t = Math.max(0, Math.min(1, (speed - 55) / 260));
  let r, g, b;
  if (t < 0.5) {
    const u = t * 2;
    r = Math.round(56 + (45 - 56) * u);
    g = Math.round(189 + (212 - 189) * u);
    b = Math.round(248 + (191 - 248) * u);
  } else {
    const u = (t - 0.5) * 2;
    r = Math.round(45 + (240 - 45) * u);
    g = Math.round(212 + (196 - 212) * u);
    b = Math.round(191 + (116 - 191) * u);
  }
  return `rgba(${r}, ${g}, ${b}, ${alpha.toFixed(3)})`;
}

export class OrbitalRenderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas ? canvas.getContext('2d') : null;
    this.width = 960;
    this.height = 640;
    this.dpr = 1;

    this.camera = {
      x: 0,
      y: 0,
      zoom: 1,
      targetZoom: 1,
      followBodyId: null,
      lockBarycenter: false,
    };

    this.showField = false;
    this.showTrails = true;
    this.showVectors = false;
    this.stars = createStarfield(140);
  }

  resize() {
    if (!this.canvas) return;
    const rect = this.canvas.getBoundingClientRect();
    const w = Math.max(280, Math.round(rect.width || window.innerWidth));
    const h = Math.max(240, Math.round(rect.height || window.innerHeight));
    const dpr = Math.min(window.devicePixelRatio || 1, 2);

    this.width = w;
    this.height = h;
    this.dpr = dpr;

    const targetW = Math.round(w * dpr);
    const targetH = Math.round(h * dpr);
    if (this.canvas.width !== targetW || this.canvas.height !== targetH) {
      this.canvas.width = targetW;
      this.canvas.height = targetH;
    }
  }

  screenToWorld(sx, sy) {
    return {
      x: this.camera.x + (sx - this.width * 0.5) / this.camera.zoom,
      y: this.camera.y + (sy - this.height * 0.5) / this.camera.zoom,
    };
  }

  worldToScreen(wx, wy) {
    return {
      x: this.width * 0.5 + (wx - this.camera.x) * this.camera.zoom,
      y: this.height * 0.5 + (wy - this.camera.y) * this.camera.zoom,
    };
  }

  fitToWorld(bodies, strings, zoomOverride = null) {
    if ((!bodies || bodies.length === 0) && (!strings || strings.length === 0)) {
      this.camera.x = 0;
      this.camera.y = 0;
      this.camera.zoom = zoomOverride || 1;
      this.camera.targetZoom = this.camera.zoom;
      return;
    }

    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;

    for (const b of bodies) {
      minX = Math.min(minX, b.x - b.r - 40);
      maxX = Math.max(maxX, b.x + b.r + 40);
      minY = Math.min(minY, b.y - b.r - 40);
      maxY = Math.max(maxY, b.y + b.r + 40);
    }
    for (const s of strings || []) {
      minX = Math.min(minX, s.x1 - 30, s.x2 - 30);
      maxX = Math.max(maxX, s.x1 + 30, s.x2 + 30);
      minY = Math.min(minY, s.y1 - 30, s.y2 - 30);
      maxY = Math.max(maxY, s.y1 + 30, s.y2 + 30);
    }

    this.camera.x = (minX + maxX) * 0.5;
    this.camera.y = (minY + maxY) * 0.5;

    const spanX = Math.max(360, maxX - minX);
    const spanY = Math.max(360, maxY - minY);
    const usableW = Math.max(220, this.width - 120);
    const usableH = Math.max(220, this.height - 190);
    const fitZoom = Math.min(usableW / spanX, usableH / spanY);
    const z = zoomOverride ? Math.min(fitZoom * 1.06, zoomOverride) : fitZoom;
    this.camera.zoom = Math.max(0.28, Math.min(2.4, z));
    this.camera.targetZoom = this.camera.zoom;
  }

  updateCamera(world, dt) {
    // Smooth zoom interpolation
    this.camera.zoom += (this.camera.targetZoom - this.camera.zoom) * Math.min(1, dt * 12);

    if (this.camera.followBodyId !== null) {
      const target = world.bodies.find((b) => b.id === this.camera.followBodyId);
      if (target) {
        this.camera.x += (target.x - this.camera.x) * Math.min(1, dt * 8);
        this.camera.y += (target.y - this.camera.y) * Math.min(1, dt * 8);
      } else {
        this.camera.followBodyId = null;
      }
    } else if (this.camera.lockBarycenter && world.bodies.length > 0) {
      this.camera.x += (world.telemetry.comX - this.camera.x) * Math.min(1, dt * 8);
      this.camera.y += (world.telemetry.comY - this.camera.y) * Math.min(1, dt * 8);
    }
  }

  render(world, overlay = {}, synth = null) {
    const ctx = this.ctx;
    if (!ctx) return;

    const w = this.width;
    const h = this.height;
    ctx.save();
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);

    // 1. Deep Orbital Titanium Background
    const bgGrad = ctx.createRadialGradient(w * 0.5, h * 0.46, 30, w * 0.5, h * 0.5, Math.max(w, h) * 0.78);
    bgGrad.addColorStop(0, '#0b1526');
    bgGrad.addColorStop(0.55, '#070e19');
    bgGrad.addColorStop(1, '#04080f');
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, w, h);

    // Subtle parallax stars (never a flat grid)
    for (const st of this.stars) {
      const px = ((st.nx * 0.5 + 0.5) * w - this.camera.x * st.depth) % w;
      const py = ((st.ny * 0.5 + 0.5) * h - this.camera.y * st.depth) % h;
      const sx = px < 0 ? px + w : px;
      const sy = py < 0 ? py + h : py;
      ctx.fillStyle = `${st.tint}${st.alpha})`;
      ctx.beginPath();
      ctx.arc(sx, sy, st.r, 0, Math.PI * 2);
      ctx.fill();
    }

    // Enter World Coordinate Space
    ctx.save();
    ctx.translate(w * 0.5, h * 0.5);
    ctx.scale(this.camera.zoom, this.camera.zoom);
    ctx.translate(-this.camera.x, -this.camera.y);

    // 2. Equipotential Gravity Contours
    if (this.showField && world.bodies.length > 0) {
      this._drawFieldContours(ctx, world);
    }

    // 3. Barycenter Marker
    if (world.bodies.length > 1) {
      this._drawBarycenter(ctx, world.telemetry.comX, world.telemetry.comY);
    }

    // 4. Tapered Velocity-Colored Trails
    if (this.showTrails) {
      this._drawTrails(ctx, world);
    }

    // 5. Cosmic Harp Strings (with standing-wave vibration)
    this._drawStrings(ctx, world, synth);

    // 6. Shockwaves & Debris Particles
    this._drawParticles(ctx, world);

    // 7. Gravitational Bodies
    this._drawBodies(ctx, world);

    // 8. Interactive Tool Overlays (Launch Slingshot + Orbit Predictor, String Draft, Erase Cursor)
    this._drawOverlays(ctx, overlay, synth);

    // 9. Floating Musical Note Glyphs
    this._drawFloatingNotes(ctx, world);

    ctx.restore();
    ctx.restore();
  }

  _drawFieldContours(ctx, world) {
    const halfW = (this.width * 0.5) / this.camera.zoom;
    const halfH = (this.height * 0.5) / this.camera.zoom;
    const bounds = {
      minX: this.camera.x - halfW - 60,
      maxX: this.camera.x + halfW + 60,
      minY: this.camera.y - halfH - 60,
      maxY: this.camera.y + halfH + 60,
    };

    const levels = computeEquipotentialContours(world.bodies, bounds, {
      G: world.G,
      softening: world.softening,
      cols: 44,
      rows: 28,
      levels: 7,
    });

    const invZoom = 1 / Math.max(0.35, this.camera.zoom);
    ctx.save();
    ctx.lineCap = 'round';
    for (const lvl of levels) {
      const alpha = 0.08 + lvl.levelNorm * 0.22;
      ctx.strokeStyle = lvl.levelNorm > 0.62
        ? `rgba(226, 168, 75, ${alpha.toFixed(3)})`
        : `rgba(56, 189, 248, ${alpha.toFixed(3)})`;
      ctx.lineWidth = (0.9 + lvl.levelNorm * 0.6) * invZoom;
      ctx.beginPath();
      for (const [x1, y1, x2, y2] of lvl.segments) {
        ctx.moveTo(x1, y1);
        ctx.lineTo(x2, y2);
      }
      ctx.stroke();
    }
    ctx.restore();
  }

  _drawBarycenter(ctx, cx, cy) {
    const size = 9 / Math.max(0.45, this.camera.zoom);
    ctx.save();
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.32)';
    ctx.lineWidth = 1.1 / Math.max(0.45, this.camera.zoom);
    ctx.beginPath();
    ctx.moveTo(cx - size, cy);
    ctx.lineTo(cx + size, cy);
    ctx.moveTo(cx, cy - size);
    ctx.lineTo(cx, cy + size);
    ctx.stroke();
    ctx.restore();
  }

  _drawTrails(ctx, world) {
    const invZoom = 1 / Math.max(0.4, this.camera.zoom);
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    for (const b of world.bodies) {
      const pts = world.trails.get(b.id);
      if (!pts || pts.length < 2) continue;

      const baseWidth = Math.max(1.2, Math.min(3.4, b.r * 0.24)) * invZoom;
      const len = pts.length;
      // Draw in small batches of 2 segments for smooth color/alpha ramp
      for (let i = 1; i < len; i++) {
        const p0 = pts[i - 1];
        const p1 = pts[i];
        const progress = i / len;
        const alpha = Math.pow(progress, 1.55) * 0.72;
        ctx.strokeStyle = velocityColor(p1.speed, alpha);
        ctx.lineWidth = baseWidth * (0.28 + 0.72 * progress);
        ctx.beginPath();
        ctx.moveTo(p0.x, p0.y);
        ctx.lineTo(p1.x, p1.y);
        ctx.stroke();
      }
    }
    ctx.restore();
  }

  _drawStrings(ctx, world, synth) {
    const invZoom = 1 / Math.max(0.4, this.camera.zoom);

    for (const str of world.strings) {
      const dx = str.x2 - str.x1;
      const dy = str.y2 - str.y1;
      const len = Math.max(1, Math.hypot(dx, dy));
      const nx = -dy / len;
      const ny = dx / len;
      const amp = str.vibration * Math.min(26, len * 0.085);

      ctx.save();
      // Vibrating glow bloom
      if (str.glow > 0.03 || str.vibration > 0.02) {
        ctx.strokeStyle = str.color;
        ctx.globalAlpha = Math.min(0.65, 0.22 + str.glow * 0.45);
        ctx.lineWidth = (4.5 + str.glow * 5) * invZoom;
        ctx.lineCap = 'round';
        ctx.beginPath();
        const segs = 22;
        for (let i = 0; i <= segs; i++) {
          const s = i / segs;
          const disp = Math.sin(s * Math.PI) * Math.cos(str.phase) * amp;
          const px = str.x1 + dx * s + nx * disp;
          const py = str.y1 + dy * s + ny * disp;
          if (i === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.stroke();
      }

      // Crisp core string filament
      ctx.globalAlpha = 0.58 + str.glow * 0.42;
      ctx.strokeStyle = str.glow > 0.35 ? '#fef3c7' : str.color;
      ctx.lineWidth = (1.6 + str.glow * 1.1) * invZoom;
      ctx.lineCap = 'round';
      ctx.beginPath();
      const segs = amp > 0.25 ? 24 : 2;
      for (let i = 0; i <= segs; i++) {
        const s = i / segs;
        const disp = amp > 0.25 ? Math.sin(s * Math.PI) * Math.cos(str.phase) * amp : 0;
        const px = str.x1 + dx * s + nx * disp;
        const py = str.y1 + dy * s + ny * disp;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.stroke();

      // Anchor nodes at string ends
      ctx.globalAlpha = 0.92;
      const pinR = 4.2 * invZoom;
      for (const [ax, ay] of [[str.x1, str.y1], [str.x2, str.y2]]) {
        ctx.fillStyle = '#070e18';
        ctx.strokeStyle = str.color;
        ctx.lineWidth = 1.6 * invZoom;
        ctx.beginPath();
        ctx.arc(ax, ay, pinR, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }

      // Note label near midpoint
      const noteInfo = synth ? synth.noteForStringLength(len) : null;
      const label = noteInfo?.label || str.lastNote;
      if (label) {
        const midDisp = Math.cos(str.phase) * amp * 0.5;
        const mx = (str.x1 + str.x2) * 0.5 + nx * (midDisp + 12 * invZoom);
        const my = (str.y1 + str.y2) * 0.5 + ny * (midDisp + 12 * invZoom);
        ctx.globalAlpha = 0.35 + str.glow * 0.65;
        ctx.font = `700 ${Math.round(10.5 * invZoom)}px "JetBrains Mono", monospace`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = str.glow > 0.3 ? '#fde68a' : '#94a3b8';
        ctx.fillText(label, mx, my);
      }
      ctx.restore();
    }
  }

  _drawParticles(ctx, world) {
    const invZoom = 1 / Math.max(0.45, this.camera.zoom);
    for (const sw of world.shockwaves) {
      const alpha = Math.max(0, sw.life / sw.maxLife) * 0.72;
      ctx.save();
      ctx.strokeStyle = sw.color;
      ctx.globalAlpha = alpha;
      ctx.lineWidth = 2.2 * invZoom;
      ctx.beginPath();
      ctx.arc(sw.x, sw.y, sw.r, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    for (const p of world.particles) {
      const alpha = Math.max(0, p.life / p.maxLife);
      ctx.save();
      ctx.fillStyle = p.color;
      ctx.globalAlpha = alpha;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.r * invZoom, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }

  _drawBodies(ctx, world) {
    const invZoom = 1 / Math.max(0.45, this.camera.zoom);

    // Find primary star for directional lighting on planets
    let mainStar = null;
    for (const b of world.bodies) {
      if (!mainStar || b.mass > mainStar.mass) mainStar = b;
    }

    for (const b of world.bodies) {
      const isStar = b.mass >= 250 || b.fixed;
      ctx.save();

      if (isStar) {
        // Multi-stop radiant stellar corona
        const haloR = b.r * 2.85;
        const grad = ctx.createRadialGradient(b.x, b.y, b.r * 0.2, b.x, b.y, haloR);
        grad.addColorStop(0, '#fffbeb');
        grad.addColorStop(0.28, b.color);
        grad.addColorStop(0.6, 'rgba(226, 168, 75, 0.16)');
        grad.addColorStop(1, 'rgba(226, 168, 75, 0)');
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(b.x, b.y, haloR, 0, Math.PI * 2);
        ctx.fill();

        // Crisp star disc
        ctx.fillStyle = b.color;
        ctx.beginPath();
        ctx.arc(b.x, b.y, b.r, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = 'rgba(255, 251, 235, 0.72)';
        ctx.beginPath();
        ctx.arc(b.x - b.r * 0.22, b.y - b.r * 0.22, b.r * 0.44, 0, Math.PI * 2);
        ctx.fill();

        if (b.fixed) {
          // Fixed gravitational anchor lock ring
          ctx.strokeStyle = 'rgba(240, 196, 116, 0.75)';
          ctx.lineWidth = 1.6 * invZoom;
          ctx.setLineDash([5 * invZoom, 4 * invZoom]);
          ctx.beginPath();
          ctx.arc(b.x, b.y, b.r + 7 * invZoom, 0, Math.PI * 2);
          ctx.stroke();
          ctx.setLineDash([]);
        }
      } else {
        // Subtle atmospheric outer glow
        ctx.fillStyle = b.color;
        ctx.globalAlpha = 0.22;
        ctx.beginPath();
        ctx.arc(b.x, b.y, b.r * 1.65, 0, Math.PI * 2);
        ctx.fill();

        // Planet core illuminated toward primary star
        ctx.globalAlpha = 1;
        let lx = b.x - b.r * 0.35;
        let ly = b.y - b.r * 0.35;
        if (mainStar && mainStar !== b) {
          const ang = Math.atan2(mainStar.y - b.y, mainStar.x - b.x);
          lx = b.x + Math.cos(ang) * b.r * 0.42;
          ly = b.y + Math.sin(ang) * b.r * 0.42;
        }
        const planetGrad = ctx.createRadialGradient(lx, ly, b.r * 0.12, b.x, b.y, b.r * 1.15);
        planetGrad.addColorStop(0, '#f8fafc');
        planetGrad.addColorStop(0.38, b.color);
        planetGrad.addColorStop(1, '#081220');

        ctx.fillStyle = planetGrad;
        ctx.beginPath();
        ctx.arc(b.x, b.y, b.r, 0, Math.PI * 2);
        ctx.fill();

        ctx.strokeStyle = b.color;
        ctx.lineWidth = 1.2 * invZoom;
        ctx.stroke();
      }

      // Optional velocity vector arrow
      if (this.showVectors && !b.fixed) {
        const speed = Math.hypot(b.vx, b.vy);
        if (speed > 2) {
          const scale = 0.28;
          const tx = b.x + b.vx * scale;
          const ty = b.y + b.vy * scale;
          ctx.strokeStyle = 'rgba(125, 211, 252, 0.72)';
          ctx.lineWidth = 1.5 * invZoom;
          ctx.beginPath();
          ctx.moveTo(b.x, b.y);
          ctx.lineTo(tx, ty);
          ctx.stroke();
        }
      }

      // Follow reticle
      if (this.camera.followBodyId === b.id) {
        ctx.strokeStyle = '#e2a84b';
        ctx.lineWidth = 1.8 * invZoom;
        ctx.beginPath();
        ctx.arc(b.x, b.y, b.r + 9 * invZoom, 0, Math.PI * 2);
        ctx.stroke();
      }

      ctx.restore();
    }
  }

  _drawOverlays(ctx, overlay, synth) {
    const invZoom = 1 / Math.max(0.45, this.camera.zoom);

    if (overlay.launch) {
      const { startX, startY, vx, vy, massProfile, circularMode, prediction } = overlay.launch;
      const color = massProfile?.color || '#38bdf8';
      const radius = massProfile?.radius || 9.5;

      ctx.save();
      // Predicted trajectory spline
      if (prediction && prediction.points.length > 1) {
        ctx.strokeStyle = prediction.bound ? 'rgba(56, 189, 248, 0.72)' : 'rgba(251, 113, 133, 0.75)';
        ctx.lineWidth = 2 * invZoom;
        ctx.setLineDash([7 * invZoom, 6 * invZoom]);
        ctx.beginPath();
        prediction.points.forEach((pt, idx) => {
          if (idx === 0) ctx.moveTo(pt.x, pt.y);
          else ctx.lineTo(pt.x, pt.y);
        });
        ctx.stroke();
        ctx.setLineDash([]);

        // Predicted string hit rings
        for (const hit of prediction.stringHits || []) {
          ctx.strokeStyle = '#fde68a';
          ctx.lineWidth = 1.8 * invZoom;
          ctx.beginPath();
          ctx.arc(hit.x, hit.y, 7 * invZoom, 0, Math.PI * 2);
          ctx.stroke();
        }
      }

      // Slingshot velocity vector
      const tipX = startX + vx * 0.45;
      const tipY = startY + vy * 0.45;
      ctx.strokeStyle = '#f0c474';
      ctx.lineWidth = 2.2 * invZoom;
      ctx.beginPath();
      ctx.moveTo(startX, startY);
      ctx.lineTo(tipX, tipY);
      ctx.stroke();

      // Ghost body at launch point
      ctx.fillStyle = color;
      ctx.globalAlpha = 0.85;
      ctx.beginPath();
      ctx.arc(startX, startY, radius, 0, Math.PI * 2);
      ctx.fill();

      // Compact orbital status badge
      const speed = Math.round(Math.hypot(vx, vy));
      const tag = circularMode
        ? `圆轨锁定 · v=${speed}`
        : prediction?.bound
          ? `椭圆束缚 · v=${speed}`
          : `逃逸轨道 · v=${speed}`;
      this._drawWorldPill(ctx, tag, startX, startY - radius - 18 * invZoom, prediction?.bound ? '#38bdf8' : '#fb7185', invZoom);
      ctx.restore();
    }

    if (overlay.stringDraft) {
      const { x1, y1, x2, y2 } = overlay.stringDraft;
      const len = stringLength({ x1, y1, x2, y2 });
      const noteInfo = synth ? synth.noteForStringLength(len) : { label: 'D4', freq: 294 };

      ctx.save();
      ctx.strokeStyle = '#fde68a';
      ctx.lineWidth = 2.4 * invZoom;
      ctx.setLineDash([6 * invZoom, 5 * invZoom]);
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.stroke();
      ctx.setLineDash([]);

      for (const [px, py] of [[x1, y1], [x2, y2]]) {
        ctx.fillStyle = '#070e18';
        ctx.strokeStyle = '#e2a84b';
        ctx.lineWidth = 2 * invZoom;
        ctx.beginPath();
        ctx.arc(px, py, 5 * invZoom, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }

      const mx = (x1 + x2) * 0.5;
      const my = (y1 + y2) * 0.5 - 16 * invZoom;
      this._drawWorldPill(
        ctx,
        `${noteInfo.label} · ${Math.round(noteInfo.freq)}Hz · ${Math.round(len)}px`,
        mx,
        my,
        '#e2a84b',
        invZoom
      );
      ctx.restore();
    }

    if (overlay.eraseCursor) {
      const { x, y, radius } = overlay.eraseCursor;
      ctx.save();
      ctx.strokeStyle = 'rgba(244, 63, 94, 0.78)';
      ctx.lineWidth = 1.6 * invZoom;
      ctx.setLineDash([4 * invZoom, 4 * invZoom]);
      ctx.beginPath();
      ctx.arc(x, y, radius, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }
  }

  _drawWorldPill(ctx, text, x, y, borderColor, invZoom) {
    ctx.save();
    const fontSize = Math.round(11 * invZoom);
    ctx.font = `700 ${fontSize}px "JetBrains Mono", monospace`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const w = ctx.measureText(text).width + 16 * invZoom;
    const h = 22 * invZoom;
    const rx = x - w * 0.5;
    const ry = y - h * 0.5;

    const rad = Math.min(6 * invZoom, h * 0.45);
    ctx.fillStyle = 'rgba(6, 11, 18, 0.9)';
    ctx.strokeStyle = borderColor;
    ctx.lineWidth = 1.2 * invZoom;
    ctx.beginPath();
    ctx.moveTo(rx + rad, ry);
    ctx.lineTo(rx + w - rad, ry);
    ctx.quadraticCurveTo(rx + w, ry, rx + w, ry + rad);
    ctx.lineTo(rx + w, ry + h - rad);
    ctx.quadraticCurveTo(rx + w, ry + h, rx + w - rad, ry + h);
    ctx.lineTo(rx + rad, ry + h);
    ctx.quadraticCurveTo(rx, ry + h, rx, ry + h - rad);
    ctx.lineTo(rx, ry + rad);
    ctx.quadraticCurveTo(rx, ry, rx + rad, ry);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#f8fafc';
    ctx.fillText(text, x, y + 0.5 * invZoom);
    ctx.restore();
  }

  _drawFloatingNotes(ctx, world) {
    const invZoom = 1 / Math.max(0.45, this.camera.zoom);
    ctx.save();
    ctx.font = `800 ${Math.round(12 * invZoom)}px "JetBrains Mono", monospace`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (const fn of world.floatingNotes) {
      const alpha = Math.max(0, fn.life / fn.maxLife);
      ctx.globalAlpha = alpha;
      ctx.fillStyle = fn.color || '#fde68a';
      ctx.fillText(fn.label, fn.x, fn.y);
    }
    ctx.restore();
  }
}
