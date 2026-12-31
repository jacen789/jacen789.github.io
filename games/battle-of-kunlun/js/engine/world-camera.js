import {
  CAMERA_VIEW_MODES,
  CANVAS_H,
  CANVAS_W,
  DEFAULT_CAMERA_MODE,
  HERO_ROSTER,
  WORLD_H,
  WORLD_W,
} from '../core/constants.js';
import { audience, CURTAIN, ease, screenSubject } from '../core/director.js';
import { feedingChannel } from '../core/wild-habits.js';
import { hiddenFrom } from '../core/team-sight.js';
import { clamp } from '../core/math.js';
import { fordPoint } from '../core/stone-ford.js';
import { GROUND_SCALE, VALLEY_MARGIN, viewSign } from '../core/valley.js';

export function getCameraModeConfig(world) {
  const id = world.cameraMode || DEFAULT_CAMERA_MODE;
  return CAMERA_VIEW_MODES.find((m) => m.id === id) || CAMERA_VIEW_MODES[0];
}

export function setCameraMode(world, modeId) {
  const match = CAMERA_VIEW_MODES.find((m) => m.id === modeId);
  world.cameraMode = match ? match.id : DEFAULT_CAMERA_MODE;
  return world.cameraMode;
}

export function cycleCameraMode(world) {
  const idx = CAMERA_VIEW_MODES.findIndex((m) => m.id === world.cameraMode);
  const next = CAMERA_VIEW_MODES[(idx + 1) % CAMERA_VIEW_MODES.length] || CAMERA_VIEW_MODES[0];
  world.cameraMode = next.id;
  return world.cameraMode;
}

export function setCameraSkillAim(world, aim) {
  if (aim && Number.isInteger(aim.slot)) {
    world._camSkillAim = {
      slot: aim.slot,
      angle: Number.isFinite(aim.angle) ? aim.angle : null,
      manual: Boolean(aim.manual),
      cancelled: Boolean(aim.cancelled),
      range: Number.isFinite(aim.range) ? aim.range : 320,
      directional: aim.directional !== false,
    };
  } else {
    world._camSkillAim = null;
  }
}

// A minimap press changes the displayed point, not the pilot's camera.
// Keep running the follow camera behind it, including aim and teleports.
function frameCamera(world, x, y, width, height) {
  const peek = world._camPeek;
  const explore = world.practice?.roam || world.cinema?.scenery || world.cinema?.fly;
  if (peek?.active) {
    peek.followX = frameAxis(x, width, WORLD_W, explore);
    peek.followY = frameAxis(y, height, WORLD_H, explore);
    x = peek.x;
    y = peek.y;
  }
  world.camX = frameAxis(x, width, WORLD_W, explore);
  world.camY = frameAxis(y, height, WORLD_H, explore);
}

export function setCameraPeek(world, point) {
  const previous = world._camPeek;
  if (point?.active && Number.isFinite(point.x) && Number.isFinite(point.y)) {
    world._camPeek = {
      active: true,
      x: clamp(point.x, 0, WORLD_W),
      y: clamp(point.y, 0, WORLD_H),
    };
    const zoom = world.camZoom || 1;
    frameCamera(world, previous?.followX ?? world.camX, previous?.followY ?? world.camY,
      (world._viewLogicalW || CANVAS_W) / zoom, (world._viewLogicalH || CANVAS_H) / (zoom * GROUND_SCALE));
  } else if (previous) {
    world._camPeek = null;
    world.camX = previous.followX ?? world.camX;
    world.camY = previous.followY ?? world.camY;
  }
}

// Keep the pilot clear of the screen edge at a fountain. There is a rim of
// actual scenery beyond the edge of the playable area, even at wide zoom.
function frameAxis(value, extent, size, roaming) {
  const pad = Math.min(VALLEY_MARGIN - 24, extent * (roaming ? .54 : .3));
  const lower = extent / 2 - pad;
  return lower < size / 2 ? clamp(value, lower, size - lower) : size / 2;
}

// Eye level sits above a beast's footprint. Give headroom to the
// opponent approaching from the upper bank, in either team view.
const HEADROOM = 30 / GROUND_SCALE;

