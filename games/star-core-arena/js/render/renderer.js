import { watchReducedMotion } from '../../../../shared/app-kit.js';
import { drawMinions } from './minions.js';
import { drawObjectiveCue, drawPilotMarker } from './edge-indicators.js';
import { isAssisted } from '../core/battle-guide.js';
import { CANVAS_H, CANVAS_W, TEAM_BLUE, WORLD_H, WORLD_W } from '../core/constants.js';
import { normalizeAngle } from '../core/math.js';
import { SpriteAtlas } from './sprites.js';
import {
  drawAfterimages,
  drawCastFlares,
  drawDecoyMech,
  drawMech,
} from './entities.js';
import {
  drawArenaBounds,
  drawArenaDeck,
  drawBoostRings,
  drawBushes,
  drawEnergyOrbs,
  drawFountains,
  drawMeteorEvent,
  drawNeutrals,
  drawObstacles,
  drawPendingSpawns,
  drawPortals,
  drawStructures,
} from './arena.js';
import {
  drawAimGuides,
  drawBarrageArrows,
  drawBlazeZones,
  drawParticles,
  drawPopups,
  drawShockwaves,
  drawSlashArcs,
  drawSniperBeams,
  drawVfxArcs,
} from './effects.js';
import {
  drawActiveSkillsHUD,
  drawBanner,
  drawCameraPeekBadge,
  drawEdgeRadar,
  drawMinimap,
  drawMultiplayerCanvasOverlay,
  drawRespawnOverlay,
  drawScreenVignette,
  drawThumbZoneAlerts,
} from './overlay.js';

