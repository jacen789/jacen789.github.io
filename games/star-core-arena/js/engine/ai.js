import {
  ARENA_BASES,
  ARENA_FOUNTAINS,
  ARENA_OBSTACLES,
  ARENA_TURRETS,
  DEFAULT_HERO_IDX,
  HEAD_R,
  HERO_KITS,
  HERO_ROSTER,
  ROLE_BASIC_ATTACK,
  SEG_R,
  SKILL_CONFIG,
  SKILL_TYPES,
  TEAM_BLUE,
  TEAM_RED,
  WORLD_H,
  WORLD_W,
} from '../core/constants.js';
import {
  clamp,
  closestPointOnSegment,
  lineBlockedByWalls,
  normalizeAngle,
  pointToSegmentDistSq,
  solveBallisticIntercept,
} from '../core/math.js';
import { getSnakeLength, getSnakeTier, isSnakeIntangible } from './unit.js';
import { getTeamBase, getTeamTurret } from './objectives.js';
import { findNavNextWaypoint } from './nav-graph.js';

function isAlly(aTeam, bTeam) {
  return aTeam !== undefined && bTeam !== undefined && aTeam === bTeam;
}

export class ArenaAI {
  constructor() {
    this._snakeState = new Map();
    this._threatScratch = {
      enemies: [],
      allies: [],
      headPreds: [],
      bodySegs: [],
      decoySegs: [],
      mineZones: [],
      frostZones: [],
      arrows: [],
      sniperRays: [],
      bossAoes: [],
      fountainHazards: [],
      structureHazards: [],
      meteor: null,
    };
    this._anglesScratch = [];
    this._penScore = 0;
    this._penDanger = 0;
  }

  reset() {
    this._snakeState.clear();
  }

  _getSnakeState(snakeId, role = 'mage') {
    const key = snakeId ?? '__default__';
    let st = this._snakeState.get(key);
    if (!st) {
      const roleLane = role === 'warrior' ? 0 : role === 'marksman' ? 2 : 1;
      st = {
        roamAngle: Math.random() * Math.PI * 2,
        roamTimer: 0,
        laneIdx: roleLane, // 0 top, 1 mid, 2 bot
        cachedPlan: null,
      };
      this._snakeState.set(key, st);
    }
    return st;
  }

  prune(activeIds) {
    if (!(activeIds instanceof Set)) return;
    for (const key of this._snakeState.keys()) {
      if (key !== '__default__' && !activeIds.has(key)) {
        this._snakeState.delete(key);
      }
    }
  }

  _findWallDetour(hx, hy, tx, ty, worldW, worldH, ghostActive = false) {
    if (ghostActive || !Array.isArray(ARENA_OBSTACLES) || ARENA_OBSTACLES.length === 0) {
      return { angle: Math.atan2(ty - hy, tx - hx), blockedByWall: false, wallDist: Infinity };
    }
    const nav = findNavNextWaypoint(hx, hy, tx, ty, ARENA_OBSTACLES, HEAD_R + 6);
    return {
      angle: nav.angle,
      blockedByWall: nav.blockedByWall,
      wallDist: nav.wallDist,
    };
  }

