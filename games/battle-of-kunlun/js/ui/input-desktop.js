import { keyAction } from './key-layout.js';
import { pickGround, screenAngle, teamPoint, usesAimDistance } from '../core/valley.js';
import { CANVAS_H, CANVAS_W, CONTROL_TUNING, WORLD_H, WORLD_W } from '../core/constants.js';
import { clamp, mapTouchPoint } from '../core/math.js';

export function canvasPoint(ctrl, clientX, clientY, rect) {
  if (!ctrl.canvas || !Number.isFinite(clientX) || !Number.isFinite(clientY)) return null;
  const mRect = rect || ctrl.canvas.getBoundingClientRect();
  if (mRect.width <= 0 || mRect.height <= 0) return null;
  const pt = mapTouchPoint(clientX, clientY, mRect, ctrl.isRotated());
  const size = ctrl.getLogicalSize?.() || {};
  const lw = size.w || CANVAS_W;
  const lh = size.h || CANVAS_H;
  return { pt, lw, lh, screenX: (pt.x / pt.width) * lw, screenY: (pt.y / pt.height) * lh };
}

// Peeking, marching and signals use the same minimap transform. Only
// peeking has a padded hit area and clamps a finger outside the map.
export function minimapGround(ctrl, click, pad = 0) {
  const box = ctrl.getMinimapRect?.();
  if (!click || !(box?.w > 0 && box.h > 0)) return null;
  const x = click.screenX - box.x, y = click.screenY - box.y;
  if (x < -pad || y < -pad || x > box.w + pad || y > box.h + pad) return null;
  return teamPoint(clamp(x / box.w, 0, 1) * WORLD_W, clamp(y / box.h, 0, 1) * WORLD_H,
    ctrl.getCamera?.()?.team ?? ctrl.getLocalMech?.()?.team);
}

function pointerOrder(ctrl, x, y, select = true) {
  const click = canvasPoint(ctrl, x, y);
  if (!click) return;
  const map = minimapGround(ctrl, click);
  if (map) return { point: map, map: true };
  const { screenX, screenY, lw, lh } = click;
  const hit = select && ctrl.pickTarget?.(screenX, screenY);
  const target = hit && hit.team !== ctrl.getLocalMech()?.team ? hit : null;
  return { point: target || pickGround(screenX, screenY, ctrl.getCamera(), lw, lh), target };
}

export function repeatRightWalk(ctrl) {
  const drag = ctrl.rightWalk;
  if (!drag || !drag.active || ctrl._keyAimSlot !== null) return;
  const order = pointerOrder(ctrl, drag.x, drag.y, false);
  if (order && !order.map) ctrl.walkTo(order.point, null, false);
}

export function computeMouseWorldAngle(ctrl, clientX, clientY, aim = null) {
  const click = canvasPoint(ctrl, clientX, clientY);
  if (!click) return null;
  const { pt, lw, lh, screenX, screenY } = click;
  const local = ctrl.getLocalMech();
  if (local) {
    const cam = ctrl.getCamera();
    // Pick the visible body when covered, otherwise aim at the ground.
    const hit = ctrl.pickTarget?.(screenX, screenY);
    const point = hit || pickGround(screenX, screenY, cam, lw, lh);
    const dx = point.x - local.x;
    const dy = point.y - local.y;
    if (aim) aim.distance = Math.hypot(dx, dy);
    if (Math.hypot(dx, dy) < 8) return local.angle || 0;
    return Math.atan2(dy, dx);
  }
  const dx = pt.x - pt.width * 0.5;
  const dy = pt.y - pt.height * 0.5;
  if (Math.hypot(dx, dy) < 8) return null;
  return screenAngle(dx, dy);
}

export function cursorAim(ctrl, slot) {
  const pt = ctrl._cursorClient;
  const aim = { slot, angle: null, manual: false, cancelled: false };
  if (pt?.active && ctrl._getMouseWorldAngle) {
    const place = usesAimDistance(ctrl.getSkillAimSpec(slot));
    const angle = ctrl._getMouseWorldAngle(pt.x, pt.y, place ? aim : null);
    if (Number.isFinite(angle)) {
      aim.angle = angle;
      aim.manual = true;
    }
  }
  return aim;
}

