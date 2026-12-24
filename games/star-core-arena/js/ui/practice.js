import { bindDialogFallback, clamp, closeDialog, el, openDialog } from '../../../../shared/app-kit.js';
import { CONTROL_TUNING, HERO_ROSTER, getHeroKit } from '../core/constants.js';
import { pilotFeat } from '../core/battle-guide.js';
import { GROUND_SCALE, isOnWater, screenAngle, teamAngle, viewSign } from '../core/valley.js';
import { basicAttackPlan } from '../engine/basic-attack.js';
import { castPracticeSkill, createPracticeWorld, placePracticeTarget, stopPracticePush } from '../engine/practice.js';
import { artRevision } from '../render/sprites.js';
import { GameRenderer } from '../render/renderer.js';
import { drawEmblem } from './emblems.js';
import { computeMouseWorldAngle } from './input-desktop.js';

const KEYS = ['j', 'q', 'e', 'f'];
const ALIASES = { arrowup: 'w', arrowleft: 'a', arrowdown: 's', arrowright: 'd', 1: 'q', 2: 'e', 3: 'f' };

export class TrainingGround {
  constructor(dialog) {
    this.dialog = dialog;
    this.canvas = dialog.querySelector('#practice-field');
    this.keys = dialog.querySelector('#practice-keys');
    this.help = dialog.querySelector('#practice-help');
    this.hint = this.help.textContent;
    this.abort = new AbortController();
    const signal = this.abort.signal;
    const on = (node, type, fn) => node.addEventListener(type, fn, { signal });
    bindDialogFallback(dialog, null, signal);
    on(dialog.querySelector('#practice-close'), 'click', () => closeDialog(dialog));
    on(dialog.querySelector('#practice-reset'), 'click', () => this.reset());
    on(dialog, 'close', () => {
      if (dialog.open) return;
      this.clearInput();
      this.observer.disconnect();
      this.world = null;
    });
    on(window, 'blur', () => this.clearInput());
    on(document, 'visibilitychange', () => this.clearInput());
    this.observer = new ResizeObserver(() => {
      if (!dialog.open) return;
      const camera = this.renderer.camera;
      this.renderer.syncDpr();
      if (this.renderer.camera === camera) return;
      this.clearInput();
      this.paint();
    });
    this.directions = new Set();
    on(this.canvas, 'pointerleave', () => { this.cursor = null; });
    on(dialog, 'keydown', e => this.key(e, true));
    on(dialog, 'keyup', e => this.key(e, false));
    for (const element of [this.keys, this.canvas]) {
      on(element, 'pointerdown', e => this.begin(e));
      on(element, 'pointermove', e => this.move(e));
      on(element, 'pointerup', e => this.end(e, true));
      on(element, 'pointercancel', e => this.end(e, false));
      on(element, 'lostpointercapture', e => this.end(e, false));
      on(element, 'contextmenu', e => e.preventDefault());
    }
    on(this.keys, 'click', e => {
      const button = e.target.closest('button');
      if (button && !e.detail) this.cast(Number(button.dataset.slot));
    });
  }

  open(heroIdx, team, coreMod, slot) {
    this.settings = { heroIdx, team, coreMod };
    this.dialog.querySelector('h2').textContent = HERO_ROSTER[heroIdx].name + ' · 弱水试招';
    const skills = [{ name: '普攻', id: 'attack' }, ...getHeroKit(heroIdx)];
    this.keys.replaceChildren(...skills.map((skill, i) => {
      const symbol = el('span', 'slot-symbol');
      drawEmblem(symbol, skill.id);
      const key = KEYS[i].toUpperCase();
      return el('button', { dataset: { slot: i - 1 }, 'aria-keyshortcuts': key },
        symbol, el('kbd', { text: key }), skill.name);
    }));
    openDialog(this.dialog);
    this.renderer ??= new GameRenderer(this.canvas);
    this.renderer.syncDpr();
    this.observer.observe(this.canvas);
    this.reset();
    this.select(slot === 'aa' ? -1 : slot);
    this.keys.children[this.slot + 1].focus({ preventScroll: true });
  }

  clearInput() {
    this.endPlacement(false);
    this.drag = this.aim = this.cursor = null;
    this.directions.clear();
    if (this.world) this.world.getLocalMech().moveThrottle = 0;
    this.renderer?.setSkillAim(null);
    this.dirty = true;
  }

  reset() {
    this.clearInput();
    this.world = createPracticeWorld(this.settings);
    this.running = this.defeatedFor = 0;
    this.pushes = this.hits = this.healing = 0;
    this.help.textContent = this.hint;
    this.paint();
  }