  _collectLocalThreats(snapshot, self, hx, hy, maxRange) {
    const selfTeam = self.team;
    const selfId = self.id;
    const out = this._threatScratch;
    const enemies = out.enemies; enemies.length = 0;
    const allies = out.allies; allies.length = 0;
    const headPreds = out.headPreds; headPreds.length = 0;
    const bodySegs = out.bodySegs; bodySegs.length = 0;
    const decoySegs = out.decoySegs; decoySegs.length = 0;
    const mineZones = out.mineZones; mineZones.length = 0;
    const frostZones = out.frostZones; frostZones.length = 0;
    const arrows = out.arrows; arrows.length = 0;
    const sniperRays = out.sniperRays; sniperRays.length = 0;
    const bossAoes = out.bossAoes; bossAoes.length = 0;
    const fountainHazards = out.fountainHazards; fountainHazards.length = 0;
    const structureHazards = out.structureHazards; structureHazards.length = 0;
    out.meteor = null;

    const snakeList = snapshot.snakes || snapshot.enemies || snapshot.ghosts || [];

    const pushSnake = (sn, isLegacyPlayerHead = false) => {
      if (!sn || sn.dead) return;
      const snX = isLegacyPlayerHead ? sn.head.x : sn.x;
      const snY = isLegacyPlayerHead ? sn.head.y : sn.y;
      const snA = isLegacyPlayerHead ? (sn.headAngle ?? sn.angle ?? 0) : (sn.angle ?? 0);
      const snTeam = sn.team;
      if (selfId !== undefined && sn.id === selfId) return;

      const dHead = Math.hypot(snX - hx, snY - hy);
      const maxHp = sn.maxHp || 100;
      const hpPct = Number.isFinite(sn.hp) ? clamp(sn.hp / Math.max(1, maxHp), 0, 1) : 1;

      if (isAlly(selfTeam, snTeam)) {
        allies.push({
          id: sn.id,
          x: snX,
          y: snY,
          angle: snA,
          dist: dHead,
          hpPct,
          len: sn.body ? sn.body.length + 1 : 5,
          shield: (sn.shieldTimer || 0) > 0,
          frosted: (sn.voltStunTimer || 0) > 0,
        });
        return;
      }

      if (snapshot.isSnakeStealthedFrom?.(sn, selfTeam) && dHead > 180) {
        return;
      }

      const intangible = isSnakeIntangible(sn);
      const len = getSnakeLength(sn);
      const knownSpd = Number.isFinite(sn.lastSpeed) ? sn.lastSpeed : null;
      const recFrosted = (sn.voltStunTimer || 0) > 0 || (sn.pulsePushTime || 0) > 0;
      const recFrenzy = (sn.frenzyTimer || 0) > 0;
      const estSpeed = knownSpd !== null && knownSpd < 10 ? 0 : (recFrosted ? 160 : recFrenzy ? 300 : 250);
      const rec = {
        id: sn.id,
        x: snX,
        y: snY,
        angle: snA,
        dirX: Number.isFinite(sn.dirX) ? sn.dirX : Math.cos(snA),
        dirY: Number.isFinite(sn.dirY) ? sn.dirY : Math.sin(snA),
        dist: dHead,
        len,
        hpPct,
        intangible,
        shield: (sn.shieldTimer || 0) > 0,
        frenzy: recFrenzy,
        frost: (sn.frostTimer || 0) > 0,
        frosted: recFrosted,
        speed: knownSpd !== null ? knownSpd : estSpeed,
        body: sn.body || [],
      };
      enemies.push(rec);

      if (!intangible) {
        if (dHead < maxRange + 140) {
          const ca = Math.cos(snA);
          const sa = Math.sin(snA);
          headPreds.push({
            x: snX,
            y: snY,
            px1: snX + ca * estSpeed * 0.24,
            py1: snY + sa * estSpeed * 0.24,
            px2: snX + ca * estSpeed * 0.48,
            py2: snY + sa * estSpeed * 0.48,
            dangerous: !rec.shield && !rec.frosted,
          });
        }
        if (sn._minX === undefined || (sn._maxX >= hx - maxRange && sn._minX <= hx + maxRange && sn._maxY >= hy - maxRange && sn._minY <= hy + maxRange)) {
          const body = rec.body;
          const bLen = body.length;
          const stride = bLen > 36 ? 2 : 1;
          for (let b = 0; b < bLen; b += stride) {
            const seg = body[b];
            if (Math.abs(seg.x - hx) <= maxRange && Math.abs(seg.y - hy) <= maxRange) {
              bodySegs.push(seg);
            }
          }
        }
      }

      if (rec.frost && dHead < maxRange + 420) {
        const tier = getSnakeTier(sn);
        const fR = sn.frostRadius || Math.round(SKILL_CONFIG.frostRadius * tier.scale);
        frostZones.push({ x: snX, y: snY, r: fR });
      }
    };

    if (snapshot.playerHead && selfId !== 'player') {
      pushSnake(snapshot.playerHead, true);
    }
    for (let i = 0; i < snakeList.length; i++) {
      pushSnake(snakeList[i], false);
    }

    allies.sort((a, b) => (a.hpPct - b.hpPct) * 260 + (a.dist - b.dist));

    // Enemy fountain deadly hazard zone
    for (let i = 0; i < (ARENA_FOUNTAINS || []).length; i++) {
      const f = ARENA_FOUNTAINS[i];
      if (f && f.team !== selfTeam) {
        fountainHazards.push({ x: f.x, y: f.y, r: (f.r ?? 140) + 52 });
      }
    }

    // Enemy tower/base collision + heat ramp-up & low-HP turret lock danger
    const hpRatio = Number.isFinite(self.hp) ? clamp(self.hp / Math.max(1, self.maxHp || 100), 0, 1) : 1;
    const structs = snapshot.structures || [];
    for (let i = 0; i < structs.length; i++) {
      const st = structs[i];
      if (!st || st.destroyed) continue;
      const bodyR = (st.r || 36) + HEAD_R + 10;
      let laserDanger = false;
      if (st.team !== selfTeam) {
        const allyTanking = allies.some((a) => Math.hypot(a.x - st.x, a.y - st.y) <= (st.attackRange || 280));
        const lockedSelf = st.lockedTargetId === self.id;
        const heatDanger = lockedSelf && ((st.targetHeatStacks || 0) >= 1 || hpRatio < 0.58);
        laserDanger = heatDanger || (!allyTanking && hpRatio < 0.48);
      }
      structureHazards.push({
        x: st.x,
        y: st.y,
        bodyR,
        laserR: laserDanger ? (st.attackRange || 280) : 0,
      });
    }

    // Active Boss telegraphed AOE ring hazard
    const neutrals = snapshot.neutrals || [];
    for (let i = 0; i < neutrals.length; i++) {
      const camp = neutrals[i];
      if (!camp || !camp.alive || !(camp.aoeWindup > 0)) continue;
      bossAoes.push({
        x: camp.x,
        y: camp.y,
        r: (camp.aoeRadius || 185) + HEAD_R + 16,
      });
    }

    const decoys = snapshot.decoys || [];
    for (let i = 0; i < decoys.length; i++) {
      const dc = decoys[i];
      if (selfId !== undefined && dc.owner === selfId) continue;
      if (isAlly(selfTeam, dc.team)) continue;
      if (Math.abs(dc.x - hx) <= maxRange && Math.abs(dc.y - hy) <= maxRange) {
        decoySegs.push({ x: dc.x, y: dc.y });
      }
      const dBody = dc.body || [];
      for (let b = 0; b < dBody.length; b++) {
        const ds = dBody[b];
        if (Math.abs(ds.x - hx) <= maxRange && Math.abs(ds.y - hy) <= maxRange) {
          decoySegs.push(ds);
        }
      }
    }

    const zones = snapshot.blazeZones || [];
    const armTime = SKILL_CONFIG.blazeArmTime || 0.25;
    for (let i = 0; i < zones.length; i++) {
      const z = zones[i];
      if (selfId !== undefined && z.owner === selfId) continue;
      if (isAlly(selfTeam, z.ownerTeam)) continue;
      const r = z.r || 96;
      if (Math.abs(z.x - hx) <= maxRange + r && Math.abs(z.y - hy) <= maxRange + r) {
        const maxFuse = z.maxFuse || SKILL_CONFIG.blazeFuse || 1.1;
        const remaining = z.fuse ?? 1;
        const armedAge = maxFuse - remaining;
        mineZones.push({
          x: z.x,
          y: z.y,
          r,
          urgent: remaining <= 0.65 || armedAge >= armTime,
        });
      }
    }

    const rawArrows = snapshot.barrageArrows || [];
    for (let i = 0; i < rawArrows.length; i++) {
      const ar = rawArrows[i];
      if (selfId !== undefined && ar.owner === selfId) continue;
      if (isAlly(selfTeam, ar.ownerTeam)) continue;
      if (Math.abs(ar.x - hx) > maxRange + 260 || Math.abs(ar.y - hy) > maxRange + 260) continue;
      const speed = ar.speed || SKILL_CONFIG.barrageSpeed || 740;
      const vx = Number.isFinite(ar.vx) ? ar.vx : (ar.dirX ?? Math.cos(ar.angle || 0)) * speed;
      const vy = Number.isFinite(ar.vy) ? ar.vy : (ar.dirY ?? Math.sin(ar.angle || 0)) * speed;
      const arRadius = ar.radius || ar.r || SKILL_CONFIG.barrageRadius || 11;
      arrows.push({
        x: ar.x,
        y: ar.y,
        nx1: ar.x + vx * 0.16,
        ny1: ar.y + vy * 0.16,
        nx2: ar.x + vx * 0.34,
        ny2: ar.y + vy * 0.34,
        r: arRadius + HEAD_R + 18,
      });
    }

    const rawBeams = snapshot.sniperBeams || [];
    const lockTail = SKILL_CONFIG.sniperLockTail || 0.18;
    for (let i = 0; i < rawBeams.length; i++) {
      const bm = rawBeams[i];
      if (selfId !== undefined && bm.owner === selfId) continue;
      if (isAlly(selfTeam, bm.ownerTeam)) continue;
      const x1 = bm.x1 ?? bm.x ?? 0;
      const y1 = bm.y1 ?? bm.y ?? 0;
      const range = bm.range || 760;
      const ang = bm.angle ?? 0;
      const x2 = bm.x2 ?? (x1 + Math.cos(ang) * range);
      const y2 = bm.y2 ?? (y1 + Math.sin(ang) * range);
      const pad = range + maxRange;
      if (Math.abs(x1 - hx) <= pad && Math.abs(y1 - hy) <= pad) {
        const isLockedOrFiring = Boolean(bm.fired) || (bm.windup > 0 && bm.windup <= lockTail) || Boolean(bm.locked) || (bm.flash || 0) > 0;
        const isAiming = !bm.fired && (bm.windup || 0) > 0;
        sniperRays.push({
          x1,
          y1,
          x2,
          y2,
          w: (bm.width || 16) + HEAD_R + 24,
          active: isLockedOrFiring || isAiming,
          locked: isLockedOrFiring,
        });
      }
    }

    const me = snapshot.meteorEvent;
    if (me) {
      out.meteor = {
        x: me.x,
        y: me.y,
        r: me.r || 115,
        timer: me.timer || 1,
      };
    }

    return out;
  }

