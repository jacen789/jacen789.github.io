import { screenAngle, teamPoint } from '../core/valley.js';
import { CANVAS_H, CANVAS_W, CONTROL_TUNING, WORLD_H, WORLD_W } from '../core/constants.js';
import { clamp, mapTouchPoint } from '../core/math.js';
import { computeMouseWorldAngle, createMouseCanvasHandlers } from './input-desktop.js';

export function bindInstantActionPad(ctrl, btnEl, onTrigger) {
  if (!btnEl) return;
  const padTarget = btnEl.closest?.('.skill-pad') || btnEl;
  let activePtrId = null;
  const release = (e) => {
    if (e && e.pointerId !== undefined && e.pointerId !== activePtrId) return;
    activePtrId = null;
    btnEl.classList.remove('pressed');
  };
  ctrl._resetters.push(() => release());

  ctrl._listen(padTarget, 'pointerdown', (e) => {
    if (ctrl.getState() !== 'playing') return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    if (activePtrId !== null) return;
    e.preventDefault();
    e.stopPropagation();
    activePtrId = e.pointerId ?? 0;
    if (typeof padTarget.setPointerCapture === 'function' && e.pointerId !== undefined) {
      try { padTarget.setPointerCapture(e.pointerId); } catch (_) {}
    }
    btnEl.classList.add('pressed');
    ctrl.onUnlockAudio();
    onTrigger();
  });

  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) {
    ctrl._listen(padTarget, type, release);
  }
  ctrl._listen(btnEl, 'click', (e) => {
    if (e.detail === 0 && ctrl.getState() === 'playing') {
      ctrl.onUnlockAudio();
      onTrigger();
    }
  });
}

