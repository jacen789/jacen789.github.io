import { CANVAS_H, CANVAS_W, CONTROL_TUNING } from '../core/constants.js';
import { mapTouchPoint } from '../core/math.js';

export class InputController {
  constructor(opts = {}) {
    this.canvas = opts.canvas || null;
    this.joyPad = opts.joyPad || null;
    this.joyBase = opts.joyBase || null;
    this.joyBeam = opts.joyBeam || null;
    this.joyKnob = opts.joyKnob || null;
    this.joyGuideCenter = opts.joyGuideCenter || null;
    this.cancelZone = opts.cancelZone || null;
    this.skillButtons = Array.isArray(opts.skillButtons) ? opts.skillButtons : [];
    this.recoverButton = opts.recoverButton || null;
    this.attackButton = opts.attackButton || null;

    this.isRotated = opts.isRotated || (() => false);
    this.isDuelActive = opts.isDuelActive || (() => false);
    this.getState = opts.getState || (() => 'menu');
    this.getLocalSnake = opts.getLocalSnake || (() => null);
    this.getCamera = opts.getCamera || (() => ({ camX: 0, camY: 0, camZoom: 1 }));

    this.onManualTakeover = opts.onManualTakeover || (() => {});
    this.onSteerAngle = opts.onSteerAngle || (() => {});
    this.onMoveStop = opts.onMoveStop || (() => {});
    this.onAimAngle = opts.onAimAngle || (() => {});
    this.onSkill = opts.onSkill || (() => {});
    this.onSkillAim = opts.onSkillAim || (() => {});
    this.onRecover = opts.onRecover || (() => {});
    this.onAttackHold = opts.onAttackHold || (() => {});
    this.onAttackTap = opts.onAttackTap || (() => {});
    this.onPause = opts.onPause || (() => {});
    this.onRestart = opts.onRestart || (() => {});
    this.onToggleSound = opts.onToggleSound || (() => {});
    this.onToggleBGM = opts.onToggleBGM || (() => {});
    this.onToggleAI = opts.onToggleAI || (() => {});
    this.onCycleAiStance = opts.onCycleAiStance || (() => {});
    this.onCycleSpeed = opts.onCycleSpeed || (() => {});
    this.onToggleLeaderboard = opts.onToggleLeaderboard || (() => {});
    this.onClosePopovers = opts.onClosePopovers || (() => false);
    this.onConfirmOverlay = opts.onConfirmOverlay || (() => {});
    this.onAutoPause = opts.onAutoPause || (() => {});
    this.onUnlockAudio = opts.onUnlockAudio || (() => {});

    this._keysHeld = { up: false, down: false, left: false, right: false, attack: false };
    this._attackSources = { key: false, pad: false, mouse: false };
    this._moveSources = {
      key: { active: false, angle: 0, throttle: 0 },
      joy: { active: false, angle: 0, throttle: 0 },
      swipe: { active: false, angle: 0, throttle: 0 },
    };
    this._resetters = [];
    this._cleanups = [];
    this._guideFlashTimer = null;
    this._joyGuideLit = false;

    this._bindEvents();
  }

  _syncAttackHold() {
    const held = Boolean(this._attackSources.key || this._attackSources.pad || this._attackSources.mouse);
    this.onAttackHold(held);
  }

  _listen(target, type, fn, options) {
    if (!target || typeof target.addEventListener !== 'function') return;
    target.addEventListener(type, fn, options);
    this._cleanups.push(() => target.removeEventListener(type, fn, options));
  }

  hasActiveMoveInput() {
    return Boolean(this._moveSources.joy.active || this._moveSources.key.active || this._moveSources.swipe.active);
  }

  clearJoyGuide() {
    if (!this._joyGuideLit && !this._guideFlashTimer) return;
    if (this._guideFlashTimer) {
      clearTimeout(this._guideFlashTimer);
      this._guideFlashTimer = null;
    }
    this._joyGuideLit = false;
    if (!this.joyPad) return;
    this.joyPad.querySelectorAll('.joy-guide-arrow').forEach((el) => el.classList.remove('lit'));
  }

