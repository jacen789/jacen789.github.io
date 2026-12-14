import { CANVAS_H, CANVAS_W, TEAM_BLUE, WORLD_H, WORLD_W } from '../core/constants.js';
import { normalizeAngle } from '../core/math.js';
import { SpriteAtlas } from './sprites.js';
import {
  drawBodyTeamMarkers,
  drawDecoySnake,
  drawNameplate,
  drawSnake,
  roundRectPath,
} from './entities.js';
import {
  drawAimGuides,
  drawArenaBounds,
  drawBarrageArrows,
  drawBlazeZones,
  drawBoostRings,
  drawBushes,
  drawMeteorEvent,
  drawParticles,
  drawPendingSpawns,
  drawPopups,
  drawPortals,
  drawShockwaves,
  drawSlashArcs,
  drawSniperBeams,
  drawVfxArcs,
} from './effects.js';
import {
  drawActiveSkillsHUD,
  drawBanner,
  drawEdgeRadar,
  drawMinimap,
  drawMultiplayerCanvasOverlay,
  drawScreenVignette,
} from './minimap.js';

export class GameRenderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.physW = 0;
    this.physH = 0;
    this.scaleX = 1;
    this.scaleY = 1;
    this.dpr = 1;

    this.headAngle = 0;
    this.qualityScale = 1.0;
    this._emaFrameMs = 16.6;
    this._lowFpsSec = 0;
    this._highFpsSec = 0;

    this.sprites = new SpriteAtlas();
    this._minimapState = {
      minimapCanvas: null,
      minimapCtx: null,
      minimapLastMs: -1,
      minimapRect: { x: 18, y: 16, w: 236, h: 154 },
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
    this.scaleX = physW / CANVAS_W;
    this.scaleY = physH / CANVAS_H;
    this.canvas.width = physW;
    this.canvas.height = physH;
    this.ctx.setTransform(this.scaleX, 0, 0, this.scaleY, 0, 0);
    this.ctx.imageSmoothingEnabled = true;
    this.ctx.imageSmoothingQuality = 'high';
    this.sprites.initBackground(physW, physH, this.scaleX, this.scaleY);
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

  roundRectPath(ctx, x, y, w, h, r) {
    roundRectPath(ctx, x, y, w, h, r);
  }

  getRelationPalette(skin, relation) {
    return this.sprites.getRelationPalette(skin, relation);
  }

  drawBodyTeamMarkers(ctx, headX, headY, body, relation, scale = 1, inView = null) {
    return drawBodyTeamMarkers(ctx, headX, headY, body, relation, scale, inView);
  }

  drawNameplate(ctx, x, y, opts) {
    return drawNameplate(ctx, x, y, opts);
  }

  _drawTileLayer(ctx, tile, tileSize, factor, camX, camY) {
    if (!tile) return;
    const ox = -((((camX * factor) % tileSize) + tileSize) % tileSize);
    const oy = -((((camY * factor) % tileSize) + tileSize) % tileSize);
    for (let tx = ox; tx < CANVAS_W; tx += tileSize) {
      for (let ty = oy; ty < CANVAS_H; ty += tileSize) {
        ctx.drawImage(tile, tx, ty, tileSize, tileSize);
      }
    }
  }

  render(world, viewState = {}) {
    if (this.physW === 0 || this.physH === 0) {
      this.syncDpr(true);
    }
    const ctx = this.ctx;
    ctx.setTransform(this.scaleX, 0, 0, this.scaleY, 0, 0);
    ctx.save();

    const local = typeof world.getLocalSnake === 'function' ? world.getLocalSnake() : null;
    if (local) this.headAngle = local.angle;

    const camX = world.camX ?? local?.x ?? CANVAS_W * 0.5;
    const camY = world.camY ?? local?.y ?? CANVAS_H * 0.5;
    const zoom = world.camZoom || 1;
    const viewW = CANVAS_W / zoom;
    const viewH = CANVAS_H / zoom;
    const camLeft = camX - viewW * 0.5;
    const camTop = camY - viewH * 0.5;
    this._camLeft = camLeft;
    this._camTop = camTop;
    this._viewW = viewW;
    this._viewH = viewH;

    if (this.sprites.gridCache) {
      ctx.drawImage(this.sprites.gridCache, 0, 0, CANVAS_W, CANVAS_H);
    } else {
      ctx.fillStyle = '#090e1a';
      ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);
    }

    this._drawTileLayer(ctx, this.sprites.starTileFar, 560, 0.25, camX, camY);
    this._drawTileLayer(ctx, this.sprites.starTileNear, 640, 0.55, camX, camY);

    ctx.save();
    let shakeX = 0;
    let shakeY = 0;
    if ((world.shakeTime || 0) > 0) {
      const pw = (world.shakeMag || 0) * (world.shakeTime / 0.35);
      shakeX = (Math.random() - 0.5) * pw;
      shakeY = (Math.random() - 0.5) * pw;
    }
    ctx.translate(CANVAS_W * 0.5 + shakeX, CANVAS_H * 0.5 + shakeY);
    ctx.scale(zoom, zoom);
    ctx.translate(-camX, -camY);

    const gridStep = 160;
    const gxMin = Math.max(0, Math.floor(camLeft / gridStep) * gridStep);
    const gxMax = Math.min(WORLD_W, camLeft + viewW);
    const gyMin = Math.max(0, Math.floor(camTop / gridStep) * gridStep);
    const gyMax = Math.min(WORLD_H, camTop + viewH);
    const lineTop = Math.max(0, camTop);
    const lineBottom = Math.min(WORLD_H, camTop + viewH);
    const lineLeft = Math.max(0, camLeft);
    const lineRight = Math.min(WORLD_W, camLeft + viewW);
    if (lineRight > lineLeft && lineBottom > lineTop) {
      ctx.save();
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.032)';
      ctx.lineWidth = 1 / zoom;
      ctx.beginPath();
      for (let x = gxMin; x <= gxMax; x += gridStep) {
        ctx.moveTo(x, lineTop);
        ctx.lineTo(x, lineBottom);
      }
      for (let y = gyMin; y <= gyMax; y += gridStep) {
        ctx.moveTo(lineLeft, y);
        ctx.lineTo(lineRight, y);
      }
      ctx.stroke();
      ctx.restore();
    }

    const headPx = local?.x ?? WORLD_W * 0.5;
    const headPy = local?.y ?? WORLD_H * 0.5;
    const myTeam = Number.isInteger(local?.team) ? local.team : (world.preferredTeam ?? TEAM_BLUE);
    const elapsed = world.elapsed || 0;
    const inView = this._viewCtx.inView;

    drawArenaBounds(ctx, zoom, headPx, headPy, elapsed);
    if (world.boostRings) drawBoostRings(ctx, world.boostRings, elapsed, inView, this.sprites);
    if (world.portals?.length) drawPortals(ctx, world.portals, elapsed, inView, this.sprites);
    drawBushes(ctx, world.bushes, elapsed, inView, local, world);
    if (world.barrageArrows?.length) drawBarrageArrows(ctx, world.barrageArrows, inView, elapsed);
    if (world.meteorEvent) drawMeteorEvent(ctx, world.meteorEvent, elapsed, world, myTeam);
    if (world.pendingSpawns?.length) drawPendingSpawns(ctx, world.pendingSpawns, elapsed, inView);
    drawAimGuides(ctx, world, local, this._skillAim);
    if (world.blazeZones?.length) drawBlazeZones(ctx, world.blazeZones, world, myTeam, inView, this.sprites, elapsed);

    // Draw all other heroes first, then local hero on top
    for (const sn of world.snakes || []) {
      if (sn === local) continue;
      const isEnemy = sn.team !== myTeam;
      if (isEnemy && world.isSnakeStealthedFrom?.(sn, myTeam)) continue;
      const relation = isEnemy ? 'enemy' : 'ally';
      drawSnake(ctx, sn, relation, world, this.sprites, this._viewCtx);
    }
    if (world.decoys?.length) {
      for (const dc of world.decoys) {
        drawDecoySnake(ctx, dc, myTeam, inView, elapsed);
      }
    }
    if (local) {
      drawSnake(ctx, local, 'self', world, this.sprites, this._viewCtx);
    }

    if (world.slashArcs?.length) drawSlashArcs(ctx, world.slashArcs, inView);
    if (world.vfxArcs?.length) drawVfxArcs(ctx, world.vfxArcs, inView);
    if (world.sniperBeams?.length) drawSniperBeams(ctx, world.sniperBeams, elapsed, myTeam, this.sprites);
    if (world.shockwaves?.length) drawShockwaves(ctx, world.shockwaves, inView, elapsed);
    if (world.particles?.length) drawParticles(ctx, world.particles, inView);
    if (world.popups?.length) drawPopups(ctx, world.popups, inView);

    ctx.restore();

    drawScreenVignette(ctx, world, local, this.sprites);
    drawEdgeRadar(ctx, world, myTeam, camX, camY, zoom);
    drawMinimap(ctx, this._minimapState, world, myTeam, camLeft, camTop, viewW, viewH, viewState.topBarClearance);
    drawActiveSkillsHUD(ctx, world, local);
    if (world.banner) drawBanner(ctx, world.banner);
    if (viewState.multiplayer) drawMultiplayerCanvasOverlay(ctx, world, viewState.multiplayer);

    ctx.restore();
  }
}
