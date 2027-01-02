import {
  ARENA_OBSTACLES,
  BEAST_SPACING,
  HEAD_R,
  SEG_R,
} from '../core/constants.js';
import {
  lineBlockedByWalls,
  nearbyRidges,
  normalizeAngle,
  pointToSegmentDistSq,
} from '../core/math.js';
import { groundValue } from './terrain-tactics.js';
import { computePredictiveAim, selectStrategicTarget } from './ai-targeting.js';
import { evaluateSkills } from './ai-skills.js';

export { computePredictiveAim, evaluateSkills, selectStrategicTarget };

const NO_WALLS = Object.freeze([]);
const FIRST_STEP = 52;
const EXIT_MARGIN = 42;
const LOOKAHEAD = 195;
const WALL_BUFFER = HEAD_R + 10;
const SOFT_EDGE = 28;

export function evalPointPenalty(px, py, stepIdx, worldW, worldH, ignoreHazards, threats, penOut, walls = ARENA_OBSTACLES, alongEdge = false) {
  let score = 0;
  let dangerHits = 0;
  const wallMargin = 44 + stepIdx * 8;
  if (px < wallMargin || px > worldW - wallMargin || py < wallMargin || py > worldH - wallMargin) {
    penOut.score = stepIdx === 0 ? -95000 : -45000;
    penOut.danger = 2;
    return;
  }

  const distEdge = Math.min(px, worldW - px, py, worldH - py);
  if (!alongEdge && distEdge < 120) {
    score -= (120 - distEdge) * (stepIdx === 0 ? 16 : 8);
  }

  const falloff = stepIdx === 0 ? 1.0 : stepIdx === 1 ? 0.58 : 0.34;
  if (!ignoreHazards) {
    // A sleeping family can be skirted more closely. Treat a detour as
    // a preference only, never as an incoming hit or a reason to cast.
    if (threats.avoidNests) for (const nest of threats.nests) {
      const dx = px - nest.x, dy = py - nest.y;
      if (Math.abs(dx) >= nest.r || Math.abs(dy) >= nest.r) continue;
      const depth = nest.r - Math.sqrt(dx * dx + dy * dy);
      if (depth > 0) score -= Math.min(82, 16 + depth * 1.8) * falloff;
    }
    for (let i = 0; i < walls.length; i++) {
      const obs = walls[i];
      if (!obs) continue;
      const d2 = pointToSegmentDistSq(
        px,
        py,
        obs.x1 ?? obs.x,
        obs.y1 ?? obs.y,
        obs.x2 ?? obs.x,
        obs.y2 ?? obs.y
      );
      const obsHard = (obs.r || 28) + WALL_BUFFER;
      if (d2 < obsHard * obsHard) {
        score -= 7600 * falloff;
        dangerHits++;
      } else if (d2 < (obsHard + SOFT_EDGE) ** 2) {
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
      } else if (threats.escaping && sh.laserR > 0 && d2 < (sh.laserR + EXIT_MARGIN) ** 2) {
        // When two guns cover opposite ends of the same step, prefer
        // leaving by their common tangent to trading one lock for another.
        const depth = sh.laserR + EXIT_MARGIN - Math.sqrt(d2);
        score -= (Math.min(62, depth) * 24 + depth * 10) * falloff;
        if (depth >= EXIT_MARGIN) dangerHits++;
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

  // Even invulnerable arrivals need an exit from the fountain. Prefer a
  // free first stride without treating an ally as a damaging hazard.
  if (stepIdx < 2 && threats.blockers) {
    for (let i = 0; i < threats.blockers.length; i++) {
      const other = threats.blockers[i];
      const dx = px - other.x, dy = py - other.y;
      const d2 = dx * dx + dy * dy;
      if (d2 < BEAST_SPACING * BEAST_SPACING) score -= stepIdx ? 105 : 1250;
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

    const echoes = threats.echoes;
    for (let i = 0; i < echoes.length; i++) {
      const ds = echoes[i];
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

  penOut.score = score;
  penOut.danger = dangerHits;
}

export function nearLiveGun(hx, hy, threats) {
  return threats.structureHazards.some(gun => gun.laserR > 0 &&
    (hx - gun.x) ** 2 + (hy - gun.y) ** 2 < (gun.laserR + EXIT_MARGIN) ** 2);
}

export function pickBestAngle(
  hx,
  hy,
  curAngle,
  desiredAngle,
  worldW,
  worldH,
  ignoreHazards,
  threats,
  anglesScratch,
  penScratch,
  candidateCount = 18,
  dangerWeight = 1.0,
  obstacles = ARENA_OBSTACLES
) {
  let bestAngle = curAngle;
  let bestScore = -Infinity;
  let bestDanger = 0;
  let straightDanger = 0;
  const readGround = threats.ground?.active || threats.ride;
  let ordinary = -Infinity, headingWithoutGround = 0, baseline = 0, avoided = '', benefit = '';

  // The furthest sample is LOOKAHEAD away. Cull once for the whole
  // fan, then keep the original wall order for every candidate.
  const walls = penScratch.walls ??= [];
  walls.length = 0;
  const candidates = nearbyRidges(obstacles, hx, hy, LOOKAHEAD + WALL_BUFFER + SOFT_EDGE);
  if (!ignoreHazards) for (let i = 0; i < candidates.length; i++) {
    const w = candidates[i];
    const reach = LOOKAHEAD + (w.r || 28) + WALL_BUFFER + SOFT_EDGE;
    if (pointToSegmentDistSq(hx, hy, w.x1, w.y1, w.x2, w.y2) <= reach * reach) walls.push(w);
  }

  anglesScratch.length = candidateCount + 1;
  anglesScratch[0] = desiredAngle;
  anglesScratch[1] = curAngle;
  const stepRad = (Math.PI * 2) / candidateCount;
  // Compare the two exits of a narrow corridor at the same angles.
  // An asymmetric fan can otherwise swap the safer side at each step.
  let heading = desiredAngle;
  if (threats.escaping && !ignoreHazards) {
    let first = null;
    for (const gun of threats.structureHazards) {
      if (!gun.laserR || (hx - gun.x) ** 2 + (hy - gun.y) ** 2 >= (gun.laserR + EXIT_MARGIN) ** 2) continue;
      if (first) {
        heading = Math.atan2(gun.y - first.y, gun.x - first.x);
        break;
      }
      first = gun;
    }
  }
  for (let k = 1; k < candidateCount; k++) {
    anglesScratch[k + 1] = normalizeAngle(heading + stepRad * k);
  }
  if (heading !== desiredAngle) anglesScratch.push(heading);
  // A half step in angle can catch a bank without giving up a lane.
  if (readGround) anglesScratch.push(desiredAngle - .19, desiredAngle + .19);

  const p = threats.waypoint;
  const edgeLeg = p && !threats.strafing && Math.min(hx, hy, worldW - hx, worldH - hy,
    p.x, p.y, worldW - p.x, worldH - p.y) < 140 && Math.cos(desiredAngle - p.angle) > .997;
  for (let i = 0; i < anglesScratch.length; i++) {
    const ang = normalizeAngle(anglesScratch[i]);
    const alignDiff = Math.abs(normalizeAngle(ang - desiredAngle));
    const turnDiff = Math.abs(normalizeAngle(ang - curAngle));

    let score = (Math.PI - alignDiff) * 58 - turnDiff * 24;
    // Only near-forward, unblocked legs can earn a terrain preference.
    const sample = readGround && alignDiff < (threats.ground?.active && threats.ground.seekWall ? .82 : .5);
    const prune = i > 1 && dangerWeight >= 0 && !sample;
    if (prune && score <= (readGround ? ordinary : bestScore)) continue;
    const ca = Math.cos(ang);
    const sa = Math.sin(ang);
    let angleDanger = 0;
    // The planned path bends at its waypoint. Reject a blocked first
    // step but don't extrapolate it through the mountain beyond a bend.
    // Other hazards and alternative dodge angles retain full lookahead.
    // Once the spring is reached the pilot stops. Scoring the rest of
    // the ray would mistake the map edge behind it for an obstacle.
    const home = threats.home;
    // A surveyed leg can run between a cliff and the boundary. The
    // usual preference for open ground would turn us back at its mouth.
    // Stop looking at the bend. Hard edges, bodies and fire still count.
    const alongEdge = i === 0 && edgeLeg;
    let travel = alongEdge ? Math.min(LOOKAHEAD, Math.hypot(p.x - hx, p.y - hy)) : LOOKAHEAD;
    if (home) {
      const dx = home.x - hx, dy = home.y - hy;
      const cross = dx * sa - dy * ca;
      const along = dx * ca + dy * sa;
      if (along > 0 && Math.abs(cross) < home.r) {
        travel = Math.min(travel, Math.max(4, along - Math.sqrt(home.r ** 2 - cross ** 2) + 4));
      }
    }
    const firstStep = Math.min(FIRST_STEP, travel);
    const firstX = hx + ca * firstStep, firstY = hy + sa * firstStep;
    // A strafe or a step away from a pursuer has no waypoint at which
    // it will turn. Give that first candidate the same horizon as its peers.
    const candidateWalls = i === 0 && !threats.strafing && walls.length && !lineBlockedByWalls(
      hx, hy, firstX, firstY, walls, HEAD_R - .01
    ) ? NO_WALLS : walls;

    evalPointPenalty(firstX, firstY, 0, worldW, worldH, ignoreHazards, threats, penScratch, candidateWalls, alongEdge);
    score += penScratch.score * dangerWeight;
    angleDanger += penScratch.danger;
    if (prune && score <= (readGround ? ordinary : bestScore)) continue;

    const midStep = Math.min(118, travel);
    evalPointPenalty(hx + ca * midStep, hy + sa * midStep, 1, worldW, worldH, ignoreHazards, threats, penScratch, candidateWalls, alongEdge);
    score += penScratch.score * dangerWeight;
    angleDanger += penScratch.danger;
    if (prune && score <= (readGround ? ordinary : bestScore)) continue;

    const endX = hx + ca * travel;
    const endY = hy + sa * travel;
    if (home) score -= Math.max(0, Math.hypot(home.x - endX, home.y - endY) - home.r) * 1.2;
    evalPointPenalty(endX, endY, 2, worldW, worldH, ignoreHazards, threats, penScratch, candidateWalls, alongEdge);
    score += penScratch.score * dangerWeight;
    angleDanger += penScratch.danger;

    const endCenterClear = Math.min(endX, worldW - endX, endY, worldH - endY);
    if (!alongEdge && endCenterClear < 140) score -= (140 - endCenterClear) * 4;

    let gain = 0;
    if (sample && !angleDanger && travel >= 170 &&
        !lineBlockedByWalls(hx, hy, endX, endY, walls, WALL_BUFFER)) {
      let safe = true;
      for (const s of threats.structureHazards) {
        if (s.hostileRange && pointToSegmentDistSq(s.x, s.y, hx, hy, endX, endY) <= (s.hostileRange + HEAD_R) ** 2) {
          safe = false;
          break;
        }
      }
      if (safe) {
        const foot = penScratch.foot ??= {};
        const value = groundValue(threats, foot, hx + ca * midStep, hy + sa * midStep, endX, endY, ca, sa, ang);
        // Only reward an improvement. A dangerous or unsampled leg
        // must never win just because it has no recorded mud penalty.
        if (i === 0) {
          baseline = value;
          if (value < 0) avoided = foot.reason;
        } else gain = Math.max(0, value - baseline);
      }
    }
    if (score > ordinary) {
      ordinary = score;
      headingWithoutGround = ang;
    }
    score += gain;
    if (i === 1) straightDanger = angleDanger;
    if (score > bestScore) {
      bestScore = score;
      benefit = gain > 0 ? avoided || penScratch.foot.reason : '';
      bestAngle = ang;
      bestDanger = angleDanger;
    }
  }

  return {
    angle: bestAngle,
    terrain: !bestDanger && Math.cos(bestAngle - headingWithoutGround) < .997 ? benefit : '',
    score: bestScore,
    danger: bestDanger,
    straightDanger,
  };
}