// Free practice frames the opening once. The player is free to leave
// it or aim elsewhere. A coached take also keeps each landing in view.
export function setPracticeFrame(world, tower) {
  const bounds = world._aimWindow;
  const local = world.getLocalMech();
  const lesson = world.practice;
  if (!lesson || !bounds || !local) return;
  const sign = viewSign(local.team);
  if (!lesson.opening) {
    const box = lesson.opening = { x: local.x, y: local.y, left: 0, right: 0, top: 0 };
    const units = [...world.mechs, lesson.camp];
    if (lesson.scene === 'skip') units.push(...world.minions);
    if (lesson.scene === 'siege' || lesson.scene === 'defense') units.push(tower);
    for (const unit of units) {
      if (!unit) continue;
      const x = sign * (unit.x - local.x);
      box.left = Math.min(box.left, x);
      box.right = Math.max(box.right, x);
      box.top = Math.min(box.top, sign * (unit.y - local.y));
    }
  }
  const box = lesson.opening;
  const width = world._viewLogicalW || CANVAS_W;
  const height = world._viewLogicalH || CANVAS_H;
  if (lesson.lookout) {
    // Use the initial bearings in both lights, even after the target is lost.
    const span = clamp(bounds.right - bounds.left, .318, .47);
    const zoom = Math.min(height / 394, width * span / box.right);
    const bias = clamp(.5 - (bounds.left + bounds.right) * .5, 0, .014);
    lesson.frame = { zoom, x: sign * (box.right / 2 + width * bias / zoom), y: 0 };
    return;
  }
  if (lesson.roam?.placement) {
    // Frame the spot the traveller actually chose. Keep it still after
    // the spell is gone. Walking away smoothly returns to the usual lens.
    const dx = lesson.roam.placement.x - box.x;
    const dy = lesson.roam.placement.y - box.y;
    const span = clamp(bounds.right - bounds.left, .30, .48);
    const zoom = Math.min(getCameraModeConfig(world).zoomScale * 1.43, width / 690,
      width * span / (Math.abs(dx) + 60), height * .58 / (Math.abs(dy) * GROUND_SCALE + 95));
    lesson.frame = { zoom, x: dx * .5 + sign * width * .014 / zoom, y: dy * .5 };
    return;
  }
  if (lesson.roam?.site === 'mulberry') {
    // On the upstream ledge the joint would sit under Q and E, out of
    // sight before take-off. Keep the resting suns framed at the tree.
    const beam = fordPoint(0, 0, sign);
    const dx = beam.x - box.x, dy = beam.y - box.y;
    if (Math.hypot(dx, dy) < 220 && (local.ownSkill === 'pulse' || local.ownSkill === 'stone')) {
      const reach = 1180 - getCameraModeConfig(world).zoomScale * 210;
      lesson.frame = { zoom: Math.min(height / 450, width / reach), x: dx + sign * 18, y: dy + sign * HEADROOM };
      return;
    }
    // The nine low suns are behind the minimap if framed like a battle.
    // Ease back to the player's lens as soon as they walk away.
    const reach = 1200 - getCameraModeConfig(world).zoomScale * 375;
    lesson.frame = { zoom: Math.min(height / 368, width / reach),
      x: -sign * 122, y: 0 };
    return;
  }
  if (lesson.roam) {
    lesson.frame = { zoom: Math.min(getCameraModeConfig(world).zoomScale * 1.43, width / 690), x: 0, y: 0 };
    return;
  }
  if (lesson.observation) {
    const channel = feedingChannel(lesson.camp);
    if (channel) {
      // Look along the tributary, keeping both the source and the bank
      // clear of the thumb controls. Never follow a fish out of sight.
      lesson.frame = {
        zoom: Math.min(getCameraModeConfig(world).zoomScale * 1.82, height / 374, width / 682),
        x: (channel.pool.x - box.x) * .55,
        y: (channel.pool.y - box.y) * .42,
      };
      return;
    }
    // Keep the whole patrol arc clear of the thumb pad. At smaller
    // nests leave room for the young on the far side of the parent.
    const { homeX, homeY, isBoss, hasYoung } = lesson.camp;
    lesson.frame = {
      zoom: Math.min(getCameraModeConfig(world).zoomScale * 1.82, height / (isBoss ? 398 : hasYoung ? 423 : 330), width / (hasYoung ? 738 : 635)),
      x: (homeX - box.x) * (isBoss ? .86 : hasYoung ? .70 : .45),
      y: (homeY - box.y) * (hasYoung ? 1.07 : .47),
    };
    return;
  }
  // The lip of the stream is only a few steps wide. Bring both banks
  // into focus at rest, blending back to the chosen lens on departure.
  const lens = getCameraModeConfig(world).zoomScale * (lesson.weather ? 1.09 : 1);
  // When the toolbar reaches the far bank, frame the pair together
  // and leave room for the far nameplate as well as the near tail.
  const tightBend = lesson.weather && bounds.right - bounds.left < .48;
  const zoom = Math.min(lens, tightBend ? 1.08 : Infinity,
    width * (bounds.right - bounds.left) / Math.max(1, box.right - box.left));
  // Allow room for the names above an archer or a tall tower. The local
  // player remains in the inner part of the screen when space permits.
  const reach = width / zoom;
  const center = tightBend ? (box.left + box.right + (1 - bounds.left - bounds.right) * reach) * .5 : 0;
  const across = clamp(center, box.right - (bounds.right - .5) * reach, box.left + (.5 - bounds.left) * reach);
  const top = tightBend ? .33 : lesson.scene === 'defense' ? .405 : lesson.scene === 'siege' ? .325 : lesson.weather ? .23 : .245;
  lesson.frame = {
    zoom,
    x: across * sign,
    y: sign * Math.min(0, box.top + HEADROOM + (.5 - top) * height / (zoom * GROUND_SCALE)),
  };
}

