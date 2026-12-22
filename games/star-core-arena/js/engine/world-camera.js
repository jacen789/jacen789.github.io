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

export function setCameraPeek(world, peek) {
  if (peek && peek.active && Number.isFinite(peek.x) && Number.isFinite(peek.y)) {
    world._camPeek = {
      active: true,
      x: clamp(peek.x, 0, WORLD_W),
      y: clamp(peek.y, 0, WORLD_H),
    };
  } else {
    world._camPeek = null;
  }
}

function getPilotZoom(world, local, mode, aimActive = false) {
  // Keep the pilot easy to identify on a phone. An explicit wide-angle
  // selection still shows the whole lane, as it does in online play.
  const guided = isAssisted(world, local) && mode.id !== 'wide';
  const length = getMechLength(local);
  const growth = Math.max(guided ? .96 : .84, 1 - Math.max(0, length - 12) * .0014);
  const aim = aimActive ? (mode.aimZoomDelta || -.05) : 0;
  return clamp(growth * (mode.zoomScale || 1) * (guided ? 1.22 : 1) + aim, .68, guided ? 1.20 : 1);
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
  const viewH = ch / zoom;
  world.camX = WORLD_W > viewW ? clamp(local.x, viewW * 0.5, WORLD_W - viewW * 0.5) : WORLD_W * 0.5;
  world.camY = WORLD_H > viewH
    ? clamp(local.y + (modeCfg.heroOffsetY || 0), viewH * 0.5, WORLD_H - viewH * 0.5)
    : WORLD_H * 0.5;
}

export function updateWorldCamera(world, dt) {
  const local = world.getLocalMech();
  if (!local) return;
  const modeCfg = getCameraModeConfig(world);
  const aim = world._camSkillAim;
  const aimActive = Boolean(aim && !aim.cancelled && Number.isFinite(aim.angle) && aim.directional !== false);

  const targetZoom = getPilotZoom(world, local, modeCfg, aimActive);
  world.camZoom += (targetZoom - world.camZoom) * (1 - Math.exp(-dt * (aimActive ? 5.2 : 2.8)));

  const speedRatio = clamp((local.lastSpeed || 0) / Math.max(1, world.getBaseSpeedPx()), 0, 1);
  const lookDist = 68 * speedRatio;
  const lookDirX = speedRatio > 0.05 && Number.isFinite(local.dirX) ? local.dirX : Math.cos(local.angle);
  const lookDirY = speedRatio > 0.05 && Number.isFinite(local.dirY) ? local.dirY : Math.sin(local.angle);
  const desiredLookX = lookDirX * lookDist;
  const desiredLookY = lookDirY * lookDist;
  const lookLerp = 1 - Math.exp(-dt * 3.8);
  world._camLookX += (desiredLookX - world._camLookX) * lookLerp;
  world._camLookY += (desiredLookY - world._camLookY) * lookLerp;

  let desiredPanX = 0;
  let desiredPanY = 0;
  if (aimActive) {
    const panMax = modeCfg.aimPanMax || 145;
    const panBase = clamp((aim.range || 320) * 0.34, 72, panMax);
    const ax = Math.cos(aim.angle);
    const ay = Math.sin(aim.angle);
    desiredPanX = ax * panBase;
    const downBoost = ay > 0.15 ? 1 + ay * 0.35 : 1;
    desiredPanY = clamp(ay * panBase * downBoost, -panMax, panMax * 1.28);
  }
  const panLerp = 1 - Math.exp(-dt * (aimActive ? 9.5 : 6.5));
  world._camAimPanX = (world._camAimPanX || 0) + (desiredPanX - (world._camAimPanX || 0)) * panLerp;
  world._camAimPanY = (world._camAimPanY || 0) + (desiredPanY - (world._camAimPanY || 0)) * panLerp;

  const cw = world._viewLogicalW || CANVAS_W;
  const ch = world._viewLogicalH || CANVAS_H;
  const viewW = cw / world.camZoom;
  const viewH = ch / world.camZoom;
  let targetCamX = world.camX;
  let targetCamY = world.camY;
  let camLerpRate = 5.2;

  if (world._camPeek?.active && Number.isFinite(world._camPeek.x) && Number.isFinite(world._camPeek.y)) {
    world._camBaseX = local.x;
    world._camBaseY = local.y;
    targetCamX = WORLD_W > viewW ? clamp(world._camPeek.x, viewW * 0.5, WORLD_W - viewW * 0.5) : WORLD_W * 0.5;
    targetCamY = WORLD_H > viewH ? clamp(world._camPeek.y, viewH * 0.5, WORLD_H - viewH * 0.5) : WORLD_H * 0.5;
    camLerpRate = 12.0;
  } else {
    if (!Number.isFinite(world._camBaseX)) world._camBaseX = local.x;
    if (!Number.isFinite(world._camBaseY)) world._camBaseY = local.y;
    const offsetY = modeCfg.heroOffsetY || 0;
    const baseFocusX = local.x + world._camLookX;
    const baseFocusY = local.y + world._camLookY;
    const dzX = (cw * (aimActive ? 0.02 : 0.13)) / world.camZoom;
    const dzY = (ch * (aimActive ? 0.02 : 0.12)) / world.camZoom;
    let baseTargetX = world._camBaseX;
    let baseTargetY = world._camBaseY;
    if (baseFocusX > world._camBaseX + dzX) baseTargetX = baseFocusX - dzX;
    else if (baseFocusX < world._camBaseX - dzX) baseTargetX = baseFocusX + dzX;
    if (baseFocusY > world._camBaseY + dzY) baseTargetY = baseFocusY - dzY;
    else if (baseFocusY < world._camBaseY - dzY) baseTargetY = baseFocusY + dzY;
    const baseLerp = 1 - Math.exp(-dt * (aimActive ? 7.5 : 5.2));
    world._camBaseX += (baseTargetX - world._camBaseX) * baseLerp;
    world._camBaseY += (baseTargetY - world._camBaseY) * baseLerp;

    targetCamX = WORLD_W > viewW ? clamp(world._camBaseX + world._camAimPanX, viewW * 0.5, WORLD_W - viewW * 0.5) : WORLD_W * 0.5;
    targetCamY = WORLD_H > viewH ? clamp(world._camBaseY + world._camAimPanY + offsetY, viewH * 0.5, WORLD_H - viewH * 0.5) : WORLD_H * 0.5;
    camLerpRate = aimActive ? 9.0 : 8.0;
  }

  const camLerp = 1 - Math.exp(-dt * camLerpRate);
  world.camX += (targetCamX - world.camX) * camLerp;
  world.camY += (targetCamY - world.camY) * camLerp;
  world.camX = WORLD_W > viewW ? clamp(world.camX, viewW * 0.5, WORLD_W - viewW * 0.5) : WORLD_W * 0.5;
  world.camY = WORLD_H > viewH ? clamp(world.camY, viewH * 0.5, WORLD_H - viewH * 0.5) : WORLD_H * 0.5;
}
