import { visibleCastTime } from '../core/beast-motion.js';
import { directorView, screenSubject } from '../core/director.js';
import { BattleTraces } from './battle-traces.js';
import { releaseWoodland } from './woodland.js';
import { prepareLight } from './valley-light.js';
import { drawForeground } from './weather-effects.js';
import { observedField } from './scouting.js';
import { watchReducedMotion } from '../../../../shared/app-kit.js';
import { GROUND_SCALE, frameValley, teamAngle, teamPoint, viewSign } from '../core/valley.js';
import { coverAt } from '../core/world-reactions.js';
import { sceneForTeam } from './team-view.js';
import { drawObjectiveCue, planThumbAlerts, stickBounds } from './edge-indicators.js';
import { isAssisted } from '../core/battle-guide.js';
import { CANVAS_H, CANVAS_W, TEAM_BLUE, TEAM_RED, WORLD_H, WORLD_W } from '../core/constants.js';
import { normalizeAngle } from '../core/math.js';
import { prepareRiver } from './river-weather.js';
import { prepareRidges } from './ridges.js';
import { prepareFigures, releaseFigures, SpriteAtlas } from './sprites.js';
import { drawBattlefield, drawTags } from './scene.js';
import {
  drawAimGuides,
  planAim,
  drawShotContacts,
  drawParticles,
  drawPopups,
  drawSlashArcs,
  drawSwoops,
} from './effects.js';
import {
  layoutStatusPanel,
  drawStatusPanel,
  drawBanner,
  drawCameraPeekBadge,
  drawEdgeRadar,
  drawMinimap,
  drawMultiplayerCanvasOverlay,
  drawCurtain, drawScreenVignette,
  drawInscription, drawThumbZoneAlerts,
} from './overlay.js';

export class GameRenderer {
  constructor(canvas) {
    this.canvas = canvas;
    // Every battle starts with an opaque sky fill. Offscreen sprites
    // keep alpha, but the finished canvas never needs page blending.
    this.ctx = canvas.getContext('2d', { alpha: false });
    this.physW = 0;
    this.physH = 0;
    this.logicalW = CANVAS_W;
    this.logicalH = CANVAS_H;
    this.scaleX = 1;
    this.scaleY = 1;
    this.dpr = 1;

    this.headAngle = 0;
    this.qualityScale = 1.0;
    this._emaFrameMs = 16.6;
    this._lowFpsSec = 0;
    this._highFpsSec = 0;
    this._reducedMotion = false;
    this._unwatchReducedMotion = watchReducedMotion((reduced) => {
      this._reducedMotion = Boolean(reduced);
    });

    this.sprites = new SpriteAtlas();
    this._minimapState = {
      minimapCanvas: null,
      minimapCtx: null,
      minimapLastMs: -1,
      minimapRect: { x: 18, y: 16, w: 154, h: 154 },
    };
    this.minimapRect = this._minimapState.minimapRect;

    this._camLeft = 0;
    this._camTop = 0;
    this._viewW = CANVAS_W;
    this._viewH = CANVAS_H;
    this._viewCtx = {
      inView: (wx, wy, pad = 90, padY = pad) =>
        wx >= this._camLeft - pad &&
        wx <= this._camLeft + this._viewW + pad &&
        wy >= this._camTop - padY &&
        wy <= this._camTop + this._viewH + padY,
    };

    this._skillAim = null;
    this._facing = new WeakMap();
    this._march = new Map();
    this._layers = { visible: [], heroes: [], bodies: [], fronds: [], strikes: [], behindGate: [], impacts: [] };
    this._passMotion = { times: [] };
    this._plateCover = new WeakMap();
    this._popupTracks = new WeakMap();
    this._snow = { marks: [] };
    this._traces = new BattleTraces();
    this._surfaces = new WeakMap();
    this._surfaceFrame = 0;
    this.syncDpr(true);
  }

  destroy() {
    releaseFigures();
    releaseWoodland();
    this._unwatchReducedMotion?.();
    this._unwatchReducedMotion = null;
  }

