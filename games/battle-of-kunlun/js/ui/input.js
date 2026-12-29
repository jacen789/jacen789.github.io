import { CANVAS_H, CANVAS_W } from '../core/constants.js';
import { createMoveOrder, steerToOrder } from './move-order.js';
import { teamAngle } from '../core/valley.js';
import { bindDesktopInput, computeMouseWorldAngle, cursorAim, repeatRightWalk } from './input-desktop.js';
import {
  bindAimPad,
  bindCanvasControls,
  bindInstantActionPad,
  bindJoystick,
} from './input-touch.js';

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
    this.getLocalMech = opts.getLocalMech || (() => null);
    this.pickTarget = opts.pickTarget;
    this.walkMap = opts.walkMap || (() => null);
    this.destination = null;
    this.rightWalk = null;
    this.chaseAim = null;
    this.getCamera = opts.getCamera || (() => ({ camX: 0, camY: 0, camZoom: 1 }));
    this.getMinimapRect = opts.getMinimapRect || (() => null);
    this.getLogicalSize = opts.getLogicalSize || (() => ({ w: CANVAS_W, h: CANVAS_H }));

    this.onSignal = opts.onSignal;
    this.onManualTakeover = opts.onManualTakeover || (() => {});
    this.onSteerAngle = opts.onSteerAngle || (() => {});
    this.onMoveStop = opts.onMoveStop || (() => {});
    this.onAimAngle = opts.onAimAngle || (() => {});
    this.onSkill = opts.onSkill || (() => {});
    this.onSkillAim = opts.onSkillAim || (() => {});
    this.onCancelSkill = opts.onCancelSkill || (() => {});
    this.getSkillAimSpec = opts.getSkillAimSpec || (() => null);
    this.isPractice = opts.isPractice || (() => false);
    this.ignoresCooldown = opts.ignoresCooldown || this.isPractice;
    this.onRecall = opts.onRecall || (() => {});
    this.onPortal = opts.onPortal || (() => {});
    this.onRecover = opts.onRecover || (() => {});
    this.onAttackHold = opts.onAttackHold || (() => {});
    this.onAttackTap = opts.onAttackTap || (() => {});
    this.onFollowAlly = opts.onFollowAlly;
    this.onCameraPeek = opts.onCameraPeek || (() => {});
    this.onTouchActivity = opts.onTouchActivity || (() => {});
    this.onCycleCameraMode = opts.onCycleCameraMode || (() => {});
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
    this._padAttackAngle = null;
    this._cursorClient = { active: false, x: 0, y: 0 };
    this._lastMouseAttackAngle = null;
    this._keyAimSlot = null;
    this._keyAimCode = null;
    this._getMouseWorldAngle = (cx, cy, aim) => computeMouseWorldAngle(this, cx, cy, aim);
    this._touchState = { steering: false, aimingSlot: -1, attacking: false, peeking: false };
    this._moveSources = {
      key: { active: false, angle: 0, throttle: 0 },
      joy: { active: false, angle: 0, throttle: 0 },
      swipe: { active: false, angle: 0, throttle: 0 },
    };
    this._resetters = [];
    this._cleanups = [];
    this._guideFlashTimer = null;
    this._joyGuideLit = false;
    this._joyGuideArrows = null;

    this._bindEvents();
  }

  _emitTouchActivity(patch) {
    if (!patch) return;
    let changed = false;
    for (const k of ['steering', 'aimingSlot', 'attacking', 'peeking']) {
      if (patch[k] !== undefined && this._touchState[k] !== patch[k]) {
        this._touchState[k] = patch[k];
        changed = true;
      }
    }
    if (changed) {
      this.onTouchActivity({ ...this._touchState });
    }
  }

  _syncAttackHold(aimAngle = null) {
    const held = Boolean(this._attackSources.key || this._attackSources.pad || this._attackSources.mouse);
    const resolvedAim = held
      ? (Number.isFinite(aimAngle) ? aimAngle : (this._attackSources.pad ? this._padAttackAngle : this._attackSources.mouse ? this._lastMouseAttackAngle : null))
      : null;
    this.onAttackHold(held || Number.isFinite(this.chaseAim), held ? resolvedAim : this.chaseAim);
  }

  _listen(target, type, fn, options) {
    if (!target || typeof target.addEventListener !== 'function') return;
    target.addEventListener(type, fn, options);
    this._cleanups.push(() => target.removeEventListener(type, fn, options));
  }

  hasActiveMoveInput() {
    return Boolean(this.destination || this._moveSources.joy.active || this._moveSources.key.active || this._moveSources.swipe.active);
  }

  clearJoyGuide() {
    if (!this._joyGuideLit && !this._guideFlashTimer) return;
    if (this._guideFlashTimer) {
      clearTimeout(this._guideFlashTimer);
      this._guideFlashTimer = null;
    }
    this._joyGuideLit = false;
    if (!this._joyGuideArrows) return;
    for (let i = 0; i < this._joyGuideArrows.length; i++) {
      this._joyGuideArrows[i].classList.remove('lit');
    }
  }

  flashJoyGuideFromAngle(angle) {
    if (!this._joyGuideArrows) {
      if (!this.joyPad?.querySelectorAll) return;
      this._joyGuideArrows = Array.from(this.joyPad.querySelectorAll('.joy-guide-arrow') || []);
    }
    const arrows = this._joyGuideArrows;
    if (arrows.length === 0) return;
    const cx = Math.cos(angle);
    const cy = Math.sin(angle);
    for (let i = 0; i < arrows.length; i++) {
      const el = arrows[i];
      const d = el.dataset?.guideDir;
      const lit =
        (d === 'up' && cy < -0.35) ||
        (d === 'down' && cy > 0.35) ||
        (d === 'left' && cx < -0.35) ||
        (d === 'right' && cx > 0.35);
      el.classList.toggle('lit', lit);
    }
    this._joyGuideLit = true;
    if (this._guideFlashTimer) clearTimeout(this._guideFlashTimer);
    this._guideFlashTimer = setTimeout(() => {
      for (let i = 0; i < arrows.length; i++) {
        arrows[i].classList.remove('lit');
      }
      this._guideFlashTimer = null;
      this._joyGuideLit = false;
    }, 220);
  }

  _setChaseAim(angle) {
    const next = Number.isFinite(angle) ? angle : null;
    if (this.chaseAim === null && next === null) return;
    this.chaseAim = next;
    this._syncAttackHold();
  }

  walkTo(point, target = null, manual = true) {
    const map = this.walkMap();
    if (!map || this.getState() !== 'playing' || this._touchState.aimingSlot >= 0) return;
    const pilot = this.getLocalMech();
    if (!pilot || pilot.dead) return;
    if (manual) this.onManualTakeover();
    this.destination = createMoveOrder(map, pilot, point, target);
    this.syncMoveState(manual);
  }

  cancelWalk() {
    this.rightWalk = null;
    this._setChaseAim(null);
    if (!this.destination) return;
    this.destination = null;
    this.onMoveStop();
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
      this.rightWalk = null;
      this.destination = null;
      this._setChaseAim(null);
      this.onSteerAngle(teamAngle(src.angle, this.getLocalMech()?.team), manual, src.throttle);
      return true;
    }
    if (this.destination) {
      const step = steerToOrder(this.walkMap(), this.getLocalMech(), this.destination);
      if (step) {
        this._setChaseAim(step.attack);
        this.onSteerAngle(step.angle, manual, step.throttle);
        return true;
      }
      this.destination = null;
    }
    this._setChaseAim(null);
    this.onMoveStop();
    return false;
  }

  applyHeldKeys(manual = false) {
    if (this.getState() !== 'playing') return false;
    // Respawning clears the simulation's attack flag. Re-check the physical
    // controls so a still-held button keeps working until the player lets go.
    const local = this.getLocalMech();
    if (!local?.dead && local?.input && !local.input.attackHeld &&
        (this._attackSources.pad || this._attackSources.key) && !this.isDuelActive()) this._syncAttackHold();
    const kx = (this._keysHeld.right ? 1 : 0) - (this._keysHeld.left ? 1 : 0);
    const ky = (this._keysHeld.down ? 1 : 0) - (this._keysHeld.up ? 1 : 0);
    if (kx === 0 && ky === 0) {
      this._moveSources.key.active = false;
      this._moveSources.key.throttle = 0;
      this.clearJoyGuide();
      return this.syncMoveState(false);
    }
    // Keyboard diagonals follow the stone road. Analog sticks track screen angles.
    const angle = Math.atan2(ky, kx);
    this._moveSources.key.active = true;
    this._moveSources.key.angle = angle;
    this._moveSources.key.throttle = 1;
    this.flashJoyGuideFromAngle(angle);
    return this.syncMoveState(manual);
  }

  resetInputs() {
    this.rightWalk = null;
    this.chaseAim = null;
    this.destination = null;
    this._keysHeld.up = false;
    this._keysHeld.down = false;
    this._keysHeld.left = false;
    this._keysHeld.right = false;
    this._keysHeld.attack = false;
    this._attackSources.key = false;
    this._attackSources.pad = false;
    this._attackSources.mouse = false;
    this._lastMouseAttackAngle = null;
    this._moveSources.key.active = false;
    this._moveSources.key.throttle = 0;
    this._moveSources.joy.active = false;
    this._moveSources.joy.throttle = 0;
    this._moveSources.swipe.active = false;
    this._moveSources.swipe.throttle = 0;
    this.clearJoyGuide();
    this.cancelKeyAim(false);
    this._syncAttackHold(null);
    for (const reset of this._resetters) reset();
    this.onMoveStop();
  }

  updateCursorAim() {
    if (this.getState() !== 'playing') {
      if (this._keyAimSlot !== null) this.cancelKeyAim(false);
      return;
    }
    if (this.rightWalk) {
      if (this.getLocalMech()?.dead) this.cancelWalk();
      else repeatRightWalk(this);
    }
    if (!this._cursorClient?.active || !this._getMouseWorldAngle) return;
    const aim = this._keyAimSlot !== null ? cursorAim(this, this._keyAimSlot) : null;
    const ang = aim ? aim.angle : this._getMouseWorldAngle(this._cursorClient.x, this._cursorClient.y);
    if (!Number.isFinite(ang)) return;
    if (aim) this.onSkillAim(aim);
    if (this._attackSources.mouse) {
      this._lastMouseAttackAngle = ang;
      this._syncAttackHold(ang);
    }
  }

  cancelKeyAim(playAudio = false) {
    if (this._keyAimSlot === null) return false;
    const prevSlot = this._keyAimSlot;
    this._keyAimSlot = null;
    this._keyAimCode = null;
    this.skillButtons[prevSlot]?.classList?.remove('aiming', 'pressed');
    this.onSkillAim(null);
    if (playAudio) this.onCancelSkill();
    return true;
  }

  _bindEvents() {
    bindDesktopInput(this);
    this._bindSkillButtons();
    this._bindJoystick();
    this._bindCanvasControls();
  }

  _bindInstantActionPad(btnEl, onTrigger) {
    bindInstantActionPad(this, btnEl, onTrigger);
  }

  _bindSkillButtons() {
    this.skillButtons.forEach((btnEl, slotIdx) => {
      bindAimPad(this, btnEl, slotIdx);
    });
    if (this.recoverButton) {
      this._bindInstantActionPad(this.recoverButton, () => this.onRecover());
    }
    if (this.attackButton) {
      bindAimPad(this, this.attackButton, -1);
    }
  }

  _bindJoystick() {
    bindJoystick(this);
  }

  _bindCanvasControls() {
    bindCanvasControls(this);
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