  _evalPointPenalty(px, py, stepIdx, worldW, worldH, ignoreHazards, threats) {
    let score = 0;
    let dangerHits = 0;
    const wallMargin = 44 + stepIdx * 8;
    if (px < wallMargin || px > worldW - wallMargin || py < wallMargin || py > worldH - wallMargin) {
      this._penScore = stepIdx === 0 ? -95000 : -45000;
      this._penDanger = 2;
      return;
    }

    const distEdge = Math.min(px, worldW - px, py, worldH - py);
    if (distEdge < 120) {
      score -= (120 - distEdge) * (stepIdx === 0 ? 16 : 8);
    }

    const falloff = stepIdx === 0 ? 1.0 : stepIdx === 1 ? 0.58 : 0.34;
    if (!ignoreHazards && Array.isArray(ARENA_OBSTACLES)) {
      for (let i = 0; i < ARENA_OBSTACLES.length; i++) {
        const obs = ARENA_OBSTACLES[i];
        if (!obs) continue;
        const pt = closestPointOnSegment(px, py, obs.x1 ?? obs.x, obs.y1 ?? obs.y, obs.x2 ?? obs.x, obs.y2 ?? obs.y);
        const obsHard = (obs.r || 28) + HEAD_R + 10;
        const dx = px - pt.x;
        const dy = py - pt.y;
        const d2 = dx * dx + dy * dy;
        if (d2 < obsHard * obsHard) {
          score -= 7600 * falloff;
          dangerHits++;
        } else if (d2 < (obsHard + 28) * (obsHard + 28)) {
          score -= 220 * falloff;
        }
      }
    }

    if (!ignoreHazards && threats.structureHazards) {
      for (let i = 0; i < threats.structureHazards.length; i++) {
        const sh = threats.structureHazards[i];
        const dx = px - sh.x;
        const dy = py - sh.y;
        const d2 = dx * dx + dy * dy;
        if (d2 < sh.bodyR * sh.bodyR) {
          score -= 5800 * falloff;
          dangerHits++;
        } else if (sh.laserR > 0 && d2 < sh.laserR * sh.laserR) {
          score -= 2200 * falloff;
          dangerHits++;
        }
      }
    }

    if (threats.fountainHazards) {
      for (let i = 0; i < threats.fountainHazards.length; i++) {
        const fh = threats.fountainHazards[i];
        const dx = px - fh.x;
        const dy = py - fh.y;
        if (dx * dx + dy * dy < fh.r * fh.r) {
          score -= 18000 * falloff;
          dangerHits++;
        }
      }
    }

    const safeClear = HEAD_R + SEG_R + 22;
    const safeClear2 = safeClear * safeClear;
    const softClear = safeClear + 52;
    const softClear2 = softClear * softClear;

    if (!ignoreHazards) {
      const aoes = threats.bossAoes || [];
      for (let i = 0; i < aoes.length; i++) {
        const b = aoes[i];
        const dx = px - b.x;
        const dy = py - b.y;
        if (dx * dx + dy * dy < b.r * b.r) {
          score -= 8400 * falloff;
          dangerHits++;
        }
      }

      const heads = threats.headPreds;
      for (let i = 0; i < heads.length; i++) {
        const h = heads[i];
        const hx = stepIdx === 0 ? h.px1 : h.px2;
        const hy = stepIdx === 0 ? h.py1 : h.py2;
        const dx = px - hx;
        const dy = py - hy;
        const d2 = dx * dx + dy * dy;
        if (d2 < safeClear2) {
          score -= (h.dangerous ? 6800 : 4200) * falloff;
          dangerHits++;
        } else if (d2 < softClear2) {
          score -= (softClear - Math.sqrt(d2)) * (h.dangerous ? 36 : 22) * falloff;
        }
        const cdx = px - h.x;
        const cdy = py - h.y;
        const cd2 = cdx * cdx + cdy * cdy;
        if (cd2 < safeClear2) {
          score -= 6200 * falloff;
          dangerHits++;
        }
      }

      const segs = threats.bodySegs;
      for (let i = 0; i < segs.length; i++) {
        const s = segs[i];
        const dx = px - s.x;
        if (dx > softClear || dx < -softClear) continue;
        const dy = py - s.y;
        if (dy > softClear || dy < -softClear) continue;
        const d2 = dx * dx + dy * dy;
        if (d2 < safeClear2) {
          score -= 7600 * falloff;
          dangerHits++;
        } else if (d2 < softClear2) {
          score -= (softClear - Math.sqrt(d2)) * 22 * falloff;
        }
      }

      const decs = threats.decoySegs;
      for (let i = 0; i < decs.length; i++) {
        const ds = decs[i];
        const dx = px - ds.x;
        if (dx > softClear || dx < -softClear) continue;
        const dy = py - ds.y;
        if (dy > softClear || dy < -softClear) continue;
        const d2 = dx * dx + dy * dy;
        if (d2 < safeClear2) {
          score -= 7800 * falloff;
          dangerHits++;
        } else if (d2 < softClear2) {
          score -= (softClear - Math.sqrt(d2)) * 24 * falloff;
        }
      }

      const mines = threats.mineZones;
      for (let i = 0; i < mines.length; i++) {
        const z = mines[i];
        const mr = z.r + HEAD_R + 18;
        const dx = px - z.x;
        const dy = py - z.y;
        const d2 = dx * dx + dy * dy;
        if (d2 < mr * mr) {
          score -= (z.urgent ? 8200 : 5400) * falloff;
          dangerHits++;
        } else if (d2 < (mr + 46) * (mr + 46)) {
          score -= 220 * falloff;
        }
      }

      const arrows = threats.arrows;
      for (let i = 0; i < arrows.length; i++) {
        const ar = arrows[i];
        const ax = stepIdx === 0 ? ar.nx1 : ar.nx2;
        const ay = stepIdx === 0 ? ar.ny1 : ar.ny2;
        const d2 = pointToSegmentDistSq(px, py, ar.x, ar.y, ax, ay);
        if (d2 < ar.r * ar.r) {
          score -= 2200 * falloff;
          dangerHits++;
        }
      }

      const rays = threats.sniperRays;
      for (let i = 0; i < rays.length; i++) {
        const bm = rays[i];
        const d2 = pointToSegmentDistSq(px, py, bm.x1, bm.y1, bm.x2, bm.y2);
        if (d2 < bm.w * bm.w) {
          score -= (bm.locked ? 8200 : bm.active ? 7200 : 3200) * falloff;
          dangerHits++;
        }
      }

      const frosts = threats.frostZones;
      for (let i = 0; i < frosts.length; i++) {
        const fz = frosts[i];
        const dx = px - fz.x;
        const dy = py - fz.y;
        if (dx * dx + dy * dy < fz.r * fz.r) {
          score -= 160 * falloff;
        }
      }
    }

    this._penScore = score;
    this._penDanger = dangerHits;
  }

  _pointPenalty(px, py, stepIdx, worldW, worldH, ignoreHazards, threats) {
    this._evalPointPenalty(px, py, stepIdx, worldW, worldH, ignoreHazards, threats);
    return { score: this._penScore, dangerHits: this._penDanger };
  }

  _pickBestAngle(hx, hy, curAngle, desiredAngle, worldW, worldH, ignoreHazards, threats, candidateCount = 18, dangerWeight = 1.0) {
    let bestAngle = curAngle;
    let bestScore = -Infinity;
    let bestDanger = 0;
    let straightDanger = 0;

    const angles = this._anglesScratch;
    angles.length = candidateCount + 2;
    angles[0] = desiredAngle;
    angles[1] = curAngle;
    const stepRad = (Math.PI * 2) / candidateCount;
    for (let k = 0; k < candidateCount; k++) {
      angles[k + 2] = normalizeAngle(desiredAngle + stepRad * k);
    }

    for (let i = 0; i < angles.length; i++) {
      const ang = normalizeAngle(angles[i]);
      const ca = Math.cos(ang);
      const sa = Math.sin(ang);
      const alignDiff = Math.abs(normalizeAngle(ang - desiredAngle));
      const turnDiff = Math.abs(normalizeAngle(ang - curAngle));

      let score = (Math.PI - alignDiff) * 58 - turnDiff * 24;
      let angleDanger = 0;

      this._evalPointPenalty(hx + ca * 52, hy + sa * 52, 0, worldW, worldH, ignoreHazards, threats);
      score += this._penScore * dangerWeight;
      angleDanger += this._penDanger;

      this._evalPointPenalty(hx + ca * 118, hy + sa * 118, 1, worldW, worldH, ignoreHazards, threats);
      score += this._penScore * dangerWeight;
      angleDanger += this._penDanger;

      const endX = hx + ca * 195;
      const endY = hy + sa * 195;
      this._evalPointPenalty(endX, endY, 2, worldW, worldH, ignoreHazards, threats);
      score += this._penScore * dangerWeight;
      angleDanger += this._penDanger;

      const endCenterClear = Math.min(endX, worldW - endX, endY, worldH - endY);
      if (endCenterClear < 140) score -= (140 - endCenterClear) * 4;

      if (i === 1) straightDanger = angleDanger;
      if (score > bestScore) {
        bestScore = score;
        bestAngle = ang;
        bestDanger = angleDanger;
      }
    }

    return {
      angle: bestAngle,
      score: bestScore,
      danger: bestDanger,
      straightDanger,
    };
  }