export function bindAimSkillPad(ctrl, btnEl, slotIdx) {
  if (!btnEl) return;
  const padTarget = btnEl.closest?.('.skill-pad') || btnEl;
  const nubEl = btnEl.querySelector?.('.skill-aim-nub') || null;
  let activeTouchId = null;
  let activePtrId = null;
  let startX = 0;
  let startY = 0;
  let manual = false;
  let aimAngle = null;
  let cancelled = false;

  const isInCancelZone = (clientX, clientY) => {
    if (!ctrl.cancelZone) return false;
    const r = ctrl.cancelZone.getBoundingClientRect();
    if (r.width <= 0 || r.height <= 0) return false;
    // Match the round target. Its old square corners caught diagonal casts.
    const cx = r.left + r.width / 2;
    const cy = r.top + r.height / 2;
    const dx = clientX - cx, dy = clientY - cy;
    // On very short screens do not expand into the first button-width of travel.
    const room = Math.hypot(startX - cx, startY - cy) - r.width / 2 - 44;
    const radius = r.width / 2 + clamp(room, 0, CONTROL_TUNING.skillCancelPad);
    return dx * dx + dy * dy <= radius * radius;
  };

  const setCancelUI = (visible, hot = false) => {
    if (!ctrl.cancelZone) return;
    ctrl.cancelZone.classList.toggle('visible', visible);
    ctrl.cancelZone.classList.toggle('hot', visible && hot);
  };

  const setNubOffset = (dx = 0, dy = 0) => {
    if (!nubEl) return;
    if (dx === 0 && dy === 0) {
      nubEl.style.transform = '';
    } else {
      nubEl.style.transform = `translate(${dx.toFixed(1)}px, ${dy.toFixed(1)}px)`;
    }
  };

  const clearState = () => {
    activeTouchId = null;
    activePtrId = null;
    manual = false;
    aimAngle = null;
    cancelled = false;
    btnEl.classList.remove('pressed', 'aiming', 'cancel-hot');
    setNubOffset(0, 0);
    setCancelUI(false, false);
    ctrl._emitTouchActivity({ aimingSlot: -1 });
    ctrl.onSkillAim(null);
  };
  ctrl._resetters.push(clearState);

  const beginAim = (clientX, clientY) => {
    startX = clientX;
    startY = clientY;
    manual = false;
    aimAngle = null;
    cancelled = false;
    btnEl.classList.add('pressed');
    setNubOffset(0, 0);
    ctrl.onUnlockAudio();
    ctrl._emitTouchActivity({ aimingSlot: slotIdx });
    ctrl.onSkillAim({ slot: slotIdx, angle: null, manual: false, cancelled: false });
    setCancelUI(true, false);
  };

  const moveAim = (clientX, clientY) => {
    if (ctrl.getState() !== 'playing') {
      clearState();
      return;
    }
    let dx = clientX - startX;
    let dy = clientY - startY;
    if (ctrl.isRotated()) {
      const rx = dy;
      const ry = -dx;
      dx = rx;
      dy = ry;
    }
    const dist = Math.hypot(dx, dy);
    const deadzone = CONTROL_TUNING.skillAimDeadzone || 10;
    if (dist >= deadzone) {
      manual = true;
      aimAngle = screenAngle(dx, dy, ctrl.getLocalMech?.()?.team);
      btnEl.classList.add('aiming');
      const clampedR = Math.min(34, dist * 0.56);
      setNubOffset(dx * clampedR / dist, dy * clampedR / dist);
    } else {
      manual = false;
      aimAngle = null;
      btnEl.classList.remove('aiming');
      setNubOffset(0, 0);
    }
    cancelled = dist >= 18 && isInCancelZone(clientX, clientY);
    btnEl.classList.toggle('cancel-hot', cancelled);
    setCancelUI(true, cancelled);
    ctrl.onSkillAim({ slot: slotIdx, angle: aimAngle, manual, cancelled });
  };

  const commitAim = () => {
    const wasCancelled = cancelled;
    const shouldCast = !wasCancelled && ctrl.getState() === 'playing';
    const castAngle = manual ? aimAngle : null;
    clearState();
    if (wasCancelled) {
      ctrl.onCancelSkill();
    } else if (shouldCast) {
      ctrl.onSkill(slotIdx, castAngle);
    }
  };

  // Native & synthetic TouchEvent support (100% multi-touch safe while steering joystick)
  ctrl._listen(padTarget, 'touchstart', (e) => {
    if (ctrl.getState() !== 'playing' || activeTouchId !== null || activePtrId !== null) return;
    const t = e.changedTouches?.[0];
    if (!t) return;
    e.preventDefault();
    e.stopPropagation();
    activeTouchId = t.identifier;
    beginAim(t.clientX, t.clientY);
  }, { passive: false });

  ctrl._listen(padTarget, 'touchmove', (e) => {
    if (activeTouchId === null) return;
    e.preventDefault();
    e.stopPropagation();
    const touches = e.changedTouches || e.touches || [];
    for (let i = 0; i < touches.length; i++) {
      if (touches[i].identifier === activeTouchId) {
        moveAim(touches[i].clientX, touches[i].clientY);
        break;
      }
    }
  }, { passive: false });

  ctrl._listen(padTarget, 'touchend', (e) => {
    if (activeTouchId === null) return;
    const touches = e.changedTouches || [];
    for (let i = 0; i < touches.length; i++) {
      if (touches[i].identifier === activeTouchId) {
        e.preventDefault();
        commitAim();
        break;
      }
    }
  }, { passive: false });

  ctrl._listen(padTarget, 'touchcancel', (e) => {
    if (activeTouchId === null) return;
    const touches = e.changedTouches || [];
    for (let i = 0; i < touches.length; i++) {
      if (touches[i].identifier === activeTouchId) {
        clearState();
        break;
      }
    }
  });

  // PointerEvent support (desktop mouse drag-to-aim & non-touch fallback)
  ctrl._listen(padTarget, 'pointerdown', (e) => {
    if (ctrl.getState() !== 'playing') return;
    if (e.pointerType === 'touch' && activeTouchId !== null) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    if (activePtrId !== null || activeTouchId !== null) return;
    e.preventDefault();
    e.stopPropagation();
    activePtrId = e.pointerId ?? 0;
    if (typeof padTarget.setPointerCapture === 'function' && e.pointerId !== undefined) {
      try { padTarget.setPointerCapture(e.pointerId); } catch (_) {}
    }
    beginAim(e.clientX, e.clientY);
  });

  ctrl._listen(padTarget, 'pointermove', (e) => {
    if (activePtrId === null || activeTouchId !== null || (e.pointerId ?? 0) !== activePtrId) return;
    e.preventDefault();
    moveAim(e.clientX, e.clientY);
  });

  ctrl._listen(padTarget, 'pointerup', (e) => {
    if (activePtrId === null || activeTouchId !== null) return;
    if (e && e.pointerId !== undefined && e.pointerId !== activePtrId) return;
    commitAim();
  });

  ctrl._listen(padTarget, 'pointercancel', (e) => {
    if (activePtrId === null || activeTouchId !== null) return;
    if (e && e.pointerId !== undefined && e.pointerId !== activePtrId) return;
    clearState();
  });

  ctrl._listen(padTarget, 'lostpointercapture', (e) => {
    if (activePtrId === null || activeTouchId !== null) return;
    if (e && e.pointerId !== undefined && e.pointerId !== activePtrId) return;
    clearState();
  });

  ctrl._listen(btnEl, 'click', (e) => {
    if (e.detail === 0 && ctrl.getState() === 'playing') {
      ctrl.onUnlockAudio();
      ctrl.onSkill(slotIdx, null);
    }
  });
}

