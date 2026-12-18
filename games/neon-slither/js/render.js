/**
 * 《星脉巨蛇 · NEON SLITHER》纯 Canvas 2D 高帧率渲染器
 * - 零引擎耦合（严禁导入或引用 simulation 模块），仅消费只读状态快照
 * - 随体型动态平滑拉远视角、视差深空星幕与六边形星脉竞技场地面
 * - 发光冰蓝环形边界力场与 16 座轨道力场塔、金属鳞甲关节蛇身、背鳍与方向眼瞳
 * - 超频尾焰火花、击杀相位护盾、黄金王冠、击杀横幅与左下角高清雷达小地图
 */

const HEX_RADIUS = 64;
const HEX_W = Math.sqrt(3) * HEX_RADIUS;
const HEX_H = HEX_RADIUS * 1.5;

function clamp(v, min, max) {
  return v < min ? min : v > max ? max : v;
}

function normAngle(a) {
  let out = a;
  while (out > Math.PI) out -= Math.PI * 2;
  while (out < -Math.PI) out += Math.PI * 2;
  return out;
}

export class NeonSlitherRenderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas ? canvas.getContext('2d') : null;
    this.width = 1280;
    this.height = 800;
    this.dpr = 1;

    this.camX = 0;
    this.camY = 0;
    this.camZoom = 1;
    this._camInitialized = false;
    this._lastFocusX = 0;
    this._lastFocusY = 0;
    this._stars = this._generateStars(120);
  }

  _generateStars(count) {
    const out = [];
    let s = 918273;
    const rand = () => {
      s = (s * 1664525 + 1013904223) >>> 0;
      return s / 4294967296;
    };
    for (let i = 0; i < count; i++) {
      out.push({
        x: rand() * 2400 - 1200,
        y: rand() * 2400 - 1200,
        r: 0.7 + rand() * 1.7,
        alpha: 0.22 + rand() * 0.55,
        phase: rand() * Math.PI * 2,
        tint: i % 5 === 0 ? '#7dd3fc' : i % 7 === 0 ? '#fde68a' : '#e2e8f0',
      });
    }
    return out;
  }

  resize(width, height, dpr = 1) {
    this.width = Math.max(320, Math.floor(width));
    this.height = Math.max(320, Math.floor(height));
    this.dpr = clamp(dpr || 1, 1, 2);
    if (this.canvas) {
      this.canvas.width = Math.floor(this.width * this.dpr);
      this.canvas.height = Math.floor(this.height * this.dpr);
    }
  }

  resetCamera(x = 0, y = 0) {
    this.camX = x;
    this.camY = y;
    this._lastFocusX = x;
    this._lastFocusY = y;
    this._camInitialized = true;
  }

  getCamera() {
    return { x: this.camX, y: this.camY, zoom: this.camZoom };
  }

  render(snapshot, dt = 1 / 60, uiOverlay = null) {
    const ctx = this.ctx;
    if (!ctx || !snapshot) return;

    const w = this.width;
    const h = this.height;
    const elapsed = snapshot.elapsed || 0;
    const arenaRadius = snapshot.arenaRadius || 1300;
    const snakes = snapshot.snakes || [];
    const orbs = snapshot.orbs || [];

    // 确定摄像机追踪焦点（存活玩家 -> 演示模式榜首巨蛇 -> 上次阵亡位置）
    let focusSnake = null;
    for (let i = 0; i < snakes.length; i++) {
      if (snakes[i].isPlayer && snakes[i].alive) {
        focusSnake = snakes[i];
        break;
      }
    }
    if (!focusSnake && snapshot.state === 'title') {
      for (let i = 0; i < snakes.length; i++) {
        if (snakes[i].isLeader && snakes[i].alive) {
          focusSnake = snakes[i];
          break;
        }
      }
      if (!focusSnake) focusSnake = snakes.find((s) => s.alive) || null;
    }

    if (focusSnake) {
      this._lastFocusX = focusSnake.x;
      this._lastFocusY = focusSnake.y;
    }

    const shortEdge = Math.min(w, h);
    const viewportScale = clamp(shortEdge / 760, 0.56, 1.08);
    const focusRadius = focusSnake ? focusSnake.radius : 15;
    const sizeZoom = clamp(1.06 - (focusRadius - 12) * 0.024, 0.56, 1.06);
    const boostZoom = focusSnake && focusSnake.boosting ? 0.955 : 1.0;
    const titleZoom = snapshot.state === 'title' ? 0.82 : 1.0;
    const targetZoom = viewportScale * sizeZoom * boostZoom * titleZoom;

    if (!this._camInitialized) {
      this.camX = this._lastFocusX;
      this.camY = this._lastFocusY;
      this.camZoom = targetZoom;
      this._camInitialized = true;
    } else {
      const followLerp = 1 - Math.exp(-9.5 * clamp(dt, 0.001, 0.05));
      const zoomLerp = 1 - Math.exp(-3.6 * clamp(dt, 0.001, 0.05));
      this.camX += (this._lastFocusX - this.camX) * followLerp;
      this.camY += (this._lastFocusY - this.camY) * followLerp;
      this.camZoom += (targetZoom - this.camZoom) * zoomLerp;
    }

    const shakeMag = snapshot.shake || 0;
    const shakeX = shakeMag > 0.2 ? Math.sin(elapsed * 73.1) * shakeMag : 0;
    const shakeY = shakeMag > 0.2 ? Math.cos(elapsed * 61.7) * shakeMag : 0;

    ctx.save();
    ctx.scale(this.dpr, this.dpr);

    // 1. 深空外域底色与视差星幕
    ctx.fillStyle = '#070b12';
    ctx.fillRect(0, 0, w, h);
    this._drawParallaxStars(ctx, w, h, elapsed);

    // 2. 世界坐标系变换
    ctx.save();
    ctx.translate(w * 0.5 + shakeX, h * 0.5 + shakeY);
    ctx.scale(this.camZoom, this.camZoom);
    ctx.translate(-this.camX, -this.camY);

    const halfViewW = (w * 0.5) / this.camZoom + 120;
    const halfViewH = (h * 0.5) / this.camZoom + 120;
    const viewBounds = {
      minX: this.camX - halfViewW,
      maxX: this.camX + halfViewW,
      minY: this.camY - halfViewH,
      maxY: this.camY + halfViewH,
    };

    // 3. 圆形六边形星脉竞技场地面
    this._drawArenaFloor(ctx, arenaRadius, viewBounds, elapsed);

    // 4. 发光冰蓝环形边界力场与轨道力场塔
    this._drawArenaBoundary(ctx, arenaRadius, elapsed);

    // 5. 星脉光球与磁吸牵引流光
    this._drawOrbs(ctx, orbs, snakes, viewBounds, elapsed);

    // 6. 震波光环（置于蛇身下方增强空间层次）
    this._drawShockwaves(ctx, snapshot.shockwaves || []);

    // 7. 15 条金属鳞甲机甲蛇（普通宿敌 -> 榜首王冠蛇 / 玩家置顶）
    const orderedSnakes = snakes
      .filter((s) => s.alive)
      .sort((a, b) => {
        const pa = a.isPlayer ? 2 : a.isLeader ? 1 : 0;
        const pb = b.isPlayer ? 2 : b.isLeader ? 1 : 0;
        return pa - pb;
      });
    for (let i = 0; i < orderedSnakes.length; i++) {
      this._drawSnake(ctx, orderedSnakes[i], viewBounds, elapsed);
    }

    // 8. 粒子火花与飘字提示
    this._drawParticles(ctx, snapshot.particles || []);
    this._drawFloatingTexts(ctx, snapshot.floatingTexts || []);

    ctx.restore();

    // 9. 屏幕空间反馈：边界危险红光警示、连杀横幅、左下角雷达小地图与触控浮动遥杆
    if (focusSnake && focusSnake.isPlayer) {
      this._drawBoundaryWarningVignette(ctx, w, h, focusSnake, arenaRadius, elapsed);
    }

    if (snapshot.state === 'playing' || snapshot.state === 'paused') {
      this._drawKillBanners(ctx, w, snapshot.banners || []);
      this._drawMinimap(ctx, w, h, snapshot, elapsed);
    }

    if (uiOverlay && uiOverlay.touchPad && uiOverlay.touchPad.active) {
      this._drawTouchPad(ctx, uiOverlay.touchPad);
    }

    ctx.restore();
  }

  _drawParallaxStars(ctx, w, h, elapsed) {
    const px = -this.camX * 0.22;
    const py = -this.camY * 0.22;
    for (let i = 0; i < this._stars.length; i++) {
      const st = this._stars[i];
      const sx = (((st.x + px) % (w + 80)) + (w + 80)) % (w + 80) - 40;
      const sy = (((st.y + py) % (h + 80)) + (h + 80)) % (h + 80) - 40;
      const twinkle = 0.65 + 0.35 * Math.sin(elapsed * 2.1 + st.phase);
      ctx.globalAlpha = st.alpha * twinkle;
      ctx.fillStyle = st.tint;
      ctx.beginPath();
      ctx.arc(sx, sy, st.r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  _drawArenaFloor(ctx, arenaRadius, viewBounds, elapsed) {
    ctx.save();
    ctx.beginPath();
    ctx.arc(0, 0, arenaRadius, 0, Math.PI * 2);
    ctx.clip();

    // 圆形钛金竞技场渐变底盘
    const grad = ctx.createRadialGradient(0, 0, 40, 0, 0, arenaRadius);
    grad.addColorStop(0, '#121d2f');
    grad.addColorStop(0.55, '#0b1019');
    grad.addColorStop(0.92, '#080c14');
    grad.addColorStop(1, '#0c1a2a');
    ctx.fillStyle = grad;
    ctx.fillRect(viewBounds.minX, viewBounds.minY, viewBounds.maxX - viewBounds.minX, viewBounds.maxY - viewBounds.minY);

    // 视口裁剪六边形蜂巢星脉网格
    const minRow = Math.floor((viewBounds.minY - HEX_RADIUS) / HEX_H);
    const maxRow = Math.ceil((viewBounds.maxY + HEX_RADIUS) / HEX_H);
    const minCol = Math.floor((viewBounds.minX - HEX_W) / HEX_W);
    const maxCol = Math.ceil((viewBounds.maxX + HEX_W) / HEX_W);

    ctx.strokeStyle = 'rgba(56, 189, 248, 0.085)';
    ctx.lineWidth = 1.1;
    ctx.beginPath();

    for (let row = minRow; row <= maxRow; row++) {
      const cy = row * HEX_H;
      const offsetX = (row & 1) !== 0 ? HEX_W * 0.5 : 0;
      for (let col = minCol; col <= maxCol; col++) {
        const cx = col * HEX_W + offsetX;
        if (cx * cx + cy * cy > (arenaRadius + HEX_RADIUS) * (arenaRadius + HEX_RADIUS)) continue;
        for (let k = 0; k < 6; k++) {
          const ang = (Math.PI / 3) * k - Math.PI / 6;
          const vx = cx + Math.cos(ang) * HEX_RADIUS;
          const vy = cy + Math.sin(ang) * HEX_RADIUS;
          if (k === 0) ctx.moveTo(vx, vy);
          else ctx.lineTo(vx, vy);
        }
        ctx.closePath();
      }
    }
    ctx.stroke();

    // 稀疏高亮六边形能量节点（强化速度感与空间参照）
    ctx.fillStyle = 'rgba(56, 189, 248, 0.075)';
    for (let row = minRow; row <= maxRow; row++) {
      const cy = row * HEX_H;
      const offsetX = (row & 1) !== 0 ? HEX_W * 0.5 : 0;
      for (let col = minCol; col <= maxCol; col++) {
        if ((((row * 73856093) ^ (col * 19349663)) & 15) !== 0) continue;
        const cx = col * HEX_W + offsetX;
        if (cx * cx + cy * cy > (arenaRadius - 60) * (arenaRadius - 60)) continue;
        ctx.beginPath();
        ctx.arc(cx, cy, 3.2, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // 同心轨道雷达刻度环与十字星脉导引线
    ctx.strokeStyle = 'rgba(226, 168, 75, 0.09)';
    ctx.lineWidth = 1.5;
    const rings = [360, 740, 1100];
    for (let i = 0; i < rings.length; i++) {
      ctx.beginPath();
      ctx.arc(0, 0, rings[i], 0, Math.PI * 2);
      ctx.stroke();
    }

    ctx.strokeStyle = 'rgba(56, 189, 248, 0.07)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(-arenaRadius, 0);
    ctx.lineTo(arenaRadius, 0);
    ctx.moveTo(0, -arenaRadius);
    ctx.lineTo(0, arenaRadius);
    ctx.stroke();

    // 竞技场中央星核徽记
    if (Math.abs(this.camX) < 600 && Math.abs(this.camY) < 600) {
      const pulse = 0.8 + 0.2 * Math.sin(elapsed * 2.2);
      ctx.save();
      ctx.strokeStyle = `rgba(226, 168, 75, ${0.2 * pulse})`;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(0, 0, 92, 0, Math.PI * 2);
      ctx.stroke();

      ctx.strokeStyle = `rgba(56, 189, 248, ${0.26 * pulse})`;
      ctx.setLineDash([12, 10]);
      ctx.beginPath();
      ctx.arc(0, 0, 62, elapsed * 0.25, elapsed * 0.25 + Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);

      ctx.fillStyle = `rgba(56, 189, 248, ${0.12 * pulse})`;
      ctx.beginPath();
      ctx.arc(0, 0, 24, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    ctx.restore();
  }

  _drawArenaBoundary(ctx, arenaRadius, elapsed) {
    const pulse = 0.82 + 0.18 * Math.sin(elapsed * 3.1);

    // 外圈冰蓝电浆光晕
    ctx.save();
    ctx.strokeStyle = `rgba(56, 189, 248, ${0.18 * pulse})`;
    ctx.lineWidth = 26;
    ctx.beginPath();
    ctx.arc(0, 0, arenaRadius + 10, 0, Math.PI * 2);
    ctx.stroke();

    // 外警戒红橙虚线环
    ctx.strokeStyle = 'rgba(244, 63, 94, 0.34)';
    ctx.lineWidth = 4;
    ctx.setLineDash([18, 16]);
    ctx.beginPath();
    ctx.arc(0, 0, arenaRadius + 24, -elapsed * 0.04, -elapsed * 0.04 + Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);

    // 主边界钛金与冰蓝能量环
    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.arc(0, 0, arenaRadius, 0, Math.PI * 2);
    ctx.stroke();

    ctx.strokeStyle = 'rgba(224, 242, 254, 0.85)';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.arc(0, 0, arenaRadius - 2, 0, Math.PI * 2);
    ctx.stroke();

    // 16 座轨道钛金力场塔（呼应封面主视觉）
    const pylonCount = 16;
    for (let i = 0; i < pylonCount; i++) {
      const ang = (i / pylonCount) * Math.PI * 2;
      const px = Math.cos(ang) * (arenaRadius + 12);
      const py = Math.sin(ang) * (arenaRadius + 12);
      ctx.save();
      ctx.translate(px, py);
      ctx.rotate(ang);
      ctx.fillStyle = '#1e293b';
      ctx.strokeStyle = '#64748b';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(-10, -16);
      ctx.lineTo(16, -11);
      ctx.lineTo(16, 11);
      ctx.lineTo(-10, 16);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = i % 2 === 0 ? '#38bdf8' : '#e2a84b';
      ctx.fillRect(-6, -7, 10, 14);
      ctx.restore();
    }

    ctx.restore();
  }

  _drawOrbs(ctx, orbs, snakes, viewBounds, elapsed) {
    let snakeMap = null;
    for (let i = 0; i < orbs.length; i++) {
      const o = orbs[i];
      if (o.dead) continue;
      if (o.x < viewBounds.minX || o.x > viewBounds.maxX || o.y < viewBounds.minY || o.y > viewBounds.maxY) {
        continue;
      }

      const pulse = 0.88 + 0.16 * Math.sin(o.phase + elapsed * 1.4);
      const r = o.r * pulse;

      // 磁吸牵引能量流线
      if (o.magnetTargetId) {
        if (!snakeMap) {
          snakeMap = new Map();
          for (let k = 0; k < snakes.length; k++) {
            if (snakes[k].alive) snakeMap.set(snakes[k].id, snakes[k]);
          }
        }
        const target = snakeMap.get(o.magnetTargetId);
        if (target) {
          ctx.strokeStyle = o.isDeathOrb ? 'rgba(253, 230, 138, 0.48)' : 'rgba(56, 189, 248, 0.34)';
          ctx.lineWidth = o.isDeathOrb ? 2.4 : 1.4;
          ctx.beginPath();
          ctx.moveTo(o.x, o.y);
          ctx.lineTo(o.x + (target.x - o.x) * 0.42, o.y + (target.y - o.y) * 0.42);
          ctx.stroke();
        }
      }

      // 外柔光晕
      ctx.globalAlpha = o.isDeathOrb ? 0.36 : 0.22;
      ctx.fillStyle = o.fill;
      ctx.beginPath();
      ctx.arc(o.x, o.y, r * (o.isDeathOrb ? 2.35 : 1.95), 0, Math.PI * 2);
      ctx.fill();

      // 主光体
      ctx.globalAlpha = 0.96;
      ctx.fillStyle = o.fill;
      ctx.beginPath();
      ctx.arc(o.x, o.y, r, 0, Math.PI * 2);
      ctx.fill();

      // 晶体高光核心
      ctx.fillStyle = o.core || '#ffffff';
      ctx.beginPath();
      ctx.arc(o.x - r * 0.2, o.y - r * 0.2, r * 0.48, 0, Math.PI * 2);
      ctx.fill();

      // 击杀爆落的高能光河十字星芒
      if (o.isDeathOrb) {
        ctx.strokeStyle = 'rgba(255, 251, 235, 0.72)';
        ctx.lineWidth = 1.25;
        const starLen = r * 1.45;
        ctx.beginPath();
        ctx.moveTo(o.x - starLen, o.y);
        ctx.lineTo(o.x + starLen, o.y);
        ctx.moveTo(o.x, o.y - starLen);
        ctx.lineTo(o.x, o.y + starLen);
        ctx.stroke();
      }
    }
    ctx.globalAlpha = 1;
  }

  _drawSnake(ctx, snake, viewBounds, elapsed) {
    const segs = snake.segments;
    if (!segs || segs.length === 0) return;

    // 快速视口粗裁剪（检查头、中、尾与若干采样点）
    let visible = false;
    const checkStep = Math.max(1, Math.floor(segs.length / 10));
    const pad = snake.radius * 3 + 40;
    for (let i = 0; i < segs.length; i += checkStep) {
      const p = segs[i];
      if (
        p.x >= viewBounds.minX - pad &&
        p.x <= viewBounds.maxX + pad &&
        p.y >= viewBounds.minY - pad &&
        p.y <= viewBounds.maxY + pad
      ) {
        visible = true;
        break;
      }
    }
    if (!visible) return;

    const skin = snake.skin;
    const baseR = snake.radius;
    const isPhased = snake.spawnShield > 0;

    ctx.save();
    if (isPhased) {
      ctx.globalAlpha = 0.72 + 0.2 * Math.sin(elapsed * 16);
    }

    // 超频冲刺能量尾流光带
    if (snake.boosting && segs.length >= 3) {
      ctx.save();
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.strokeStyle = skin.core;
      ctx.globalAlpha = (isPhased ? 0.2 : 0.28) + 0.08 * Math.sin(elapsed * 22);
      ctx.lineWidth = baseR * 2.55;
      ctx.beginPath();
      const trailEnd = Math.min(segs.length, 32);
      for (let i = 0; i < trailEnd; i++) {
        if (i === 0) ctx.moveTo(segs[i].x, segs[i].y);
        else ctx.lineTo(segs[i].x, segs[i].y);
      }
      ctx.stroke();
      ctx.restore();
    }

    // 由尾向头逐节绘制金属关节鳞甲 + 能量导环 + 发光背鳍
    const total = segs.length;
    for (let i = total - 1; i >= 1; i--) {
      const cur = segs[i];
      if (
        cur.x < viewBounds.minX - 60 ||
        cur.x > viewBounds.maxX + 60 ||
        cur.y < viewBounds.minY - 60 ||
        cur.y > viewBounds.maxY + 60
      ) {
        continue;
      }

      const prev = segs[i - 1];
      const ang = Math.atan2(prev.y - cur.y, prev.x - cur.x);
      const tailFactor = i > total - 7 ? clamp((total - i) / 7, 0.36, 1) : 1;
      const r = baseR * tailFactor;

      ctx.save();
      ctx.translate(cur.x, cur.y);
      ctx.rotate(ang);

      // 1) 底部暗影与关节能量环
      ctx.fillStyle = 'rgba(4, 7, 13, 0.55)';
      ctx.beginPath();
      ctx.ellipse(-1.5, 2.5, r * 1.06, r * 0.96, 0, 0, Math.PI * 2);
      ctx.fill();

      // 发光关节核心环
      ctx.fillStyle = skin.core;
      ctx.globalAlpha = snake.boosting ? 0.92 : 0.62;
      ctx.beginPath();
      ctx.ellipse(r * 0.32, 0, r * 0.42, r * 0.86, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = isPhased ? 0.78 : 1;

      // 2) 金属装甲鳞片主体
      const plateW = r * 1.02;
      const plateH = r * 0.96;
      ctx.fillStyle = i % 2 === 0 ? skin.primary : skin.dark;
      ctx.strokeStyle = 'rgba(7, 11, 18, 0.82)';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(plateW * 0.78, -plateH * 0.62);
      ctx.lineTo(plateW * 0.15, -plateH);
      ctx.lineTo(-plateW * 0.82, -plateH * 0.72);
      ctx.lineTo(-plateW * 0.96, 0);
      ctx.lineTo(-plateW * 0.82, plateH * 0.72);
      ctx.lineTo(plateW * 0.15, plateH);
      ctx.lineTo(plateW * 0.78, plateH * 0.62);
      ctx.lineTo(plateW * 1.02, 0);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // 3) 金属高光倒角脊线与机型涂装纹饰
      ctx.fillStyle = skin.secondary;
      ctx.globalAlpha = i % 2 === 0 ? 0.56 : 0.32;
      ctx.beginPath();
      ctx.moveTo(plateW * 0.72, -plateH * 0.25);
      ctx.lineTo(-plateW * 0.48, -plateH * 0.45);
      ctx.lineTo(-plateW * 0.62, -plateH * 0.12);
      ctx.lineTo(plateW * 0.62, 0);
      ctx.closePath();
      ctx.fill();

      if (skin.pattern === 'chevron' && i % 3 === 0) {
        ctx.strokeStyle = skin.core;
        ctx.globalAlpha = 0.72;
        ctx.lineWidth = Math.max(1.3, r * 0.13);
        ctx.beginPath();
        ctx.moveTo(-plateW * 0.3, -plateH * 0.56);
        ctx.lineTo(plateW * 0.35, 0);
        ctx.lineTo(-plateW * 0.3, plateH * 0.56);
        ctx.stroke();
      } else if (skin.pattern === 'hex' && i % 3 === 0) {
        ctx.fillStyle = skin.core;
        ctx.globalAlpha = 0.65;
        ctx.beginPath();
        ctx.arc(0, 0, r * 0.26, 0, Math.PI * 2);
        ctx.fill();
      } else if (skin.pattern === 'stream' && i % 2 === 0) {
        ctx.strokeStyle = skin.spine;
        ctx.globalAlpha = 0.68;
        ctx.lineWidth = Math.max(1.2, r * 0.11);
        ctx.beginPath();
        ctx.moveTo(-plateW * 0.55, 0);
        ctx.lineTo(plateW * 0.52, 0);
        ctx.stroke();
      }

      // 4) 发光晶体背脊鳍片（间隔鳞甲突出一对，超频时炫亮伸展）
      if (i % 2 === 0 && i < total - 2) {
        const finLen = r * (snake.boosting ? 1.52 : 1.18);
        const finSweep = -r * 0.92;
        ctx.globalAlpha = snake.boosting ? 0.95 : 0.78;
        ctx.fillStyle = skin.spine;
        ctx.beginPath();
        ctx.moveTo(r * 0.22, -r * 0.68);
        ctx.lineTo(finSweep, -finLen);
        ctx.lineTo(-r * 0.35, -r * 0.56);
        ctx.closePath();
        ctx.fill();

        ctx.beginPath();
        ctx.moveTo(r * 0.22, r * 0.68);
        ctx.lineTo(finSweep, finLen);
        ctx.lineTo(-r * 0.35, r * 0.56);
        ctx.closePath();
        ctx.fill();
      }

      ctx.restore();
    }

    // 尾部喷射尾刃
    if (total >= 2) {
      const tail = segs[total - 1];
      const beforeTail = segs[total - 2];
      const tailAng = Math.atan2(tail.y - beforeTail.y, tail.x - beforeTail.x);
      ctx.save();
      ctx.translate(tail.x, tail.y);
      ctx.rotate(tailAng);
      ctx.fillStyle = skin.core;
      ctx.globalAlpha = snake.boosting ? 0.95 : 0.72;
      ctx.beginPath();
      ctx.moveTo(0, -baseR * 0.36);
      ctx.lineTo(baseR * (snake.boosting ? 1.85 : 1.1), 0);
      ctx.lineTo(0, baseR * 0.36);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }

    // 绘制装甲蛇头
    this._drawSnakeHead(ctx, snake, elapsed);

    // 击杀瞬时相位护盾 / 出生护盾力场光环
    if (snake.shieldTimer > 0 || snake.spawnShield > 0) {
      const isKillShield = snake.shieldTimer > 0;
      const frac = isKillShield ? clamp(snake.shieldTimer / 1.5, 0, 1) : clamp(snake.spawnShield / 2.0, 0, 1);
      const shieldColor = isKillShield ? '#fde68a' : '#38bdf8';
      const shieldGlow = isKillShield ? 'rgba(253, 230, 138, 0.22)' : 'rgba(56, 189, 248, 0.18)';
      const sr = baseR * 1.95;

      ctx.save();
      ctx.translate(snake.x, snake.y);
      ctx.fillStyle = shieldGlow;
      ctx.beginPath();
      ctx.arc(0, 0, sr, 0, Math.PI * 2);
      ctx.fill();

      ctx.strokeStyle = shieldColor;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(0, 0, sr, -Math.PI * 0.5, -Math.PI * 0.5 + Math.PI * 2 * frac);
      ctx.stroke();

      // 旋转六角相位晶环
      ctx.strokeStyle = isKillShield ? 'rgba(45, 212, 191, 0.65)' : 'rgba(125, 211, 252, 0.55)';
      ctx.lineWidth = 1.4;
      ctx.rotate(elapsed * 2.8);
      ctx.beginPath();
      for (let k = 0; k < 6; k++) {
        const a = (k / 6) * Math.PI * 2;
        const x = Math.cos(a) * (sr * 0.84);
        const y = Math.sin(a) * (sr * 0.84);
        if (k === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.closePath();
      ctx.stroke();
      ctx.restore();
    }

    // #1 榜首黄金王冠
    if (snake.isLeader) {
      this._drawLeaderCrown(ctx, snake.x, snake.y - baseR - 20, baseR, elapsed);
    }

    // 宿敌简洁名牌与长度标尺
    if (!snake.isPlayer) {
      ctx.save();
      ctx.font = '600 12px Inter, system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      const label = `${snake.name} · ${Math.floor(snake.mass)}`;
      const labelY = snake.y - baseR - (snake.isLeader ? 36 : 16);
      const tw = ctx.measureText(label).width + 14;
      ctx.fillStyle = 'rgba(11, 15, 23, 0.72)';
      this._roundRect(ctx, snake.x - tw * 0.5, labelY - 10, tw, 20, 9);
      ctx.fill();
      ctx.strokeStyle = snake.isLeader ? 'rgba(226, 168, 75, 0.65)' : 'rgba(148, 163, 184, 0.28)';
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.fillStyle = snake.isLeader ? '#fde68a' : '#e2e8f0';
      ctx.fillText(label, snake.x, labelY + 0.5);
      ctx.restore();
    }

    ctx.restore();
  }

  _drawSnakeHead(ctx, snake, elapsed) {
    const skin = snake.skin;
    const r = snake.radius * 1.16;
    const steerDelta = clamp(normAngle(snake.targetAngle - snake.angle), -0.8, 0.8);

    ctx.save();
    ctx.translate(snake.x, snake.y);
    ctx.rotate(snake.angle);

    // 冲刺光晕
    if (snake.boosting) {
      ctx.fillStyle = skin.core;
      ctx.globalAlpha = 0.25 + 0.1 * Math.sin(elapsed * 24);
      ctx.beginPath();
      ctx.arc(r * 0.2, 0, r * 1.65, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = 1;
    }

    // 两侧后掠机甲颊翼
    ctx.fillStyle = skin.spine;
    ctx.beginPath();
    ctx.moveTo(-r * 0.15, -r * 0.78);
    ctx.lineTo(-r * 1.42, -r * 1.38);
    ctx.lineTo(-r * 0.72, -r * 0.42);
    ctx.closePath();
    ctx.fill();

    ctx.beginPath();
    ctx.moveTo(-r * 0.15, r * 0.78);
    ctx.lineTo(-r * 1.42, r * 1.38);
    ctx.lineTo(-r * 0.72, r * 0.42);
    ctx.closePath();
    ctx.fill();

    // 装甲龙头轮廓（多边形硬核机甲切割面）
    ctx.fillStyle = skin.primary;
    ctx.strokeStyle = '#070b12';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.moveTo(r * 1.42, 0);
    ctx.lineTo(r * 0.82, -r * 0.72);
    ctx.lineTo(-r * 0.28, -r * 0.98);
    ctx.lineTo(-r * 0.95, -r * 0.66);
    ctx.lineTo(-r * 1.05, 0);
    ctx.lineTo(-r * 0.95, r * 0.66);
    ctx.lineTo(-r * 0.28, r * 0.98);
    ctx.lineTo(r * 0.82, r * 0.72);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // 额冠金属高光脊与星脉核心纹
    ctx.fillStyle = skin.secondary;
    ctx.globalAlpha = 0.72;
    ctx.beginPath();
    ctx.moveTo(r * 1.15, 0);
    ctx.lineTo(r * 0.28, -r * 0.36);
    ctx.lineTo(-r * 0.65, -r * 0.28);
    ctx.lineTo(-r * 0.45, 0);
    ctx.lineTo(-r * 0.65, r * 0.28);
    ctx.lineTo(r * 0.28, r * 0.36);
    ctx.closePath();
    ctx.fill();
    ctx.globalAlpha = 1;

    ctx.strokeStyle = skin.core;
    ctx.lineWidth = Math.max(1.5, r * 0.12);
    ctx.beginPath();
    ctx.moveTo(r * 0.68, 0);
    ctx.lineTo(-r * 0.2, -r * 0.22);
    ctx.lineTo(-r * 0.62, 0);
    ctx.lineTo(-r * 0.2, r * 0.22);
    ctx.closePath();
    ctx.stroke();

    // 方向感知发光双瞳（微微朝目标转向偏移）
    const eyeX = r * 0.42;
    const eyeY = r * 0.44;
    const eyeR = Math.max(3.2, r * 0.23);
    const pupilShiftX = Math.cos(steerDelta) * eyeR * 0.28;
    const pupilShiftY = Math.sin(steerDelta) * eyeR * 0.35;

    for (const sign of [-1, 1]) {
      const cy = sign * eyeY;
      ctx.fillStyle = '#070b12';
      ctx.beginPath();
      ctx.ellipse(eyeX, cy, eyeR * 1.25, eyeR * 0.88, sign * -0.25, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = skin.eye || '#e0f2fe';
      ctx.beginPath();
      ctx.arc(eyeX + pupilShiftX, cy + pupilShiftY, eyeR * 0.68, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(eyeX + pupilShiftX + eyeR * 0.16, cy + pupilShiftY - eyeR * 0.12, eyeR * 0.28, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.restore();
  }

  _drawLeaderCrown(ctx, x, y, baseR, elapsed) {
    const bob = Math.sin(elapsed * 4.2) * 3;
    const s = clamp(baseR / 15, 0.85, 1.45);
    ctx.save();
    ctx.translate(x, y + bob);
    ctx.scale(s, s);

    // 柔和金光背晕
    ctx.fillStyle = 'rgba(226, 168, 75, 0.26)';
    ctx.beginPath();
    ctx.arc(0, 0, 16, 0, Math.PI * 2);
    ctx.fill();

    // 黄金王冠本体
    ctx.fillStyle = '#e2a84b';
    ctx.strokeStyle = '#fef3c7';
    ctx.lineWidth = 1.3;
    ctx.beginPath();
    ctx.moveTo(-10, 6);
    ctx.lineTo(-12, -5);
    ctx.lineTo(-5, 0);
    ctx.lineTo(0, -8);
    ctx.lineTo(5, 0);
    ctx.lineTo(12, -5);
    ctx.lineTo(10, 6);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#38bdf8';
    ctx.beginPath();
    ctx.arc(0, 1.5, 2.1, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  _drawShockwaves(ctx, shockwaves) {
    for (let i = 0; i < shockwaves.length; i++) {
      const w = shockwaves[i];
      const alpha = clamp(w.life / w.maxLife, 0, 1);
      ctx.save();
      ctx.globalAlpha = alpha * 0.82;
      ctx.strokeStyle = w.color || '#38bdf8';
      ctx.lineWidth = 3 + alpha * 6;
      ctx.beginPath();
      ctx.arc(w.x, w.y, w.r, 0, Math.PI * 2);
      ctx.stroke();

      ctx.globalAlpha = alpha * 0.52;
      ctx.strokeStyle = w.secondary || '#fde68a';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(w.x, w.y, w.r * 0.72, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }
  }

  _drawParticles(ctx, particles) {
    for (let i = 0; i < particles.length; i++) {
      const p = particles[i];
      const alpha = clamp(p.life / p.maxLife, 0, 1);
      ctx.globalAlpha = alpha;
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.r * (0.45 + 0.55 * alpha), 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  _drawFloatingTexts(ctx, texts) {
    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (let i = 0; i < texts.length; i++) {
      const f = texts[i];
      const alpha = clamp(f.life / (f.maxLife * 0.45), 0, 1);
      ctx.globalAlpha = alpha;
      ctx.font = `700 ${f.size || 18}px Inter, system-ui, sans-serif`;
      ctx.strokeStyle = 'rgba(7, 11, 18, 0.88)';
      ctx.lineWidth = 4;
      ctx.strokeText(f.text, f.x, f.y);
      ctx.fillStyle = f.color || '#fde68a';
      ctx.fillText(f.text, f.x, f.y);
    }
    ctx.restore();
  }

  _drawBoundaryWarningVignette(ctx, w, h, player, arenaRadius, elapsed) {
    const distToWall = arenaRadius - Math.hypot(player.x, player.y);
    if (distToWall > 220) return;
    const urgency = clamp(1 - distToWall / 220, 0, 1);
    const pulse = 0.65 + 0.35 * Math.sin(elapsed * 12);
    const alpha = urgency * 0.38 * pulse;
    const grad = ctx.createRadialGradient(w * 0.5, h * 0.5, Math.min(w, h) * 0.3, w * 0.5, h * 0.5, Math.max(w, h) * 0.72);
    grad.addColorStop(0, 'rgba(244, 63, 94, 0)');
    grad.addColorStop(1, `rgba(244, 63, 94, ${alpha.toFixed(3)})`);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);
  }

  _drawKillBanners(ctx, w, banners) {
    if (!banners || banners.length === 0) return;
    const b = banners[banners.length - 1];
    const ratio = clamp(b.life / b.maxLife, 0, 1);
    const fadeIn = clamp((1 - ratio) / 0.12, 0, 1);
    const fadeOut = clamp(ratio / 0.22, 0, 1);
    const alpha = Math.min(fadeIn, fadeOut);
    const y = 78 + (1 - fadeIn) * -14;
    const boxW = Math.min(w - 28, 390);
    const boxH = 54;
    const x = (w - boxW) * 0.5;

    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.fillStyle = 'rgba(11, 15, 23, 0.86)';
    this._roundRect(ctx, x, y, boxW, boxH, 14);
    ctx.fill();

    ctx.strokeStyle = b.color || '#e2a84b';
    ctx.lineWidth = 1.6;
    ctx.stroke();

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '800 17px Inter, system-ui, sans-serif';
    ctx.fillStyle = b.color || '#fde68a';
    ctx.fillText(b.title, w * 0.5, y + 20);

    ctx.font = '500 12px Inter, system-ui, sans-serif';
    ctx.fillStyle = '#cbd5e1';
    ctx.fillText(b.sub || '', w * 0.5, y + 39);
    ctx.restore();
  }

  _drawMinimap(ctx, w, h, snapshot, elapsed) {
    const compact = w < 640;
    const mapR = compact ? 48 : 66;
    const padX = compact ? 14 : 20;
    const padY = compact ? 20 : 20;
    const cx = padX + mapR;
    const cy = h - padY - mapR;
    const scale = (mapR - 5) / (snapshot.arenaRadius || 1300);

    ctx.save();

    // 雷达圆盘玻璃底板
    ctx.fillStyle = 'rgba(11, 15, 23, 0.78)';
    ctx.beginPath();
    ctx.arc(cx, cy, mapR, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = 'rgba(56, 189, 248, 0.45)';
    ctx.lineWidth = 1.8;
    ctx.stroke();

    // 内圈刻度与十字线
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.16)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(cx, cy, mapR * 0.5, 0, Math.PI * 2);
    ctx.moveTo(cx - mapR + 5, cy);
    ctx.lineTo(cx + mapR - 5, cy);
    ctx.moveTo(cx, cy - mapR + 5);
    ctx.lineTo(cx, cy + mapR - 5);
    ctx.stroke();

    // 雷达扫描扇面微光
    const sweepAng = (elapsed * 1.1) % (Math.PI * 2);
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.24)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(cx + Math.cos(sweepAng) * (mapR - 4), cy + Math.sin(sweepAng) * (mapR - 4));
    ctx.stroke();

    // 能量光河爆发信标（脉冲金环）
    const markers = snapshot.burstMarkers || [];
    for (let i = 0; i < markers.length; i++) {
      const m = markers[i];
      const mx = cx + m.x * scale;
      const my = cy + m.y * scale;
      const alpha = clamp(m.life / m.maxLife, 0, 1);
      const pulseR = 3 + ((elapsed * 12 + i * 3) % 7);
      ctx.strokeStyle = `rgba(253, 230, 138, ${(alpha * 0.85).toFixed(2)})`;
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.arc(mx, my, pulseR, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Top-3 巨蛇集合
    const lb = snapshot.leaderboard || [];
    const top3Rank = new Map();
    for (let i = 0; i < Math.min(3, lb.length); i++) {
      top3Rank.set(lb[i].id, i + 1);
    }

    // 宿敌点与前 3 王冠巨蛇标点
    const snakes = snapshot.snakes || [];
    let playerSnake = null;
    for (let i = 0; i < snakes.length; i++) {
      const s = snakes[i];
      if (!s.alive) continue;
      if (s.isPlayer) {
        playerSnake = s;
        continue;
      }
      const sx = cx + s.x * scale;
      const sy = cy + s.y * scale;
      const topRank = top3Rank.get(s.id);
      if (topRank === 1) {
        // #1 黄金王冠图标
        ctx.fillStyle = '#fde68a';
        ctx.beginPath();
        ctx.moveTo(sx - 4.5, sy + 2.5);
        ctx.lineTo(sx - 5.5, sy - 3);
        ctx.lineTo(sx - 2, sy - 0.5);
        ctx.lineTo(sx, sy - 4.5);
        ctx.lineTo(sx + 2, sy - 0.5);
        ctx.lineTo(sx + 5.5, sy - 3);
        ctx.lineTo(sx + 4.5, sy + 2.5);
        ctx.closePath();
        ctx.fill();
      } else if (topRank) {
        // #2 / #3 巨蛇亮色圆点
        ctx.fillStyle = topRank === 2 ? '#e2a84b' : '#2dd4bf';
        ctx.beginPath();
        ctx.arc(sx, sy, 3.2, 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.fillStyle = 'rgba(148, 163, 184, 0.58)';
        ctx.beginPath();
        ctx.arc(sx, sy, 1.9, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // 玩家自身方向箭头与脉冲环
    if (playerSnake) {
      const px = cx + playerSnake.x * scale;
      const py = cy + playerSnake.y * scale;
      const ringR = 5.5 + Math.sin(elapsed * 7) * 1.4;
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.72)';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.arc(px, py, ringR, 0, Math.PI * 2);
      ctx.stroke();

      ctx.save();
      ctx.translate(px, py);
      ctx.rotate(playerSnake.angle);
      ctx.fillStyle = '#38bdf8';
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(5.2, 0);
      ctx.lineTo(-3.6, -3.5);
      ctx.lineTo(-2, 0);
      ctx.lineTo(-3.6, 3.5);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }

    ctx.restore();
  }

  _drawTouchPad(ctx, pad) {
    ctx.save();
    const r = pad.radius || 52;
    ctx.fillStyle = 'rgba(11, 15, 23, 0.36)';
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.52)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(pad.originX, pad.originY, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.strokeStyle = 'rgba(226, 168, 75, 0.45)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(pad.originX, pad.originY);
    ctx.lineTo(pad.knobX, pad.knobY);
    ctx.stroke();

    ctx.fillStyle = 'rgba(56, 189, 248, 0.85)';
    ctx.beginPath();
    ctx.arc(pad.knobX, pad.knobY, 18, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#e0f2fe';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.restore();
  }

  _roundRect(ctx, x, y, w, h, r) {
    const rr = Math.min(r, w * 0.5, h * 0.5);
    ctx.beginPath();
    ctx.moveTo(x + rr, y);
    ctx.lineTo(x + w - rr, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + rr);
    ctx.lineTo(x + w, y + h - rr);
    ctx.quadraticCurveTo(x + w, y + h, x + w - rr, y + h);
    ctx.lineTo(x + rr, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - rr);
    ctx.lineTo(x, y + rr);
    ctx.quadraticCurveTo(x, y, x + rr, y);
    ctx.closePath();
  }
}