  _selectStrategicTarget(snapshot, self, threats, botState) {
    const hx = self.x;
    const hy = self.y;
    const curAngle = self.angle || 0;
    const worldW = snapshot.worldW || WORLD_W;
    const worldH = snapshot.worldH || WORLD_H;
    const selfTeam = self.team === 1 ? TEAM_RED : TEAM_BLUE;
    const enemyTeam = 1 - selfTeam;
    const ownSkill = self.ownSkill || 'frost';
    const meta = SKILL_TYPES[ownSkill] || {};
    const role = self.role || meta.role || 'warrior';
    const aaCfg = ROLE_BASIC_ATTACK[role] || ROLE_BASIC_ATTACK.mage;
    const stance = self.kind !== 'bot' ? (snapshot.aiStance || 'balanced') : 'balanced';
    const selfHpPct = Number.isFinite(self.hp) ? clamp(self.hp / Math.max(1, self.maxHp || 100), 0, 1) : 1;

    let best = null;
    let bestScore = -Infinity;
    let primarySiegeStruct = null;
    let primaryNeutral = null;

    const consider = (item, rawScore) => {
      if (rawScore > bestScore) {
        bestScore = rawScore;
        best = item;
      }
    };

    // Priority #1: Guard home Base Crystal when under attack or enemies push inside home high ground
    const myBase = getTeamBase(snapshot, selfTeam) || ARENA_BASES?.[selfTeam];
    const enemies = threats.enemies;
    let nearestOpp = null;
    let nearestOppDist = Infinity;
    for (let i = 0; i < enemies.length; i++) {
      const en = enemies[i];
      if (en.dist < nearestOppDist) {
        nearestOppDist = en.dist;
        nearestOpp = en;
      }
    }

    if (myBase && !myBase.destroyed) {
      let baseAttacker = null;
      let bestThreatScore = 760;
      for (let i = 0; i < enemies.length; i++) {
        const en = enemies[i];
        const dToBase = Math.hypot(en.x - myBase.x, en.y - myBase.y);
        if (dToBase < bestThreatScore) {
          bestThreatScore = dToBase;
          baseAttacker = en;
        }
      }
      const baseAttacked = (myBase.combatDelay || 0) > 0 || (myBase.underAttackCd || 0) > 2;
      if (baseAttacker && (bestThreatScore < 650 || (baseAttacked && bestThreatScore < 950))) {
        const dToAttacker = Math.hypot(baseAttacker.x - hx, baseAttacker.y - hy);
        const urgency = baseAttacked ? 2250 : 1850;
        consider(
          {
            x: baseAttacker.x,
            y: baseAttacker.y,
            dist: dToAttacker,
            kind: 'defend_base',
            label: '🚨 回防守护我方基地',
          },
          urgency - dToAttacker * 0.25 + (650 - Math.min(650, bestThreatScore)) * 0.65
        );
      } else if (baseAttacked && !baseAttacker) {
        const dBase = Math.hypot(myBase.x - hx, myBase.y - hy);
        consider(
          { x: myBase.x, y: myBase.y, dist: dBase, kind: 'defend_base', label: '🚨 基地遇袭紧急回防' },
          1820 - dBase * 0.22
        );
      }
    }

    // Priority #1B / Survival: Retreat to team Fountain on critical HP (unless close repair kit is right next to us)
    const myFountain = ARENA_FOUNTAINS?.[selfTeam];
    const retreatHp = stance === 'aggressive' ? 0.24 : stance === 'defensive' ? 0.46 : 0.32;
    if (myFountain && selfHpPct < retreatHp && !((self.shieldTimer || 0) > 0)) {
      const df = Math.hypot(myFountain.x - hx, myFountain.y - hy);
      if (df > (myFountain.r ?? 140) * 0.6) {
        consider(
          { x: myFountain.x, y: myFountain.y, dist: df, kind: 'fountain', label: '⛲ 撤回泉水回血' },
          1440 - df * 0.16 + (1 - selfHpPct) * 320
        );
      }
    }

    // Supplies (repair at critical HP near unit stays top local micro-priority; coolant on heavy CD)
    const orbs = snapshot.energyOrbs || [];
    const totalCd = (self.skillCooldowns?.[0] || 0) + (self.skillCooldowns?.[1] || 0) + (self.skillCooldowns?.[2] || 0);
    for (let i = 0; i < orbs.length; i++) {
      const orb = orbs[i];
      if (!orb) continue;
      const d = Math.hypot(orb.x - hx, orb.y - hy);
      if (d > 680) continue;
      const angDiff = Math.abs(normalizeAngle(Math.atan2(orb.y - hy, orb.x - hx) - curAngle));
      const kind = orb.kind || (orb.isDrop ? 'salvage' : 'repair');
      let tacticalScore = 540;
      let orbLabel = '✦ 拾取战地补给';
      if (kind === 'repair') {
        const woundBonus = (self.woundTimer || 0) > 0 || (self.voltStunTimer || 0) > 0 ? 120 : 0;
        const criticalBonus = selfHpPct < 0.40 ? 960 : selfHpPct < 0.72 ? 320 : 40;
        tacticalScore = 510 + woundBonus + criticalBonus;
        orbLabel = '🔧 抢占纳米维修箱';
      } else if (kind === 'overdrive') {
        const odBonus = (self.overdriveTimer || 0) <= 1.0 && selfHpPct > 0.4 ? 220 : 45;
        tacticalScore = 580 + odBonus + (stance === 'aggressive' ? 75 : 0);
        orbLabel = '🔥 抢占武器超载';
      } else if (kind === 'shield') {
        const shBonus = (self.shieldTimer || 0) <= 0.5 ? 210 : 30;
        tacticalScore = 580 + shBonus + (stance === 'defensive' ? 65 : 0);
        orbLabel = '🛡️ 抢占偏导护盾';
      } else if (kind === 'coolant') {
        const cdWeight = totalCd >= 10 ? 640 : totalCd >= 5 ? 360 : totalCd >= 2 ? 150 : 35;
        tacticalScore = 580 + cdWeight;
        orbLabel = '❄️ 抢占散热超频';
      } else if (kind === 'salvage') {
        const chainBonus = ((self.overdriveTimer || 0) > 0 || (self.coolantTimer || 0) > 0) ? 105 : 40;
        tacticalScore = 620 + chainBonus;
        orbLabel = '⚙ 回收机甲残骸';
      }
      const val = tacticalScore - d * 0.56 - angDiff * 16;
      consider({ x: orb.x, y: orb.y, dist: d, kind: 'orb', orbKind: kind, label: orbLabel }, val);
    }

    // Vector thruster pads
    const rings = snapshot.boostRings || [];
    for (let i = 0; i < rings.length; i++) {
      const ring = rings[i];
      if ((ring.cd || 0) > 0) continue;
      const d = Math.hypot(ring.x - hx, ring.y - hy);
      if (d > 640) continue;
      const cleanseBonus = (self.voltStunTimer || 0) > 0 ? 250 : 0;
      const val = 610 + cleanseBonus - d * 0.52;
      consider({ x: ring.x, y: ring.y, dist: d, kind: 'boostRing', label: cleanseBonus > 0 ? '⚡ 踩垫解控' : '⭕ 抢矢量推进垫' }, val);
    }

    // Priority #2: Push & Destroy Enemy Turret / Base Crystal
    const enemyTurret = getTeamTurret(snapshot, enemyTeam);
    const enemyBase = getTeamBase(snapshot, enemyTeam);
    const siegeObj = (enemyTurret && !enemyTurret.destroyed) ? enemyTurret : enemyBase;
    if (siegeObj && !siegeObj.destroyed) {
      const ds = Math.hypot(siegeObj.x - hx, siegeObj.y - hy);
      const standDist = clamp((aaCfg.range || 240) * 0.78 + (siegeObj.r || 36), 80, (siegeObj.attackRange || 270) + 120);
      const overlordBoost = (self.overlordBuffTimer || 0) > 0 ? 290 : 0;
      const allyCount = threats.allies.filter((a) => Math.hypot(a.x - siegeObj.x, a.y - siegeObj.y) < 520).length;
      const enemyGuard = enemies.filter((e) => !e.intangible && Math.hypot(e.x - siegeObj.x, e.y - siegeObj.y) < 420).length;
      const pushBonus = (selfHpPct > 0.50 ? 1150 : 620) + overlordBoost + allyCount * 110 - enemyGuard * 95 + (stance === 'aggressive' ? 90 : stance === 'defensive' ? -110 : 0);
      const angFromStruct = Math.atan2(hy - siegeObj.y, hx - siegeObj.x);
      const tx = ds < standDist + 35 ? siegeObj.x + Math.cos(angFromStruct) * standDist * 0.92 : siegeObj.x;
      const ty = ds < standDist + 35 ? siegeObj.y + Math.sin(angFromStruct) * standDist * 0.92 : siegeObj.y;
      const siegeScore = pushBonus - ds * 0.24;
      primarySiegeStruct = siegeObj;
      consider(
        {
          x: clamp(tx, 80, worldW - 80),
          y: clamp(ty, 80, worldH - 80),
          structObj: siegeObj,
          dist: ds,
          kind: siegeObj.kind === 'base' ? 'siege_base' : 'siege_turret',
          label: siegeObj.kind === 'base' ? '🏰 强攻敌方基地' : '🗼 摧毁敌方守护塔',
        },
        siegeScore
      );
    }

    // Priority #3: River Bosses (Tyrant / Overlord) & Jungle Buffs (Blue / Red)
    const neutrals = snapshot.neutrals || [];
    for (let i = 0; i < neutrals.length; i++) {
      const camp = neutrals[i];
      if (!camp || !camp.alive) continue;
      const dc = Math.hypot(camp.x - hx, camp.y - hy);
      const isBoss = camp.kind === 'tyrant' || camp.kind === 'overlord';
      if (isBoss) {
        if (selfHpPct < 0.45 && camp.aggroTargetId !== self.id) continue;
        if (camp.aoeWindup > 0 && dc < (camp.aoeRadius || 185) + 32) continue;
        const alliesNear = threats.allies.filter((a) => Math.hypot(a.x - camp.x, a.y - camp.y) < 520).length;
        const engaged = camp.aggroTargetId != null ? 240 : 0;
        const bossScore = 1040 + alliesNear * 130 + engaged + (selfHpPct > 0.65 ? 85 : -90) - dc * 0.26;
        if (!primaryNeutral || bossScore > 900) primaryNeutral = camp;
        consider(
          {
            x: camp.x,
            y: camp.y,
            campObj: camp,
            dist: dc,
            kind: 'neutral_boss',
            label: camp.kind === 'tyrant' ? '🐲 争夺星核暴君' : '👑 争夺暗影主宰',
          },
          bossScore
        );
      } else if (dc < 1100) {
        const needsBlue = camp.kind === 'blue_buff' && (self.blueBuffTimer || 0) < 4 && (role === 'mage' || role === 'support' || totalCd >= 5);
        const needsRed = camp.kind === 'red_buff' && (self.redBuffTimer || 0) < 4 && (role === 'marksman' || role === 'assassin' || role === 'warrior');
        const alreadyHas = (camp.kind === 'blue_buff' && (self.blueBuffTimer || 0) > 6) || (camp.kind === 'red_buff' && (self.redBuffTimer || 0) > 6);
        const campBonus = (needsBlue || needsRed) ? 260 : alreadyHas ? -280 : 120;
        const score = 880 + campBonus + (camp.aggroTargetId === self.id ? 260 : 0) - dc * 0.34;
        if (!primaryNeutral && dc < 420) primaryNeutral = camp;
        consider(
          {
            x: camp.x,
            y: camp.y,
            campObj: camp,
            dist: dc,
            kind: 'neutral_buff',
            label: camp.kind === 'blue_buff' ? '💙 夺取苍蓝魔像' : '❤️ 夺取绯红石像',
          },
          score
        );
      }
    }

    // Enemy Heroes teamfight / pickoff
    const chaseBias = stance === 'aggressive' ? 160 : stance === 'defensive' ? -160 : 0;
    for (let i = 0; i < enemies.length; i++) {
      const en = enemies[i];
      if (en.dist > 820 || en.intangible) continue;
      const leadDist = (en.speed ?? 175) < 10 ? 0 : 105;
      const ix = clamp(en.x + Math.cos(en.angle) * leadDist, 80, worldW - 80);
      const iy = clamp(en.y + Math.sin(en.angle) * leadDist, 80, worldH - 80);
      const dInter = Math.hypot(ix - hx, iy - hy);
      const lowHpBonus = en.hpPct < 0.45 ? 420 * (1 - en.hpPct) : (en.len <= 5 ? 210 : 0);
      const frozenBonus = en.frosted ? 190 : 0;
      const ghostHunt = (self.ghostTimer || 0) > 0 ? 480 : 0;
      const warBonus = role !== 'support' && ((self.frenzyTimer || 0) > 0 || (self.pulseTimer || 0) > 0 || (self.shieldTimer || 0) > 0) ? 220 : 0;
      let score = 580 + lowHpBonus + frozenBonus + ghostHunt + warBonus + chaseBias - dInter * 0.44;
      if (role === 'marksman') {
        score = en.dist < 230 ? -999 : 600 + lowHpBonus + frozenBonus + chaseBias * 0.6 - Math.abs(en.dist - 360) * 0.45;
      } else if (role === 'support') {
        score = en.dist < 165 ? -600 : 460 + lowHpBonus * 0.7 + frozenBonus * 0.7 + chaseBias * 0.5 - Math.abs(en.dist - 245) * 0.55;
      }
      consider(
        {
          x: ix,
          y: iy,
          dist: dInter,
          kind: 'intercept',
          label: ghostHunt > 0 ? '👻 幽影穿敌' : lowHpBonus > 0 ? '⚔️ 收割残血' : '⚔️ 正面交战',
        },
        score
      );
    }

    // Legacy meteor fallback if active
    const me = threats.meteor || snapshot.meteorEvent;
    if (me) {
      const d = Math.hypot(me.x - hx, me.y - hy);
      if (d < 1400) {
        consider({ x: me.x, y: me.y, dist: d, kind: 'meteor', label: '🛰️ 抢占反应堆' }, 960 - d * 0.35);
      }
    }

    // Stealth bush tactical retreat
    const bushes = snapshot.bushes;
    if (bushes && selfHpPct < retreatHp + 0.08 && !((self.shieldTimer || 0) > 0 || (self.ghostTimer || 0) > 0)) {
      let bestBush = null;
      let bestBushDist = 420;
      for (let i = 0; i < bushes.length; i++) {
        const b = bushes[i];
        const db = Math.hypot(b.x - hx, b.y - hy);
        if (db < bestBushDist) {
          const enemyNearBush = nearestOpp && Math.hypot(nearestOpp.x - b.x, nearestOpp.y - b.y) < b.r + 140;
          if (!enemyNearBush) {
            bestBushDist = db;
            bestBush = b;
          }
        }
      }
      if (bestBush) {
        consider({ x: bestBush.x, y: bestBush.y, dist: bestBushDist, kind: 'bush', label: '🌿 入草隐身回血' }, 920 - bestBushDist * 0.45);
      }
    }

    let roleDesiredAngle = null;
    let roleLabel = '';
    if (nearestOpp && best?.kind !== 'defend_base' && best?.kind !== 'fountain') {
      const toOppAngle = Math.atan2(nearestOpp.y - hy, nearestOpp.x - hx);
      const oppDist = nearestOpp.dist;
      const strafeDir = ((String(self.id || '').charCodeAt(0) || 1) & 1) === 0 ? 1 : -1;
      const ultActive =
        (self.frenzyTimer || 0) > 0 || (self.barrageTimer || 0) > 0 || (self.sniperTimer || 0) > 0 ||
        (self.shieldTimer || 0) > 0 || (self.pulseTimer || 0) > 0 || (self.ghostTimer || 0) > 0 ||
        (self.decoyTimer || 0) > 0 || (self.frostTimer || 0) > 0 || (self.blazeTimer || 0) > 0 || (self.greedTimer || 0) > 0;

      if ((role === 'marksman' || role === 'mage') && oppDist < aaCfg.range * 1.05 && (ultActive || best?.kind === 'intercept')) {
        if (oppDist < aaCfg.range * 0.58) {
          roleDesiredAngle = normalizeAngle(toOppAngle + Math.PI);
          roleLabel = role === 'marksman' ? '🏹 射手拉扯风筝' : '✨ 法师拉开身位';
        } else if (oppDist <= aaCfg.range * 0.96 && !lineBlockedByWalls(hx, hy, nearestOpp.x, nearestOpp.y, ARENA_OBSTACLES)) {
          roleDesiredAngle = normalizeAngle(toOppAngle + strafeDir * 1.15);
          roleLabel = role === 'marksman' ? '🏹 射手走A拉扯' : '✨ 法师游走输出';
        }
      } else if (role === 'assassin' && (self.ghostTimer || 0) > 0 && oppDist < 540) {
        roleDesiredAngle = toOppAngle;
        roleLabel = '👻 幽影穿墙强袭';
      } else if ((role === 'support' || role === 'warrior') && threats.allies.length > 0 && (!best || bestScore < 720)) {
        const ally = threats.allies[0];
        const enemyDivingAlly = ally.hpPct < 0.55 && Math.hypot(nearestOpp.x - ally.x, nearestOpp.y - ally.y) < 300;
        if (enemyDivingAlly) {
          roleDesiredAngle = toOppAngle;
          roleLabel = '🛡️ 协防反打护友';
        } else if (role === 'support' && oppDist < 165 && !((self.shieldTimer || 0) > 0)) {
          roleDesiredAngle = normalizeAngle(toOppAngle + Math.PI * 0.85);
          roleLabel = '✨ 辅助拉扯保命';
        } else if (role === 'support' && ally.dist > 280) {
          roleDesiredAngle = Math.atan2(ally.y - hy, ally.x - hx);
          roleLabel = '✨ 辅助靠拢队友';
        }
      }
    }

    if (!best) {
      // Role-aware early lane spread (Top/Mid/Bot) converging onto enemy base
      const laneIdx = botState?.laneIdx ?? 1;
      const laneWaypoints = [
        { x: 520, y: 520, label: '⚔️ 上路边线支援' },
        { x: 1400, y: 1400, label: '⚔️ 中路河道推进' },
        { x: 2280, y: 2280, label: '⚔️ 下路边线推进' },
      ];
      const wp = laneWaypoints[laneIdx % 3];
      const dWp = wp ? Math.hypot(wp.x - hx, wp.y - hy) : 0;
      const enemyTarget = getTeamBase(snapshot, enemyTeam) || ARENA_BASES?.[enemyTeam];
      const earlyLanePhase = (snapshot.simTime || 0) < 42 && laneIdx !== 1 && dWp > 260;
      const lx = earlyLanePhase ? wp.x : (enemyTarget ? enemyTarget.x : worldW * 0.5);
      const ly = earlyLanePhase ? wp.y : (enemyTarget ? enemyTarget.y : worldH * 0.5);
      best = {
        x: lx,
        y: ly,
        dist: Math.hypot(lx - hx, ly - hy),
        kind: 'lane_push',
        label: earlyLanePhase ? wp.label : '⚔️ 兵线推进',
      };
    }

    // Route cleanly around capsule walls
    const ghostActive = (self.ghostTimer || 0) > 0;
    let routed = { angle: roleDesiredAngle ?? Math.atan2(best.y - hy, best.x - hx), blockedByWall: false, wallDist: Infinity };
    if (roleDesiredAngle === null) {
      routed = this._findWallDetour(hx, hy, best.x, best.y, worldW, worldH, ghostActive);
    }

    return {
      target: best,
      desiredAngle: routed.angle,
      blockedByWall: routed.blockedByWall,
      wallDist: routed.wallDist,
      nearestOpp,
      nearestOppDist,
      primarySiegeStruct,
      primaryNeutral,
      reason: roleLabel || best.label,
    };
  }