export function bindHoldActionPad(ctrl, btnEl) {
  if (!btnEl) return;
  const padTarget = btnEl.closest?.('.skill-pad') || btnEl;
  let activeTouchId = null;
  let activePtrId = null;

  const beginHold = () => {
    if (ctrl.getState() !== 'playing') return;
    ctrl.onUnlockAudio();
    ctrl.onManualTakeover();
    btnEl.classList.add('pressed', 'holding');
    ctrl._emitTouchActivity({ attacking: true });
    ctrl._attackSources.pad = true;
    ctrl._syncAttackHold();
    ctrl.onAttackTap();
  };

  const endHold = () => {
    activeTouchId = null;
    activePtrId = null;
    btnEl.classList.remove('pressed', 'holding');
    ctrl._emitTouchActivity({ attacking: false });
    if (ctrl._attackSources.pad) {
      ctrl._attackSources.pad = false;
      ctrl._syncAttackHold();
    }
  };
  ctrl._resetters.push(endHold);

  ctrl._listen(padTarget, 'touchstart', (e) => {
    if (ctrl.getState() !== 'playing' || activeTouchId !== null || activePtrId !== null) return;
    const t = e.changedTouches?.[0];
    if (!t) return;
    e.preventDefault();
    e.stopPropagation();
    activeTouchId = t.identifier;
    beginHold();
  }, { passive: false });

  const onTouchEnd = (e) => {
    if (activeTouchId === null) return;
    const touches = e.changedTouches || [];
    for (let i = 0; i < touches.length; i++) {
      if (touches[i].identifier === activeTouchId) {
        endHold();
        break;
      }
    }
  };
  ctrl._listen(padTarget, 'touchend', onTouchEnd);
  ctrl._listen(padTarget, 'touchcancel', onTouchEnd);

  ctrl._listen(padTarget, 'pointerdown', (e) => {
    if (ctrl.getState() !== 'playing') return;
    if (e.pointerType === 'touch' && activeTouchId !== null) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    if (activePtrId !== null || activeTouchId !== null) return;
    e.preventDefault();
    e.stopPropagation();
    activePtrId = e.pointerId ?? 0;
    if (typeof padTarget.setPointerCapture === 'function' && e.pointerId !== undefined) {
      try { padTarget.setPointerCapture(e.pointerId); } catch (_) {}
    }
    beginHold();
  });

  const onPtrEnd = (e) => {
    if (activePtrId === null || activeTouchId !== null) return;
    if (e && e.pointerId !== undefined && e.pointerId !== activePtrId) return;
    endHold();
  };
  ctrl._listen(padTarget, 'pointerup', onPtrEnd);
  ctrl._listen(padTarget, 'pointercancel', onPtrEnd);
  ctrl._listen(padTarget, 'lostpointercapture', onPtrEnd);

  ctrl._listen(btnEl, 'click', (e) => {
    if (e.detail === 0 && ctrl.getState() === 'playing') {
      ctrl.onUnlockAudio();
      ctrl.onManualTakeover();
      ctrl.onAttackTap();
    }
  });
}

