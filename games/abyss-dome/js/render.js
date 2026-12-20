import { roundedRect } from '../../../shared/canvas-path.js';
// 60fps Canvas 2D cross-section renderer for Abyss Dome (穹渊矿卫 · ABYSS DOME).
// Node-safe (no top-level DOM access); styled in Orbital Titanium (deep obsidian + brass gold + ice cyan).

import {
  DOMES,
  ORE_SPECS,
  ORE_TYPE,
  STRATA,
  TILE_TYPE,
  WORLD,
  getStratumForRow,
} from './data.js';
import { PHASES } from './engine.js';

function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}

export class AbyssDomeRenderer {
  constructor(canvas = null) {
    this.canvas = canvas;
    this.ctx = canvas ? canvas.getContext('2d') : null;
    this.width = canvas ? canvas.width : 900;
    this.height = canvas ? canvas.height : 600;
    this.dpr = 1;
    this.cameraX = 0;
    this.scale = 1;
    this.stars = this._buildStarfield();
    this.reducedMotion = false;
  }

  _buildStarfield() {
    const stars = [];
    let s = 133742;
    const rand = () => {
      s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
      return s / 4294967296;
    };
    for (let i = 0; i < 110; i += 1) {
      stars.push({
        x: rand() * WORLD.WIDTH,
        y: WORLD.SKY_TOP_Y + rand() * 395,
        r: 0.7 + rand() * 1.7,
        phase: rand() * Math.PI * 2,
        tint: rand() < 0.25 ? '#7dd3fc' : rand() < 0.4 ? '#fde68a' : '#e2e8f0',
      });
    }
    return stars;
  }

  setReducedMotion(flag) {
    this.reducedMotion = Boolean(flag);
  }

  resize(cssWidth, cssHeight, dpr = 1) {
    if (!this.canvas) return;
    this.dpr = clamp(dpr || 1, 1, 2);
    this.width = Math.max(320, Math.floor(cssWidth));
    this.height = Math.max(280, Math.floor(cssHeight));
    this.canvas.width = Math.floor(this.width * this.dpr);
    this.canvas.height = Math.floor(this.height * this.dpr);
  }

  screenToWorld(screenX, screenY, game) {
    const worldX = screenX / this.scale + this.cameraX;
    const worldY = screenY / this.scale + game.cameraY;
    return { x: worldX, y: worldY };
  }

  render(game) {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const w = this.width;
    const h = this.height;

    // Responsive camera scale: full width on desktop & defense, legible zoom-pan on narrow mobile mining
    const fitWidthScale = w / WORLD.WIDTH;
    if (game.phase === PHASES.DEFENSE) {
      this.scale = Math.max(fitWidthScale, Math.min(1.12, h / 460));
      const viewW = w / this.scale;
      this.cameraX = clamp(WORLD.DOME_X - viewW / 2, 0, Math.max(0, WORLD.WIDTH - viewW));
    } else {
      const targetScale = w < 640 ? Math.max(fitWidthScale, 0.78) : fitWidthScale;
      this.scale = targetScale;
      const viewW = w / this.scale;
      const desiredCamX = game.miner.x - viewW / 2;
      const clampedCamX = clamp(desiredCamX, 0, Math.max(0, WORLD.WIDTH - viewW));
      this.cameraX += (clampedCamX - this.cameraX) * 0.2;
    }

    const shake = this.reducedMotion ? 0 : game.screenShake;
    const shakeX = shake > 0.1 ? (Math.sin(game.elapsed * 65) * shake) : 0;
    const shakeY = shake > 0.1 ? (Math.cos(game.elapsed * 58) * shake) : 0;

    ctx.save();
    ctx.scale(this.dpr, this.dpr);

    // Clear outer backdrop
    ctx.fillStyle = '#070a10';
    ctx.fillRect(0, 0, w, h);

    // Apply world camera transform
    ctx.save();
    ctx.scale(this.scale, this.scale);
    ctx.translate(-this.cameraX + shakeX, -game.cameraY + shakeY);

    const viewTop = game.cameraY - 40;
    const viewBottom = game.cameraY + h / this.scale + 40;

    this._drawSpaceSky(ctx, game, viewTop);
    this._drawUndergroundBackdrop(ctx, game, viewTop, viewBottom);
    this._drawMagneticShaft(ctx, game, viewTop, viewBottom);
    this._drawTiles(ctx, game, viewTop, viewBottom);
    this._drawAsteroidSurfaceCrest(ctx);
    this._drawLooseOres(ctx, game);
    this._drawDrones(ctx, game);
    this._drawMiner(ctx, game);
    this._drawDome(ctx, game);
    this._drawWeapons(ctx, game);
    this._drawEnemies(ctx, game);
    this._drawProjectiles(ctx, game);
    this._drawExplosionsAndEffects(ctx, game);
    this._drawParticles(ctx, game);
    this._drawFloatingTexts(ctx, game);

    ctx.restore();

    // Screen-space subtle Boss HP overlay during Wave 10+ Boss fights
    const boss = game.getBoss();
    if (boss) {
      this._drawBossBar(ctx, boss, w);
    }

    // Subtle in-canvas defense readiness / warning strip
    if (game.phase === PHASES.DEFENSE && game.domeReadyDelay > 0) {
      ctx.fillStyle = 'rgba(11, 15, 23, 0.78)';
      ctx.fillRect(w / 2 - 115, 16, 230, 30);
      ctx.strokeStyle = '#fb923c';
      ctx.lineWidth = 1.5;
      ctx.strokeRect(w / 2 - 115, 16, 230, 30);
      ctx.fillStyle = '#fde68a';
      ctx.font = '700 13px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(`紧急归位中 · 主炮解锁 ${game.domeReadyDelay.toFixed(1)}s`, w / 2, 36);
    }

    ctx.restore();
  }