  _computePredictiveAim(self, target, projSpeed = 0, wallPierce = false) {
    if (!target) return null;
    if (!wallPierce && lineBlockedByWalls(self.x, self.y, target.x, target.y, ARENA_OBSTACLES)) {
      return null;
    }
    if (projSpeed > 0) {
      const spd = Number.isFinite(target.speed) ? target.speed : 0;
      const vx = (target.dirX ?? Math.cos(target.angle || 0)) * spd;
      const vy = (target.dirY ?? Math.sin(target.angle || 0)) * spd;
      return solveBallisticIntercept(self.x, self.y, target.x, target.y, vx, vy, projSpeed, 0.50).angle;
    }
    return Math.atan2(target.y - self.y, target.x - self.x);
  }

  _evaluateSkills(self, steerInfo, threats, strat, curAngle, stance = 'balanced') {
    const cds = self.skillCooldowns || [0, 0, 0];
    const cd0 = cds[0] ?? 99;
    const cd1 = cds[1] ?? 99;
    const cd2 = cds[2] ?? 99;
    const heroIdx = self.heroIdx ?? DEFAULT_HERO_IDX;
    const kit = HERO_KITS[HERO_ROSTER[heroIdx]?.skill || self.ownSkill || 'frost'] || HERO_KITS.frost;
    const sk0 = kit[0] || {};
    const sk1 = kit[1] || {};

    const nearestOpp = strat.nearestOpp;
    const nearestOppDist = strat.nearestOppDist;
    const isUrgentDanger = !isSnakeIntangible(self) && (steerInfo.danger > 0 || (steerInfo.straightDanger > 0 && nearestOppDist < 260));
    const isFrostedOrStunned = (self.voltStunTimer || 0) > 0;
    const threatProjNear = threats.arrows.length + threats.mineZones.length;
    const oppAngle = nearestOpp ? Math.atan2(nearestOpp.y - self.y, nearestOpp.x - self.x) : curAngle;
    const oppAimDiff = Math.abs(normalizeAngle(oppAngle - curAngle));
    const oppBlocked = nearestOpp ? lineBlockedByWalls(self.x, self.y, nearestOpp.x, nearestOpp.y, ARENA_OBSTACLES) : false;
    const allyNear = threats.allies.some((a) => a.dist <= 340);
    const injuredAllyNear = threats.allies.some((a) => a.dist <= 360 && a.hpPct < 0.85);
    const selfHpPct = Number.isFinite(self.hp) ? clamp(self.hp / Math.max(1, self.maxHp || 100), 0, 1) : 1;
    const selfTeam = self.team === 1 ? TEAM_RED : TEAM_BLUE;
    const stanceRange = stance === 'aggressive' ? 70 : stance === 'defensive' ? -60 : 0;

    const targetIsObj = strat.target?.kind === 'siege_turret' || strat.target?.kind === 'siege_base' || strat.target?.kind === 'neutral_boss' || strat.target?.kind === 'neutral_buff';
    const objDist = targetIsObj ? (strat.target.dist ?? Infinity) : Infinity;

    const safeDashLanding = (dist) => {
      const landX = clamp(self.x + Math.cos(steerInfo.angle) * dist, 50, WORLD_W - 50);
      const landY = clamp(self.y + Math.sin(steerInfo.angle) * dist, 50, WORLD_H - 50);
      const enemyF = ARENA_FOUNTAINS?.[1 - selfTeam];
      if (enemyF && Math.hypot(landX - enemyF.x, landY - enemyF.y) <= (enemyF.r || 140) + 40) {
        return false;
      }
      return true;
    };

    const evalSlot = (sk) => {
      if (!sk || !sk.kind) return false;
      // Tactical wall-crossing dash when routing across a thin wall on urgent chase/escape/defense
      if (sk.wallPass && strat.blockedByWall && strat.wallDist < (sk.dashDist || 200) && safeDashLanding(sk.dashDist || 200) && (strat.target?.kind === 'defend_base' || selfHpPct < 0.35 || (nearestOpp && nearestOpp.hpPct < 0.45))) {
        return true;
      }
      switch (sk.kind) {
        case 'volley': {
          if (sk.teamRadius && allyNear && (nearestOppDist < 520 + stanceRange || threatProjNear >= 1)) return true;
          const canHitObj = targetIsObj && objDist <= (sk.range || 520) * 0.9 && (!oppBlocked || sk.wallPierce);
          if (canHitObj && (!nearestOpp || nearestOppDist > 520)) return true;
          if (!nearestOpp || nearestOpp.intangible) return false;
          if (!sk.wallPierce && oppBlocked) return false;
          const maxR = (sk.range || 520) * (stance === 'aggressive' ? 0.96 : 0.92);
          const coneTol = Math.max(0.24, (sk.spread || 0.2) * 0.95 + 0.22);
          return nearestOppDist <= maxR && oppAimDiff <= coneTol;
        }
        case 'dash_nova':
          return (
            isUrgentDanger ||
            (sk.clearStun && isFrostedOrStunned) ||
            (sk.teamRadius && allyNear && nearestOppDist < 480 + stanceRange) ||
            (nearestOpp && nearestOppDist <= (sk.radius || 180) + 45 + Math.max(0, stanceRange * 0.5)) ||
            (targetIsObj && objDist <= (sk.radius || 180) + 20) ||
            threatProjNear >= 2
          );
        case 'emp_screen':
        case 'ice_nova':
        case 'pulse_slam':
          return (
            (nearestOpp && nearestOppDist <= (sk.radius || 230) + 30) ||
            (targetIsObj && objDist <= (sk.radius || 230) + 20) ||
            threatProjNear >= 1 ||
            (sk.teamRadius && allyNear && nearestOppDist < 440 + stanceRange) ||
            (sk.clearStun && isFrostedOrStunned)
          );
        case 'team_haste':
          return (
            isUrgentDanger ||
            selfHpPct < (stance === 'defensive' ? 0.80 : 0.72) ||
            injuredAllyNear ||
            (sk.clearStun && isFrostedOrStunned) ||
            (allyNear && nearestOppDist < 540 + stanceRange) ||
            nearestOppDist < 420 + stanceRange ||
            (targetIsObj && objDist < 260)
          );
        case 'team_shield':
          return isUrgentDanger || selfHpPct < (stance === 'defensive' ? 0.75 : 0.65) || injuredAllyNear || (allyNear && nearestOppDist < 460) || nearestOppDist < 260;
        case 'stealth_dash':
        case 'stealth_mine':
          return (
            isUrgentDanger ||
            (sk.teamRadius && allyNear && nearestOppDist < 460) ||
            (nearestOpp && nearestOppDist < 310 + stanceRange && !nearestOpp.intangible)
          );
        case 'mine_cluster':
          return isUrgentDanger || (sk.teamRadius && allyNear && nearestOppDist < 500) || (nearestOpp && nearestOppDist < 420 + stanceRange) || (targetIsObj && objDist < 200);
        case 'shadow_step':
          return isUrgentDanger || (nearestOpp && nearestOppDist < 440 + stanceRange);
        case 'shadow_blast':
          return (
            (nearestOpp && nearestOppDist <= (sk.radius || 210) + 25) ||
            (sk.teamRadius && allyNear && nearestOppDist < 380) ||
            isUrgentDanger
          );
        case 'gold_vault':
          return isUrgentDanger || selfHpPct < 0.78 || injuredAllyNear || (allyNear && nearestOppDist < 540) || nearestOppDist < 420;
        default:
          return nearestOppDist < 480;
      }
    };

    const wantsS1 = cd0 <= 0 ? evalSlot(sk0) : false;
    const wantsS2 = cd1 <= 0 ? evalSlot(sk1) : false;
    let wantsUlt = false;

    if (cd2 <= 0) {
      const ownSkill = self.ownSkill || 'frost';
      const rangeMod = stance === 'aggressive' ? 95 : stance === 'defensive' ? -80 : 0;
      if (ownSkill === 'shield' || ownSkill === 'ghost' || ownSkill === 'decoy') {
        wantsUlt = isUrgentDanger || selfHpPct < (stance === 'defensive' ? 0.68 : 0.5) || nearestOppDist < 360 + rangeMod || (threats.enemies.length >= 2 && nearestOppDist < 480 + rangeMod);
      } else if (ownSkill === 'frost' || ownSkill === 'pulse' || ownSkill === 'blaze') {
        wantsUlt = nearestOppDist < 380 + rangeMod || isUrgentDanger || (targetIsObj && objDist < 220 && strat.target?.kind === 'siege_base');
      } else if (ownSkill === 'sniper' || ownSkill === 'barrage') {
        const oppOk = nearestOppDist < 580 + rangeMod && oppAimDiff < (stance === 'aggressive' ? 1.1 : 0.98) && (ownSkill === 'sniper' || !oppBlocked);
        wantsUlt = oppOk || (strat.target?.kind === 'siege_base' && objDist < 420);
      } else if (ownSkill === 'frenzy') {
        wantsUlt = isUrgentDanger || injuredAllyNear || nearestOppDist < 460 + rangeMod || (allyNear && nearestOppDist < 560) || selfHpPct < 0.68;
      } else {
        wantsUlt = isUrgentDanger || injuredAllyNear || selfHpPct < 0.7 || (allyNear && nearestOppDist < 520) || nearestOppDist < 440 + rangeMod;
      }
    }

    return { wantsS1, wantsS2, wantsUlt, sk0, sk1 };
  }