  flashJoyGuideFromAngle(angle) {
    if (!this.joyPad) return;
    const cx = Math.cos(angle);
    const cy = Math.sin(angle);
    const arrows = this.joyPad.querySelectorAll('.joy-guide-arrow');
    arrows.forEach((el) => {
      const d = el.dataset?.guideDir;
      const lit =
        (d === 'up' && cy < -0.35) ||
        (d === 'down' && cy > 0.35) ||
        (d === 'left' && cx < -0.35) ||
        (d === 'right' && cx > 0.35);
      el.classList.toggle('lit', lit);
    });
    this._joyGuideLit = true;
    if (this._guideFlashTimer) clearTimeout(this._guideFlashTimer);
    this._guideFlashTimer = setTimeout(() => {
      arrows.forEach((el) => el.classList.remove('lit'));
      this._guideFlashTimer = null;
      this._joyGuideLit = false;
    }, 220);
  }

  syncMoveState(manual = false) {
    if (this.getState() !== 'playing') return false;
    const src = this._moveSources.joy.active
      ? this._moveSources.joy
      : this._moveSources.key.active
        ? this._moveSources.key
        : this._moveSources.swipe.active
          ? this._moveSources.swipe
          : null;
    if (src) {
      this.onSteerAngle(src.angle, manual, src.throttle);
      return true;
    }
    this.onMoveStop();
    return false;
  }

  applyHeldKeys(manual = false) {
    if (this.getState() !== 'playing') return false;
    const kx = (this._keysHeld.right ? 1 : 0) - (this._keysHeld.left ? 1 : 0);
    const ky = (this._keysHeld.down ? 1 : 0) - (this._keysHeld.up ? 1 : 0);
    if (kx === 0 && ky === 0) {
      this._moveSources.key.active = false;
      this._moveSources.key.throttle = 0;
      this.clearJoyGuide();
      return this.syncMoveState(false);
    }
    const angle = Math.atan2(ky, kx);
    this._moveSources.key.active = true;
    this._moveSources.key.angle = angle;
    this._moveSources.key.throttle = 1;
    this.flashJoyGuideFromAngle(angle);
    return this.syncMoveState(manual);
  }

  resetInputs() {
    this._keysHeld.up = false;
    this._keysHeld.down = false;
    this._keysHeld.left = false;
    this._keysHeld.right = false;
    this._keysHeld.attack = false;
    this._attackSources.key = false;
    this._attackSources.pad = false;
    this._attackSources.mouse = false;
    this._moveSources.key.active = false;
    this._moveSources.key.throttle = 0;
    this._moveSources.joy.active = false;
    this._moveSources.joy.throttle = 0;
    this._moveSources.swipe.active = false;
    this._moveSources.swipe.throttle = 0;
    this.clearJoyGuide();
    this._syncAttackHold();
    for (const reset of this._resetters) reset();
    this.onMoveStop();
  }