  _drawSpaceSky(ctx, game, viewTop) {
    if (viewTop > 40) return;
    const grad = ctx.createLinearGradient(0, WORLD.SKY_TOP_Y - 60, 0, 10);
    grad.addColorStop(0, '#05080f');
    grad.addColorStop(0.62, '#102044');
    grad.addColorStop(1, '#406e86');
    ctx.fillStyle = grad;
    ctx.fillRect(-100, WORLD.SKY_TOP_Y - 120, WORLD.WIDTH + 200, Math.abs(WORLD.SKY_TOP_Y) + 140);

    // Subtle horizon glow (ice cyan + muted amber, zero purple)
    const horizon = ctx.createRadialGradient(WORLD.DOME_X, -20, 20, WORLD.DOME_X, -20, 390);
    horizon.addColorStop(0, 'rgba(56, 189, 248, 0.16)');
    horizon.addColorStop(0.55, 'rgba(226, 168, 75, 0.06)');
    horizon.addColorStop(1, 'rgba(11, 15, 23, 0)');
    ctx.fillStyle = horizon;
    ctx.fillRect(0, WORLD.SKY_TOP_Y, WORLD.WIDTH, Math.abs(WORLD.SKY_TOP_Y) + 10);

    // Starfield
    for (const st of this.stars) {
      const twinkle = this.reducedMotion ? 0.75 : (0.5 + 0.5 * Math.sin(game.elapsed * 2.2 + st.phase));
      ctx.globalAlpha = 0.35 + twinkle * 0.65;
      ctx.fillStyle = st.tint;
      ctx.beginPath();
      ctx.arc(st.x, st.y, st.r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;

    // A ringed moon and two rocky ridges frame the shaft without masking shots.
    ctx.save();
    ctx.translate(WORLD.DOME_X - 216, -86);
    const moon = ctx.createLinearGradient(-30, -30, 20, 24);
    moon.addColorStop(0, '#9ce3ed');
    moon.addColorStop(0.45, '#5288a3');
    moon.addColorStop(1, '#264566');
    ctx.fillStyle = moon;
    ctx.beginPath();
    ctx.arc(0, 0, 31, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.strokeStyle = '#aad9e2a8';
    ctx.lineWidth = 2;
    ctx.ellipse(0, 0, 51, 8, -.36, 0, Math.PI);
    ctx.stroke();
    ctx.restore();
    for (let layer = 0; layer < 2; layer++) {
      ctx.fillStyle = layer ? '#13253b' : '#233f59';
      ctx.beginPath();
      ctx.moveTo(0, 0);
      for (let x = 0; x <= WORLD.WIDTH + 24; x += 24) {
        const t = x + layer * 91;
        const peak = 30 + 16 * Math.sin(t / 61) + 10 * Math.cos(t / 17);
        ctx.lineTo(x, -peak * (layer ? .53 : 1));
      }
      ctx.lineTo(WORLD.WIDTH, 0);
      ctx.fill();
    }

    // Subtle orbital radar range rings during Defense
    if (game.phase === PHASES.DEFENSE) {
      ctx.save();
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.1)';
      ctx.lineWidth = 1;
      for (const rad of [150, 260, 370]) {
        ctx.beginPath();
        ctx.arc(WORLD.DOME_X, -20, rad, Math.PI, 0);
        ctx.stroke();
      }
      ctx.restore();
    }
  }

  _drawUndergroundBackdrop(ctx, game, viewTop, viewBottom) {
    const startY = Math.max(0, viewTop);
    const endY = Math.min(WORLD.HEIGHT, viewBottom);
    if (endY <= 0) return;

    for (const s of STRATA) {
      const y1 = s.rowStart * WORLD.TILE;
      const y2 = (s.rowEnd + 1) * WORLD.TILE;
      if (y2 < startY || y1 > endY) continue;
      ctx.fillStyle = s.bgFill;
      ctx.fillRect(0, y1, WORLD.WIDTH, y2 - y1);

      // Stratum horizontal divider line & faint engraved label
      if (s.rowStart > 0) {
        ctx.strokeStyle = 'rgba(226, 168, 75, 0.16)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(0, y1);
        ctx.lineTo(WORLD.WIDTH, y1);
        ctx.stroke();
      }
      ctx.fillStyle = 'rgba(148, 163, 184, 0.25)';
      ctx.font = '700 10px ui-monospace, monospace';
      ctx.textAlign = 'left';
      ctx.fillText(`DEPTH ${(s.rowStart + 1) * 10}M · ${s.name}`, 12, y1 + 14);
    }
  }

  _drawMagneticShaft(ctx, game, viewTop, viewBottom) {
    const col = WORLD.SHAFT_COL;
    const x = col * WORLD.TILE;
    const tile = WORLD.TILE;
    const shaftStats = game.getUpgradeStats('shaft');
    const glowW = Math.min(shaftStats.magnetWidth, tile + 14);
    const offset = (game.elapsed * (this.reducedMotion ? 0 : 72)) % 24;

    for (let r = 0; r < WORLD.ROWS; r += 1) {
      const y = r * tile;
      if (y + tile < viewTop || y > viewBottom) continue;
      if (game.grid[r][col].type !== TILE_TYPE.EMPTY) continue;

      // Magnetic energy core strip
      const grad = ctx.createLinearGradient(x - 4, y, x + tile + 4, y);
      grad.addColorStop(0, 'rgba(56, 189, 248, 0.02)');
      grad.addColorStop(0.5, 'rgba(56, 189, 248, 0.18)');
      grad.addColorStop(1, 'rgba(56, 189, 248, 0.02)');
      ctx.fillStyle = grad;
      ctx.fillRect(WORLD.DOME_X - glowW / 2, y, glowW, tile);

      // Brass girder guide rails flanking central shaft
      ctx.strokeStyle = 'rgba(226, 168, 75, 0.55)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(x + 2, y);
      ctx.lineTo(x + 2, y + tile);
      ctx.moveTo(x + tile - 2, y);
      ctx.lineTo(x + tile - 2, y + tile);
      ctx.stroke();

      // Ascending cyan magnetic lift chevrons
      const cy = y + tile - ((r * tile + offset) % tile);
      ctx.strokeStyle = 'rgba(125, 211, 252, 0.55)';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(WORLD.DOME_X - 7, cy + 4);
      ctx.lineTo(WORLD.DOME_X, cy - 3);
      ctx.lineTo(WORLD.DOME_X + 7, cy + 4);
      ctx.stroke();
    }
  }

  _drawTiles(ctx, game, viewTop, viewBottom) {
    const T = WORLD.TILE;
    const minR = clamp(Math.floor(viewTop / T), 0, WORLD.ROWS - 1);
    const maxR = clamp(Math.ceil(viewBottom / T), 0, WORLD.ROWS - 1);

    for (let r = minR; r <= maxR; r += 1) {
      const stratum = getStratumForRow(r);
      for (let c = 0; c < WORLD.COLS; c += 1) {
        const tile = game.grid[r][c];
        if (tile.type === TILE_TYPE.EMPTY) continue;

        const x = c * T;
        const y = r * T;

        if (!tile.visible) {
          // Deep fogged stone
          ctx.fillStyle = stratum.fillDark;
          ctx.fillRect(x, y, T, T);
          ctx.fillStyle = 'rgba(5, 8, 15, 0.52)';
          ctx.fillRect(x, y, T, T);

          // Seismic Sonar X-Ray Silhouette through solid rock!
          if (tile.sonarTimer > 0) {
            this._drawSonarSilhouette(ctx, tile, x, y, T, game.elapsed);
          }
          continue;
        }

        // Visible rock / bedrock / relic vault
        if (tile.type === TILE_TYPE.BEDROCK) {
          ctx.fillStyle = '#1e293b';
          ctx.fillRect(x, y, T, T);
          ctx.strokeStyle = '#64748b';
          ctx.lineWidth = 1.5;
          ctx.strokeRect(x + 2, y + 2, T - 4, T - 4);
          // Brass reinforcement rivets
          ctx.fillStyle = '#e2a84b';
          ctx.fillRect(x + 5, y + 5, 3, 3);
          ctx.fillRect(x + T - 8, y + 5, 3, 3);
          continue;
        }

        // Base rock bevel
        ctx.fillStyle = tile.variant % 2 === 0 ? stratum.fill : stratum.fillDark;
        ctx.fillRect(x, y, T, T);
        ctx.fillStyle = 'rgba(255, 255, 255, 0.05)';
        ctx.fillRect(x, y, T, 2);
        ctx.fillStyle = 'rgba(0, 0, 0, 0.22)';
        ctx.fillRect(x, y + T - 3, T, 3);
        ctx.strokeStyle = 'rgba(0, 0, 0, 0.28)';
        ctx.lineWidth = 1;
        ctx.strokeRect(x + 0.5, y + 0.5, T - 1, T - 1);

        // Magma glowing fissures in deepest stratum
        if (stratum.id === 'magma' && tile.variant === 3) {
          ctx.strokeStyle = 'rgba(251, 146, 60, 0.38)';
          ctx.lineWidth = 1.5;
          ctx.beginPath();
          ctx.moveTo(x + 5, y + 8);
          ctx.lineTo(x + 17, y + 19);
          ctx.lineTo(x + 29, y + 27);
          ctx.stroke();
        }

        // Embedded Ore Veins
        if (tile.ore !== ORE_TYPE.NONE) {
          this._drawOreInTile(ctx, tile.ore, x, y, T, tile.variant, game.elapsed);
        }

        // Buried Ancient Relic Vault chamber!
        if (tile.type === TILE_TYPE.RELIC_VAULT) {
          this._drawRelicVaultTile(ctx, x, y, T, game.elapsed);
        }

        // Sonar shimmer overlay if pinged
        if (tile.sonarTimer > 0 && (tile.ore !== ORE_TYPE.NONE || tile.type === TILE_TYPE.RELIC_VAULT)) {
          this._drawSonarSilhouette(ctx, tile, x, y, T, game.elapsed);
        }

        // Progressive rock cracks when damaged
        const dmgRatio = 1 - tile.hp / tile.maxHp;
        if (dmgRatio > 0.08) {
          this._drawRockCracks(ctx, x, y, T, dmgRatio);
        }
      }
    }
  }

  _drawOreInTile(ctx, oreType, x, y, T, variant, elapsed) {
    const spec = ORE_SPECS[oreType];
    if (!spec) return;
    const cx = x + T * 0.5;
    const cy = y + T * 0.5;
    const pulse = this.reducedMotion ? 0.85 : (0.75 + 0.25 * Math.sin(elapsed * 3.8 + variant * 1.7));

    ctx.save();
    ctx.fillStyle = spec.color;
    ctx.globalAlpha = 0.22 * pulse;
    ctx.beginPath();
    ctx.arc(cx, cy, 13, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 1;

    if (oreType === ORE_TYPE.IRON) {
      // Glowing amber-brass nuggets
      const pts = [
        [x + 9, y + 12, 6],
        [x + 22, y + 10, 5],
        [x + 16, y + 23, 6.5],
        [x + 26, y + 24, 4.5],
      ];
      for (const [px, py, r] of pts) {
        ctx.fillStyle = spec.color;
        ctx.beginPath();
        ctx.arc(px, py, r, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = spec.glow;
        ctx.beginPath();
        ctx.arc(px - 1.4, py - 1.4, r * 0.42, 0, Math.PI * 2);
        ctx.fill();
      }
    } else if (oreType === ORE_TYPE.COBALT) {
      // Faceted ice-cyan crystal cluster
      ctx.fillStyle = spec.color;
      ctx.beginPath();
      ctx.moveTo(cx, y + 5);
      ctx.lineTo(x + T - 7, cy - 2);
      ctx.lineTo(x + T - 10, y + T - 6);
      ctx.lineTo(x + 9, y + T - 7);
      ctx.lineTo(x + 7, cy + 1);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = spec.glow;
      ctx.beginPath();
      ctx.moveTo(cx, y + 8);
      ctx.lineTo(cx + 6, cy - 1);
      ctx.lineTo(cx, cy + 7);
      ctx.lineTo(cx - 5, cy);
      ctx.closePath();
      ctx.fill();
    } else {
      // Teal energy prism diamond
      ctx.fillStyle = spec.color;
      ctx.beginPath();
      ctx.moveTo(cx, y + 6);
      ctx.lineTo(x + T - 8, cy);
      ctx.lineTo(cx, y + T - 6);
      ctx.lineTo(x + 8, cy);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = spec.glow;
      ctx.beginPath();
      ctx.arc(cx, cy, 4.2, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  _drawRelicVaultTile(ctx, x, y, T, elapsed) {
    const cx = x + T / 2;
    const cy = y + T / 2;
    const pulse = this.reducedMotion ? 1 : (0.78 + 0.22 * Math.sin(elapsed * 4.5));

    ctx.save();
    ctx.fillStyle = '#1f2937';
    ctx.fillRect(x + 2, y + 2, T - 4, T - 4);
    ctx.strokeStyle = '#f6c76b';
    ctx.lineWidth = 2.4;
    ctx.strokeRect(x + 3, y + 3, T - 6, T - 6);

    // Glowing brass-cyan ancient vault core
    ctx.fillStyle = `rgba(246, 199, 107, ${0.28 * pulse})`;
    ctx.beginPath();
    ctx.arc(cx, cy, 13, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(cx, cy, 9, 0, Math.PI * 2);
    ctx.stroke();

    ctx.fillStyle = '#fde68a';
    ctx.beginPath();
    ctx.moveTo(cx, cy - 7);
    ctx.lineTo(cx + 6, cy);
    ctx.lineTo(cx, cy + 7);
    ctx.lineTo(cx - 6, cy);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  _drawSonarSilhouette(ctx, tile, x, y, T, elapsed) {
    const cx = x + T / 2;
    const cy = y + T / 2;
    const alpha = clamp(tile.sonarTimer / 1.5, 0.22, 0.95);
    const blink = this.reducedMotion ? 0.9 : (0.65 + 0.35 * Math.sin(elapsed * 7));

    let color = '#38bdf8';
    if (tile.type === TILE_TYPE.RELIC_VAULT) color = '#f6c76b';
    else if (tile.ore === ORE_TYPE.IRON) color = '#e2a84b';
    else if (tile.ore === ORE_TYPE.COBALT) color = '#7dd3fc';
    else if (tile.ore === ORE_TYPE.ENERGY) color = '#2dd4bf';

    ctx.save();
    ctx.globalAlpha = alpha * blink;
    ctx.strokeStyle = color;
    ctx.lineWidth = tile.type === TILE_TYPE.RELIC_VAULT ? 2.4 : 1.7;
    ctx.strokeRect(x + 3, y + 3, T - 6, T - 6);

    ctx.fillStyle = color;
    ctx.beginPath();
    if (tile.type === TILE_TYPE.RELIC_VAULT) {
      ctx.moveTo(cx, cy - 9);
      ctx.lineTo(cx + 9, cy);
      ctx.lineTo(cx, cy + 9);
      ctx.lineTo(cx - 9, cy);
      ctx.closePath();
    } else {
      ctx.arc(cx, cy, 5, 0, Math.PI * 2);
    }
    ctx.fill();
    ctx.restore();
  }

  _drawRockCracks(ctx, x, y, T, dmgRatio) {
    ctx.save();
    ctx.strokeStyle = 'rgba(7, 10, 16, 0.85)';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.moveTo(x + T * 0.2, y + T * 0.2);
    ctx.lineTo(x + T * 0.48, y + T * 0.45);
    ctx.lineTo(x + T * 0.35, y + T * 0.72);
    if (dmgRatio > 0.35) {
      ctx.moveTo(x + T * 0.48, y + T * 0.45);
      ctx.lineTo(x + T * 0.8, y + T * 0.32);
      ctx.lineTo(x + T * 0.72, y + T * 0.76);
    }
    if (dmgRatio > 0.65) {
      ctx.moveTo(x + T * 0.14, y + T * 0.64);
      ctx.lineTo(x + T * 0.84, y + T * 0.6);
    }
    ctx.stroke();
    ctx.restore();
  }

  _drawAsteroidSurfaceCrest(ctx) {
    ctx.save();
    ctx.fillStyle = '#242e40';
    ctx.beginPath();
    ctx.moveTo(0, 2);
    for (let x = 0; x <= WORLD.WIDTH; x += 36) {
      const nearDome = Math.abs(x - WORLD.DOME_X) < 92;
      const ridge = nearDome ? -2 : -5 - ((x * 7) % 11);
      ctx.lineTo(x, ridge);
    }
    ctx.lineTo(WORLD.WIDTH, 4);
    ctx.lineTo(0, 4);
    ctx.closePath();
    ctx.fill();

    // Subtle rim highlight along asteroid crust
    ctx.strokeStyle = 'rgba(125, 211, 252, 0.26)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(0, -3);
    ctx.lineTo(WORLD.DOME_X - 80, -2);
    ctx.moveTo(WORLD.DOME_X + 80, -2);
    ctx.lineTo(WORLD.WIDTH, -3);
    ctx.stroke();
    ctx.restore();
  }

  _drawLooseOres(ctx, game) {
    for (const ore of game.looseOres) {
      const spec = ORE_SPECS[ore.type];
      if (!spec) continue;
      ctx.save();
      ctx.translate(ore.x, ore.y);

      // Magnetic slipstream glow if ascending shaft
      if (game.isPointInMagneticShaft(ore.x, ore.y)) {
        ctx.strokeStyle = 'rgba(125, 211, 252, 0.6)';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(0, 6);
        ctx.lineTo(0, 17);
        ctx.stroke();
      }

      ctx.fillStyle = spec.color;
      ctx.beginPath();
      ctx.moveTo(0, -6.5);
      ctx.lineTo(6.5, 0);
      ctx.lineTo(0, 6.5);
      ctx.lineTo(-6.5, 0);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = spec.glow;
      ctx.beginPath();
      ctx.arc(-1.5, -1.5, 2.3, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }

  _drawDrones(ctx, game) {
    for (const drone of game.drones) {
      ctx.save();
      ctx.translate(drone.x, drone.y);

      // Tractor beam when carrying ore
      if (drone.carrying.length > 0) {
        ctx.fillStyle = 'rgba(56, 189, 248, 0.2)';
        ctx.beginPath();
        ctx.moveTo(-4, 6);
        ctx.lineTo(4, 6);
        ctx.lineTo(10, 22);
        ctx.lineTo(-10, 22);
        ctx.closePath();
        ctx.fill();

        drone.carrying.forEach((item, idx) => {
          const spec = ORE_SPECS[item.type];
          ctx.fillStyle = spec ? spec.color : '#e2a84b';
          ctx.beginPath();
          ctx.arc((idx - (drone.carrying.length - 1) / 2) * 7, 17, 4, 0, Math.PI * 2);
          ctx.fill();
        });
      }

      // Sleek Orbital Brass & Cyan drone chassis
      ctx.fillStyle = '#e2a84b';
      ctx.strokeStyle = '#fde68a';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      roundedRect(ctx, -10, -5, 20, 10, 4);
      ctx.fill();
      ctx.stroke();

      // Cyan scanner eye
      ctx.fillStyle = '#38bdf8';
      ctx.beginPath();
      ctx.arc(0, 0, 3.2, 0, Math.PI * 2);
      ctx.fill();

      // Side thrusters
      ctx.fillStyle = '#7dd3fc';
      ctx.fillRect(-12, 3, 4, 3);
      ctx.fillRect(8, 3, 4, 3);
      ctx.restore();
    }
  }

  _drawMiner(ctx, game) {
    const m = game.miner;

    // Tether lines & carried ore chunks trailing behind miner
    if (m.carrying.length > 0) {
      ctx.save();
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.5)';
      ctx.lineWidth = 1.5;
      for (const item of m.carrying) {
        ctx.beginPath();
        ctx.moveTo(m.x, m.y + 4);
        ctx.lineTo(item.x, item.y);
        ctx.stroke();

        const spec = ORE_SPECS[item.type];
        ctx.fillStyle = spec ? spec.color : '#e2a84b';
        ctx.beginPath();
        ctx.arc(item.x, item.y, 4.8, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = spec ? spec.glow : '#fde68a';
        ctx.beginPath();
        ctx.arc(item.x - 1, item.y - 1, 2, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

    ctx.save();
    ctx.translate(m.x, m.y);

    // Jetpack thruster plume
    if (m.jetpackActive || m.inShaft) {
      const flameLen = m.inShaft ? 16 : 11;
      const jitter = this.reducedMotion ? 0 : Math.sin(game.elapsed * 42) * 3;
      ctx.fillStyle = m.inShaft ? '#7dd3fc' : '#38bdf8';
      ctx.beginPath();
      ctx.moveTo(-m.facing * 7 - 3, 5);
      ctx.lineTo(-m.facing * 7 + 3, 5);
      ctx.lineTo(-m.facing * 9, 5 + flameLen + jitter);
      ctx.closePath();
      ctx.fill();
    }

    // Exo-suit body (brass gold like cover.webp)
    ctx.fillStyle = '#e2a84b';
    ctx.strokeStyle = '#fde68a';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    roundedRect(ctx, -8, -8, 16, 17, 5);
    ctx.fill();
    ctx.stroke();

    // Backpack thruster unit
    ctx.fillStyle = '#475569';
    ctx.fillRect(-m.facing * 10 - 2, -5, 5, 11);

    // Helmet visor (ice cyan)
    ctx.fillStyle = '#38bdf8';
    ctx.beginPath();
    roundedRect(ctx, m.facing > 0 ? -1 : -6, -6, 7, 5.5, 2.5);
    ctx.fill();
    ctx.fillStyle = '#e0f2fe';
    ctx.fillRect(m.facing > 0 ? 1 : -4, -5, 3, 1.8);

    // Active spinning drill cone when excavating
    if (m.drillingTile) {
      const tc = game.tileCenter(m.drillingTile.c, m.drillingTile.r);
      const ang = Math.atan2(tc.y - m.y, tc.x - m.x);
      ctx.save();
      ctx.rotate(ang);
      ctx.fillStyle = '#f6c76b';
      ctx.beginPath();
      ctx.moveTo(8, -5);
      ctx.lineTo(19, 0);
      ctx.lineTo(8, 5);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = '#7dd3fc';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(11, -3);
      ctx.lineTo(14, 3);
      ctx.stroke();
      ctx.restore();
    }

    ctx.restore();
  }

  _drawDome(ctx, game) {
    const cx = WORLD.DOME_X;
    const cy = 0;
    const R = WORLD.DOME_RADIUS;
    const spec = DOMES[game.domeId];

    ctx.save();

    // Soft interior warm lantern glow under the glass dome
    const glow = ctx.createRadialGradient(cx, -18, 10, cx, -18, R * 1.15);
    glow.addColorStop(0, 'rgba(246, 199, 107, 0.32)');
    glow.addColorStop(0.55, 'rgba(56, 189, 248, 0.24)');
    glow.addColorStop(1, 'rgba(11, 15, 23, 0)');
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(cx, cy, R * 1.15, Math.PI, 0);
    ctx.fill();

    // Armored glass canopy
    const glassGrad = ctx.createLinearGradient(cx, -R, cx, 0);
    glassGrad.addColorStop(0, 'rgba(125, 211, 252, 0.56)');
    glassGrad.addColorStop(0.55, 'rgba(14, 116, 144, 0.42)');
    glassGrad.addColorStop(1, 'rgba(15, 23, 42, 0.88)');
    ctx.fillStyle = glassGrad;
    ctx.beginPath();
    ctx.arc(cx, cy, R, Math.PI, 0);
    ctx.closePath();
    ctx.fill();

    // Brass structural dome ribs echoing cover.webp
    ctx.strokeStyle = game.domeHitFlash > 0.1 ? '#fda4af' : '#e2a84b';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(cx, cy, R, Math.PI, 0);
    ctx.stroke();

    ctx.lineWidth = 2;
    ctx.strokeStyle = 'rgba(246, 199, 107, 0.72)';
    for (const rx of [R * 0.65, R * 0.3]) {
      ctx.beginPath();
      ctx.ellipse(cx, cy, rx, R, 0, Math.PI, 0);
      ctx.stroke();
    }
    // Horizontal brass ring
    ctx.beginPath();
    ctx.moveTo(cx - R * 0.88, -R * 0.44);
    ctx.lineTo(cx + R * 0.88, -R * 0.44);
    ctx.stroke();

    // Top cupola observatory
    ctx.fillStyle = 'rgba(125, 211, 252, 0.52)';
    ctx.strokeStyle = '#f6c76b';
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.arc(cx, -R + 4, 16, Math.PI, 0);
    ctx.fill();
    ctx.stroke();

    // Heavy Orbital Titanium base collar + Refinery Hopper opening
    ctx.fillStyle = '#1e293b';
    ctx.strokeStyle = '#e2a84b';
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    roundedRect(ctx, cx - R - 8, -10, (R + 8) * 2, 13, 4);
    ctx.fill();
    ctx.stroke();

    // Glowing cyan central refinery shaft collar
    ctx.fillStyle = '#0c192a';
    ctx.fillRect(cx - 20, -8, 40, 11);
    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 1.8;
    ctx.strokeRect(cx - 20, -8, 40, 11);

    // Shoulder Auto-Turrets when unlocked
    const autoStats = game.getUpgradeStats('autoturret');
    if (autoStats.turrets > 0) {
      const xs = autoStats.turrets === 1 ? [cx - 52] : [cx - 52, cx + 52];
      for (const tx of xs) {
        ctx.fillStyle = '#e2a84b';
        ctx.beginPath();
        ctx.arc(tx, -24, 7, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#38bdf8';
        ctx.lineWidth = 2.2;
        ctx.beginPath();
        ctx.moveTo(tx, -24);
        ctx.lineTo(tx + (tx < cx ? -10 : 10), -36);
        ctx.stroke();
      }
    }

    // Active Shield Halo (Orbital Shield relic or Warp Shield)
    if (game.domeShield > 0) {
      ctx.strokeStyle = 'rgba(45, 212, 191, 0.78)';
      ctx.lineWidth = 3;
      ctx.setLineDash([10, 6]);
      ctx.beginPath();
      ctx.arc(cx, cy, R + 9, Math.PI, 0);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    // Rotating main turret barrel mount
    const turretX = cx;
    const turretY = -44;
    ctx.save();
    ctx.translate(turretX, turretY);
    ctx.rotate(game.domeId === 'arc' ? game.bladeAngle : game.aimAngle);
    ctx.fillStyle = '#334155';
    ctx.strokeStyle = spec.accent;
    ctx.lineWidth = 2;
    ctx.beginPath();
    roundedRect(ctx, 0, -6, 36, 12, 4);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = spec.accentHi;
    ctx.fillRect(28, -3, 8, 6);
    ctx.restore();

    // Turret hub cap
    ctx.fillStyle = '#e2a84b';
    ctx.strokeStyle = '#fde68a';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(turretX, turretY, 11, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Inline Dome HP bar tucked neatly below collar
    const hpPct = clamp(game.domeHp / Math.max(1, game.domeMaxHp), 0, 1);
    const barW = 112;
    ctx.fillStyle = 'rgba(7, 10, 16, 0.85)';
    ctx.fillRect(cx - barW / 2, -R - 22, barW, 7);
    ctx.fillStyle = hpPct > 0.45 ? '#2dd4bf' : hpPct > 0.22 ? '#e2a84b' : '#f43f5e';
    ctx.fillRect(cx - barW / 2 + 1, -R - 21, (barW - 2) * hpPct, 5);
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.45)';
    ctx.lineWidth = 1;
    ctx.strokeRect(cx - barW / 2, -R - 22, barW, 7);

    ctx.restore();
  }

  _drawWeapons(ctx, game) {
    if (game.phase !== PHASES.DEFENSE) return;
    const originX = WORLD.DOME_X;
    const originY = -44;
    const wStats = game.getUpgradeStats('weapon');

    // Laser Dome active continuous beam
    if (game.domeId === 'laser' && game.laserBeam && game.laserBeam.active) {
      const b = game.laserBeam;
      ctx.save();
      ctx.lineCap = 'round';
      ctx.strokeStyle = b.overdrive ? 'rgba(56, 189, 248, 0.48)' : 'rgba(56, 189, 248, 0.34)';
      ctx.lineWidth = (b.overdrive ? 20 : 12) * wStats.scale;
      ctx.beginPath();
      ctx.moveTo(b.x1, b.y1);
      ctx.lineTo(b.x2, b.y2);
      ctx.stroke();

      ctx.strokeStyle = b.overdrive ? '#e0f2fe' : '#7dd3fc';
      ctx.lineWidth = (b.overdrive ? 6.5 : 4) * wStats.scale;
      ctx.beginPath();
      ctx.moveTo(b.x1, b.y1);
      ctx.lineTo(b.x2, b.y2);
      ctx.stroke();

      // Impact flare
      ctx.fillStyle = '#e0f2fe';
      ctx.beginPath();
      ctx.arc(b.x2, b.y2, b.overdrive ? 10 : 6, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // Arc Blade orbital sweeping crescent blade
    if (game.domeId === 'arc') {
      const reach = Math.round(132 * wStats.scale);
      const halfArc = 0.44;
      ctx.save();
      ctx.strokeStyle = 'rgba(45, 212, 191, 0.35)';
      ctx.lineWidth = 16;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.arc(originX, originY, reach - 6, game.bladeAngle - halfArc, game.bladeAngle + halfArc);
      ctx.stroke();

      ctx.strokeStyle = '#99f6e4';
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.arc(originX, originY, reach - 6, game.bladeAngle - halfArc, game.bladeAngle + halfArc);
      ctx.stroke();
      ctx.restore();
    }

    // Diegetic aiming reticle in sky
    const retX = originX + Math.cos(game.aimAngle) * game.aimTargetDist;
    const retY = originY + Math.sin(game.aimAngle) * game.aimTargetDist;
    ctx.save();
    ctx.strokeStyle = DOMES[game.domeId].accentHi;
    ctx.lineWidth = 1.5;
    ctx.globalAlpha = 0.75;
    ctx.beginPath();
    ctx.arc(retX, retY, 10, 0, Math.PI * 2);
    ctx.moveTo(retX - 15, retY);
    ctx.lineTo(retX - 6, retY);
    ctx.moveTo(retX + 6, retY);
    ctx.lineTo(retX + 15, retY);
    ctx.moveTo(retX, retY - 15);
    ctx.lineTo(retX, retY - 6);
    ctx.moveTo(retX, retY + 6);
    ctx.lineTo(retX, retY + 15);
    ctx.stroke();
    ctx.restore();
  }

  _drawEnemies(ctx, game) {
    for (const e of game.enemies) {
      if (e.dead) continue;
      ctx.save();
      ctx.translate(e.x, e.y);

      const fill = e.hitFlash > 0.2 ? '#ffffff' : e.color;

      if (e.boss) {
        // Colossal Abyss Leviathan Boss silhouette
        const wingBeat = this.reducedMotion ? 0 : Math.sin(game.elapsed * 5) * 10;
        ctx.fillStyle = '#4c0519';
        ctx.strokeStyle = '#f6c76b';
        ctx.lineWidth = 3;
        // Swept biomechanical wings
        ctx.beginPath();
        ctx.moveTo(-64, -8 + wingBeat);
        ctx.lineTo(-22, -30);
        ctx.lineTo(22, -30);
        ctx.lineTo(64, -8 + wingBeat);
        ctx.lineTo(42, 22);
        ctx.lineTo(0, 32);
        ctx.lineTo(-42, 22);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();

        // Carapace core plate
        ctx.fillStyle = fill;
        ctx.beginPath();
        ctx.ellipse(0, 0, 32, 22, 0, 0, Math.PI * 2);
        ctx.fill();

        // Glowing central reactor eye
        ctx.fillStyle = '#fde68a';
        ctx.beginPath();
        ctx.arc(0, 2, 11, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#38bdf8';
        ctx.beginPath();
        ctx.arc(0, 2, 5.5, 0, Math.PI * 2);
        ctx.fill();
      } else if (e.type === 'charger') {
        // Heavy armored ground beetle
        ctx.fillStyle = fill;
        ctx.strokeStyle = '#fde68a';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(0, 2, e.radius, Math.PI, 0);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        // Glowing jaw
        ctx.fillStyle = '#f43f5e';
        const dir = e.x < WORLD.DOME_X ? 1 : -1;
        ctx.beginPath();
        ctx.arc(dir * 11, -3, 4, 0, Math.PI * 2);
        ctx.fill();
      } else if (e.type === 'mortar') {
        // Acid mortar artillery bug
        ctx.fillStyle = '#365314';
        ctx.strokeStyle = '#d9f99d';
        ctx.lineWidth = 1.8;
        ctx.beginPath();
        ctx.ellipse(0, 0, 17, 12, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = fill;
        ctx.beginPath();
        ctx.arc(0, -7, 8, 0, Math.PI * 2);
        ctx.fill();
      } else if (e.type === 'splitter') {
        // Hovering twin-pod hive splitter
        ctx.fillStyle = fill;
        ctx.strokeStyle = e.accent;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(-8, 0, 12, 0, Math.PI * 2);
        ctx.arc(8, 0, 12, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#fef08a';
        ctx.beginPath();
        ctx.arc(-6, -2, 3.5, 0, Math.PI * 2);
        ctx.arc(6, -2, 3.5, 0, Math.PI * 2);
        ctx.fill();
      } else {
        // Scythe Swarmer / Mini-Swarmer flyer
        const flap = this.reducedMotion ? 0 : Math.sin(game.elapsed * 22 + e.id) * 6;
        ctx.fillStyle = 'rgba(253, 164, 175, 0.55)';
        ctx.beginPath();
        ctx.moveTo(-e.radius * 1.4, -4 + flap);
        ctx.lineTo(0, -2);
        ctx.lineTo(e.radius * 1.4, -4 + flap);
        ctx.lineTo(0, 4);
        ctx.closePath();
        ctx.fill();

        ctx.fillStyle = fill;
        ctx.beginPath();
        ctx.arc(0, 0, e.radius * 0.78, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#fde68a';
        ctx.beginPath();
        ctx.arc(e.x < WORLD.DOME_X ? 3 : -3, -1, 2.5, 0, Math.PI * 2);
        ctx.fill();
      }

      // Compact enemy health bar when damaged
      if (!e.boss && e.hp < e.maxHp) {
        const bw = e.radius * 1.9;
        ctx.fillStyle = 'rgba(7, 10, 16, 0.8)';
        ctx.fillRect(-bw / 2, -e.radius - 9, bw, 4);
        ctx.fillStyle = '#f43f5e';
        ctx.fillRect(-bw / 2, -e.radius - 9, bw * clamp(e.hp / e.maxHp, 0, 1), 4);
      }

      ctx.restore();
    }
  }

  _drawProjectiles(ctx, game) {
    // Player Flak shells
    for (const p of game.projectiles) {
      ctx.save();
      ctx.fillStyle = p.color || '#f6c76b';
      ctx.beginPath();
      ctx.arc(p.x, p.y, 5, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(251, 146, 60, 0.65)';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(p.x, p.y);
      ctx.lineTo(p.x - p.vx * 0.035, p.y - p.vy * 0.035);
      ctx.stroke();
      ctx.restore();
    }

    // Enemy acid mortar globules
    for (const ep of game.enemyProjectiles) {
      ctx.save();
      ctx.fillStyle = 'rgba(132, 204, 22, 0.35)';
      ctx.beginPath();
      ctx.arc(ep.x, ep.y, 11, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#bef264';
      ctx.beginPath();
      ctx.arc(ep.x, ep.y, 5.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }

  _drawExplosionsAndEffects(ctx, game) {
    // Seismic Sonar expanding rings
    for (const s of game.sonarPulses) {
      const alpha = clamp(1 - s.age / s.duration, 0, 1);
      ctx.save();
      ctx.strokeStyle = `rgba(56, 189, 248, ${alpha * 0.9})`;
      ctx.lineWidth = 3.2;
      ctx.beginPath();
      ctx.arc(s.x, s.y, s.radius, 0, Math.PI * 2);
      ctx.stroke();
      ctx.strokeStyle = `rgba(125, 211, 252, ${alpha * 0.35})`;
      ctx.lineWidth = 10;
      ctx.beginPath();
      ctx.arc(s.x, s.y, Math.max(4, s.radius - 10), 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    // Emergency Warp spatial recall portals
    for (const w of game.warpEffects) {
      const t = w.age / w.duration;
      const alpha = clamp(1 - t, 0, 1);
      ctx.save();
      ctx.strokeStyle = `rgba(125, 211, 252, ${alpha})`;
      ctx.lineWidth = 4 * (1 - t * 0.5);
      ctx.beginPath();
      ctx.arc(w.x, w.y, 12 + t * 38, 0, Math.PI * 2);
      ctx.stroke();
      ctx.fillStyle = `rgba(56, 189, 248, ${alpha * 0.45})`;
      ctx.fillRect(w.x - 10 * alpha, w.y - 90, 20 * alpha, 180);
      ctx.restore();
    }

    // Combat explosions, prism sweeps, EMP rings, lightning arcs & auto-turret tracers
    for (const ex of game.explosions) {
      const t = ex.age / ex.duration;
      const alpha = clamp(1 - t, 0, 1);
      ctx.save();
      if (ex.kind === 'blast' || ex.kind === 'emp_ring') {
        const curR = ex.radius * (0.35 + t * 0.65);
        ctx.fillStyle = ex.kind === 'emp_ring'
          ? `rgba(45, 212, 191, ${alpha * 0.22})`
          : `rgba(251, 146, 60, ${alpha * 0.32})`;
        ctx.beginPath();
        ctx.arc(ex.x, ex.y, curR, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = ex.color;
        ctx.globalAlpha = alpha;
        ctx.lineWidth = ex.kind === 'emp_ring' ? 4.5 : 3;
        ctx.beginPath();
        ctx.arc(ex.x, ex.y, curR, 0, Math.PI * 2);
        ctx.stroke();
      } else if (ex.kind === 'prism_sweep') {
        ctx.fillStyle = `rgba(125, 211, 252, ${alpha * 0.35})`;
        ctx.beginPath();
        ctx.moveTo(ex.x, ex.y);
        ctx.arc(ex.x, ex.y, ex.radius, ex.angle - ex.coneHalf, ex.angle + ex.coneHalf);
        ctx.closePath();
        ctx.fill();
      } else if (ex.kind === 'lightning') {
        ctx.strokeStyle = ex.color;
        ctx.globalAlpha = alpha;
        ctx.lineWidth = 2.6;
        const midX = (ex.x1 + ex.x2) * 0.5 + (Math.sin(ex.age * 90) * 14);
        const midY = (ex.y1 + ex.y2) * 0.5 + (Math.cos(ex.age * 80) * 14);
        ctx.beginPath();
        ctx.moveTo(ex.x1, ex.y1);
        ctx.lineTo(midX, midY);
        ctx.lineTo(ex.x2, ex.y2);
        ctx.stroke();
      } else if (ex.kind === 'tracer') {
        ctx.strokeStyle = ex.color;
        ctx.globalAlpha = alpha;
        ctx.lineWidth = 2.2;
        ctx.beginPath();
        ctx.moveTo(ex.x1, ex.y1);
        ctx.lineTo(ex.x2, ex.y2);
        ctx.stroke();
      }
      ctx.restore();
    }
  }

  _drawParticles(ctx, game) {
    if (!game.particles.length) return;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (const pt of game.particles) {
      const alpha = clamp(1 - pt.age / pt.life, 0, 1);
      ctx.globalAlpha = alpha;
      ctx.fillStyle = pt.color;
      ctx.fillRect(pt.x - pt.size / 2, pt.y - pt.size / 2, pt.size, pt.size);
    }
    ctx.restore();
  }

  _drawFloatingTexts(ctx, game) {
    ctx.save();
    ctx.font = '800 13px system-ui, -apple-system, sans-serif';
    ctx.textAlign = 'center';
    for (const ft of game.floatingTexts) {
      const alpha = clamp(1 - ft.age / ft.life, 0, 1);
      ctx.globalAlpha = alpha;
      ctx.fillStyle = 'rgba(7, 10, 16, 0.8)';
      ctx.fillText(ft.text, ft.x + 1, ft.y + 1);
      ctx.fillStyle = ft.color;
      ctx.fillText(ft.text, ft.x, ft.y);
    }
    ctx.restore();
  }

  _drawBossBar(ctx, boss, viewWidth) {
    const bw = Math.min(360, viewWidth - 40);
    const bx = (viewWidth - bw) / 2;
    const by = 14;
    const pct = clamp(boss.hp / Math.max(1, boss.maxHp), 0, 1);

    ctx.save();
    ctx.fillStyle = 'rgba(11, 15, 23, 0.88)';
    ctx.strokeStyle = 'rgba(246, 199, 107, 0.75)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    roundedRect(ctx, bx - 8, by - 4, bw + 16, 36, 8);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#fde68a';
    ctx.font = '800 12px system-ui, sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText(`首领 · ${boss.name}`, bx, by + 10);
    ctx.textAlign = 'right';
    ctx.font = '700 11px ui-monospace, monospace';
    ctx.fillText(`${Math.ceil(boss.hp)} / ${boss.maxHp}`, bx + bw, by + 10);

    ctx.fillStyle = '#1e293b';
    ctx.fillRect(bx, by + 16, bw, 9);
    const grad = ctx.createLinearGradient(bx, 0, bx + bw, 0);
    grad.addColorStop(0, '#e11d48');
    grad.addColorStop(1, '#f6c76b');
    ctx.fillStyle = grad;
    ctx.fillRect(bx, by + 16, bw * pct, 9);
    ctx.restore();
  }
}
