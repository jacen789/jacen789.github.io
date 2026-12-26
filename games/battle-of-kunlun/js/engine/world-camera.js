import {
  CAMERA_VIEW_MODES,
  CANVAS_H,
  CANVAS_W,
  DEFAULT_CAMERA_MODE,
  WORLD_H,
  WORLD_W,
} from '../core/constants.js';
import { clamp } from '../core/math.js';
import { isAssisted } from '../core/battle-guide.js';
import { GROUND_SCALE, VALLEY_MARGIN, viewSign } from '../core/valley.js';
import { getMechLength } from './unit.js';

export function getCameraModeConfig(world) {
  const id = world.cameraMode || DEFAULT_CAMERA_MODE;
  return CAMERA_VIEW_MODES.find((m) => m.id === id) || CAMERA_VIEW_MODES[CAMERA_VIEW_MODES.length - 1];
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
  if (peek?.active) {
    peek.followX = frameAxis(x, width, WORLD_W);
    peek.followY = frameAxis(y, height, WORLD_H);
    x = peek.x;
    y = peek.y;
  }
  world.camX = frameAxis(x, width, WORLD_W);
  world.camY = frameAxis(y, height, WORLD_H);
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

function getPilotZoom(world, local, mode, aimActive = false) {
  // Keep the pilot easy to identify on a phone. An explicit wide-angle
  // selection still shows the whole lane, as it does in online play.
  const guided = (isAssisted(world, local) || world.practice?.guidedView) && mode.id !== 'wide';
  const length = getMechLength(local);
  const growth = Math.max(guided ? .96 : .84, 1 - Math.max(0, length - 12) * .0014);
  const aim = aimActive ? (mode.aimZoomDelta || -.05) : 0;
  return clamp(growth * (mode.zoomScale || 1) * (guided ? 1.02 : .94) + aim, .68, guided ? 1.02 : .94);
}

// Keep the pilot clear of the screen edge at a fountain. There is a rim of
// actual scenery beyond the edge of the playable area, even at wide zoom.
function frameAxis(value, extent, size) {
  const pad = Math.min(VALLEY_MARGIN - 30, extent * .3);
  const lower = extent / 2 - pad;
  return lower < size / 2 ? clamp(value, lower, size - lower) : size / 2;
}

function eyeOffset(mode) {
  return ((mode.heroOffsetY || 0) - 34) / GROUND_SCALE;
}

export function snapCameraToLocal(world) {
  const local = world.getLocalMech();
  if (!local) return;
  const modeCfg = getCameraModeConfig(world);
  world._camLookX = 0;
  world._camLookY = 0;
  world._camBaseX = local.x;
  world._camBaseY = local.y;
  world._camAimPanX = 0;
  world._camAimPanY = 0;
  const zoom = getPilotZoom(world, local, modeCfg);
  world.camZoom = zoom;
  const cw = world._viewLogicalW || CANVAS_W;
  const ch = world._viewLogicalH || CANVAS_H;
  const viewW = cw / zoom;
  const viewH = ch / (zoom * GROUND_SCALE);
  frameCamera(world, local.x, local.y + viewSign(local.team) * eyeOffset(modeCfg), viewW, viewH);
}

export function updateWorldCamera(world, dt) {
  const local = world.getLocalMech();
  if (!local) return;
  const sign = viewSign(local.team);
  const modeCfg = getCameraModeConfig(world);
  const aim = world._camSkillAim;
  const aimActive = Boolean(aim && !aim.cancelled && Number.isFinite(aim.angle) && aim.directional !== false);

  const targetZoom = getPilotZoom(world, local, modeCfg, aimActive);
  world.camZoom += (targetZoom - world.camZoom) * (1 - Math.exp(-dt * (aimActive ? 5.2 : 2.8)));

  const speedRatio = clamp((local.lastSpeed || 0) / Math.max(1, world.getBaseSpeedPx()), 0, 1);
  // The upright model reaches above its ground point. On a short
  // landscape screen, leave space above a target ahead of the pilot.
  const clear = modeCfg.id === 'clear';
  const lookDirX = speedRatio > 0.05 && Number.isFinite(local.dirX) ? local.dirX : Math.cos(local.angle);
  const lookDirY = speedRatio > 0.05 && Number.isFinite(local.dirY) ? local.dirY : Math.sin(local.angle);
  const desiredLookX = lookDirX * 68 * speedRatio;
  const desiredLookY = lookDirY * (clear ? 88 : 68) * speedRatio;
  const lookLerp = 1 - Math.exp(-dt * 3.8);
  world._camLookX += (desiredLookX - world._camLookX) * lookLerp;
  world._camLookY += (desiredLookY - world._camLookY) * lookLerp;

  let desiredPanX = 0;
  let desiredPanY = 0;
  if (aimActive) {
    const panMax = modeCfg.aimPanMax || 145;
    const panBase = clamp((aim.range || 320) * 0.34, 72, panMax);
    const ax = Math.cos(aim.angle);
    const ay = sign * Math.sin(aim.angle);
    desiredPanX = ax * panBase;
    const downBoost = ay > 0.15 ? 1 + ay * 0.35 : 1;
    desiredPanY = sign * clamp(ay * panBase * downBoost, -panMax, panMax * 1.28);
  }
  const panLerp = 1 - Math.exp(-dt * (aimActive ? 9.5 : 6.5));
  world._camAimPanX = (world._camAimPanX || 0) + (desiredPanX - (world._camAimPanX || 0)) * panLerp;
  world._camAimPanY = (world._camAimPanY || 0) + (desiredPanY - (world._camAimPanY || 0)) * panLerp;

  const cw = world._viewLogicalW || CANVAS_W;
  const ch = world._viewLogicalH || CANVAS_H;
  const viewW = cw / world.camZoom;
  const viewH = ch / (world.camZoom * GROUND_SCALE);
  if (!Number.isFinite(world._camBaseX)) world._camBaseX = local.x;
  if (!Number.isFinite(world._camBaseY)) world._camBaseY = local.y;
  const offsetY = sign * eyeOffset(modeCfg);
  const baseFocusX = local.x + world._camLookX;
  const baseFocusY = local.y + world._camLookY;
  const dzX = viewW * (aimActive ? .015 : .075);
  const dzY = viewH * (aimActive ? .015 : clear ? .04 : .072);
  let baseTargetX = world._camBaseX;
  let baseTargetY = world._camBaseY;
  if (baseFocusX > world._camBaseX + dzX) baseTargetX = baseFocusX - dzX;
  else if (baseFocusX < world._camBaseX - dzX) baseTargetX = baseFocusX + dzX;
  if (baseFocusY > world._camBaseY + dzY) baseTargetY = baseFocusY - dzY;
  else if (baseFocusY < world._camBaseY - dzY) baseTargetY = baseFocusY + dzY;
  const baseLerp = 1 - Math.exp(-dt * (aimActive ? 7.5 : 5.2));
  world._camBaseX += (baseTargetX - world._camBaseX) * baseLerp;
  world._camBaseY += (baseTargetY - world._camBaseY) * baseLerp;

  const targetCamX = frameAxis(world._camBaseX + world._camAimPanX, viewW, WORLD_W);
  const targetCamY = frameAxis(world._camBaseY + world._camAimPanY + offsetY, viewH, WORLD_H);
  const camLerp = 1 - Math.exp(-dt * (aimActive ? 9 : 8));
  const x = world._camPeek?.followX ?? world.camX;
  const y = world._camPeek?.followY ?? world.camY;
  frameCamera(world, x + (targetCamX - x) * camLerp, y + (targetCamY - y) * camLerp, viewW, viewH);
}