export function createMouseCanvasHandlers(ctrl, getMouseWorldAngle) {
  let mouseSteerPointerId = null;

  const aimTowardMouse = (e) => {
    if (ctrl.getState() !== 'playing') return;
    const ang = getMouseWorldAngle(e.clientX, e.clientY);
    if (!Number.isFinite(ang)) return;
    if (!ctrl.hasActiveMoveInput()) {
      ctrl.onAimAngle(ang, true);
    }
    if (ctrl._attackSources.mouse) {
      ctrl._lastMouseAttackAngle = ang;
      ctrl._syncAttackHold(ang);
    }
  };

  return {
    reset() {
      mouseSteerPointerId = null;
      if (ctrl._attackSources.mouse) {
        ctrl._attackSources.mouse = false;
        ctrl._syncAttackHold();
      }
    },

    onMouseDown(e) {
      e.preventDefault();
      ctrl._cursorClient = { active: true, x: e.clientX, y: e.clientY };
      ctrl.onUnlockAudio();
      if (e.button === 2 && ctrl._keyAimSlot !== null) {
        ctrl.cancelKeyAim(true);
        return;
      }
      if (e.altKey && ctrl.onSignal && !ctrl.isPractice()) {
        const order = pointerOrder(ctrl, e.clientX, e.clientY);
        if (order && ctrl._keyAimSlot === null) {
          ctrl.onSignal(e.button === 2 ? 'retreat' : order.target ? 'attack' : 'rally', order.point);
        }
        return;
      }
      if (e.button === 2) {
        if (!ctrl.walkMap?.()) return;
        const order = pointerOrder(ctrl, e.clientX, e.clientY);
        if (!order) return;
        if (!order.map) {
          ctrl.rightWalk = { id: e.pointerId ?? 0, x: e.clientX, y: e.clientY };
          try { ctrl.canvas.setPointerCapture?.(e.pointerId); } catch { /* No capture outside the canvas. */ }
        }
        ctrl.walkTo(order.point, order.target);
        return;
      }
      if (e.button === 0) {
        if (typeof ctrl.canvas?.setPointerCapture === 'function' && e.pointerId !== undefined) {
          try { ctrl.canvas.setPointerCapture(e.pointerId); } catch (_) {}
        }
        mouseSteerPointerId = e.pointerId ?? 0;
        ctrl.onManualTakeover();
        const ang = getMouseWorldAngle(e.clientX, e.clientY);
        if (!ctrl.hasActiveMoveInput() && Number.isFinite(ang)) {
          ctrl.onAimAngle(ang, true);
        }
        ctrl._attackSources.mouse = true;
        ctrl._lastMouseAttackAngle = Number.isFinite(ang) ? ang : null;
        ctrl._syncAttackHold(ctrl._lastMouseAttackAngle);
        ctrl.onAttackTap(ctrl._lastMouseAttackAngle);
      }
    },

    onMouseMove(e) {
      const drag = ctrl.rightWalk;
      if (drag && (e.pointerId ?? 0) === drag.id) {
        if (!(e.buttons & 2)) ctrl.rightWalk = null;
        else if (drag.active || Math.hypot(drag.x - e.clientX, drag.y - e.clientY) > 4) {
          drag.active = true;
          drag.x = e.clientX;
          drag.y = e.clientY;
          repeatRightWalk(ctrl);
        }
      }
      ctrl._cursorClient = { active: true, x: e.clientX, y: e.clientY };
      if (ctrl._keyAimSlot !== null) {
        ctrl.updateCursorAim();
      }
      if (mouseSteerPointerId !== (e.pointerId ?? 0)) return;
      if (typeof e.buttons === 'number' && (e.buttons & 1) === 0) {
        mouseSteerPointerId = null;
        if (ctrl._attackSources.mouse) {
          ctrl._attackSources.mouse = false;
          ctrl._lastMouseAttackAngle = null;
          ctrl._syncAttackHold(null);
        }
        return;
      }
      aimTowardMouse(e);
    },

    onMouseLeave() {
      if (mouseSteerPointerId === null) {
        ctrl._cursorClient.active = false;
      }
    },

    onMouseEnd(e) {
      const pid = e.pointerId ?? 0;
      if (ctrl.rightWalk?.id === pid) {
        ctrl.rightWalk = null;
        if (e.type !== 'pointerup') ctrl.cancelWalk();
      }
      if (e.type === 'pointerup' && typeof e.buttons === 'number') {
        if (mouseSteerPointerId === pid && (e.buttons & 1) === 0) {
          mouseSteerPointerId = null;
          if (ctrl._attackSources.mouse) {
            ctrl._attackSources.mouse = false;
            ctrl._lastMouseAttackAngle = null;
            ctrl._syncAttackHold(null);
          }
        }
        return;
      }
      if (mouseSteerPointerId === pid) {
        mouseSteerPointerId = null;
        if (ctrl._attackSources.mouse) {
          ctrl._attackSources.mouse = false;
          ctrl._lastMouseAttackAngle = null;
          ctrl._syncAttackHold(null);
        }
      }
    },
  };
}