  decideForSnake(world, snake, { recomputeSteer = true } = {}) {
    if (!snake || snake.dead) {
      return { angle: snake?.angle || 0, boost: false, attack: false, skill1: false, skill2: false, phase: false, attackAim: null, skillAim1: null, skillAim2: null, ultAim: null, target: null, reason: '' };
    }
    const worldW = world.worldW || WORLD_W;
    const worldH = world.worldH || WORLD_H;
    const isHuman = snake.kind !== 'bot';
    const stance = isHuman ? (world.aiStance || 'balanced') : 'balanced';
    const sensorRange = isHuman ? 340 : 320;
    const hero = HERO_ROSTER[snake.heroIdx ?? DEFAULT_HERO_IDX] || HERO_ROSTER[DEFAULT_HERO_IDX];
    const role = snake.role || hero?.role || 'mage';
    const threats = this._collectLocalThreats(world, snake, snake.x, snake.y, sensorRange);
    const botState = this._getSnakeState(snake.id, role);
    const strat = this._selectStrategicTarget(world, snake, threats, botState);
    const ignoreHazards = isSnakeIntangible(snake);

    const urgent =
      isHuman ||
      snake.x < 130 ||
      snake.x > worldW - 130 ||
      snake.y < 130 ||
      snake.y > worldH - 130 ||
      threats.sniperRays.length > 0 ||
      threats.arrows.length > 0 ||
      threats.bossAoes.length > 0 ||
      strat.nearestOppDist < 175;

    let steerInfo;
    if (!botState.cachedPlan || urgent || recomputeSteer) {
      const dangerWeight = stance === 'defensive' ? 1.18 : stance === 'aggressive' ? 0.9 : 1.0;
      steerInfo = this._pickBestAngle(
        snake.x,
        snake.y,
        snake.angle || 0,
        strat.desiredAngle,
        worldW,
        worldH,
        ignoreHazards,
        threats,
        isHuman ? 20 : 16,
        dangerWeight
      );
      botState.cachedPlan = steerInfo;
    } else {
      steerInfo = botState.cachedPlan;
    }

    const skills = this._evaluateSkills(
      snake,
      steerInfo,
      threats,
      strat,
      snake.angle || 0,
      stance
    );

    let reason = strat.reason;
    if (steerInfo.straightDanger > 0 && steerInfo.danger === 0) {
      reason = '🛡️ 急转避险';
    } else if (skills.wantsUlt) {
      reason = `${SKILL_TYPES[snake.ownSkill]?.icon || '🌀'} 开启大招`;
    }

    const aaCfg = ROLE_BASIC_ATTACK[role] || ROLE_BASIC_ATTACK.mage;
    const aaPierceWalls = hero?.basicWallPierce ?? Boolean(aaCfg.wallPierce);
    const hpRatio = snake.maxHp > 0 ? clamp((snake.hp ?? snake.maxHp) / snake.maxHp, 0, 1) : 1;
    const hidingLowHp = hpRatio < 0.30 && Boolean(world?.isSnakeStealthedFrom?.(snake, 1 - (snake.team ?? TEAM_BLUE)));

    const oppVisible = Boolean(strat.nearestOpp && !strat.nearestOpp.intangible) &&
      strat.nearestOppDist <= aaCfg.range * 0.98 &&
      (aaPierceWalls || !lineBlockedByWalls(snake.x, snake.y, strat.nearestOpp.x, strat.nearestOpp.y, ARENA_OBSTACLES));

    const structInRange = Boolean(
      strat.primarySiegeStruct &&
      !strat.primarySiegeStruct.destroyed &&
      Math.hypot(strat.primarySiegeStruct.x - snake.x, strat.primarySiegeStruct.y - snake.y) <= aaCfg.range + (strat.primarySiegeStruct.r || 36) + 12
    );

    const campInRange = Boolean(
      strat.target?.campObj &&
      strat.target.campObj.alive &&
      Math.hypot(strat.target.campObj.x - snake.x, strat.target.campObj.y - snake.y) <= aaCfg.range + (strat.target.campObj.r || 28) + 12
    );

    const wantsAttack = !hidingLowHp && (oppVisible || structInRange || campInRange);
    const primaryTarget = oppVisible
      ? strat.nearestOpp
      : (structInRange ? strat.primarySiegeStruct : (campInRange ? strat.target.campObj : strat.nearestOpp));

    const attackAim = wantsAttack
      ? this._computePredictiveAim(snake, primaryTarget, aaCfg.melee ? 0 : (aaCfg.speed || 1040), aaPierceWalls)
      : null;
    const skillAim1 = skills.wantsS1 && skills.sk0?.kind === 'volley'
      ? this._computePredictiveAim(snake, strat.nearestOpp || primaryTarget, skills.sk0.speed || 760, Boolean(skills.sk0.wallPierce))
      : null;
    const skillAim2 = skills.wantsS2 && skills.sk1?.kind === 'volley'
      ? this._computePredictiveAim(snake, strat.nearestOpp || primaryTarget, skills.sk1.speed || 760, Boolean(skills.sk1.wallPierce))
      : null;
    const ultAim = skills.wantsUlt && (snake.ownSkill === 'barrage' || snake.ownSkill === 'sniper' || snake.ownSkill === 'decoy')
      ? this._computePredictiveAim(snake, strat.nearestOpp || primaryTarget, snake.ownSkill === 'barrage' ? (SKILL_CONFIG.barrageSpeed || 740) : 0, snake.ownSkill === 'sniper')
      : null;

    return {
      angle: steerInfo.angle,
      boost: false,
      attack: wantsAttack,
      skill1: skills.wantsS1,
      skill2: skills.wantsS2,
      phase: skills.wantsUlt,
      attackAim,
      skillAim1,
      skillAim2,
      ultAim,
      target: strat.target,
      reason,
    };
  }