  _bindEvents() {
    if (typeof window === 'undefined' || typeof document === 'undefined') return;

    this._listen(window, 'keydown', (e) => {
      if (e.target?.closest?.('input, textarea, [contenteditable]')) return;
      const code = e.code || '';
      const key = (e.key || '').toLowerCase();
      if ((key === 'enter' || key === ' ' || code === 'Space') && e.target?.closest?.('button, summary, a')) return;
      if (['arrowup', 'arrowdown', 'arrowleft', 'arrowright', ' '].includes(key) || code === 'Space') {
        e.preventDefault();
      }
      if (
        e.repeat &&
        (
          ['p', 'escape', 'r', 'm', 'b', 't', 'y', 'v', 'i', 'q', 'e', 'f', 'h', 'j', 'enter', ' '].includes(key) ||
          ['KeyP', 'Escape', 'KeyR', 'KeyM', 'KeyB', 'KeyT', 'KeyY', 'KeyV', 'KeyI', 'KeyQ', 'Digit1', 'KeyE', 'Digit2', 'KeyF', 'Digit3', 'KeyH', 'Digit4', 'KeyJ', 'Space', 'ShiftLeft', 'ShiftRight', 'Enter'].includes(code)
        )
      ) {
        return;
      }

      if (key === 'escape' || code === 'Escape') {
        if (this.onClosePopovers()) return;
      }

      const st = this.getState();
      if (st === 'menu') {
        if (this.isDuelActive()) return;
        if (key === 'enter' || key === ' ' || code === 'Space') {
          this.onUnlockAudio();
          this.onConfirmOverlay();
        }
        return;
      }
      if (st === 'gameover') {
        if (this.isDuelActive()) return;
        if (key === 'enter' || key === 'r' || key === ' ' || code === 'Space' || code === 'KeyR') {
          this.onUnlockAudio();
          this.onConfirmOverlay();
        }
        return;
      }

      if (key === 'p' || code === 'KeyP' || key === 'escape' || code === 'Escape') {
        this.onPause();
        return;
      }
      if (key === 'r' || code === 'KeyR') {
        this.onRestart();
        return;
      }
      if (key === 'm' || code === 'KeyM') {
        this.onToggleSound();
        return;
      }
      if (key === 'b' || code === 'KeyB') {
        this.onToggleBGM();
        return;
      }
      if (key === 't' || code === 'KeyT') {
        this.onToggleAI();
        return;
      }
      if (key === 'y' || code === 'KeyY') {
        if (st === 'playing') this.onCycleAiStance();
        return;
      }
      if (key === 'v' || code === 'KeyV') {
        this.onCycleSpeed();
        return;
      }
      if (key === 'tab' || code === 'Tab') {
        if (st === 'playing' || st === 'paused') {
          e.preventDefault();
          if (!e.repeat) this.onToggleLeaderboard();
        }
        return;
      }

      if (st !== 'playing') return;

      if (key === 'q' || code === 'KeyQ' || code === 'Digit1') {
        e.preventDefault();
        this.onUnlockAudio();
        this.onSkill(0, null);
        return;
      }
      if (key === 'e' || code === 'KeyE' || code === 'Digit2') {
        e.preventDefault();
        this.onUnlockAudio();
        this.onSkill(1, null);
        return;
      }
      if (key === 'f' || code === 'KeyF' || code === 'Digit3' || code === 'Space' || code === 'ShiftLeft' || code === 'ShiftRight' || key === ' ') {
        e.preventDefault();
        this.onUnlockAudio();
        this.onSkill(2, null);
        return;
      }
      if (key === 'h' || code === 'KeyH' || code === 'Digit4') {
        e.preventDefault();
        this.onUnlockAudio();
        this.onRecover();
        return;
      }
      if (key === 'j' || code === 'KeyJ') {
        e.preventDefault();
        this.onUnlockAudio();
        this.onManualTakeover();
        this._keysHeld.attack = true;
        this._attackSources.key = true;
        this._syncAttackHold();
        this.onAttackTap();
        return;
      }

      let isMoveKey = false;
      if (key === 'arrowup' || key === 'w' || code === 'ArrowUp' || code === 'KeyW') { this._keysHeld.up = true; isMoveKey = true; }
      else if (key === 'arrowdown' || key === 's' || code === 'ArrowDown' || code === 'KeyS') { this._keysHeld.down = true; isMoveKey = true; }
      else if (key === 'arrowleft' || key === 'a' || code === 'ArrowLeft' || code === 'KeyA') { this._keysHeld.left = true; isMoveKey = true; }
      else if (key === 'arrowright' || key === 'd' || code === 'ArrowRight' || code === 'KeyD') { this._keysHeld.right = true; isMoveKey = true; }
      if (isMoveKey) this.applyHeldKeys(true);
    });

    this._listen(window, 'keyup', (e) => {
      const code = e.code || '';
      const key = (e.key || '').toLowerCase();
      if (key === 'j' || code === 'KeyJ') {
        this._keysHeld.attack = false;
        this._attackSources.key = false;
        this._syncAttackHold();
        return;
      }
      let isMoveKey = false;
      if (key === 'arrowup' || key === 'w' || code === 'ArrowUp' || code === 'KeyW') { this._keysHeld.up = false; isMoveKey = true; }
      else if (key === 'arrowdown' || key === 's' || code === 'ArrowDown' || code === 'KeyS') { this._keysHeld.down = false; isMoveKey = true; }
      else if (key === 'arrowleft' || key === 'a' || code === 'ArrowLeft' || code === 'KeyA') { this._keysHeld.left = false; isMoveKey = true; }
      else if (key === 'arrowright' || key === 'd' || code === 'ArrowRight' || code === 'KeyD') { this._keysHeld.right = false; isMoveKey = true; }
      if (isMoveKey) this.applyHeldKeys(false);
    });

    const ensureAudio = () => this.onUnlockAudio();
    this._listen(window, 'touchstart', ensureAudio, { passive: true });
    this._listen(window, 'pointerdown', ensureAudio, { passive: true });
    this._listen(window, 'click', ensureAudio, { passive: true });

    const handleBlur = () => {
      this.resetInputs();
      const st = this.getState();
      if (st === 'playing' || (this.isDuelActive() && st === 'countdown')) {
        this.onAutoPause();
      }
    };
    this._listen(window, 'blur', handleBlur);
    this._listen(document, 'visibilitychange', () => {
      if (document.hidden) handleBlur();
    });

    this._bindSkillButtons();
    this._bindJoystick();
    this._bindCanvasControls();
  }