// Read committed travel, never the coach's next key. Keep the ground
// already traversed in frame, so a return dash does not reverse the
// camera or enlarge the same opponents twice. Only lessons are staged
// along one horizontal axis, in either team's own view.
function frameLesson(world, dt, width, height, sign) {
  const { opening, frame } = world.practice;
  const { left, right } = world._aimWindow;
  for (const actor of world.mechs) {
    const pos = (actor.x - opening.x) * sign;
    const travel = actor.dashTimer > 0 ? actor.dashVx * actor.dashTimer :
      actor.pulsePushTime > 0 ? actor.pulsePushX : 0;
    const end = pos + travel * sign;
    opening.left = Math.min(opening.left, pos, end);
    opening.right = Math.max(opening.right, pos, end);
  }
  const zoom = Math.min(frame.zoom, width * (right - left) / Math.max(1, opening.right - opening.left));
  const extent = width / zoom;
  const offset = clamp(0, opening.right - (right - .5) * extent, opening.left + (.5 - left) * extent);
  const blend = 1 - Math.exp(-dt * 14);
  world.camZoom += (zoom - world.camZoom) * blend;
  const aimX = opening.x + sign * offset;
  const aimY = opening.y + frame.y - sign * HEADROOM;
  frameCamera(world, world.camX + (aimX - world.camX) * blend, world.camY + (aimY - world.camY) * blend,
    width / world.camZoom, height / (world.camZoom * GROUND_SCALE));
}

export function canFollowAlly(world) {
  if (audience(world)) return world.state === 'playing' || world.state === 'paused';
  return world.state === 'playing' && !world.practice &&
    Boolean(world.getLocalMech?.()?.dead || (world.aiEnabled && !world.duelMode));
}

// A match has one slot per team/hero, a screening ten distinct heroes.
// Following never switches pilots or grants extra sight. Only a screening can
// pin a rival or wait at a fallen hero's position through respawn.
export function followAlly(world, choice) {
  const pilot = world.getLocalMech();
  if (!pilot) return false;
  const film = audience(world);
  if (choice === null) {
    if (film) {
      film.followHero = pilot.heroIdx;
      film.automatic = false;
      world.aiPlan = null;
    }
    setCameraPeek(world, null);
    world._camAlly = null;
    snapCameraToLocal(world);
    return true;
  }
  if (!canFollowAlly(world)) return false;
  const direct = Number.isInteger(choice);
  const seats = world.mechs.filter(m => film ? (direct || !m.dead) : !m.dead && m.team === pilot.team && m !== pilot);
  if (!seats.length) return false;
  let target;
  if (choice === 'next') {
    seats.sort((a, b) => (b.team === pilot.team) - (a.team === pilot.team) || a.heroIdx - b.heroIdx);
    const i = seats.findIndex(m => m.heroIdx === (film?.followHero ?? world._camAlly ?? pilot.heroIdx));
    target = seats[(i + 1) % seats.length];
  } else if (choice?.radius > 0) {
    let best = choice.radius;
    const side = film && !film.automatic ? screenSubject(world, pilot).team : null;
    for (const m of seats) {
      const d = Math.hypot(m.x - choice.x, m.y - choice.y);
      if (d < best && (side == null || !hiddenFrom(world, m, side))) { best = d; target = m; }
    }
  } else {
    target = seats.find(m => m.heroIdx === choice);
  }
  if (!target) return false;
  setCameraPeek(world, null);
  if (film) {
    film.followHero = target.heroIdx;
    film.automatic = false;
    world.aiPlan = null;
  }
  world._camAlly = target === pilot ? null : target.heroIdx;
  snapCamera(world, target);
  if (!film) world.showBanner?.('跟随 · ' + HERO_ROSTER[target.heroIdx].name, '#a5f3fc', 1.1);
  return true;
}

