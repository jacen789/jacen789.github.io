import {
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
import { clamp, normalizeAngle, pointToSegmentDistSq } from '../core/math.js';
import { getSnakeTier, isSnakeIntangible } from './snake.js';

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
      meteor: null,
    };
    this._anglesScratch = [];
    this._penScore = 0;
    this._penDanger = 0;
  }

  reset() {
    this._snakeState.clear();
  }

  _getSnakeState(snakeId) {
    const key = snakeId ?? '__default__';
    let st = this._snakeState.get(key);
    if (!st) {
      st = {
        roamAngle: Math.random() * Math.PI * 2,
        roamTimer: 0,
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
    out.meteor = null;

    const snakeList = snapshot.snakes || snapshot.enemies || snapshot.ghosts || [];

    const pushSnake = (sn, isLegacyPlayerHead = false) => {
      if (!sn) return;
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
      const len = sn.body ? sn.body.length : 8;
      const knownSpd = Number.isFinite(sn.lastSpeed) ? sn.lastSpeed : null;
      const recFrosted = (sn.voltStunTimer || 0) > 0 || (sn.pulsePushTime || 0) > 0;
      const recFrenzy = (sn.frenzyTimer || 0) > 0;
      const estSpeed = knownSpd !== null && knownSpd < 10 ? 0 : (recFrosted ? 160 : recFrenzy ? 300 : 250);
      const rec = {
        id: sn.id,
        x: snX,
        y: snY,
        angle: snA,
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

    // Sort allies by injury urgency + proximity so supports assist nearest/low-HP allies first
    allies.sort((a, b) => (a.hpPct - b.hpPct) * 260 + (a.dist - b.dist));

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
    const wallMargin = 48 + stepIdx * 10;
    if (px < wallMargin || px > worldW - wallMargin || py < wallMargin || py > worldH - wallMargin) {
      this._penScore = stepIdx === 0 ? -95000 : -45000;
      this._penDanger = 2;
      return;
    }

    const distEdge = Math.min(px, worldW - px, py, worldH - py);
    if (distEdge < 135) {
      score -= (135 - distEdge) * (stepIdx === 0 ? 18 : 9);
    }

    const falloff = stepIdx === 0 ? 1.0 : stepIdx === 1 ? 0.58 : 0.34;
    const safeClear = HEAD_R + SEG_R + 22;
    const safeClear2 = safeClear * safeClear;
    const softClear = safeClear + 52;
    const softClear2 = softClear * softClear;

    if (!ignoreHazards) {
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
    const curAngle = self.angle;
    const worldW = snapshot.worldW || WORLD_W;
    const worldH = snapshot.worldH || WORLD_H;
    const ownSkill = self.ownSkill || 'frost';
    const meta = SKILL_TYPES[ownSkill] || {};
    const role = self.role || meta.role || 'warrior';
    const stance = self.kind !== 'bot' ? (snapshot.aiStance || 'balanced') : 'balanced';
    const selfHpPct = Number.isFinite(self.hp) ? clamp(self.hp / Math.max(1, self.maxHp || 100), 0, 1) : 1;

    let best = null;
    let bestScore = -Infinity;

    const consider = (item, rawScore) => {
      if (rawScore > bestScore) {
        bestScore = rawScore;
        best = item;
      }
    };

    const me = threats.meteor || snapshot.meteorEvent;
    if (me) {
      const d = Math.hypot(me.x - hx, me.y - hy);
      if (d < 1650) {
        const blessR = SKILL_CONFIG.meteorBlessRadius || 180;
        let tx = me.x;
        let ty = me.y;
        // Once comfortably inside the 180px bless ring, orbit its perimeter instead of piling onto center
        if (d <= blessR - 25) {
          const orbitAng = Math.atan2(hy - me.y, hx - me.x) + 0.85;
          const orbitR = blessR * 0.68;
          tx = clamp(me.x + Math.cos(orbitAng) * orbitR, 90, worldW - 90);
          ty = clamp(me.y + Math.sin(orbitAng) * orbitR, 90, worldH - 90);
        }
        const angDiff = Math.abs(normalizeAngle(Math.atan2(ty - hy, tx - hx) - curAngle));
        const stunBonus = (self.voltStunTimer || 0) > 0 ? 120 : 0;
        const urgency = Math.max(0, 10 - (me.timer || 3)) * 28;
        const stanceBonus = stance === 'defensive' ? -70 : stance === 'aggressive' ? 60 : 0;
        consider({ x: tx, y: ty, dist: d, kind: 'meteor', label: d <= blessR ? '☄️ 守卫星圈赐福' : '☄️ 抢占星核赐福' }, 940 + urgency + stunBonus + stanceBonus - d * 0.42 - angDiff * 18);
      }
    }

    const rings = snapshot.boostRings || [];
    for (let i = 0; i < rings.length; i++) {
      const ring = rings[i];
      if ((ring.cd || 0) > 0) continue;
      const d = Math.hypot(ring.x - hx, ring.y - hy);
      if (d > 760) continue;
      const angDiff = Math.abs(normalizeAngle(Math.atan2(ring.y - hy, ring.x - hx) - curAngle));
      const cleanseBonus = (self.voltStunTimer || 0) > 0 ? 240 : 0;
      const stanceRingBonus = stance === 'defensive' ? 110 : stance === 'aggressive' ? -45 : 0;
      const val = 660 + cleanseBonus + stanceRingBonus - d * 0.56 - angDiff * 22;
      consider({ x: ring.x, y: ring.y, dist: d, kind: 'boostRing', label: cleanseBonus > 0 ? '⚡ 踩环解控' : '⭕ 抢加速环' }, val);
    }

    let nearestOpp = null;
    let nearestOppDist = Infinity;
    const enemies = threats.enemies;
    const chaseBias = stance === 'aggressive' ? 160 : stance === 'defensive' ? -160 : 0;
    for (let i = 0; i < enemies.length; i++) {
      const en = enemies[i];
      if (en.dist < nearestOppDist) {
        nearestOppDist = en.dist;
        nearestOpp = en;
      }
      if (en.dist > 820 || en.intangible) continue;
      const leadDist = (en.speed ?? 175) < 10 ? 0 : 115;
      const ix = clamp(en.x + Math.cos(en.angle) * leadDist, 90, worldW - 90);
      const iy = clamp(en.y + Math.sin(en.angle) * leadDist, 90, worldH - 90);
      const dInter = Math.hypot(ix - hx, iy - hy);
      const lowHpBonus = en.hpPct < 0.45 ? 360 * (1 - en.hpPct) : (en.len <= 5 ? 240 : 0);
      const frozenBonus = en.frosted ? 190 : 0;
      const ghostHunt = (self.ghostTimer || 0) > 0 ? 480 : 0;
      const warBonus = role !== 'support' && ((self.frenzyTimer || 0) > 0 || (self.pulseTimer || 0) > 0 || (self.shieldTimer || 0) > 0) ? 240 : 0;
      let score = 460 + lowHpBonus + frozenBonus + ghostHunt + warBonus + chaseBias - dInter * 0.52;
      if (role === 'marksman') {
        score = en.dist < 240 ? -999 : 460 + lowHpBonus + frozenBonus + chaseBias * 0.6 - Math.abs(en.dist - 380) * 0.48;
      } else if (role === 'support') {
        // Supports skirmish at mid-range around allies instead of head-on diving
        score = en.dist < 175 ? -600 : 340 + lowHpBonus * 0.7 + frozenBonus * 0.7 + chaseBias * 0.5 - Math.abs(en.dist - 245) * 0.55;
      }
      consider(
        {
          x: ix,
          y: iy,
          dist: dInter,
          kind: 'intercept',
          label: ghostHunt > 0 ? '👻 幽影穿敌' : lowHpBonus > 0 ? '⚔️ 收割残血' : '⚔️ 截杀走位',
        },
        score
      );
    }

    const portals = snapshot.portals || [];
    if (portals.length >= 2 && self.kind !== 'bot') {
      for (let i = 0; i < portals.length; i++) {
        const po = portals[i];
        if ((po.cd || 0) > 0) continue;
        const d = Math.hypot(po.x - hx, po.y - hy);
        if (d < 65 || d > 420) continue;
        const exit = portals[(i + 1) % portals.length];
        const escapeWant = selfHpPct < (stance === 'defensive' ? 0.55 : 0.45) && nearestOppDist < 320;
        const exitNearMeteor = Boolean(me && exit && Math.hypot(me.x - exit.x, me.y - exit.y) + 320 < Math.hypot(me.x - hx, me.y - hy));
        if (escapeWant || exitNearMeteor) {
          const val = (escapeWant ? 760 : 690) - d * 0.45 + (stance === 'defensive' ? 80 : 0);
          consider({ x: po.x, y: po.y, dist: d, kind: 'portal', label: '🌀 传送门转点' }, val);
        }
      }
    }

    let roleDesiredAngle = null;
    let roleLabel = '';
    const retreatHp = stance === 'aggressive' ? 0.22 : stance === 'defensive' ? 0.50 : 0.36;

    // Low-HP bush stealth retreat when a nearby bush is safe from enemies
    const bushes = snapshot.bushes;
    if (bushes && selfHpPct < retreatHp + 0.08 && !((self.shieldTimer || 0) > 0 || (self.ghostTimer || 0) > 0)) {
      let bestBush = null;
      let bestBushDist = 460;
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
        consider({ x: bestBush.x, y: bestBush.y, dist: bestBushDist, kind: 'bush', label: '🌿 入草隐身回血' }, 860 - bestBushDist * 0.5 + (stance === 'defensive' ? 90 : 0));
      }
    }

    if (nearestOpp) {
      const toOppAngle = Math.atan2(nearestOpp.y - hy, nearestOpp.x - hx);
      const oppDist = nearestOpp.dist;
      const ultActive =
        (self.frenzyTimer || 0) > 0 ||
        (self.barrageTimer || 0) > 0 ||
        (self.sniperTimer || 0) > 0 ||
        (self.shieldTimer || 0) > 0 ||
        (self.pulseTimer || 0) > 0 ||
        (self.ghostTimer || 0) > 0 ||
        (self.decoyTimer || 0) > 0 ||
        (self.frostTimer || 0) > 0 ||
        (self.blazeTimer || 0) > 0 ||
        (self.greedTimer || 0) > 0;

      if (selfHpPct < retreatHp && oppDist < 360 && !((self.shieldTimer || 0) > 0 || (self.ghostTimer || 0) > 0)) {
        if (best?.kind === 'bush' && best.dist < 360) {
          roleDesiredAngle = Math.atan2(best.y - hy, best.x - hx);
          roleLabel = '🌿 撤入草丛回血';
        } else {
          roleDesiredAngle = normalizeAngle(toOppAngle + Math.PI);
          roleLabel = '💚 低血脱战回血';
        }
      } else if (role === 'marksman' && oppDist < 560 && (ultActive || bestScore < 420)) {
        if (oppDist < 265) {
          roleDesiredAngle = normalizeAngle(toOppAngle + Math.PI);
          roleLabel = '🏹 射手拉扯风筝';
        } else if (oppDist > 420 && ultActive) {
          roleDesiredAngle = toOppAngle;
          roleLabel = '🎯 射手锁敌输出';
        }
      } else if (role === 'assassin' && (self.ghostTimer || 0) > 0 && oppDist < 540) {
        roleDesiredAngle = toOppAngle;
        roleLabel = '👻 幽影穿身掠夺';
      } else if (role === 'mage' && oppDist < 420 && ultActive && (!best || bestScore < 460)) {
        if (ownSkill === 'frost') {
          roleDesiredAngle = oppDist < 150 ? normalizeAngle(toOppAngle + Math.PI * 0.65) : toOppAngle;
          roleLabel = '❄️ 冰法控场拉扯';
        } else {
          const bx = nearestOpp.x + Math.cos(nearestOpp.angle) * 100;
          const by = nearestOpp.y + Math.sin(nearestOpp.angle) * 100;
          roleDesiredAngle = Math.atan2(by - hy, bx - hx);
          roleLabel = '🔥 火法封路布雷';
        }
      } else if (role === 'warrior' && ultActive && oppDist < 460 && (!best || bestScore < 490)) {
        roleDesiredAngle = toOppAngle;
        roleLabel = '🛡️ 战士压进开团';
      } else if (role === 'support' && threats.allies.length > 0 && (!best || bestScore < 460 || (self.greedTimer || 0) > 0 || (self.frenzyTimer || 0) > 0 || stance === 'defensive')) {
        const ally = threats.allies[0];
        if (oppDist < 165 && !((self.shieldTimer || 0) > 0)) {
          roleDesiredAngle = normalizeAngle(toOppAngle + Math.PI * 0.85);
          roleLabel = '✨ 辅助拉扯保命';
        } else if (ally.dist > 250) {
          roleDesiredAngle = Math.atan2(ally.y - hy, ally.x - hx);
          roleLabel = '✨ 辅助靠拢队友';
        }
      }
    }

    if (!best) {
      if (nearestOpp) {
        best = {
          x: nearestOpp.x,
          y: nearestOpp.y,
          dist: nearestOpp.dist,
          kind: 'hunt',
          label: '⚔️ 巡猎敌军',
        };
      } else {
        botState.roamTimer -= 0.05;
        if (botState.roamTimer <= 0 || hx < 260 || hx > worldW - 260 || hy < 260 || hy > worldH - 260) {
          botState.roamTimer = 2.0 + Math.random() * 1.5;
          const cx = worldW * (0.28 + Math.random() * 0.44);
          const cy = worldH * (0.28 + Math.random() * 0.44);
          botState.roamAngle = Math.atan2(cy - hy, cx - hx);
        }
        best = {
          x: hx + Math.cos(botState.roamAngle) * 260,
          y: hy + Math.sin(botState.roamAngle) * 260,
          dist: 260,
          kind: 'roam',
          label: '🧭 巡逻备战',
        };
      }
    }

    const desiredAngle = roleDesiredAngle !== null
      ? roleDesiredAngle
      : Math.atan2(best.y - hy, best.x - hx);

    return {
      target: best,
      desiredAngle,
      nearestOpp,
      nearestOppDist,
      reason: roleLabel || best.label,
    };
  }

  _evaluateSkills(self, steerInfo, threats, nearestOpp, nearestOppDist, curAngle, stance = 'balanced') {
    const cds = self.skillCooldowns || [0, 0, 0];
    const cd0 = cds[0] ?? 99;
    const cd1 = cds[1] ?? 99;
    const cd2 = cds[2] ?? 99;
    const heroIdx = self.heroIdx ?? DEFAULT_HERO_IDX;
    const kit = HERO_KITS[HERO_ROSTER[heroIdx]?.skill || self.ownSkill || 'frost'] || HERO_KITS.frost;
    const sk0 = kit[0] || {};
    const sk1 = kit[1] || {};

    const isUrgentDanger = !isSnakeIntangible(self) && (steerInfo.danger > 0 || (steerInfo.straightDanger > 0 && nearestOppDist < 260));
    const isFrostedOrStunned = (self.voltStunTimer || 0) > 0;
    const threatProjNear = threats.arrows.length + threats.mineZones.length;
    const oppAngle = nearestOpp ? Math.atan2(nearestOpp.y - self.y, nearestOpp.x - self.x) : curAngle;
    const oppAimDiff = Math.abs(normalizeAngle(oppAngle - curAngle));
    const allyNear = threats.allies.some((a) => a.dist <= 340);
    const injuredAllyNear = threats.allies.some((a) => a.dist <= 360 && a.hpPct < 0.85);
    const selfHpPct = Number.isFinite(self.hp) ? clamp(self.hp / Math.max(1, self.maxHp || 100), 0, 1) : 1;
    const stanceRange = stance === 'aggressive' ? 70 : stance === 'defensive' ? -60 : 0;

    const evalSlot = (sk) => {
      if (!sk || !sk.kind) return false;
      switch (sk.kind) {
        case 'volley': {
          if (sk.teamRadius && allyNear && (nearestOppDist < 520 + stanceRange || threatProjNear >= 1)) return true;
          if (!nearestOpp || nearestOpp.intangible) return false;
          const maxR = (sk.range || 520) * (stance === 'aggressive' ? 0.96 : 0.92);
          const coneTol = Math.max(0.16, (sk.spread || 0.2) * 0.95 + 0.12);
          return nearestOppDist <= maxR && oppAimDiff <= coneTol;
        }
        case 'dash_nova':
          return (
            isUrgentDanger ||
            (sk.clearStun && isFrostedOrStunned) ||
            (sk.teamRadius && allyNear && nearestOppDist < 480 + stanceRange) ||
            (nearestOpp && nearestOppDist <= (sk.radius || 180) + 45 + Math.max(0, stanceRange * 0.5)) ||
            threatProjNear >= 2
          );
        case 'emp_screen':
        case 'ice_nova':
        case 'pulse_slam':
          return (
            (nearestOpp && nearestOppDist <= (sk.radius || 230) + 30) ||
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
            nearestOppDist < 420 + stanceRange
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
          return isUrgentDanger || (sk.teamRadius && allyNear && nearestOppDist < 500) || (nearestOpp && nearestOppDist < 420 + stanceRange);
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
        wantsUlt = nearestOppDist < 380 + rangeMod || isUrgentDanger;
      } else if (ownSkill === 'sniper' || ownSkill === 'barrage') {
        wantsUlt = nearestOppDist < 580 + rangeMod && oppAimDiff < (stance === 'aggressive' ? 1.05 : 0.9);
      } else if (ownSkill === 'frenzy') {
        wantsUlt = isUrgentDanger || injuredAllyNear || nearestOppDist < 460 + rangeMod || (allyNear && nearestOppDist < 560) || selfHpPct < 0.68;
      } else {
        wantsUlt = isUrgentDanger || injuredAllyNear || selfHpPct < 0.7 || (allyNear && nearestOppDist < 520) || nearestOppDist < 440 + rangeMod;
      }
    }

    return { wantsS1, wantsS2, wantsUlt };
  }

  decideForSnake(world, snake, { recomputeSteer = true } = {}) {
    const worldW = world.worldW || WORLD_W;
    const worldH = world.worldH || WORLD_H;
    const isHuman = snake.kind !== 'bot';
    const stance = isHuman ? (world.aiStance || 'balanced') : 'balanced';
    const sensorRange = isHuman ? 330 : 310;
    const threats = this._collectLocalThreats(world, snake, snake.x, snake.y, sensorRange);
    const botState = this._getSnakeState(snake.id);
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
      strat.nearestOpp,
      strat.nearestOppDist,
      snake.angle || 0,
      stance
    );

    let reason = strat.reason;
    if (steerInfo.straightDanger > 0 && steerInfo.danger === 0) {
      reason = '🛡️ 急转避险';
    } else if (skills.wantsUlt) {
      reason = `${SKILL_TYPES[snake.ownSkill]?.icon || '🌀'} 开启大招`;
    }

    const role = snake.role || HERO_ROSTER[snake.heroIdx ?? DEFAULT_HERO_IDX]?.role || 'mage';
    const aaCfg = ROLE_BASIC_ATTACK[role] || ROLE_BASIC_ATTACK.mage;
    const hpRatio = snake.maxHp > 0 ? clamp((snake.hp ?? snake.maxHp) / snake.maxHp, 0, 1) : 1;
    const hidingLowHp = hpRatio < 0.34 && Boolean(world?.isSnakeStealthedFrom?.(snake, 1 - (snake.team ?? TEAM_BLUE)));
    const wantsAttack = !hidingLowHp &&
      Boolean(strat.nearestOpp && !strat.nearestOpp.intangible) &&
      strat.nearestOppDist <= aaCfg.range * 0.98;

    return {
      angle: steerInfo.angle,
      boost: false,
      attack: wantsAttack,
      skill1: skills.wantsS1,
      skill2: skills.wantsS2,
      phase: skills.wantsUlt,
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
    };
    return this.decideForSnake({
      worldW,
      worldH,
      snakes: rawState.snakes || rawState.enemies || rawState.ghosts || [],
      playerHead: rawState.playerHead,
      boostRings: rawState.boostRings,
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

export { ArenaAI as PrismSnakeInfernoAI };
