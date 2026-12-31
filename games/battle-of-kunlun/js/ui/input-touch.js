import { screenAngle } from '../core/valley.js';
import { CONTROL_TUNING, WORLD_W } from '../core/constants.js';
import { mapTouchPoint } from '../core/math.js';
import { canvasPoint, createMouseCanvasHandlers, minimapGround } from './input-desktop.js';
import { bindAimPad, bindInstantActionPad } from './touch-aim.js';

export { bindAimPad, bindInstantActionPad };

export function bindJoystick(ctrl) {
  if (!ctrl.joyPad) return;

  let joyDirEls = null;
  let activeTouchId = null;
  let activePointerId = null;
  let rect = null;
  const origin = { x: 0, y: 0 };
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
    origin.x = baseX / Math.max(1, rect.width);
    origin.y = baseY / Math.max(1, rect.height);
    ctrl.joyOrigin = origin;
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
    const pointer = activePointerId;
    activeTouchId = null;
    activePointerId = null;
    // Resetting the layout while a thumb is held must release the old
    // surface before its rectangle moves to the other side.
    if (pointer !== null && ctrl.joyPad.hasPointerCapture?.(pointer)) {
      ctrl.joyPad.releasePointerCapture(pointer);
    }
    rect = null;
    ctrl.joyOrigin = null;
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
  let tap = null;

  const mouse = createMouseCanvasHandlers(ctrl, ctrl._getMouseWorldAngle);

  const mapMinimapPoint = (x, y, rect, requireInside = true) =>
    minimapGround(ctrl, canvasPoint(ctrl, x, y, rect), requireInside ? 6 : Infinity);

  // A phone can dispatch pointerdown and then touchstart for one finger.
  // Consume both at the map, even when the first already owns the peek.
  // A second finger outside the map can still move the pilot independently.
  const beginPeek = (event, point, rect, pointer) => {
    const hit = mapMinimapPoint(point.clientX, point.clientY, rect);
    if (!hit) return false;
    event.preventDefault();
    if (peekTouchId !== null || peekPointerId !== null) return true;
    ctrl.onUnlockAudio();
    if (pointer) {
      peekPointerId = event.pointerId ?? 0;
      if (typeof ctrl.canvas.setPointerCapture === 'function' && event.pointerId !== undefined) {
        try { ctrl.canvas.setPointerCapture(event.pointerId); } catch (_) {}
      }
    } else {
      peekTouchId = point.identifier;
    }
    peekRect = rect;
    // Event timestamps measure the finger, even across a slow frame.
    tap = { x: point.clientX, y: point.clientY, hit, at: event.timeStamp };
    ctrl._emitTouchActivity({ peeking: true });
    ctrl.onCameraPeek({ active: true, x: hit.x, y: hit.y });
    return true;
  };

  const trackPeek = point => {
    if (tap && Math.hypot(point.clientX - tap.x, point.clientY - tap.y) > 7) tap = null;
  };

  const endPeek = (point, at) => {
    if (peekTouchId === null && peekPointerId === null) return;
    peekTouchId = null;
    peekPointerId = null;
    peekRect = null;
    ctrl._emitTouchActivity({ peeking: false });
    ctrl.onCameraPeek(null);
    if (point && tap) {
      trackPeek(point);
      if (tap && at - tap.at < 310) {
        ctrl.onFollowAlly?.({ ...tap.hit, radius: WORLD_W * .105 });
      }
    }
    tap = null;
  };

  ctrl.endPeek = endPeek;
  const resetSwipe = () => {
    canvasTouchId = null;
    canvasPointerId = null;
    canvasAnchor = null;
    canvasRect = null;
    peekTouchId = null;
    peekPointerId = null;
    peekRect = null;
    tap = null;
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
    // A screening can hand off to the opposite bank. Project even the
    // first stroke using the newly controlled team's orientation.
    if (!ctrl._moveSources.swipe.active) ctrl.onManualTakeover();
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
    if (beginPeek(e, t, r, false)) return;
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
          trackPeek(touches[i]);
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
          endPeek(e.type === 'touchend' ? touches[i] : null, e.timeStamp);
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
    if (e.pointerType === 'mouse') {
      if (e.button !== 0 && e.button !== 2) return;
      // Pointer handlers prevent native aiming and scrolling. Restore
      // the focus transfer that would otherwise follow a mouse press.
      ctrl.canvas.focus?.({ preventScroll: true });
    }
    if ((e.pointerType !== 'mouse' || (e.button === 0 && !e.altKey)) &&
        beginPeek(e, e, ctrl.canvas.getBoundingClientRect(), true)) return;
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
      trackPeek(e);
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
      endPeek(e.type === 'pointerup' ? e : null, e.timeStamp);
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