  decide(rawState) {
    const worldW = rawState.worldW || WORLD_W;
    const worldH = rawState.worldH || WORLD_H;
    const head = rawState.head || { x: worldW * 0.5, y: worldH * 0.5 };
    const curAngle = rawState.angle || 0;
    const self = {
      id: rawState.selfOwner || 'player',
      kind: 'local',
      x: head.x,
      y: head.y,
      angle: curAngle,
      team: rawState.team ?? TEAM_BLUE,
      heroIdx: rawState.heroIdx ?? DEFAULT_HERO_IDX,
      ownSkill: rawState.ownSkill || 'frost',
      role: SKILL_TYPES[rawState.ownSkill]?.role,
      hp: rawState.hp,
      maxHp: rawState.maxHp,
      skillCooldowns: rawState.skillCooldowns || [0, 0, rawState.phaseCooldown ?? 0],
      ghostTimer: rawState.ghostTimer || 0,
      shieldTimer: rawState.shieldTimer || 0,
      frenzyTimer: rawState.frenzyTimer || 0,
      greedTimer: rawState.greedTimer || 0,
      frostTimer: rawState.frostTimer || 0,
      blazeTimer: rawState.blazeTimer || 0,
      pulseTimer: rawState.pulseTimer || 0,
      decoyTimer: rawState.decoyTimer || 0,
      barrageTimer: rawState.barrageTimer || 0,
      sniperTimer: rawState.sniperTimer || 0,
      spawnProtectTimer: rawState.spawnProtectTimer || 0,
      voltStunTimer: rawState.voltStunTimer || 0,
      woundTimer: rawState.woundTimer || 0,
      overdriveTimer: rawState.overdriveTimer || 0,
      coolantTimer: rawState.coolantTimer || 0,
    };
    return this.decideForSnake({
      worldW,
      worldH,
      snakes: rawState.snakes || rawState.enemies || rawState.ghosts || [],
      structures: rawState.structures,
      neutrals: rawState.neutrals,
      playerHead: rawState.playerHead,
      boostRings: rawState.boostRings,
      energyOrbs: rawState.energyOrbs,
      portals: rawState.portals,
      aiStance: rawState.aiStance,
      isSnakeStealthedFrom: rawState.isSnakeStealthedFrom,
      blazeZones: rawState.blazeZones,
      decoys: rawState.decoys,
      barrageArrows: rawState.barrageArrows,
      sniperBeams: rawState.sniperBeams,
      meteorEvent: rawState.meteorEvent,
    }, self, { recomputeSteer: true });
  }
}