  select(slot) {
    this.slot = slot;
    for (const btn of this.keys.children) btn.classList.toggle('active', Number(btn.dataset.slot) === slot);
  }

  cast(slot, angle = null) {
    this.endPlacement(true);
    if (this.world.getLocalMech().dead) this.reset();
    this.aim = null;
    this.renderer.setSkillAim(null);
    this.select(slot);
    castPracticeSkill(this.world, slot, angle);
    // Let a long-lived ultimate and the last mine or projectile finish
    // before idling. A follow-up attack must not cut that time short.
    const pilot = this.getLocalMech();
    if (slot === 2 && pilot.ownSkill === 'ghost') this.help.textContent = '往敌人身上走，或用虚影闪袭穿过对手';
    const timer = pilot[pilot.ownSkill + 'Timer'] || 0;
    this.running = Math.max(this.running, 3.2, timer + 2);
  }

  key(e, down) {
    if (e.key === 'Escape' && down && (this.aim || this.drag)) {
      e.preventDefault();
      this.clearInput();
      return;
    }
    const raw = e.key.toLowerCase();
    const key = ALIASES[raw] || raw;
    if (e.ctrlKey || e.metaKey || e.altKey || ![...KEYS, 'w', 'a', 's', 'd'].includes(key)) return;
    e.preventDefault();
    if (e.repeat) return;
    const i = KEYS.indexOf(key);
    if (i < 0) {
      if (down) this.directions.add(key);
      else this.directions.delete(key);
    } else if (down && !this.aim) {
      this.select(i - 1);
      this.keys.children[i].focus({ preventScroll: true });
      this.aim = { key, angle: null };
      this.updateMouseAngle();
    } else if (!down && this.aim?.key === key) this.cast(i - 1, this.aim.angle);
  }

  grab(e) {
    const rect = this.canvas.getBoundingClientRect();
    const { w, h } = this.getLogicalSize();
    const sx = w / rect.width, sy = h / rect.height;
    const unit = this.pickTarget((e.clientX - rect.left) * sx, (e.clientY - rect.top) * sy);
    if (!unit || !this.world.mechs.includes(unit)) return null;
    const { x, y, combatDelay } = unit;
    const camera = this.getCamera();
    const zoom = camera.camZoom * viewSign(camera.team);
    return { unit, origin: { x, y, combatDelay }, sx: sx / zoom, sy: sy / (zoom * GROUND_SCALE) };
  }

  endPlacement(commit) {
    if (!this.drag?.unit) return;
    const { unit, origin, moved } = this.drag;
    if (!commit) Object.assign(unit, origin);
    else if (moved) stopPracticePush(unit);
    this.drag = null;
    this.canvas.style.cursor = '';
    if (moved) this.help.textContent = this.hint;
    if (!this.aim) this.renderer.setSkillAim(null);
    this.dirty = true;
  }

  begin(e) {
    if (e.button !== 0) return;
    const start = { id: e.pointerId, x: e.clientX, y: e.clientY, angle: null };
    const button = e.target.closest('button');
    if (button && !this.aim) {
      this.select(Number(button.dataset.slot));
      this.aim = start;
    } else if (e.target === this.canvas && !this.drag) {
      this.drag = Object.assign(start, this.grab(e));
      if (this.drag.unit) {
        this.cursor = null;
        this.canvas.style.cursor = 'grabbing';
      }
    } else return;
    e.currentTarget.setPointerCapture(e.pointerId);
    e.preventDefault();
  }

  move(e) {
    const action = this.drag?.id === e.pointerId ? this.drag : this.aim?.id === e.pointerId ? this.aim : null;
    if (action) {
      const dx = e.clientX - action.x;
      const dy = e.clientY - action.y;
      if (action.unit) {
        if (!action.moved && Math.hypot(dx, dy) < 4) return;
        action.moved = true;
        const { unit, origin, sx, sy } = action;
        const rect = this.canvas.getBoundingClientRect();
        const x = clamp(e.clientX, rect.left + 28, rect.right - 28) - action.x;
        const y = clamp(e.clientY, rect.top + 30, rect.bottom - 28) - action.y;
        placePracticeTarget(this.world, unit, origin.x + x * sx, origin.y + y * sy);
        const surface = isOnWater(this.world, unit) ? '水上 · 击退更远' : '岸上 · 普通击退';
        this.help.textContent = unit.name + ' · ' + surface + ' · 松手放下';
        this.dirty = true;
        return;
      }
      const threshold = action === this.aim ? CONTROL_TUNING.skillAimDeadzone : 7;
      action.angle = Math.hypot(dx, dy) >= threshold ? screenAngle(dx, dy, this.getLocalMech()?.team) : null;
    } else if (e.target === this.canvas && e.pointerType === 'mouse') {
      this.canvas.style.cursor = this.grab(e) ? 'grab' : '';
      this.cursor = { x: e.clientX, y: e.clientY };
      this.updateMouseAngle();
    }
  }

