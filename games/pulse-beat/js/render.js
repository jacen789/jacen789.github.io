/**
 * PULSE BEAT · 3D Perspective Neon Synth Highway Canvas Renderer.
 * Zero ctx.roundRect (uses shared/canvas-path.js) & additive 'lighter' glow via JuiceBox.
 */

import { clamp, lerp } from '../../../shared/app-kit.js';
import { fillRoundedRect, strokeRoundedRect } from '../../../shared/canvas-path.js';
import { LANE_COUNT } from './engine.js';

const LANE_COLORS = [
  { main: '#38bdf8', bright: '#e0f2fe', glow: 'rgba(56, 189, 248, 0.38)' },
  { main: '#f5b942', bright: '#fef9c3', glow: 'rgba(245, 185, 66, 0.38)' },
  { main: '#f5b942', bright: '#fef9c3', glow: 'rgba(245, 185, 66, 0.38)' },
  { main: '#38bdf8', bright: '#e0f2fe', glow: 'rgba(56, 189, 248, 0.38)' },
];

const LANE_KEYS = ['D', 'F', 'J', 'K'];

const JUDGE_META = {
  perfect: { label: 'PERFECT', color: '#fef08a' },
  great: { label: 'GREAT', color: '#7dd3fc' },
  good: { label: 'GOOD', color: '#a7f3d0' },
  miss: { label: 'MISS', color: '#fb7185' },
};

const BASE_LOOKAHEAD_SEC = 1.42;