export function snapCameraToLocal(world) {
  // A recall, portal or respawn by the AI pilot is not a request to cut.
  if (audience(world) && (world.cinema.automatic || world._camAlly != null)) return;
  if (world._camAlly != null) setCameraPeek(world, null);
  world._camAlly = null;
  snapCamera(world, world.getLocalMech());
}

// A portal, return or respawn is a cut, not a flight across hidden ground.
// A different beast travelling must leave both the shot and a held peek alone.
export function followArrival(world, actor) {
  const film = audience(world);
  if (film) {
    if (film.automatic || actor !== screenSubject(world)) return false;
    snapCamera(world, actor);
  } else {
    if (actor.id !== world.localMechId) return false;
    world.snapCameraToLocal?.();
  }
  return true;
}

function snapCamera(world, local) {
  if (!local) return;
  const modeCfg = getCameraModeConfig(world);
  world._camLookX = 0;
  world._camLookY = 0;
  world._camBaseX = local.x;
  world._camBaseY = local.y;
  const frame = world.practice?.frame;
  world._camAimPanX = frame?.x ?? 0;
  world._camAimPanY = frame?.y ?? 0;
  const zoom = frame?.zoom ?? modeCfg.zoomScale;
  world.camZoom = zoom;
  const cw = world._viewLogicalW || CANVAS_W;
  const ch = world._viewLogicalH || CANVAS_H;
  const viewW = cw / zoom;
  const viewH = ch / (zoom * GROUND_SCALE);
  frameCamera(world, local.x + world._camAimPanX,
    local.y + world._camAimPanY - viewSign(local.team) * HEADROOM, viewW, viewH);
}

// Use the display clock, never the number of simulation substeps.
export function projectShot(world, dt) {
  const end = world.finale;
  const film = audience(world);
  let x, y, zoom;
  if (end && !world.duelMode) {
    const t = ease(Math.min(1, end.time / (CURTAIN * .44)));
    x = end.x + (end.base.x - end.x) * t;
    y = end.y + (end.base.y - 65 * viewSign(screenSubject(world).team) - end.y) * t;
    zoom = end.zoom + (1.43 - end.zoom) * t + end.time * .09;
  } else if (film?.automatic) {
    film.frame(world, dt);
    x = film.x;
    y = film.y;
    zoom = film.zoom;
  } else return;
  world.camZoom = zoom;
  frameCamera(world, x, y, (world._viewLogicalW || CANVAS_W) / zoom, (world._viewLogicalH || CANVAS_H) / (zoom * GROUND_SCALE));
  if (!end) film.rememberFrame(world);
}