  updateMouseAngle() {
    if (!this.aim?.key || !this.cursor) return;
    this.aim.angle = computeMouseWorldAngle(this, this.cursor.x, this.cursor.y);
  }

  end(e, fire) {
    if (this.drag?.id === e.pointerId) {
      this.endPlacement(fire);
      this.drag = null;
    }
    if (this.aim?.id !== e.pointerId) return;
    if (fire) this.cast(this.slot, this.aim.angle);
    else {
      this.aim = null;
      this.renderer.setSkillAim(null);
      this.dirty = true;
    }
  }

  isRotated() { return false; }
  getLocalMech() { return this.world.getLocalMech(); }
  getCamera() { return this.renderer.camera; }
  getLogicalSize() { return { w: this.renderer.logicalW, h: this.renderer.logicalH }; }
  pickTarget(x, y) { return this.renderer.pickTarget(x, y); }

  tick(dt) {
    if (!this.world || document.hidden) return;
    if (this.drag?.unit) {
      if (this.dirty || this.aim || this.art !== artRevision) this.paint();
      return;
    }
    const pilot = this.getLocalMech();
    const dx = this.directions.has('d') - this.directions.has('a');
    const dy = this.directions.has('s') - this.directions.has('w');
    // Keyboard diagonals follow the road, just like the main battle.
    const angle = dx || dy ? teamAngle(Math.atan2(dy, dx), pilot.team) : this.drag?.angle;
    pilot.moveThrottle = Number.isFinite(angle) ? 1 : 0;
    if (pilot.moveThrottle) {
      pilot.targetAngle = angle;
      this.running = Math.max(this.running, .6);
    }
    if (!this.dirty && this.art === artRevision && !this.aim && this.running <= 0) return;
    if (this.running > 0) {
      const step = Math.min(.06, dt);
      const count = Math.ceil(step * 60);
      for (let i = 0; i < count; i++) this.world.simulate(step / count);
      this.world.drainEvents();
      if (pilot.featHits > this.hits && pilotFeat(pilot)) {
        this.hits = pilot.featHits;
        this.help.textContent = pilotFeat(pilot) + ' · 拖动对手，换个角度再试';
      } else if (pilot.waterPushes > this.pushes) {
        this.pushes = pilot.waterPushes;
        this.help.textContent = '借水击退 ' + this.pushes + ' 次 · 金线外的青色箭头是水的推力';
      } else if (pilot.allyHealing > this.healing && pilot.ownSkill === 'greed') {
        this.healing = pilot.allyHealing;
        this.help.textContent = '已为同伴恢复 ' + Math.round(this.healing) + ' 点生命 · 让同伴留在青圈里';
      }
      this.running -= step;
      if (this.world.mechs.some(m => m.dead)) {
        this.defeatedFor += step;
        this.running = Math.max(this.running, .1);
        if (this.defeatedFor > 1.2) return this.reset();
      }
    }
    this.paint();
  }

  paint() {
    const world = this.world;
    const { w, h } = this.getLogicalSize();
    const pilot = this.getLocalMech();
    // Keep the crossing in view at first, but let the pilot roam the valley.
    world.camX = pilot.x - clamp((pilot.x - world.worldW / 2) * .44, -144, 144);
    world.camY = pilot.y - clamp((pilot.y - world.worldH / 2) * .44, -75, 75) - 40 * viewSign(pilot.team);
    world.camZoom = Math.min(w / 710, h / (575 * GROUND_SCALE));
    if (this.aim || this.drag?.moved) {
      this.updateMouseAngle();
      const angle = this.aim?.angle ?? null;
      const basic = this.slot === -1 ? basicAttackPlan(world, pilot, angle) : null;
      this.renderer.setSkillAim({ slot: this.slot, angle, manual: Number.isFinite(angle), basic });
    }
    this.renderer.render(world, { practice: true });
    this.art = artRevision;
    this.dirty = false;
  }

  destroy() {
    this.abort.abort();
    this.observer.disconnect();
    this.renderer?.destroy();
  }
}