  setSkillAim(aim) {
    this._skillAim = aim && Number.isInteger(aim.slot) ? aim : null;
  }

  recordFrameTime(dt) {
    if (!Number.isFinite(dt) || dt <= 0 || dt > 0.15) return;
    this._emaFrameMs = this._emaFrameMs * 0.92 + (dt * 1000) * 0.08;
    if (this._emaFrameMs > 23) {
      this._lowFpsSec += dt;
      this._highFpsSec = 0;
      if (this._lowFpsSec >= 1.5 && this.qualityScale > 0.65) {
        this.qualityScale = this.qualityScale > 0.85 ? 0.8 : 0.65;
        this._lowFpsSec = 0;
        this.syncDpr();
      }
    } else if (this._emaFrameMs < 17.5) {
      this._highFpsSec += dt;
      this._lowFpsSec = 0;
      if (this._highFpsSec >= 4.0 && this.qualityScale < 1.0) {
        this.qualityScale = this.qualityScale < 0.75 ? 0.8 : 1.0;
        this._highFpsSec = 0;
        this.syncDpr();
      }
    } else {
      this._lowFpsSec = Math.max(0, this._lowFpsSec - dt * 0.5);
    }
  }

  syncDpr(force = false) {
    const isTouch = typeof navigator !== 'undefined' && navigator.maxTouchPoints > 0;
    const dprCap = isTouch ? 1.75 : 2.25;
    const rawDpr = (typeof window !== 'undefined' && window.devicePixelRatio) || 1;
    const clampedDpr = Math.min(rawDpr, dprCap);
    const scale = this.qualityScale || 1;
    const nativeDpr = clampedDpr <= 0.85 ? clampedDpr : Math.max(0.85, clampedDpr * scale);
    const cw = this.canvas.clientWidth || CANVAS_W;
    const ch = this.canvas.clientHeight || CANVAS_H;
    // Avoid a synchronous layout read immediately after updating the HUD.
    const physW = Math.min(4096, Math.max(1, Math.round(cw * nativeDpr)));
    const physH = Math.min(4096, Math.max(1, Math.round(ch * nativeDpr)));
    // A large screen can resize while both framebuffers stay capped.
    // Its projection and hit targets must still follow the CSS aspect.
    if (!force && physW === this.physW && physH === this.physH &&
        cw === this.cssWidth && ch === this.cssHeight) return;
    this.cssWidth = cw;
    this.cssHeight = ch;

    this.physW = physW;
    this.physH = physH;
    this.dpr = nativeDpr;
    const ar = cw / ch;
    let logicalW = CANVAS_W;
    let logicalH = CANVAS_H;
    if (ar >= 1) {
      logicalH = CANVAS_H;
      logicalW = Math.max(640, Math.round(CANVAS_H * ar));
    } else {
      logicalW = 720;
      logicalH = Math.max(CANVAS_H, Math.round(logicalW / ar));
    }
    this.logicalW = logicalW;
    this.logicalH = logicalH;
    this.scaleX = physW / logicalW;
    this.scaleY = physH / logicalH;
    this.canvas.width = physW;
    this.canvas.height = physH;
    this.ctx.setTransform(this.scaleX, 0, 0, this.scaleY, 0, 0);
    this.ctx.imageSmoothingEnabled = true;
    this.ctx.imageSmoothingQuality = 'low';
    this.targets = [];
    this._statusPanel = { effects: [] };
    this.camera = null;
  }

  reset(angleOrDir) {
    this._traces.reset();
    this.targets.length = 0;
    this.camera = null;
    this._passMotion = { times: [] };
    this._plateCover = new WeakMap();
    this._popupTracks = new WeakMap();
    this._snow = { marks: [] };
    this._minimapState.minimapLastMs = -1;
    if (typeof angleOrDir === 'number') {
      this.headAngle = angleOrDir;
    } else {
      this.headAngle = angleOrDir ? Math.atan2(angleOrDir.y, angleOrDir.x) : 0;
    }
  }