export function updateWorldCamera(world, dt) {
  if (world.cinema && audience(world)?.automatic) return;
  const pilot = world.getLocalMech();
  if (!pilot) return;
  let local = pilot;
  if (world._camAlly != null) {
    const film = audience(world);
    local = canFollowAlly(world) && world.mechs.find(m =>
      m.heroIdx === world._camAlly && (film || (!m.dead && m.team === pilot.team)));
    if (!local) return followAlly(world, null);
  }
  const sign = viewSign(local.team);
  const modeCfg = getCameraModeConfig(world);
  const aim = local === pilot && !pilot.dead && (world._camSkillAim || world._camAttackAim);
  const aimActive = Boolean(aim && !aim.cancelled && Number.isFinite(aim.angle) && aim.directional !== false);
  const cw = world._viewLogicalW || CANVAS_W;
  const ch = world._viewLogicalH || CANVAS_H;
  if (world.practice?.coached && world.practice.frame && world._aimWindow) {
    return frameLesson(world, dt, cw, ch, sign);
  }
  // Fit the projected segment, not a circle. A horizontal shot usually
  // fits even at close range. A long vertical cast needs both endpoints.
  const dx = aimActive ? Math.cos(aim.angle) * aim.range : 0;
  const dy = aimActive ? Math.sin(aim.angle) * aim.range : 0;
  const left = world._aimWindow?.left ?? .155;
  const right = world._aimWindow?.right ?? .845;
  const frame = !aimActive && world.practice?.frame;
  const start = world.practice?.opening;
  const weight = frame ? clamp(1 - Math.hypot(start.x - local.x, start.y - local.y) / 320, 0, 1) : 0;
  const targetZoom = Math.min(weight ? modeCfg.zoomScale + weight * (frame.zoom - modeCfg.zoomScale) : modeCfg.zoomScale,
    Math.min(.69, right - left) * cw / Math.max(1, Math.abs(dx)), .55 * ch / Math.max(1, Math.abs(dy) * GROUND_SCALE));
  world.camZoom += (targetZoom - world.camZoom) * (1 - Math.exp(-dt * (aimActive ? 15 : 5)));

  const speedRatio = clamp((local.lastSpeed || 0) / Math.max(1, world.getBaseSpeedPx()), 0, 1);
  const lookDirX = speedRatio > 0.05 && Number.isFinite(local.dirX) ? local.dirX : Math.cos(local.angle);
  const lookDirY = speedRatio > 0.05 && Number.isFinite(local.dirY) ? local.dirY : Math.sin(local.angle);
  const desiredLookX = aimActive ? 0 : lookDirX * 96 * speedRatio;
  const desiredLookY = aimActive ? 0 : lookDirY * 110 * speedRatio;
  const lookLerp = 1 - Math.exp(-dt * (aimActive ? 12 : 4.8));
  world._camLookX += (desiredLookX - world._camLookX) * lookLerp;
  world._camLookY += (desiredLookY - world._camLookY) * lookLerp;

  // Short gestures need little or no camera travel. Keep the caster
  // out of the lower controls and leave extra space below a downslope shot.
  const fitW = cw / targetZoom;
  const fitH = ch / (targetZoom * GROUND_SCALE);
  const forward = sign * dx > 0 ? right - .5 : .5 - left;
  const back = right - left - forward;
  const across = clamp(Math.min(.31, forward), Math.abs(dx) / fitW - back, forward);
  const desiredPanX = weight ? frame.x * weight : Math.sign(dx) * Math.max(0, Math.abs(dx) - across * fitW);
  const desiredPanY = weight ? frame.y * weight : Math.sign(dy) * Math.max(0, Math.abs(dy) - (sign * dy > 0 ? .28 : .315) * fitH);
  const panLerp = 1 - Math.exp(-dt * (aimActive ? 18 : 9));
  world._camAimPanX = (world._camAimPanX || 0) + (desiredPanX - (world._camAimPanX || 0)) * panLerp;
  world._camAimPanY = (world._camAimPanY || 0) + (desiredPanY - (world._camAimPanY || 0)) * panLerp;

  const viewW = cw / world.camZoom;
  const viewH = ch / (world.camZoom * GROUND_SCALE);
  if (!Number.isFinite(world._camBaseX)) world._camBaseX = local.x;
  if (!Number.isFinite(world._camBaseY)) world._camBaseY = local.y;
  const offsetY = -sign * HEADROOM;
  const baseFocusX = local.x + world._camLookX;
  const baseFocusY = local.y + world._camLookY;
  const dzX = viewW * (aimActive ? .006 : .046);
  const dzY = viewH * (aimActive ? .006 : .032);
  let baseTargetX = world._camBaseX;
  let baseTargetY = world._camBaseY;
  if (baseFocusX > world._camBaseX + dzX) baseTargetX = baseFocusX - dzX;
  else if (baseFocusX < world._camBaseX - dzX) baseTargetX = baseFocusX + dzX;
  if (baseFocusY > world._camBaseY + dzY) baseTargetY = baseFocusY - dzY;
  else if (baseFocusY < world._camBaseY - dzY) baseTargetY = baseFocusY + dzY;
  const baseLerp = 1 - Math.exp(-dt * (aimActive ? 14 : 6.5));
  world._camBaseX += (baseTargetX - world._camBaseX) * baseLerp;
  world._camBaseY += (baseTargetY - world._camBaseY) * baseLerp;

  const targetCamX = frameAxis(world._camBaseX + world._camAimPanX, viewW, WORLD_W, world.practice?.roam);
  const targetCamY = frameAxis(world._camBaseY + world._camAimPanY + offsetY, viewH, WORLD_H, world.practice?.roam);
  const camLerp = 1 - Math.exp(-dt * (aimActive ? 21 : 9));
  const x = world._camPeek?.followX ?? world.camX;
  const y = world._camPeek?.followY ?? world.camY;
  frameCamera(world, x + (targetCamX - x) * camLerp, y + (targetCamY - y) * camLerp, viewW, viewH);
}