export function bindDesktopInput(ctrl) {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;

  ctrl._listen(window, 'keydown', (e) => {
    if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey ||
        e.target?.closest?.('input, textarea, select, [contenteditable], dialog')) return;
    const { code, key } = keyAction(e);
    if ((key === 'enter' || key === ' ' || code === 'Space') && e.target?.closest?.('button, summary, a')) return;
    if (['arrowup', 'arrowdown', 'arrowleft', 'arrowright', ' '].includes(key) || code === 'Space') {
      e.preventDefault();
    }
    if (
      e.repeat &&
      (
        ['p', 'escape', 'r', 'm', 'b', 't', 'y', 'v', 'c', 'i', 'q', 'e', 'f', 'h', 'j', 'enter', ' '].includes(key) ||
        ['KeyP', 'Escape', 'KeyR', 'KeyM', 'KeyB', 'KeyT', 'KeyY', 'KeyV', 'KeyC', 'KeyI', 'KeyQ', 'Digit1', 'KeyE', 'Digit2', 'KeyF', 'Digit3', 'KeyH', 'Digit4', 'KeyJ', 'Space', 'ShiftLeft', 'ShiftRight', 'Enter'].includes(code)
      )
    ) {
      return;
    }

    if (key === 'escape' || code === 'Escape') {
      if (ctrl._keyAimSlot !== null) {
        e.preventDefault();
        ctrl.cancelKeyAim(true);
        return;
      }
      if (ctrl.onClosePopovers()) return;
    }

    const st = ctrl.getState();
    if (st === 'blocked') return;
    if (ctrl.isPractice() && (/^[btyvi]$/.test(key) || /^Key[BTYVI]$/.test(code))) return;
    if (st === 'menu') {
      if (ctrl.isDuelActive()) return;
      if (key === 'enter' || key === ' ' || code === 'Space') {
        ctrl.onUnlockAudio();
        ctrl.onConfirmOverlay();
      }
      return;
    }
    if (st === 'gameover') {
      if (ctrl.isDuelActive()) return;
      if (key === 'enter' || key === 'r' || key === ' ' || code === 'Space' || code === 'KeyR') {
        ctrl.onUnlockAudio();
        ctrl.onConfirmOverlay();
      }
      return;
    }

    if (key === 'p' || code === 'KeyP' || key === 'escape' || code === 'Escape') {
      ctrl.onPause();
      return;
    }
    if (key === 'r' || code === 'KeyR') {
      ctrl.onRestart();
      return;
    }
    if (key === 'm' || code === 'KeyM') {
      ctrl.onToggleSound();
      return;
    }
    if (key === 'b' || code === 'KeyB') {
      ctrl.onToggleBGM();
      return;
    }
    if (key === 't' || code === 'KeyT') {
      ctrl.onToggleAI();
      return;
    }
    if (key === 'y' || code === 'KeyY') {
      if (st === 'playing') ctrl.onCycleAiStance();
      return;
    }
    if (key === 'v' || code === 'KeyV') {
      ctrl.onCycleSpeed();
      return;
    }
    if (key === 'c' || code === 'KeyC') {
      if (!e.repeat && (st === 'playing' || st === 'paused')) ctrl.onCycleCameraMode();
      return;
    }
    if (key === 'i' || code === 'KeyI') {
      if (st === 'playing') {
        e.preventDefault();
        if (!e.repeat) ctrl.onToggleLeaderboard();
      }
      return;
    }

    if (code === 'Tab' || key === 'tab') {
      // A paused screening can change seats. Other pause screens keep Tab
      // for focus navigation because followAlly declines the request.
      if (!e.shiftKey && !e.target?.closest?.('button, summary, a, [role=button]') &&
          ctrl.onFollowAlly?.('next')) e.preventDefault();
      return;
    }
    if (st !== 'playing') return;

    if (code === 'Space' || key === ' ') {
      ctrl.cancelWalk();
      ctrl.endPeek?.();
      ctrl.onCameraPeek(null);
      ctrl.onFollowAlly?.(null);
      return;
    }

    if (!ctrl.isPractice() && (/^Digit[567]$/.test(code) || /^[567]$/.test(key))) {
      e.preventDefault();
      if (e.repeat || ctrl._keyAimSlot !== null || !ctrl.onSignal) return;
      const digit = /^Digit/.test(code) ? code.slice(-1) : key;
      const cursor = ctrl._cursorClient;
      const ground = cursor?.active && pointerOrder(ctrl, cursor.x, cursor.y)?.point;
      ctrl.onSignal(({ 5: 'rally', 6: 'attack', 7: 'retreat' })[digit], ground);
      return;
    }

    const triggerOrBeginKeyAim = (slot, keyTag) => {
      e.preventDefault();
      ctrl.onUnlockAudio();
      const local = ctrl.getLocalMech();
      if (local?.dead) return;
      const spec = ctrl.getSkillAimSpec(slot);
      const cd = local?.skillCooldowns?.[slot] ?? 0;
      if (spec && (ctrl.ignoresCooldown() || cd <= CONTROL_TUNING.phaseBuffer)) {
        if (ctrl._keyAimSlot !== null && ctrl._keyAimSlot !== slot) {
          ctrl.skillButtons[ctrl._keyAimSlot]?.classList?.remove('aiming', 'pressed');
        }
        ctrl._keyAimSlot = slot;
        ctrl._keyAimCode = keyTag;
        ctrl.skillButtons[slot]?.classList?.add('aiming', 'pressed');
        ctrl.onSkillAim(cursorAim(ctrl, slot));
      } else {
        ctrl.onSkill(slot, null);
      }
    };

    if (key === 'q' || code === 'KeyQ' || code === 'Digit1') {
      triggerOrBeginKeyAim(0, code || key);
      return;
    }
    if (key === 'e' || code === 'KeyE' || code === 'Digit2') {
      triggerOrBeginKeyAim(1, code || key);
      return;
    }
    if (key === 'f' || code === 'KeyF' || code === 'Digit3' || code === 'ShiftLeft' || code === 'ShiftRight') {
      triggerOrBeginKeyAim(2, code || key);
      return;
    }
    if (key === 'z' || code === 'KeyZ') {
      e.preventDefault();
      if (!e.repeat) ctrl.onRecall();
      return;
    }
    if (key === 'g' || code === 'KeyG') {
      e.preventDefault();
      if (!e.repeat) ctrl.onPortal();
      return;
    }
    if (key === 'h' || code === 'KeyH' || code === 'Digit4') {
      e.preventDefault();
      ctrl.onUnlockAudio();
      ctrl.onRecover();
      return;
    }
    if (key === 'j' || code === 'KeyJ') {
      e.preventDefault();
      ctrl.onUnlockAudio();
      ctrl.onManualTakeover();
      ctrl._keysHeld.attack = true;
      ctrl._attackSources.key = true;
      ctrl._syncAttackHold(null);
      ctrl.onAttackTap(null);
      return;
    }

    let isMoveKey = false;
    if (key === 'arrowup' || key === 'w' || code === 'ArrowUp' || code === 'KeyW') { ctrl._keysHeld.up = true; isMoveKey = true; }
    else if (key === 'arrowdown' || key === 's' || code === 'ArrowDown' || code === 'KeyS') { ctrl._keysHeld.down = true; isMoveKey = true; }
    else if (key === 'arrowleft' || key === 'a' || code === 'ArrowLeft' || code === 'KeyA') { ctrl._keysHeld.left = true; isMoveKey = true; }
    else if (key === 'arrowright' || key === 'd' || code === 'ArrowRight' || code === 'KeyD') { ctrl._keysHeld.right = true; isMoveKey = true; }
    if (isMoveKey) {
      if (!e.repeat) ctrl.canvas?.focus?.({ preventScroll: true });
      ctrl.applyHeldKeys(true);
    }
  });

  ctrl._listen(window, 'keyup', (e) => {
    const { code, key } = keyAction(e);
    const relSlot = (key === 'q' || code === 'KeyQ' || code === 'Digit1')
      ? 0
      : (key === 'e' || code === 'KeyE' || code === 'Digit2')
        ? 1
        : (key === 'f' || code === 'KeyF' || code === 'Digit3' || code === 'ShiftLeft' || code === 'ShiftRight')
          ? 2
          : -1;
    if (relSlot >= 0 && ctrl._keyAimSlot === relSlot) {
      const aim = cursorAim(ctrl, relSlot);
      ctrl.cancelKeyAim(false);
      if (ctrl.getState() === 'playing') {
        ctrl.onSkill(relSlot, aim.angle, aim.distance);
      }
      return;
    }
    if (key === 'j' || code === 'KeyJ') {
      ctrl._keysHeld.attack = false;
      ctrl._attackSources.key = false;
      ctrl._syncAttackHold(ctrl._attackSources.mouse ? ctrl._lastMouseAttackAngle : null);
      return;
    }
    let isMoveKey = false;
    if (key === 'arrowup' || key === 'w' || code === 'ArrowUp' || code === 'KeyW') { ctrl._keysHeld.up = false; isMoveKey = true; }
    else if (key === 'arrowdown' || key === 's' || code === 'ArrowDown' || code === 'KeyS') { ctrl._keysHeld.down = false; isMoveKey = true; }
    else if (key === 'arrowleft' || key === 'a' || code === 'ArrowLeft' || code === 'KeyA') { ctrl._keysHeld.left = false; isMoveKey = true; }
    else if (key === 'arrowright' || key === 'd' || code === 'ArrowRight' || code === 'KeyD') { ctrl._keysHeld.right = false; isMoveKey = true; }
    if (isMoveKey) ctrl.applyHeldKeys(false);
  });

  const ensureAudio = () => ctrl.onUnlockAudio();
  ctrl._listen(window, 'touchstart', ensureAudio, { passive: true });
  ctrl._listen(window, 'pointerdown', ensureAudio, { passive: true });
  ctrl._listen(window, 'click', ensureAudio, { passive: true });

  const handleBlur = () => {
    ctrl.resetInputs();
    const st = ctrl.getState();
    if (st === 'playing' || (ctrl.isDuelActive() && st === 'countdown')) {
      ctrl.onAutoPause();
    }
  };
  ctrl._listen(window, 'blur', handleBlur);
  ctrl._listen(document, 'visibilitychange', () => {
    if (document.hidden) handleBlur();
  });
}
