import { screenAngle, usesAimDistance } from '../core/valley.js';
import { CONTROL_TUNING } from '../core/constants.js';
import { clamp } from '../core/math.js';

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
    if (btnEl.disabled || ctrl.getState() !== 'playing') return;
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

// The bottom and right edge can be closer than a full thumb drag.
// Compress that direction only. The dead zone still belongs to taps.
export function padReach(startX, startY, dx, dy, range, width, height) {
  const length = Math.hypot(dx, dy);
  const dead = CONTROL_TUNING.skillAimDeadzone;
  if (length < dead) return null;
  const xEdge = dx > 0 ? width - startX : startX;
  const yEdge = dy > 0 ? height - startY : startY;
  const edge = Math.min(dx ? length * xEdge / Math.abs(dx) : Infinity,
    dy ? length * yEdge / Math.abs(dy) : Infinity);
  const full = clamp(edge - 4, dead + 4, 68);
  // Preserve the same initial sensitivity even with only a few pixels
  // to the right of F. Ease the missing travel in towards the rim.
  if (length >= full) return range;
  const travel = length - dead;
  const progress = travel / (full - dead);
  return range * (travel + (68 - full) * progress ** 3) / (68 - dead);
}

export function bindAimPad(ctrl, btnEl, slotIdx) {
  if (!btnEl) return;
  const padTarget = btnEl.closest?.('.skill-pad') || btnEl;
  const nubEl = btnEl.querySelector?.('.skill-aim-nub') || null;
  let activeTouchId = null;
  let activePtrId = null;
  let startX = 0;
  let startY = 0;
  let manual = false;
  let aimAngle = null;
  let aimDistance = null;
  let cancelled = false;
  const basic = slotIdx === -1;
  let holdTimer = 0;

  // Allow the thumb to leave the button before the first shot. A quick
  // tap fires on release. Crossing the dead zone starts directed fire.
  const startAttack = () => {
    clearTimeout(holdTimer);
    holdTimer = 0;
    if (ctrl.getState() !== 'playing' || (activeTouchId === null && activePtrId === null)) return;
    const first = !ctrl._attackSources.pad;
    ctrl._attackSources.pad = true;
    ctrl._padAttackAngle = aimAngle;
    ctrl._syncAttackHold(aimAngle);
    if (first) ctrl.onAttackTap(aimAngle);
  };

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
    aimDistance = null;
    cancelled = false;
    btnEl.classList.remove('pressed', 'aiming', 'cancel-hot', 'holding');
    setNubOffset(0, 0);
    if (basic) {
      clearTimeout(holdTimer);
      holdTimer = 0;
      ctrl._padAttackAngle = null;
      ctrl._emitTouchActivity({ attacking: false });
      if (ctrl._attackSources.pad) {
        ctrl._attackSources.pad = false;
        ctrl._syncAttackHold();
      }
      return;
    }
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
    aimDistance = null;
    cancelled = false;
    btnEl.classList.add('pressed');
    setNubOffset(0, 0);
    ctrl.onUnlockAudio();
    if (basic) {
      ctrl.onManualTakeover();
      btnEl.classList.add('holding');
      ctrl._emitTouchActivity({ attacking: true });
      holdTimer = setTimeout(startAttack, 130);
      return;
    }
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
    if (basic) {
      if (manual || ctrl._attackSources.pad) startAttack();
      return;
    }
    cancelled = dist >= 18 && isInCancelZone(clientX, clientY);
    btnEl.classList.toggle('cancel-hot', cancelled);
    setCancelUI(true, cancelled);
    const spec = manual && ctrl.getSkillAimSpec?.(slotIdx);
    aimDistance = usesAimDistance(spec)
      ? padReach(startX, startY, clientX - startX, clientY - startY, spec.range,
        globalThis.innerWidth ?? Infinity, globalThis.innerHeight ?? Infinity) : null;
    ctrl.onSkillAim({ slot: slotIdx, angle: aimAngle, distance: aimDistance, manual, cancelled });
  };

  const commitAim = (x, y) => {
    // A very fast flick can end before the browser delivers a move.
    if (Number.isFinite(x) && Number.isFinite(y)) moveAim(x, y);
    if (basic) {
      if (holdTimer && ctrl.getState() === 'playing') ctrl.onAttackTap();
      clearState();
      return;
    }
    const wasCancelled = cancelled;
    const shouldCast = !wasCancelled && ctrl.getState() === 'playing';
    const castAngle = manual ? aimAngle : null;
    const castDistance = manual ? aimDistance : null;
    clearState();
    if (wasCancelled) {
      ctrl.onCancelSkill();
    } else if (shouldCast) {
      ctrl.onSkill(slotIdx, castAngle, castDistance);
    }
  };

  const canAimSkill = () => {
    if (basic) return true;
    const local = ctrl.getLocalMech?.();
    if (local?.dead) return false;
    const spec = typeof ctrl.getSkillAimSpec === 'function' ? ctrl.getSkillAimSpec(slotIdx) : true;
    if (!spec && local) return false;
    const cd = local?.skillCooldowns?.[slotIdx] ?? 0;
    return Boolean(ctrl.isPractice?.() || cd <= CONTROL_TUNING.phaseBuffer);
  };

  // Native & synthetic TouchEvent support (100% multi-touch safe while steering joystick)
  ctrl._listen(padTarget, 'touchstart', (e) => {
    if (btnEl.disabled || ctrl.getState() !== 'playing' || activeTouchId !== null || activePtrId !== null) return;
    const t = e.changedTouches?.[0];
    if (!t) return;
    e.preventDefault();
    e.stopPropagation();
    if (!canAimSkill()) {
      ctrl.onUnlockAudio();
      if (!ctrl.getLocalMech?.()?.dead) ctrl.onSkill(slotIdx, null);
      return;
    }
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
        commitAim(touches[i].clientX, touches[i].clientY);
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
    if (btnEl.disabled || ctrl.getState() !== 'playing') return;
    if (e.pointerType === 'touch' && activeTouchId !== null) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    if (activePtrId !== null || activeTouchId !== null) return;
    e.preventDefault();
    e.stopPropagation();
    if (!canAimSkill()) {
      ctrl.onUnlockAudio();
      if (!ctrl.getLocalMech?.()?.dead) ctrl.onSkill(slotIdx, null);
      return;
    }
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
    commitAim(e.clientX, e.clientY);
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
      if (basic) {
        ctrl.onManualTakeover();
        ctrl.onAttackTap();
      } else if (!ctrl.getLocalMech?.()?.dead) {
        ctrl.onSkill(slotIdx, null);
      }
    }
  });
}