  update(_dt, angleOrDir) {
    let targetAngle = null;
    if (typeof angleOrDir === 'number') {
      targetAngle = angleOrDir;
    } else if (angleOrDir) {
      targetAngle = Math.atan2(angleOrDir.y, angleOrDir.x);
    }
    if (targetAngle !== null) {
      this.headAngle = normalizeAngle(targetAngle);
    }
  }

  pickTarget(x, y, candidates = null) {
    let best = null;
    let distance = Infinity;
    for (const point of this.targets) {
      if (candidates && !candidates.includes(point.actor)) continue;
      const dx = x - point.x;
      const dy = y - point.y;
      const d = (dx * dx + dy * dy) / (point.radius * point.radius);
      if (d < 1 && d < distance) {
        best = point.actor;
        distance = d;
      }
    }
    return best;
  }

  render(world, viewState = {}) {
    // The opaque lobby owns its background. Even one hidden field frame would
    // request every terrain layer and keep the previous lineup in memory.
    if (world.state === 'menu') {
      if (this._lastPilot) {
        this._lastPilot = null;
        releaseFigures({ changingDrill: true });
        releaseWoodland();
        this._march.clear();
        this.ctx.clearRect(0, 0, this.logicalW, this.logicalH);
      }
      return;
    }
    if (this.physW === 0 || this.physH === 0) {
      this.syncDpr(true);
    }
    const lw = this.logicalW || CANVAS_W;
    const lh = this.logicalH || CANVAS_H;
    world._viewLogicalW = lw;
    world._viewLogicalH = lh;
    const ctx = this.ctx;
    ctx.setTransform(this.scaleX, 0, 0, this.scaleY, 0, 0);
    ctx.save();

    const pilot = typeof world.getLocalMech === 'function' ? world.getLocalMech() : null;
    if (pilot && !viewState.projection && this._lastPilot !== pilot) {
      this._lastPilot = pilot;
      prepareFigures(world.mechs, pilot);
      prepareRidges();
      prepareLight();
      if (world.weather) prepareRiver();
    }
    const local = screenSubject(world, pilot);
    if (local) this.headAngle = local.angle;

    const guided = isAssisted(world, local);
    const film = directorView(world);
    const projection = viewState.projection && !world.duelMode && world.presentation;
    const clean = film?.pure || world.finale || projection;
    // Only a live, automatic shot can look past the seated pilot. Use
    // the same projected nameplates in both frames of the theater.
    const director = !!film && !film.intro && !film.scenery && !world.finale && !projection;
    const shake = this._reducedMotion || world.cinema || world.finale ? 0 : guided ? 0.3 : 1;
    const myTeam = local?.team ?? world.preferredTeam ?? TEAM_BLUE;
    const surveyed = projection ? world : observedField(world, myTeam, local);
    if (viewState.reel && !projection) viewState.reel.sample(surveyed);
    const field = sceneForTeam(surveyed, myTeam);
    const observer = myTeam === TEAM_RED ? field.mechs.find(m => m.worldActor === local) : local;
    const framed = frameValley(
      (world.camX ?? local?.x ?? lw * .5) + (world._camPunchX || 0) * shake,
      (world.camY ?? local?.y ?? lh * .5) + (world._camPunchY || 0) * shake,
      (world.camZoom || 1) + (world._camZoomPunch || 0) * shake, lw, lh,
    );
    const { zoom } = framed;
    const { x: camX, y: camY } = teamPoint(framed.camX, framed.camY, myTeam);
    const viewW = lw / zoom;
    const viewH = lh / (zoom * GROUND_SCALE);
    const camLeft = camX - viewW * 0.5;
    const camTop = camY - viewH * 0.5;
    this._camLeft = camLeft;
    this._camTop = camTop;
    this._viewW = viewW;
    this._viewH = viewH;

    ctx.fillStyle = '#365b65';
    ctx.fillRect(0, 0, lw, lh);
    ctx.save();
    let shakeX = 0;
    let shakeY = 0;
    if ((world.shakeTime || 0) > 0) {
      const pw = (world.shakeMag || 0) * (world.shakeTime / 0.35) * shake;
      shakeX = (Math.random() - 0.5) * pw;
      shakeY = (Math.random() - 0.5) * pw;
    }
    ctx.translate(lw * 0.5 + shakeX, lh * 0.5 + shakeY);
    ctx.scale(zoom, zoom * GROUND_SCALE);
    ctx.translate(-camX, -camY);

    const inView = this._viewCtx.inView;
    const elapsed = this._reducedMotion ? 0 : world.elapsed || 0;
    if (this.camera?.team !== myTeam) this._minimapState.minimapLastMs = -1;
    // Picking maps the pointer back to the actual shared ground, including shake.
    this.camera = {
      camX: framed.camX - viewSign(myTeam) * shakeX / zoom,
      camY: framed.camY - viewSign(myTeam) * shakeY / (zoom * GROUND_SCALE),
      camZoom: zoom, team: myTeam,
    };
    const camera = {
      camX: camX - shakeX / zoom,
      camY: camY - shakeY / (zoom * GROUND_SCALE),
      camZoom: zoom,
    };
    this.targets.length = 0;
    const scale = lw / this.cssWidth;
    const cssScale = zoom / scale;
    const { bounds = [], map, notice, status, pads, cancel } = viewState.hudLayout || {};
    const stick = clean ? null : stickBounds(viewState.hudLayout, viewState.joyOrigin);
    const uiScale = Math.max(1, scale);
    const panel = clean ? null : layoutStatusPanel(this._statusPanel,
      world, local, status || map || this.minimapRect, stick?.y ?? lh - 126 * uiScale, uiScale);
    // Drills have a single live prompt in the score slot.
    const banner = !world.practice && world.banner !== viewState.inlineSiege && world.banner;
    const hasNotice = !local?.dead && (banner || world._camPeek?.active);
    // A hidden map or controller must not mask health in the live shot.
    const hudBounds = clean ? [] : [...bounds, map || this.minimapRect];
    if (!clean) {
      if (hasNotice && notice) hudBounds.push(notice);
      if (panel) hudBounds.push(panel);
      if (viewState.showThumbAlerts && stick) hudBounds.push(stick);
      if (viewState.touchAiming && cancel) hudBounds.push(cancel);
    }
    // Keep alert slots in the label exclusion list, just like controls.
    const thumbAlerts = !clean && viewState.showThumbAlerts && !local?.dead
      ? planThumbAlerts(field, myTeam, camX, camY, zoom, lw, lh, { bounds: hudBounds, stick, pads, unit: uiScale })
      : [];
    if (thumbAlerts.length) hudBounds.push(...thumbAlerts);
    const basic = viewState.basicAim && !visibleCastTime(local);
    const aim = this._skillAim || (basic ? { slot: -1, basic: viewState.basicAim } : null);
    const plan = planAim(world, local, aim);
    this._minimapState.highContrast = this.highContrast;
    this._minimapState.pixelScale = this.scaleX;
    const view = {
      clean, director, cinema: !!(film?.pure || projection), detail: this.qualityScale === 1, highContrast: this.highContrast,
      light: Math.max(field.weather?.night || 0, (field.weather?.rain || 0) * .74,
        field.weather?.condition === 'storm' ? field.weather.strength : 0),
      // Practice can freeze its simulation while the player aims.
      layers: this._layers, traces: this._traces, surfaces: this._surfaces, surfaceFrame: ++this._surfaceFrame, snow: this._snow,
      objectiveVisible: viewState.objectiveVisible,
      plateCover: this._plateCover, popupTracks: this._popupTracks, passMotion: this._passMotion,
      march: this._march, facing: this._facing, preview: teamAngle(plan?.angle, myTeam), cssScale, now: performance.now() / 1000,
      world: field, local: observer, localInBrush: Boolean(!film && local && (world.isMechInBush?.(local) || coverAt(world, local))),
      team: myTeam, time: elapsed, inView, reduced: this._reducedMotion,
      textScale: Math.min(1.45, .94 / cssScale),
      hudBounds, thumbAlerts, objectiveId: director ? film.current?.objectiveId : null,
      targets: this.targets, tags: [], width: lw, height: lh, camera,
    };
    const accent = film?.pure && !view.reduced && film.accent;
    if (accent && Math.abs(accent.x - framed.camX) < viewW / 2 && Math.abs(accent.y - framed.camY) < viewH / 2) {
      view.accent = Math.sin(Math.PI * (film.clock - accent.at) / .3);
    }
    drawBattlefield(ctx, field, view);
    if (viewState.destination && !aim && !local?.dead) {
      const goal = viewState.destination;
      const { x, y } = teamPoint(goal.x, goal.y, myTeam);
      ctx.save();
      ctx.translate(x, y);
      ctx.scale(1 / zoom, 1 / zoom);
      ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.moveTo(-8, -7);
      ctx.lineTo(0, 0);
      ctx.lineTo(8, -7);
      ctx.strokeStyle = '#102e33';
      ctx.lineWidth = 5;
      ctx.stroke();
      ctx.strokeStyle = '#92ffe2';
      ctx.lineWidth = 2.4;
      ctx.stroke();
      ctx.restore();
    }
    if (!clean && !aim && (!world.practice || world.practice.scene === 'fang')) {
      drawObjectiveCue(ctx, world, local, elapsed);
    }
    if (field.castFlares?.length) drawShotContacts(ctx, field.castFlares, view);
    if (field.slashArcs?.length) drawSlashArcs(ctx, field.slashArcs, view);
    if (field.swoops?.length) drawSwoops(ctx, field.swoops, view);
    if (field.particles?.length) drawParticles(ctx, field.particles, view);
    if (aim) {
      // Prediction reads the real collision geometry. Only its ground
      // strokes need this transform, never the terrain or the actors.
      ctx.save();
      if (myTeam === TEAM_RED) {
        ctx.translate(WORLD_W, WORLD_H);
        ctx.scale(-1, -1);
      }
      drawAimGuides(ctx, world, local, aim, plan, view);
      ctx.restore();
    }
    if (!clean || director) drawTags(ctx, view);
    if (clean) {
      ctx.restore();
      if (world.finale) {
        drawCurtain(ctx, world.finale, view);
        if (world.finale.wide) drawInscription(ctx, view, '木禾倾倒', world.finale.time, 2);
      } else {
        drawForeground(ctx, view);
        if (film?.title && !film.intro && !film.insert) drawInscription(ctx, view, film.title, 3 + film.clock - film.ends, 3);
      }
      ctx.restore();
      return;
    }
    if (field.popups?.length) drawPopups(ctx, field.popups, view);

    ctx.restore();

    if (!film) drawScreenVignette(ctx, world, local, this.sprites, lw, lh);
    drawEdgeRadar(ctx, field, myTeam, camX, camY, zoom, lw, lh, hudBounds, uiScale, view);
    if (thumbAlerts.length) drawThumbZoneAlerts(ctx, field, myTeam, camX, camY, zoom, true, lw, lh, thumbAlerts, uiScale, this.highContrast);
    if (!world.practice?.exchange) drawMinimap(ctx, this._minimapState, field, myTeam, camLeft, camTop, viewW, viewH, viewState.topBarClearance, lw, uiScale, map, viewState.tacticalMap);
    drawStatusPanel(ctx, local, panel);
    // A brief notice sits beside the map at a stable type size. The map and
    // notice use logical units for occlusion, CSS units for drawing text.
    if (hasNotice) {
      const top = (notice?.y ?? viewState.topBarClearance ?? 0) / scale;
      const width = (notice?.w ?? lw) / scale;
      ctx.save();
      ctx.translate(notice?.x || 0, 0);
      ctx.scale(scale, scale);
      if (world._camPeek?.active) drawCameraPeekBadge(ctx, world, top, width);
      else drawBanner(ctx, banner, top, width);
      ctx.restore();
    }
    if (viewState.multiplayer) drawMultiplayerCanvasOverlay(ctx, world, viewState.multiplayer, lw, lh);

    ctx.restore();
  }
}