export class GameRenderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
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
      inView: (wx, wy, pad = 90) =>
        wx >= this._camLeft - pad &&
        wx <= this._camLeft + this._viewW + pad &&
        wy >= this._camTop - pad &&
        wy <= this._camTop + this._viewH + pad,
    };

    this._skillAim = null;
    this.syncDpr(true);
  }

  destroy() {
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
    const cw = this.canvas && this.canvas.clientWidth > 0 ? this.canvas.clientWidth : CANVAS_W;
    const ch = this.canvas && this.canvas.clientHeight > 0 ? this.canvas.clientHeight : CANVAS_H;
    const physW = Math.min(4096, Math.max(1, Math.round(cw * nativeDpr)));
    const physH = Math.min(4096, Math.max(1, Math.round(ch * nativeDpr)));
    if (!force && physW === this.physW && physH === this.physH) return;

    this.physW = physW;
    this.physH = physH;
    this.dpr = nativeDpr;
    const ar = physW / Math.max(1, physH);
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
    this.ctx.imageSmoothingQuality = 'high';
    this.sprites.initBackground(physW, physH, this.scaleX, this.scaleY, logicalW, logicalH);
  }

  reset(angleOrDir) {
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

  _drawTileLayer(ctx, tile, tileSize, factor, camX, camY) {
    if (!tile) return;
    const lw = this.logicalW || CANVAS_W;
    const lh = this.logicalH || CANVAS_H;
    const ox = -((((camX * factor) % tileSize) + tileSize) % tileSize);
    const oy = -((((camY * factor) % tileSize) + tileSize) % tileSize);
    for (let tx = ox; tx < lw; tx += tileSize) {
      for (let ty = oy; ty < lh; ty += tileSize) {
        ctx.drawImage(tile, tx, ty, tileSize, tileSize);
      }
    }
  }

  render(world, viewState = {}) {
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

    const local = typeof world.getLocalMech === 'function' ? world.getLocalMech() : null;
    if (local) this.headAngle = local.angle;

    const guided = isAssisted(world, local);
    const shake = this._reducedMotion ? 0 : guided ? 0.3 : 1;
    const camX = (world.camX ?? local?.x ?? lw * 0.5) + (world._camPunchX || 0) * shake;
    const camY = (world.camY ?? local?.y ?? lh * 0.5) + (world._camPunchY || 0) * shake;
    const zoom = (world.camZoom || 1) + (world._camZoomPunch || 0) * shake;
    const viewW = lw / zoom;
    const viewH = lh / zoom;
    const camLeft = camX - viewW * 0.5;
    const camTop = camY - viewH * 0.5;
    this._camLeft = camLeft;
    this._camTop = camTop;
    this._viewW = viewW;
    this._viewH = viewH;

    if (this.sprites.gridCache) {
      ctx.drawImage(this.sprites.gridCache, 0, 0, lw, lh);
    } else {
      ctx.fillStyle = '#090e1a';
      ctx.fillRect(0, 0, lw, lh);
    }

    this._drawTileLayer(ctx, this.sprites.starTileFar, 560, 0.25, camX, camY);
    this._drawTileLayer(ctx, this.sprites.starTileNear, 640, 0.55, camX, camY);

    ctx.save();
    let shakeX = 0;
    let shakeY = 0;
    if ((world.shakeTime || 0) > 0) {
      const pw = (world.shakeMag || 0) * (world.shakeTime / 0.35) * shake;
      shakeX = (Math.random() - 0.5) * pw;
      shakeY = (Math.random() - 0.5) * pw;
    }
    ctx.translate(lw * 0.5 + shakeX, lh * 0.5 + shakeY);
    ctx.scale(zoom, zoom);
    ctx.translate(-camX, -camY);

    const headPx = local?.x ?? WORLD_W * 0.5;
    const headPy = local?.y ?? WORLD_H * 0.5;
    const myTeam = Number.isInteger(local?.team) ? local.team : (world.preferredTeam ?? TEAM_BLUE);
    const elapsed = world.elapsed || 0;
    const inView = this._viewCtx.inView;

    drawArenaDeck(ctx, world, camLeft, camTop, viewW, viewH, elapsed, this.sprites);
    drawArenaBounds(ctx, zoom, headPx, headPy, elapsed);
    drawFountains(ctx, world.fountains, myTeam, elapsed, inView);
    if (world.boostRings) drawBoostRings(ctx, world.boostRings, elapsed, inView, this.sprites);
    if (world.portals?.length) drawPortals(ctx, world.portals, elapsed, inView, this.sprites);
    drawBushes(ctx, world.bushes, elapsed, inView, local, world);
    drawStructures(ctx, world.structures, myTeam, elapsed, inView, world, local);
    drawMinions(ctx, world.minions, myTeam, inView);
    drawNeutrals(ctx, world.neutrals, elapsed, inView);
    if (world.obstacles?.length) drawObstacles(ctx, world.obstacles, elapsed, inView, this.sprites);
    if (world.energyOrbs?.length) drawEnergyOrbs(ctx, world.energyOrbs, elapsed, inView);
    if (world.barrageArrows?.length) drawBarrageArrows(ctx, world.barrageArrows, inView, elapsed);
    if (world.meteorEvent) drawMeteorEvent(ctx, world.meteorEvent, elapsed, world, myTeam);
    if (world.pendingSpawns?.length) drawPendingSpawns(ctx, world.pendingSpawns, elapsed, inView);
    if (!this._skillAim) drawObjectiveCue(ctx, world, local, elapsed);
    drawAimGuides(ctx, world, local, this._skillAim);
    if (world.blazeZones?.length) drawBlazeZones(ctx, world.blazeZones, world, myTeam, inView, this.sprites, elapsed);
    if (world.afterimages?.length) drawAfterimages(ctx, world.afterimages, this.sprites, inView, myTeam);

    // Draw all other alive heroes first, then local alive hero on top
    for (const sn of world.mechs || []) {
      if (!sn || sn === local || sn.dead) continue;
      const isEnemy = sn.team !== myTeam;
      if (isEnemy && world.isMechStealthedFrom?.(sn, myTeam)) continue;
      const relation = isEnemy ? 'enemy' : 'ally';
      drawMech(ctx, sn, relation, world, this.sprites, this._viewCtx);
    }
    if (world.decoys?.length) {
      for (const dc of world.decoys) {
        drawDecoyMech(ctx, dc, myTeam, inView, elapsed);
      }
    }
    if (local && !local.dead) {
      drawMech(ctx, local, 'self', world, this.sprites, this._viewCtx);
    }

    if (world.castFlares?.length) drawCastFlares(ctx, world.castFlares, inView);
    if (world.slashArcs?.length) drawSlashArcs(ctx, world.slashArcs, inView);
    if (world.vfxArcs?.length) drawVfxArcs(ctx, world.vfxArcs, inView);
    if (world.sniperBeams?.length) drawSniperBeams(ctx, world.sniperBeams, elapsed, myTeam, this.sprites);
    if (world.shockwaves?.length) drawShockwaves(ctx, world.shockwaves, inView, elapsed);
    if (world.particles?.length) drawParticles(ctx, world.particles, inView);
    if (guided && !local.dead && !world._camPeek?.active) drawPilotMarker(ctx, local);
    if (world.popups?.length) drawPopups(ctx, world.popups, inView);

    ctx.restore();

    drawScreenVignette(ctx, world, local, this.sprites, lw, lh);
    drawEdgeRadar(ctx, world, myTeam, camX, camY, zoom, lw, lh);
    drawThumbZoneAlerts(ctx, world, myTeam, camX, camY, zoom, Boolean(viewState.showThumbAlerts), lw, lh);
    drawMinimap(ctx, this._minimapState, world, myTeam, camLeft, camTop, viewW, viewH, viewState.topBarClearance, lw);
    drawActiveSkillsHUD(ctx, world, local, lw, lh);
    if (local?.dead && typeof drawRespawnOverlay === 'function') {
      drawRespawnOverlay(ctx, local, elapsed, lw, lh);
    }
    if (world.banner) drawBanner(ctx, world.banner, viewState.topBarClearance, lw);
    if (world._camPeek?.active) drawCameraPeekBadge(ctx, world, viewState.topBarClearance, lw);
    if (viewState.multiplayer) drawMultiplayerCanvasOverlay(ctx, world, viewState.multiplayer, lw, lh);

    ctx.restore();
  }
}