export class PulseRenderer {
  constructor(canvas, juice) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.juice = juice;
    this.reducedMotion = false;
    this.w = 800;
    this.h = 450;
    this.dpr = 1;
    this.judgePop = { text: '', color: '#fff', age: 1 };
  }

  setReducedMotion(flag) {
    this.reducedMotion = Boolean(flag);
  }

  resize(w, h, dpr) {
    this.w = w;
    this.h = h;
    this.dpr = dpr;
  }

  triggerJudge(judge, lane, deltaMs = 0) {
    const meta = JUDGE_META[judge] || JUDGE_META.good;
    const hint = judge === 'perfect' || judge === 'miss'
      ? ''
      : (deltaMs < 0 ? ' FAST' : ' SLOW');
    this.judgePop = { text: `${meta.label}${hint}`, color: meta.color, age: 0 };

    const pt = this.getHitPoint(lane);
    const col = LANE_COLORS[lane]?.main || '#5cc8ff';
    if (judge === 'miss') {
      if (!this.reducedMotion) this.juice.shake(0.24, 6);
      this.juice.ring(pt.x, pt.y, {
        color: '#fb7185',
        maxRadius: 40,
        lineWidth: 2.6,
        life: 0.28,
      });
      return;
    }
    const power = judge === 'perfect' ? 1 : judge === 'great' ? 0.72 : 0.45;
    this.juice.burst(pt.x, pt.y, {
      count: judge === 'perfect' ? 16 : 10,
      color: judge === 'perfect' ? '#fef08a' : col,
      speed: 140 + 130 * power,
      life: 0.36,
      size: judge === 'perfect' ? 4 : 3,
    });
    this.juice.ring(pt.x, pt.y, {
      color: col,
      maxRadius: 46 + power * 28,
      lineWidth: 2.8,
      life: 0.28,
    });
    if (judge === 'perfect' && !this.reducedMotion) this.juice.shake(0.12, 3.2);
  }

  _metrics() {
    const w = this.w;
    const h = this.h;
    const cx = w * 0.5;
    const topY = h < 430 ? Math.max(h * 0.19, 80) : Math.max(h * 0.15, 86);
    const hitY = h < 430 ? h * 0.74 : (w < 560 ? h * 0.77 : h * 0.78);
    const botY = h;
    const topHalfW = Math.min(w * 0.15, 130);
    const hitHalfW = Math.min(w * 0.39, 340);
    return { w, h, cx, topY, hitY, botY, topHalfW, hitHalfW };
  }

  project(lane, progress) {
    // Non-linear perspective curve so notes accelerate cleanly toward the strike bar
    const m = this._metrics();
    const p = clamp(progress, -0.05, 1.25);
    const z = p >= 0 ? Math.pow(p, 1.85) : -Math.pow(-p, 1.4);
    const y = lerp(m.topY, m.hitY, z);
    const halfW = lerp(m.topHalfW, m.hitHalfW, z);
    const laneFrac = ((lane + 0.5) / LANE_COUNT) * 2 - 1;
    const x = m.cx + laneFrac * halfW;
    const laneW = (halfW * 2) / LANE_COUNT;
    const scale = lerp(0.32, 1.0, clamp(z, 0, 1.2));
    return { x, y, laneW, scale, halfW };
  }

  getHitPoint(lane) {
    return this.project(lane, 1);
  }

  hitLaneFromClientX(clientX) {
    const rect = this.canvas.getBoundingClientRect();
    const x = clientX - rect.left;
    const m = this._metrics();
    const left = m.cx - m.hitHalfW;
    const width = m.hitHalfW * 2;
    const normalized = (x - left) / width;
    if (normalized < -0.25 || normalized > 1.25) return -1;
    return clamp(Math.floor(normalized * LANE_COUNT), 0, LANE_COUNT - 1);
  }

  render(session, dtSec, resumeCountdownSec = 0) {
    const ctx = this.ctx;
    const m = this._metrics();
    this.judgePop.age = Math.min(1, this.judgePop.age + dtSec * 2.7);

    ctx.save();
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);

    // 1. Deep Obsidian Sky + Beat-reactive Horizon Glow
    const bg = ctx.createLinearGradient(0, 0, 0, m.h);
    bg.addColorStop(0, '#06080f');
    bg.addColorStop(0.42, session?.fever ? '#121a2d' : '#0b101d');
    bg.addColorStop(1, '#090c14');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, m.w, m.h);

    this.juice.applyShake(ctx);

    const energy = this.reducedMotion ? 0.2 : (session ? session.beatEnergy : 0.25);
    const fever = Boolean(session?.fever);

    // Horizon sun / synth bloom
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const glowR = Math.max(m.w * 0.26, 170) * (1 + energy * 0.14);
    const rad = ctx.createRadialGradient(m.cx, m.topY, 6, m.cx, m.topY, glowR);
    rad.addColorStop(0, fever ? 'rgba(245, 185, 66, 0.42)' : 'rgba(92, 200, 255, 0.34)');
    rad.addColorStop(0.55, fever ? 'rgba(92, 200, 255, 0.12)' : 'rgba(56, 189, 248, 0.08)');
    rad.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = rad;
    ctx.fillRect(0, 0, m.w, m.h);
    ctx.restore();

    // Subtle Fever golden peripheral edge glow
    if (fever && !this.reducedMotion) {
      const edgeW = Math.min(84, m.w * 0.14);
      const pulseA = 0.14 + energy * 0.14;
      const lg = ctx.createLinearGradient(0, 0, edgeW, 0);
      lg.addColorStop(0, `rgba(245, 185, 66, ${pulseA.toFixed(3)})`);
      lg.addColorStop(1, 'rgba(245, 185, 66, 0)');
      ctx.fillStyle = lg;
      ctx.fillRect(0, 0, edgeW, m.h);
      const rg = ctx.createLinearGradient(m.w, 0, m.w - edgeW, 0);
      rg.addColorStop(0, `rgba(245, 185, 66, ${pulseA.toFixed(3)})`);
      rg.addColorStop(1, 'rgba(245, 185, 66, 0)');
      ctx.fillStyle = rg;
      ctx.fillRect(m.w - edgeW, 0, edgeW, m.h);
    }

    // 2. Side Equalizer Bars synced to elapsed time & beat energy (skip when flank is too narrow)
    const flankW = m.cx - m.hitHalfW;
    const t = session ? session.elapsedSec : performance.now() / 1000;
    if (flankW >= 42) {
      const barCount = Math.min(10, Math.floor((flankW - 22) / 14));
      for (let side = -1; side <= 1; side += 2) {
        for (let i = 0; i < barCount; i += 1) {
          const wave = this.reducedMotion
            ? 0.42 + (i % 3) * 0.12
            : 0.28 + 0.72 * Math.abs(Math.sin(t * 4.2 + i * 0.65 + side));
          const bh = (18 + 68 * wave * (0.55 + energy * 0.65)) * (m.h / 460);
          const bx = side < 0
            ? m.cx - m.hitHalfW - 22 - i * 14
            : m.cx + m.hitHalfW + 14 + i * 14;
          if (bx < 6 || bx > m.w - 14) continue;
          const color = i % 2 === 0 ? 'rgba(56, 189, 248, 0.26)' : 'rgba(245, 185, 66, 0.24)';
          ctx.fillStyle = color;
          ctx.fillRect(bx, m.hitY - bh, 8, bh);
        }
      }
    }

    // 3. Perspective 4-Lane Highway Deck
    const botHalfW = m.hitHalfW * 1.17;
    const lookaheadSec = clamp(BASE_LOOKAHEAD_SEC / (session?.noteSpeed || 1.25), 0.58, 1.65);
    ctx.beginPath();
    ctx.moveTo(m.cx - m.topHalfW, m.topY);
    ctx.lineTo(m.cx + m.topHalfW, m.topY);
    ctx.lineTo(m.cx + botHalfW, m.botY);
    ctx.lineTo(m.cx - botHalfW, m.botY);
    ctx.closePath();
    const deckGrad = ctx.createLinearGradient(0, m.topY, 0, m.botY);
    deckGrad.addColorStop(0, 'rgba(12, 18, 32, 0.92)');
    deckGrad.addColorStop(1, 'rgba(15, 22, 38, 0.98)');
    ctx.fillStyle = deckGrad;
    ctx.fill();

    // Beat grid lines scrolling down highway at exact note lookahead speed
    const beatSec = session ? session.chart.beatSec : 0.5;
    const beatPhase = ((t / beatSec) % 1 + 1) % 1;
    const beatsVisible = lookaheadSec / beatSec;
    const gridCount = Math.ceil(beatsVisible) + 1;
    ctx.strokeStyle = fever ? 'rgba(245, 185, 66, 0.16)' : 'rgba(148, 163, 184, 0.12)';
    ctx.lineWidth = 1;
    for (let b = 0; b < gridCount; b += 1) {
      const p = 1 - (b + 1 - beatPhase) / beatsVisible;
      if (p < 0 || p > 1.12) continue;
      const pt = this.project(0, p);
      ctx.beginPath();
      ctx.moveTo(m.cx - pt.halfW, pt.y);
      ctx.lineTo(m.cx + pt.halfW, pt.y);
      ctx.stroke();
    }

    // Active Lane Press / Pulse Beams (Additive)
    if (session) {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      for (let lane = 0; lane < LANE_COUNT; lane += 1) {
        const intensity = Math.max(session.lanePulse[lane], session.laneHeld[lane] ? 0.62 : 0);
        if (intensity <= 0.02) continue;
        const x0Top = m.cx + ((lane / LANE_COUNT) * 2 - 1) * m.topHalfW;
        const x1Top = m.cx + (((lane + 1) / LANE_COUNT) * 2 - 1) * m.topHalfW;
        const x0Bot = m.cx + ((lane / LANE_COUNT) * 2 - 1) * m.hitHalfW;
        const x1Bot = m.cx + (((lane + 1) / LANE_COUNT) * 2 - 1) * m.hitHalfW;
        const beamGrad = ctx.createLinearGradient(0, m.hitY, 0, m.topY);
        beamGrad.addColorStop(0, LANE_COLORS[lane].glow);
        beamGrad.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.globalAlpha = intensity * 0.85;
        ctx.fillStyle = beamGrad;
        ctx.beginPath();
        ctx.moveTo(x0Top, m.topY);
        ctx.lineTo(x1Top, m.topY);
        ctx.lineTo(x1Bot, m.hitY);
        ctx.lineTo(x0Bot, m.hitY);
        ctx.closePath();
        ctx.fill();
      }
      ctx.restore();
    }

    // Lane Divider Rails + Outer Fever Borders
    for (let i = 0; i <= LANE_COUNT; i += 1) {
      const frac = (i / LANE_COUNT) * 2 - 1;
      const isOuter = i === 0 || i === LANE_COUNT;
      ctx.beginPath();
      ctx.moveTo(m.cx + frac * m.topHalfW, m.topY);
      ctx.lineTo(m.cx + frac * botHalfW, m.botY);
      ctx.strokeStyle = isOuter
        ? (fever ? '#f5b942' : '#5cc8ff')
        : 'rgba(148, 163, 184, 0.25)';
      ctx.lineWidth = isOuter ? (fever ? 3 : 2) : 1.2;
      ctx.stroke();
    }

    // Soft watermark Combo on narrow portrait screens BEFORE drawing notes so notes always sit on top
    if (session && session.combo >= 2 && flankW < 96) {
      const comboScale = 1 + Math.min(0.14, energy * 0.08);
      ctx.save();
      ctx.globalAlpha = 0.22;
      ctx.translate(m.cx, lerp(m.topY, m.hitY, 0.42));
      ctx.scale(comboScale, comboScale);
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = fever ? '#fef08a' : '#e0f2fe';
      ctx.font = '800 54px system-ui, -apple-system, sans-serif';
      ctx.fillText(String(session.combo), 0, 0);
      ctx.fillStyle = fever ? '#f5b942' : '#cbd5e1';
      ctx.font = '700 12px system-ui, -apple-system, sans-serif';
      ctx.fillText(fever ? 'FEVER ×2' : 'COMBO', 0, 34);
      ctx.restore();
    }

    // 4. Strike Receptors at hitY
    ctx.strokeStyle = fever ? 'rgba(245, 185, 66, 0.72)' : 'rgba(92, 200, 255, 0.55)';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(m.cx - m.hitHalfW, m.hitY);
    ctx.lineTo(m.cx + m.hitHalfW, m.hitY);
    ctx.stroke();

    for (let lane = 0; lane < LANE_COUNT; lane += 1) {
      const pt = this.project(lane, 1);
      const col = LANE_COLORS[lane];
      const active = session ? (session.laneHeld[lane] || session.lanePulse[lane] > 0.25) : false;
      const padW = pt.laneW * 0.82;
      const padH = 26;
      fillRoundedRect(
        ctx,
        pt.x - padW / 2,
        pt.y - padH / 2,
        padW,
        padH,
        8,
        active ? col.glow : 'rgba(15, 23, 42, 0.85)',
      );
      strokeRoundedRect(
        ctx,
        pt.x - padW / 2,
        pt.y - padH / 2,
        padW,
        padH,
        8,
        active ? col.bright : col.main,
        active ? 2.4 : 1.5,
      );
      ctx.fillStyle = active ? '#ffffff' : 'rgba(226, 232, 240, 0.76)';
      ctx.font = '700 13px system-ui, -apple-system, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(LANE_KEYS[lane], pt.x, pt.y + 1);
    }

    // 5. Scrolling Notes + Chord Connector Bars (with Hidden fade matching notes)
    if (session) {
      const songTime = session.elapsedSec - session.offsetSec;
      const visible = [];
      for (const note of session.chart.notes) {
        if (note.hit) continue;
        const dtNote = note.timeSec - songTime;
        if (dtNote > lookaheadSec) break;
        if (dtNote < -0.22) continue;
        visible.push({ note, progress: 1 - dtNote / lookaheadSec });
      }

      // Draw chord connector beams between simultaneous notes (fades with Hidden mod!)
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      for (let i = 0; i < visible.length - 1; i += 1) {
        const a = visible[i];
        const b = visible[i + 1];
        if (Math.abs(a.note.timeSec - b.note.timeSec) < 0.005) {
          const hiddenFade = session.mods?.hidden && a.progress > 0.5
            ? clamp(1 - (a.progress - 0.5) / 0.34, 0, 1)
            : 1;
          if (hiddenFade <= 0.02 || a.note.missed || b.note.missed) continue;
          const pa = this.project(a.note.lane, a.progress);
          const pb = this.project(b.note.lane, b.progress);
          ctx.strokeStyle = `rgba(254, 240, 138, ${(0.52 * hiddenFade).toFixed(3)})`;
          ctx.lineWidth = Math.max(1.5, 3 * pa.scale);
          ctx.beginPath();
          ctx.moveTo(pa.x, pa.y);
          ctx.lineTo(pb.x, pb.y);
          ctx.stroke();
        }
      }
      ctx.restore();

      // Draw crystalline neon note blocks
      for (const item of visible) {
        const { note, progress } = item;
        const pt = this.project(note.lane, progress);
        const col = LANE_COLORS[note.lane];
        const nw = pt.laneW * 0.76;
        const nh = Math.max(8, 22 * pt.scale);

        ctx.save();
        let alpha = note.missed
          ? 0.35 * clamp(1 - (progress - 1.02) / 0.16, 0, 1)
          : clamp(progress * 2.2, 0.15, 1);
        if (!note.missed && session.mods?.hidden && progress > 0.5) {
          alpha *= clamp(1 - (progress - 0.5) / 0.34, 0, 1);
        }
        if (alpha <= 0.01) {
          ctx.restore();
          continue;
        }
        ctx.globalAlpha = alpha;
        fillRoundedRect(ctx, pt.x - nw / 2, pt.y - nh / 2, nw, nh, Math.max(3, 6 * pt.scale), col.main);
        // Inner specular core
        fillRoundedRect(
          ctx,
          pt.x - nw * 0.36,
          pt.y - nh * 0.28,
          nw * 0.72,
          nh * 0.42,
          Math.max(2, 3 * pt.scale),
          col.bright,
        );
        if (note.chord) {
          strokeRoundedRect(ctx, pt.x - nw / 2, pt.y - nh / 2, nw, nh, Math.max(3, 6 * pt.scale), '#fef08a', 2);
        }
        ctx.restore();
      }

      // Off-highway Side-Stage Combo & Fever readout on wide viewports (zero note occlusion!)
      if (session.combo >= 2 && flankW >= 96) {
        const comboScale = 1 + Math.min(0.16, energy * 0.1);
        const sideX = flankW * 0.5;
        const sideY = m.h * 0.44;
        ctx.save();
        ctx.translate(sideX, sideY);
        ctx.scale(comboScale, comboScale);
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = fever ? '#fef08a' : '#e0f2fe';
        ctx.font = '800 44px system-ui, -apple-system, sans-serif';
        ctx.fillText(String(session.combo), 0, 0);
        ctx.fillStyle = fever ? '#f5b942' : 'rgba(148, 163, 184, 0.9)';
        ctx.font = '700 12px system-ui, -apple-system, sans-serif';
        ctx.fillText(fever ? 'FEVER ×2 COMBO' : 'COMBO', 0, 28);
        ctx.restore();
      }

      // Real-Time Hit-Error Timing Bar right below the strike line
      const barW = Math.min(140, m.hitHalfW * 1.1);
      const barH = 6;
      const barX = m.cx - barW * 0.5;
      const barY = m.hitY + 22;
      if (barY + barH < m.h - 4) {
        fillRoundedRect(ctx, barX, barY, barW, barH, 3, 'rgba(9, 13, 24, 0.82)');
        // FAST zone (left) / PERFECT zone (center ±48ms out of ±138ms) / SLOW zone (right)
        const perfRatio = 48 / 138;
        const perfW = barW * perfRatio;
        ctx.fillStyle = 'rgba(56, 189, 248, 0.28)';
        ctx.fillRect(barX + 2, barY + 1, (barW - perfW) * 0.5 - 2, barH - 2);
        ctx.fillStyle = 'rgba(254, 240, 138, 0.42)';
        ctx.fillRect(m.cx - perfW * 0.5, barY + 1, perfW, barH - 2);
        ctx.fillStyle = 'rgba(251, 191, 36, 0.28)';
        ctx.fillRect(m.cx + perfW * 0.5, barY + 1, (barW - perfW) * 0.5 - 2, barH - 2);
        // Center hairline
        ctx.fillStyle = 'rgba(255, 255, 255, 0.72)';
        ctx.fillRect(m.cx - 0.5, barY - 2, 1, barH + 4);
        // Recent delta ticks
        const deltas = session.recentDeltas || [];
        for (let i = 0; i < deltas.length; i += 1) {
          const d = clamp(deltas[i], -138, 138);
          const frac = d / 138;
          const tx = m.cx + frac * (barW * 0.48);
          const ageAlpha = (i + 1) / deltas.length;
          ctx.fillStyle = Math.abs(d) <= 48
            ? `rgba(254, 240, 138, ${(0.35 + ageAlpha * 0.65).toFixed(2)})`
            : (d < 0
              ? `rgba(125, 211, 252, ${(0.3 + ageAlpha * 0.6).toFixed(2)})`
              : `rgba(251, 191, 36, ${(0.3 + ageAlpha * 0.6).toFixed(2)})`);
          ctx.fillRect(tx - 1, barY - 3, 2, barH + 6);
        }
      }

      // Judgment + FAST/SLOW ms Pop (clean right flank on short landscape; below timing bar on tall screens)
      if (this.judgePop.age < 1 && this.judgePop.text) {
        const alpha = 1 - this.judgePop.age;
        const lift = this.judgePop.age * 10;
        const useRightFlank = m.h < 420 && flankW >= 64;
        const jx = useRightFlank
          ? (m.cx + m.hitHalfW + flankW * 0.5)
          : m.cx;
        const jy = useRightFlank
          ? (m.h * 0.42 - lift)
          : (m.h < 420 ? (m.hitY - 38 - lift * 0.6) : (m.hitY + 48 - lift * 0.4));
        ctx.save();
        ctx.globalAlpha = alpha;
        ctx.fillStyle = this.judgePop.color;
        ctx.font = useRightFlank
          ? '800 13.5px system-ui, -apple-system, sans-serif'
          : '800 17px system-ui, -apple-system, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(this.judgePop.text, jx, jy);
        if (Math.abs(session.lastDeltaMs || 0) >= 15 && session.lastJudge !== 'miss') {
          const early = session.lastDeltaMs < 0;
          ctx.fillStyle = early ? '#7dd3fc' : '#fbbf24';
          ctx.font = '700 11.5px ui-monospace, monospace';
          ctx.fillText(`${early ? 'FAST' : 'SLOW'} ${session.lastDeltaMs > 0 ? '+' : ''}${session.lastDeltaMs}ms`, jx, jy + 17);
        }
        ctx.restore();
      }
    }

    if (resumeCountdownSec > 0) {
      const beat = Math.max(1, Math.ceil(resumeCountdownSec / 0.55));
      ctx.save();
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = 'rgba(6, 9, 16, 0.56)';
      ctx.beginPath();
      ctx.arc(m.cx, m.h * 0.44, 46, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#f5b942';
      ctx.lineWidth = 3;
      ctx.stroke();
      ctx.fillStyle = '#fef08a';
      ctx.font = '900 44px system-ui, -apple-system, sans-serif';
      ctx.fillText(String(beat), m.cx, m.h * 0.44 + 2);
      ctx.restore();
    }

    if (session && !session.usedAi && session.phase === 'playing' && session.elapsedSec < 3.5
      && (session.counts.perfect + session.counts.great + session.counts.good) < 2 && resumeCountdownSec <= 0) {
      const fade = clamp((3.5 - session.elapsedSec) / 0.8, 0, 1);
      const cue = '音符落到光带时敲击对应轨道';
      ctx.save();
      ctx.globalAlpha = fade;
      ctx.font = '700 12.5px system-ui, -apple-system, sans-serif';
      const tw = ctx.measureText(cue).width;
      const pw = Math.min(m.w - 24, tw + 26);
      const px = m.cx - pw / 2;
      const py = m.hitY - 58;
      fillRoundedRect(ctx, px, py, pw, 26, 13, 'rgba(9, 14, 26, 0.86)');
      strokeRoundedRect(ctx, px, py, pw, 26, 13, 'rgba(92, 200, 255, 0.52)', 1);
      ctx.fillStyle = '#e0f2fe';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(cue, m.cx, py + 13);
      ctx.restore();
    }

    // 6. JuiceBox Additive Particles + Shockwaves + Screen Flash
    this.juice.render(ctx, m.w, m.h);
    ctx.restore();
  }
}