export function bindJoystick(ctrl) {
  if (!ctrl.joyPad) return;

  let joyDirEls = null;
  let activeTouchId = null;
  let activePointerId = null;
  let rect = null;
  let baseX = 0;
  let baseY = 0;

  const setJoyDirLit = (dirName) => {
    if (!dirName && !joyDirEls) return;
    if (!joyDirEls) {
      if (!ctrl.joyBase?.querySelectorAll) return;
      joyDirEls = Array.from(ctrl.joyBase.querySelectorAll('.joy-dir') || []);
    }
    for (let i = 0; i < joyDirEls.length; i++) {
      const el = joyDirEls[i];
      el.classList.toggle('lit', Boolean(dirName && el.dataset?.joyDir === dirName));
    }
  };

  const positionBase = (x, y) => {
    baseX = x;
    baseY = y;
    if (ctrl.joyBase) {
      ctrl.joyBase.style.transform = `translate(${baseX}px, ${baseY}px)`;
    }
  };

  const beginAt = (clientX, clientY) => {
    ctrl.onUnlockAudio();
    ctrl.onManualTakeover();
    ctrl._emitTouchActivity({ steering: true });
    setJoyDirLit(null);
    rect = ctrl.joyPad.getBoundingClientRect();
    const pt = mapTouchPoint(clientX, clientY, rect, ctrl.isRotated());
    positionBase(pt.x, pt.y);
    ctrl.joyPad.classList.add('touching');
    if (ctrl.joyBeam) ctrl.joyBeam.classList.remove('active');
    if (ctrl.joyKnob) ctrl.joyKnob.style.transform = 'translate(0px, 0px)';
    ctrl._moveSources.joy.active = false;
    ctrl._moveSources.joy.throttle = 0;
    ctrl.syncMoveState(false);
  };

  const moveAt = (clientX, clientY) => {
    if (!rect) rect = ctrl.joyPad.getBoundingClientRect();
    const pt = mapTouchPoint(clientX, clientY, rect, ctrl.isRotated());
    let ox = pt.x - baseX;
    let oy = pt.y - baseY;
    let dist = Math.hypot(ox, oy);

    if (dist > 44) {
      const pull = dist - 44;
      positionBase(baseX + (ox / dist) * pull, baseY + (oy / dist) * pull);
      ox = pt.x - baseX;
      oy = pt.y - baseY;
      dist = Math.hypot(ox, oy);
    }

    if (ctrl.joyKnob) {
      const maxR = 34;
      const kx = dist > maxR ? (ox / dist) * maxR : ox;
      const ky = dist > maxR ? (oy / dist) * maxR : oy;
      ctrl.joyKnob.style.transform = `translate(${kx.toFixed(1)}px, ${ky.toFixed(1)}px)`;
    }

    const deadzone = CONTROL_TUNING.joyDeadzone || 6;
    const fullR = CONTROL_TUNING.joyFullRadius || 28;
    const minT = CONTROL_TUNING.joyMinThrottle || 0.28;

    if (dist < deadzone) {
      setJoyDirLit(null);
      if (ctrl.joyBeam) ctrl.joyBeam.classList.remove('active');
      ctrl._moveSources.joy.active = false;
      ctrl._moveSources.joy.throttle = 0;
      ctrl.syncMoveState(false);
      return;
    }

    const angle = Math.atan2(oy, ox);
    const throttle = Math.min(1, Math.max(minT, (dist - deadzone) / Math.max(1, fullR - deadzone)));
    if (ctrl.joyBeam) {
      const deg = (angle * 180) / Math.PI;
      ctrl.joyBeam.classList.add('active');
      ctrl.joyBeam.style.transform = `rotate(${deg.toFixed(1)}deg)`;
    }

    const dirName = Math.abs(ox) > Math.abs(oy)
      ? (ox > 0 ? 'right' : 'left')
      : (oy > 0 ? 'down' : 'up');
    setJoyDirLit(dirName);
    ctrl._moveSources.joy.active = true;
    ctrl._moveSources.joy.angle = screenAngle(ox, oy);
    ctrl._moveSources.joy.throttle = throttle;
    ctrl.syncMoveState(true);
  };

  const endAll = () => {
    activeTouchId = null;
    activePointerId = null;
    rect = null;
    setJoyDirLit(null);
    ctrl.joyPad.classList.remove('touching');
    if (ctrl.joyBeam) ctrl.joyBeam.classList.remove('active');
    if (ctrl.joyKnob) ctrl.joyKnob.style.transform = 'translate(0px, 0px)';
    ctrl._emitTouchActivity({ steering: false });
    ctrl._moveSources.joy.active = false;
    ctrl._moveSources.joy.throttle = 0;
    ctrl.syncMoveState(false);
  };
  ctrl._resetters.push(endAll);

  // Native & synthetic TouchEvent support
  ctrl._listen(ctrl.joyPad, 'touchstart', (e) => {
    if (ctrl.getState() !== 'playing' || activeTouchId !== null || activePointerId !== null) return;
    const t = e.changedTouches?.[0];
    if (!t) return;
    e.preventDefault();
    activeTouchId = t.identifier;
    beginAt(t.clientX, t.clientY);
  }, { passive: false });

  ctrl._listen(ctrl.joyPad, 'touchmove', (e) => {
    e.preventDefault();
    if (ctrl.getState() !== 'playing' || activeTouchId === null) return;
    const touches = e.changedTouches || e.touches || [];
    for (let i = 0; i < touches.length; i++) {
      if (touches[i].identifier === activeTouchId) {
        moveAt(touches[i].clientX, touches[i].clientY);
        break;
      }
    }
  }, { passive: false });

  const endTouch = (e) => {
    if (activeTouchId === null) return;
    const touches = e.changedTouches || [];
    for (let i = 0; i < touches.length; i++) {
      if (touches[i].identifier === activeTouchId) {
        endAll();
        break;
      }
    }
  };
  ctrl._listen(ctrl.joyPad, 'touchend', endTouch);
  ctrl._listen(ctrl.joyPad, 'touchcancel', endTouch);

  // PointerEvent fallback (mouse drag on joystick or PointerEvent tests)
  ctrl._listen(ctrl.joyPad, 'pointerdown', (e) => {
    if (ctrl.getState() !== 'playing') return;
    if (e.pointerType === 'touch' && activeTouchId !== null) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    if (activePointerId !== null || activeTouchId !== null) return;
    e.preventDefault();
    activePointerId = e.pointerId ?? 0;
    if (typeof ctrl.joyPad.setPointerCapture === 'function' && e.pointerId !== undefined) {
      try { ctrl.joyPad.setPointerCapture(e.pointerId); } catch (_) {}
    }
    beginAt(e.clientX, e.clientY);
  });

  ctrl._listen(ctrl.joyPad, 'pointermove', (e) => {
    if (ctrl.getState() !== 'playing' || activeTouchId !== null || activePointerId !== (e.pointerId ?? 0)) return;
    e.preventDefault();
    moveAt(e.clientX, e.clientY);
  });

  const endPointer = (e) => {
    if (activePointerId === null) return;
    if (e && e.pointerId !== undefined && e.pointerId !== activePointerId) return;
    endAll();
  };
  ctrl._listen(ctrl.joyPad, 'pointerup', endPointer);
  ctrl._listen(ctrl.joyPad, 'pointercancel', endPointer);
  ctrl._listen(ctrl.joyPad, 'lostpointercapture', endPointer);
}