  _bindInstantActionPad(btnEl, onTrigger) {
    if (!btnEl) return;
    const padTarget = btnEl.closest?.('.skill-pad') || btnEl;
    let activePtrId = null;
    const release = (e) => {
      if (e && e.pointerId !== undefined && e.pointerId !== activePtrId) return;
      activePtrId = null;
      btnEl.classList.remove('pressed');
    };
    this._resetters.push(() => release());

    this._listen(padTarget, 'pointerdown', (e) => {
      if (this.getState() !== 'playing') return;
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      if (activePtrId !== null) return;
      e.preventDefault();
      e.stopPropagation();
      activePtrId = e.pointerId ?? 0;
      if (typeof padTarget.setPointerCapture === 'function' && e.pointerId !== undefined) {
        try { padTarget.setPointerCapture(e.pointerId); } catch (_) {}
      }
      btnEl.classList.add('pressed');
      this.onUnlockAudio();
      onTrigger();
    });

    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) {
      this._listen(padTarget, type, release);
    }
    this._listen(btnEl, 'click', (e) => {
      if (e.detail === 0 && this.getState() === 'playing') {
        this.onUnlockAudio();
        onTrigger();
      }
    });
  }

  _bindAimSkillPad(btnEl, slotIdx) {
    if (!btnEl) return;
    const padTarget = btnEl.closest?.('.skill-pad') || btnEl;
    let activeTouchId = null;
    let activePtrId = null;
    let startX = 0;
    let startY = 0;
    let manual = false;
    let aimAngle = null;
    let cancelled = false;

    const isInCancelZone = (clientX, clientY) => {
      if (!this.cancelZone) return false;
      const r = this.cancelZone.getBoundingClientRect();
      if (r.width <= 0 || r.height <= 0) return false;
      const pad = 16;
      return (
        clientX >= r.left - pad &&
        clientX <= r.right + pad &&
        clientY >= r.top - pad &&
        clientY <= r.bottom + pad
      );
    };

    const setCancelUI = (visible, hot = false) => {
      if (!this.cancelZone) return;
      this.cancelZone.classList.toggle('visible', visible);
      this.cancelZone.classList.toggle('hot', visible && hot);
    };

    const clearState = () => {
      activeTouchId = null;
      activePtrId = null;
      manual = false;
      aimAngle = null;
      cancelled = false;
      btnEl.classList.remove('pressed', 'aiming', 'cancel-hot');
      setCancelUI(false, false);
      this.onSkillAim(null);
    };
    this._resetters.push(clearState);

    const beginAim = (clientX, clientY) => {
      startX = clientX;
      startY = clientY;
      manual = false;
      aimAngle = null;
      cancelled = false;
      btnEl.classList.add('pressed');
      this.onUnlockAudio();
      this.onSkillAim({ slot: slotIdx, angle: null, manual: false, cancelled: false });
      setCancelUI(true, false);
    };

    const moveAim = (clientX, clientY) => {
      if (this.getState() !== 'playing') {
        clearState();
        return;
      }
      let dx = clientX - startX;
      let dy = clientY - startY;
      if (this.isRotated()) {
        const rx = dy;
        const ry = -dx;
        dx = rx;
        dy = ry;
      }
      const dist = Math.hypot(dx, dy);
      if (dist >= 12) {
        manual = true;
        aimAngle = Math.atan2(dy, dx);
        btnEl.classList.add('aiming');
      }
      cancelled = dist >= 18 && isInCancelZone(clientX, clientY);
      btnEl.classList.toggle('cancel-hot', cancelled);
      setCancelUI(true, cancelled);
      this.onSkillAim({ slot: slotIdx, angle: aimAngle, manual, cancelled });
    };

    const commitAim = () => {
      const shouldCast = !cancelled && this.getState() === 'playing';
      const castAngle = manual ? aimAngle : null;
      clearState();
      if (shouldCast) {
        this.onSkill(slotIdx, castAngle);
      }
    };

    // Native & synthetic TouchEvent support (100% multi-touch safe while steering joystick)
    this._listen(padTarget, 'touchstart', (e) => {
      if (this.getState() !== 'playing' || activeTouchId !== null || activePtrId !== null) return;
      const t = e.changedTouches?.[0];
      if (!t) return;
      e.preventDefault();
      e.stopPropagation();
      activeTouchId = t.identifier;
      beginAim(t.clientX, t.clientY);
    }, { passive: false });

    this._listen(padTarget, 'touchmove', (e) => {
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

    this._listen(padTarget, 'touchend', (e) => {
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

    this._listen(padTarget, 'touchcancel', (e) => {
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
    this._listen(padTarget, 'pointerdown', (e) => {
      if (this.getState() !== 'playing') return;
      if (e.pointerType === 'touch' && typeof window !== 'undefined' && 'ontouchstart' in window) return;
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

    this._listen(padTarget, 'pointermove', (e) => {
      if (activePtrId === null || activeTouchId !== null || (e.pointerId ?? 0) !== activePtrId) return;
      e.preventDefault();
      moveAim(e.clientX, e.clientY);
    });

    this._listen(padTarget, 'pointerup', (e) => {
      if (activePtrId === null || activeTouchId !== null) return;
      if (e && e.pointerId !== undefined && e.pointerId !== activePtrId) return;
      commitAim();
    });

    this._listen(padTarget, 'pointercancel', (e) => {
      if (activePtrId === null || activeTouchId !== null) return;
      if (e && e.pointerId !== undefined && e.pointerId !== activePtrId) return;
      clearState();
    });

    this._listen(padTarget, 'lostpointercapture', (e) => {
      if (activePtrId === null || activeTouchId !== null) return;
      if (e && e.pointerId !== undefined && e.pointerId !== activePtrId) return;
      clearState();
    });

    this._listen(btnEl, 'click', (e) => {
      if (e.detail === 0 && this.getState() === 'playing') {
        this.onUnlockAudio();
        this.onSkill(slotIdx, null);
      }
    });
  }

  _bindHoldActionPad(btnEl) {
    if (!btnEl) return;
    const padTarget = btnEl.closest?.('.skill-pad') || btnEl;
    let activeTouchId = null;
    let activePtrId = null;

    const beginHold = () => {
      if (this.getState() !== 'playing') return;
      this.onUnlockAudio();
      this.onManualTakeover();
      btnEl.classList.add('pressed', 'holding');
      this._attackSources.pad = true;
      this._syncAttackHold();
      this.onAttackTap();
    };

    const endHold = () => {
      activeTouchId = null;
      activePtrId = null;
      btnEl.classList.remove('pressed', 'holding');
      if (this._attackSources.pad) {
        this._attackSources.pad = false;
        this._syncAttackHold();
      }
    };
    this._resetters.push(endHold);

    this._listen(padTarget, 'touchstart', (e) => {
      if (this.getState() !== 'playing' || activeTouchId !== null || activePtrId !== null) return;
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
    this._listen(padTarget, 'touchend', onTouchEnd);
    this._listen(padTarget, 'touchcancel', onTouchEnd);

    this._listen(padTarget, 'pointerdown', (e) => {
      if (this.getState() !== 'playing') return;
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
    this._listen(padTarget, 'pointerup', onPtrEnd);
    this._listen(padTarget, 'pointercancel', onPtrEnd);
    this._listen(padTarget, 'lostpointercapture', onPtrEnd);

    this._listen(btnEl, 'click', (e) => {
      if (e.detail === 0 && this.getState() === 'playing') {
        this.onUnlockAudio();
        this.onManualTakeover();
        this.onAttackTap();
      }
    });
  }

  _bindSkillButtons() {
    this.skillButtons.forEach((btnEl, slotIdx) => {
      this._bindAimSkillPad(btnEl, slotIdx);
    });
    if (this.recoverButton) {
      this._bindInstantActionPad(this.recoverButton, () => this.onRecover());
    }
    if (this.attackButton) {
      this._bindHoldActionPad(this.attackButton);
    }
  }

  _bindJoystick() {
    if (!this.joyPad) return;

    let activeTouchId = null;
    let activePointerId = null;
    let rect = null;
    let baseX = 0;
    let baseY = 0;

    const setJoyDirLit = (dirName) => {
      if (!this.joyBase) return;
      this.joyBase.querySelectorAll('.joy-dir').forEach((el) => {
        el.classList.toggle('lit', Boolean(dirName && el.dataset?.joyDir === dirName));
      });
    };

    const positionBase = (x, y) => {
      baseX = x;
      baseY = y;
      if (this.joyBase) {
        this.joyBase.style.transform = `translate(${baseX}px, ${baseY}px)`;
      }
    };

    const beginAt = (clientX, clientY) => {
      this.onUnlockAudio();
      this.onManualTakeover();
      setJoyDirLit(null);
      rect = this.joyPad.getBoundingClientRect();
      const pt = mapTouchPoint(clientX, clientY, rect, this.isRotated());
      positionBase(pt.x, pt.y);
      this.joyPad.classList.add('touching');
      if (this.joyBeam) this.joyBeam.classList.remove('active');
      if (this.joyKnob) this.joyKnob.style.transform = 'translate(0px, 0px)';
      this._moveSources.joy.active = false;
      this._moveSources.joy.throttle = 0;
      this.syncMoveState(false);
    };

    const moveAt = (clientX, clientY) => {
      if (!rect) rect = this.joyPad.getBoundingClientRect();
      const pt = mapTouchPoint(clientX, clientY, rect, this.isRotated());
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

      if (this.joyKnob) {
        const maxR = 34;
        const kx = dist > maxR ? (ox / dist) * maxR : ox;
        const ky = dist > maxR ? (oy / dist) * maxR : oy;
        this.joyKnob.style.transform = `translate(${kx.toFixed(1)}px, ${ky.toFixed(1)}px)`;
      }

      const deadzone = CONTROL_TUNING.joyDeadzone || 6;
      const fullR = CONTROL_TUNING.joyFullRadius || 28;
      const minT = CONTROL_TUNING.joyMinThrottle || 0.28;

      if (dist < deadzone) {
        setJoyDirLit(null);
        if (this.joyBeam) this.joyBeam.classList.remove('active');
        this._moveSources.joy.active = false;
        this._moveSources.joy.throttle = 0;
        this.syncMoveState(false);
        return;
      }

      const angle = Math.atan2(oy, ox);
      const throttle = Math.min(1, Math.max(minT, (dist - deadzone) / Math.max(1, fullR - deadzone)));
      if (this.joyBeam) {
        const deg = (angle * 180) / Math.PI;
        this.joyBeam.classList.add('active');
        this.joyBeam.style.transform = `rotate(${deg.toFixed(1)}deg)`;
      }

      const dirName = Math.abs(ox) > Math.abs(oy)
        ? (ox > 0 ? 'right' : 'left')
        : (oy > 0 ? 'down' : 'up');
      setJoyDirLit(dirName);
      this._moveSources.joy.active = true;
      this._moveSources.joy.angle = angle;
      this._moveSources.joy.throttle = throttle;
      this.syncMoveState(true);
    };

    const endAll = () => {
      activeTouchId = null;
      activePointerId = null;
      rect = null;
      setJoyDirLit(null);
      this.joyPad.classList.remove('touching');
      if (this.joyBeam) this.joyBeam.classList.remove('active');
      if (this.joyKnob) this.joyKnob.style.transform = 'translate(0px, 0px)';
      this._moveSources.joy.active = false;
      this._moveSources.joy.throttle = 0;
      this.syncMoveState(false);
    };
    this._resetters.push(endAll);

    // Native & synthetic TouchEvent support
    this._listen(this.joyPad, 'touchstart', (e) => {
      if (this.getState() !== 'playing' || activeTouchId !== null || activePointerId !== null) return;
      const t = e.changedTouches?.[0];
      if (!t) return;
      e.preventDefault();
      activeTouchId = t.identifier;
      beginAt(t.clientX, t.clientY);
    }, { passive: false });

    this._listen(this.joyPad, 'touchmove', (e) => {
      e.preventDefault();
      if (this.getState() !== 'playing' || activeTouchId === null) return;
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
    this._listen(this.joyPad, 'touchend', endTouch);
    this._listen(this.joyPad, 'touchcancel', endTouch);

    // PointerEvent fallback (mouse drag on joystick or PointerEvent tests)
    this._listen(this.joyPad, 'pointerdown', (e) => {
      if (this.getState() !== 'playing') return;
      if (e.pointerType === 'touch' && activeTouchId !== null) return;
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      if (activePointerId !== null || activeTouchId !== null) return;
      e.preventDefault();
      activePointerId = e.pointerId ?? 0;
      if (typeof this.joyPad.setPointerCapture === 'function' && e.pointerId !== undefined) {
        try { this.joyPad.setPointerCapture(e.pointerId); } catch (_) {}
      }
      beginAt(e.clientX, e.clientY);
    });

    this._listen(this.joyPad, 'pointermove', (e) => {
      if (this.getState() !== 'playing' || activeTouchId !== null || activePointerId !== (e.pointerId ?? 0)) return;
      e.preventDefault();
      moveAt(e.clientX, e.clientY);
    });

    const endPointer = (e) => {
      if (activePointerId === null) return;
      if (e && e.pointerId !== undefined && e.pointerId !== activePointerId) return;
      endAll();
    };
    this._listen(this.joyPad, 'pointerup', endPointer);
    this._listen(this.joyPad, 'pointercancel', endPointer);
    this._listen(this.joyPad, 'lostpointercapture', endPointer);
  }

  _bindCanvasControls() {
    if (!this.canvas) return;

    let canvasTouchId = null;
    let canvasPointerId = null;
    let canvasAnchor = null;
    let canvasRect = null;
    let mouseSteerPointerId = null;

    const resetSwipe = () => {
      canvasTouchId = null;
      canvasPointerId = null;
      canvasAnchor = null;
      canvasRect = null;
      mouseSteerPointerId = null;
      this._moveSources.swipe.active = false;
      this._moveSources.swipe.throttle = 0;
      if (this._attackSources.mouse) {
        this._attackSources.mouse = false;
        this._syncAttackHold();
      }
      this.syncMoveState(false);
    };
    this._resetters.push(resetSwipe);

    const handleSwipeMove = (clientX, clientY) => {
      if (!canvasAnchor || !canvasRect) return;
      const pt = mapTouchPoint(clientX, clientY, canvasRect, this.isRotated());
      const dx = pt.x - canvasAnchor.x;
      const dy = pt.y - canvasAnchor.y;
      const dist = Math.hypot(dx, dy);
      const deadzone = CONTROL_TUNING.joyDeadzone || 6;
      const fullR = CONTROL_TUNING.joyFullRadius || 28;
      const minT = CONTROL_TUNING.joyMinThrottle || 0.28;
      if (dist < deadzone) {
        if (this._moveSources.swipe.active) {
          this._moveSources.swipe.active = false;
          this._moveSources.swipe.throttle = 0;
          this.syncMoveState(false);
        }
        return;
      }
      if (dist > 34) {
        canvasAnchor.x += (dx / dist) * (dist - 34);
        canvasAnchor.y += (dy / dist) * (dist - 34);
      }
      const throttle = Math.min(1, Math.max(minT, (dist - deadzone) / Math.max(1, fullR - deadzone)));
      this._moveSources.swipe.active = true;
      this._moveSources.swipe.angle = Math.atan2(dy, dx);
      this._moveSources.swipe.throttle = throttle;
      this.syncMoveState(true);
    };

    const aimTowardMouse = (e) => {
      if (this.getState() !== 'playing') return;
      if (this.hasActiveMoveInput()) return;
      const mRect = this.canvas.getBoundingClientRect();
      if (mRect.width <= 0 || mRect.height <= 0) return;
      const pt = mapTouchPoint(e.clientX, e.clientY, mRect, this.isRotated());
      const local = this.getLocalSnake();
      if (local) {
        const cam = this.getCamera();
        const zoom = cam.camZoom || 1;
        const screenX = (pt.x / pt.width) * CANVAS_W;
        const screenY = (pt.y / pt.height) * CANVAS_H;
        const worldX = cam.camX + (screenX - CANVAS_W * 0.5) / zoom;
        const worldY = cam.camY + (screenY - CANVAS_H * 0.5) / zoom;
        const dx = worldX - local.x;
        const dy = worldY - local.y;
        if (Math.hypot(dx, dy) < 8) return;
        this.onAimAngle(Math.atan2(dy, dx), true);
      } else {
        const dx = pt.x - pt.width * 0.5;
        const dy = pt.y - pt.height * 0.5;
        if (Math.hypot(dx, dy) < 8) return;
        this.onAimAngle(Math.atan2(dy, dx), true);
      }
    };

    // Multi-touch safe swipe: track ONLY the initiating finger
    this._listen(this.canvas, 'touchstart', (e) => {
      if (this.getState() !== 'playing' || canvasTouchId !== null || canvasPointerId !== null) return;
      const t = e.changedTouches?.[0];
      if (!t) return;
      e.preventDefault();
      this.onUnlockAudio();
      canvasTouchId = t.identifier;
      canvasRect = this.canvas.getBoundingClientRect();
      canvasAnchor = mapTouchPoint(t.clientX, t.clientY, canvasRect, this.isRotated());
    }, { passive: false });

    this._listen(this.canvas, 'touchmove', (e) => {
      if (this.getState() !== 'playing' || canvasTouchId === null) return;
      e.preventDefault();
      const touches = e.changedTouches || e.touches || [];
      for (let i = 0; i < touches.length; i++) {
        if (touches[i].identifier === canvasTouchId) {
          handleSwipeMove(touches[i].clientX, touches[i].clientY);
          break;
        }
      }
    }, { passive: false });

    const endTouchSwipe = (e) => {
      if (canvasTouchId === null) return;
      const touches = e.changedTouches || [];
      for (let i = 0; i < touches.length; i++) {
        if (touches[i].identifier === canvasTouchId) {
          canvasTouchId = null;
          canvasAnchor = null;
          canvasRect = null;
          this._moveSources.swipe.active = false;
          this._moveSources.swipe.throttle = 0;
          this.syncMoveState(false);
          break;
        }
      }
    };
    this._listen(this.canvas, 'touchend', endTouchSwipe);
    this._listen(this.canvas, 'touchcancel', endTouchSwipe);

    this._listen(this.canvas, 'contextmenu', (e) => e.preventDefault());

    this._listen(this.canvas, 'pointerdown', (e) => {
      if (this.getState() !== 'playing') return;
      if (e.pointerType === 'mouse') {
        e.preventDefault();
        if (typeof this.canvas.setPointerCapture === 'function' && e.pointerId !== undefined) {
          try { this.canvas.setPointerCapture(e.pointerId); } catch (_) {}
        }
        this.onUnlockAudio();
        if (e.button === 0) {
          mouseSteerPointerId = e.pointerId ?? 0;
          this.onManualTakeover();
          aimTowardMouse(e);
          this._attackSources.mouse = true;
          this._syncAttackHold();
          this.onAttackTap();
        }
        return;
      }
      if (e.pointerType === 'touch' && canvasTouchId !== null) return;
      if (canvasPointerId !== null || canvasTouchId !== null) return;
      e.preventDefault();
      this.onUnlockAudio();
      canvasPointerId = e.pointerId ?? 0;
      if (typeof this.canvas.setPointerCapture === 'function' && e.pointerId !== undefined) {
        try { this.canvas.setPointerCapture(e.pointerId); } catch (_) {}
      }
      canvasRect = this.canvas.getBoundingClientRect();
      canvasAnchor = mapTouchPoint(e.clientX, e.clientY, canvasRect, this.isRotated());
    });

    this._listen(this.canvas, 'pointermove', (e) => {
      if (e.pointerType === 'mouse') {
        if (mouseSteerPointerId !== (e.pointerId ?? 0)) return;
        if (typeof e.buttons === 'number' && (e.buttons & 1) === 0) {
          mouseSteerPointerId = null;
          if (this._attackSources.mouse) {
            this._attackSources.mouse = false;
            this._syncAttackHold();
          }
          return;
        }
        aimTowardMouse(e);
        return;
      }
      if (this.getState() !== 'playing' || canvasTouchId !== null || canvasPointerId !== (e.pointerId ?? 0)) return;
      e.preventDefault();
      handleSwipeMove(e.clientX, e.clientY);
    });

    const endCanvasPointer = (e) => {
      if (e.pointerType === 'mouse') {
        if (e.type === 'pointerup' && typeof e.buttons === 'number') {
          if (mouseSteerPointerId === (e.pointerId ?? 0) && (e.buttons & 1) === 0) {
            mouseSteerPointerId = null;
            if (this._attackSources.mouse) {
              this._attackSources.mouse = false;
              this._syncAttackHold();
            }
          }
          return;
        }
        if (mouseSteerPointerId === (e.pointerId ?? 0)) {
          mouseSteerPointerId = null;
          if (this._attackSources.mouse) {
            this._attackSources.mouse = false;
            this._syncAttackHold();
          }
        }
        return;
      }
      if (canvasPointerId !== null && (e.pointerId === undefined || e.pointerId === canvasPointerId)) {
        canvasPointerId = null;
        canvasAnchor = null;
        canvasRect = null;
        this._moveSources.swipe.active = false;
        this._moveSources.swipe.throttle = 0;
        this.syncMoveState(false);
      }
    };
    this._listen(this.canvas, 'pointerup', endCanvasPointer);
    this._listen(this.canvas, 'pointercancel', endCanvasPointer);
    this._listen(this.canvas, 'lostpointercapture', endCanvasPointer);
    this._listen(window, 'pointerup', endCanvasPointer);
    this._listen(window, 'pointercancel', endCanvasPointer);
  }

  destroy() {
    if (this._guideFlashTimer) {
      clearTimeout(this._guideFlashTimer);
      this._guideFlashTimer = null;
    }
    this.resetInputs();
    for (const off of this._cleanups) off();
    this._cleanups.length = 0;
  }
}