export function bindCanvasControls(ctrl) {
  if (!ctrl.canvas) return;

  let canvasTouchId = null;
  let canvasPointerId = null;
  let canvasAnchor = null;
  let canvasRect = null;
  let peekTouchId = null;
  let peekPointerId = null;
  let peekRect = null;

  const getMouseWorldAngle = (clientX, clientY) => computeMouseWorldAngle(ctrl, clientX, clientY);
  ctrl._getMouseWorldAngle = getMouseWorldAngle;
  const mouse = createMouseCanvasHandlers(ctrl, getMouseWorldAngle);

  const mapMinimapPoint = (clientX, clientY, rect, requireInside = true) => {
    const mm = ctrl.getMinimapRect?.();
    if (!mm || !(mm.w > 0) || !(mm.h > 0) || !rect || !(rect.width > 0) || !(rect.height > 0)) return null;
    const pt = mapTouchPoint(clientX, clientY, rect, ctrl.isRotated());
    const size = ctrl.getLogicalSize?.() || { w: CANVAS_W, h: CANVAS_H };
    const lw = size.w || CANVAS_W;
    const lh = size.h || CANVAS_H;
    const sx = (pt.x / pt.width) * lw;
    const sy = (pt.y / pt.height) * lh;
    if (requireInside) {
      const pad = 6;
      if (sx < mm.x - pad || sx > mm.x + mm.w + pad || sy < mm.y - pad || sy > mm.y + mm.h + pad) {
        return null;
      }
    }
    const fx = clamp((sx - mm.x) / mm.w, 0, 1);
    const fy = clamp((sy - mm.y) / mm.h, 0, 1);
    return teamPoint(fx * WORLD_W, fy * WORLD_H, ctrl.getLocalMech?.()?.team);
  };

  const endPeek = () => {
    if (peekTouchId === null && peekPointerId === null) return;
    peekTouchId = null;
    peekPointerId = null;
    peekRect = null;
    ctrl._emitTouchActivity({ peeking: false });
    ctrl.onCameraPeek(null);
  };

  const resetSwipe = () => {
    canvasTouchId = null;
    canvasPointerId = null;
    canvasAnchor = null;
    canvasRect = null;
    peekTouchId = null;
    peekPointerId = null;
    peekRect = null;
    ctrl._moveSources.swipe.active = false;
    ctrl._moveSources.swipe.throttle = 0;
    mouse.reset();
    ctrl._emitTouchActivity({ steering: false, aimingSlot: -1, attacking: false, peeking: false });
    ctrl.onCameraPeek(null);
    ctrl.syncMoveState(false);
  };
  ctrl._resetters.push(resetSwipe);

  const handleSwipeMove = (clientX, clientY) => {
    if (!canvasAnchor || !canvasRect) return;
    const pt = mapTouchPoint(clientX, clientY, canvasRect, ctrl.isRotated());
    const dx = pt.x - canvasAnchor.x;
    const dy = pt.y - canvasAnchor.y;
    const dist = Math.hypot(dx, dy);
    const deadzone = CONTROL_TUNING.joyDeadzone || 6;
    const fullR = CONTROL_TUNING.joyFullRadius || 28;
    const minT = CONTROL_TUNING.joyMinThrottle || 0.28;
    if (dist < deadzone) {
      if (ctrl._moveSources.swipe.active) {
        ctrl._moveSources.swipe.active = false;
        ctrl._moveSources.swipe.throttle = 0;
        ctrl.syncMoveState(false);
      }
      return;
    }
    if (dist > 34) {
      canvasAnchor.x += (dx / dist) * (dist - 34);
      canvasAnchor.y += (dy / dist) * (dist - 34);
    }
    const throttle = Math.min(1, Math.max(minT, (dist - deadzone) / Math.max(1, fullR - deadzone)));
    ctrl._moveSources.swipe.active = true;
    ctrl._moveSources.swipe.angle = screenAngle(dx, dy);
    ctrl._moveSources.swipe.throttle = throttle;
    ctrl.syncMoveState(true);
  };

  // Multi-touch safe swipe & minimap touch-peek
  ctrl._listen(ctrl.canvas, 'touchstart', (e) => {
    if (ctrl.getState() !== 'playing') return;
    const t = e.changedTouches?.[0];
    if (!t) return;
    const r = ctrl.canvas.getBoundingClientRect();
    if (peekTouchId === null && peekPointerId === null) {
      const mmHit = mapMinimapPoint(t.clientX, t.clientY, r, true);
      if (mmHit) {
        e.preventDefault();
        ctrl.onUnlockAudio();
        peekTouchId = t.identifier;
        peekRect = r;
        ctrl._emitTouchActivity({ peeking: true });
        ctrl.onCameraPeek({ active: true, x: mmHit.x, y: mmHit.y });
        return;
      }
    }
    if (canvasTouchId !== null || canvasPointerId !== null) return;
    e.preventDefault();
    ctrl.onUnlockAudio();
    canvasTouchId = t.identifier;
    canvasRect = r;
    canvasAnchor = mapTouchPoint(t.clientX, t.clientY, canvasRect, ctrl.isRotated());
  }, { passive: false });

  ctrl._listen(ctrl.canvas, 'touchmove', (e) => {
    if (ctrl.getState() !== 'playing') return;
    const touches = e.changedTouches || e.touches || [];
    let handled = false;
    if (peekTouchId !== null) {
      for (let i = 0; i < touches.length; i++) {
        if (touches[i].identifier === peekTouchId) {
          const pt = mapMinimapPoint(touches[i].clientX, touches[i].clientY, peekRect || ctrl.canvas.getBoundingClientRect(), false);
          if (pt) ctrl.onCameraPeek({ active: true, x: pt.x, y: pt.y });
          handled = true;
          break;
        }
      }
    }
    if (canvasTouchId !== null) {
      for (let i = 0; i < touches.length; i++) {
        if (touches[i].identifier === canvasTouchId) {
          handleSwipeMove(touches[i].clientX, touches[i].clientY);
          handled = true;
          break;
        }
      }
    }
    if (handled) e.preventDefault();
  }, { passive: false });

  const endTouchSwipe = (e) => {
    const touches = e.changedTouches || [];
    if (peekTouchId !== null) {
      for (let i = 0; i < touches.length; i++) {
        if (touches[i].identifier === peekTouchId) {
          endPeek();
          break;
        }
      }
    }
    if (canvasTouchId === null) return;
    for (let i = 0; i < touches.length; i++) {
      if (touches[i].identifier === canvasTouchId) {
        canvasTouchId = null;
        canvasAnchor = null;
        canvasRect = null;
        ctrl._moveSources.swipe.active = false;
        ctrl._moveSources.swipe.throttle = 0;
        ctrl.syncMoveState(false);
        break;
      }
    }
  };
  ctrl._listen(ctrl.canvas, 'touchend', endTouchSwipe);
  ctrl._listen(ctrl.canvas, 'touchcancel', endTouchSwipe);

  ctrl._listen(ctrl.canvas, 'contextmenu', (e) => e.preventDefault());

  ctrl._listen(ctrl.canvas, 'pointerdown', (e) => {
    if (ctrl.getState() !== 'playing') return;
    if (e.pointerType === 'mouse' && e.button !== 0 && e.button !== 2) return;
    if ((e.pointerType !== 'mouse' || e.button === 0) && peekPointerId === null && peekTouchId === null) {
      const r = ctrl.canvas.getBoundingClientRect();
      const mmHit = mapMinimapPoint(e.clientX, e.clientY, r, true);
      if (mmHit) {
        e.preventDefault();
        ctrl.onUnlockAudio();
        peekPointerId = e.pointerId ?? 0;
        peekRect = r;
        if (typeof ctrl.canvas.setPointerCapture === 'function' && e.pointerId !== undefined) {
          try { ctrl.canvas.setPointerCapture(e.pointerId); } catch (_) {}
        }
        ctrl._emitTouchActivity({ peeking: true });
        ctrl.onCameraPeek({ active: true, x: mmHit.x, y: mmHit.y });
        return;
      }
    }
    if (e.pointerType === 'mouse') {
      mouse.onMouseDown(e);
      return;
    }
    if (e.pointerType === 'touch' && canvasTouchId !== null) return;
    if (canvasPointerId !== null || canvasTouchId !== null) return;
    e.preventDefault();
    ctrl.onUnlockAudio();
    canvasPointerId = e.pointerId ?? 0;
    if (typeof ctrl.canvas.setPointerCapture === 'function' && e.pointerId !== undefined) {
      try { ctrl.canvas.setPointerCapture(e.pointerId); } catch (_) {}
    }
    canvasRect = ctrl.canvas.getBoundingClientRect();
    canvasAnchor = mapTouchPoint(e.clientX, e.clientY, canvasRect, ctrl.isRotated());
  });

  ctrl._listen(ctrl.canvas, 'pointermove', (e) => {
    if (ctrl.getState() === 'playing' && peekPointerId !== null && peekTouchId === null && peekPointerId === (e.pointerId ?? 0)) {
      e.preventDefault();
      const pt = mapMinimapPoint(e.clientX, e.clientY, peekRect || ctrl.canvas.getBoundingClientRect(), false);
      if (pt) ctrl.onCameraPeek({ active: true, x: pt.x, y: pt.y });
      return;
    }
    if (e.pointerType === 'mouse') {
      mouse.onMouseMove(e);
      return;
    }
    if (ctrl.getState() !== 'playing' || canvasTouchId !== null || canvasPointerId !== (e.pointerId ?? 0)) return;
    e.preventDefault();
    handleSwipeMove(e.clientX, e.clientY);
  });

  ctrl._listen(ctrl.canvas, 'pointerleave', (e) => {
    if (e.pointerType === 'mouse') {
      mouse.onMouseLeave();
    }
  });

  const endCanvasPointer = (e) => {
    if (peekPointerId !== null && (e.pointerId === undefined || e.pointerId === peekPointerId)) {
      endPeek();
      return;
    }
    if (e.pointerType === 'mouse') {
      mouse.onMouseEnd(e);
      return;
    }
    if (canvasPointerId !== null && (e.pointerId === undefined || e.pointerId === canvasPointerId)) {
      canvasPointerId = null;
      canvasAnchor = null;
      canvasRect = null;
      ctrl._moveSources.swipe.active = false;
      ctrl._moveSources.swipe.throttle = 0;
      ctrl.syncMoveState(false);
    }
  };
  ctrl._listen(ctrl.canvas, 'pointerup', endCanvasPointer);
  ctrl._listen(ctrl.canvas, 'pointercancel', endCanvasPointer);
  ctrl._listen(ctrl.canvas, 'lostpointercapture', endCanvasPointer);
  if (typeof window !== 'undefined') {
    ctrl._listen(window, 'pointerup', endCanvasPointer);
    ctrl._listen(window, 'pointercancel', endCanvasPointer);
  }
}
