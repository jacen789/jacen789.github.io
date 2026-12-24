import { clamp } from '../core/math.js';
import { laneName } from '../core/constants.js';
import { fangControl, hasSiegeWave, inFangRing, ledByFang, pilotFeat } from '../core/battle-guide.js';
import { getSkillAimSpec, songRelay } from '../core/skill-targeting.js';
import { GROUND_SCALE, isOnWater, viewSign } from '../core/valley.js';
import { castPracticeSkill, createPracticeWorld, placePracticeTarget, stoppedByRival, stopPracticePush } from '../engine/practice.js';
import { clearQueuedActions } from '../engine/unit.js';
import { artRevision } from '../render/sprites.js';

const openingHint = {
  frost: '向岸上引水 · 再推',
  blaze: '先布火 · 再发双翎',
  pulse: '跳起接夔鼓震地',
  shield: '开盾反弹来箭',
  ghost: '按住合刃 · 对齐交点',
  decoy: '留影再共鸣 · 一推一拉',
  sniper: '啼猎锁住伤者',
  barrage: '贴身散射 · 借水跃走',
  frenzy: '五彩安羽截住三箭',
  greed: '可拖队友 · 试试传歌',
};

const blockedHint = '被挡住了 · 斜走绕开';
const scenes = {
  river: { title: '弱水试招', hint: '拖动对手调整站位', next: 'siege', action: '练推塔' },
  siege: { title: '推塔试招', hint: '等盾兵先入塔圈', next: 'jungle', action: '练打野' },
  jungle: { title: '野区试招', hint: '击败灌灌 · 立即回气', next: 'fang', action: '练夺牙' },
  fang: { title: '夺牙试招', hint: '打穷奇 · 可拖敌入圈', next: 'river', action: '回河道' },
};

// Keep the battle controller, canvas, camera, controls and HUD. Only the
// simulation is temporary. In particular the room still owns its old world.
export class TrainingGround {
  constructor(app) {
    this.app = app;
    this.menu = app.world;
    this.canvas = app.canvas;
    this.renderer = app.renderer;
    this.help = document.getElementById('practice-help');
    this.abort = new AbortController();
    const on = (type, handler) => this.canvas.addEventListener(type, handler,
      { capture: true, signal: this.abort.signal, passive: false });
    on('pointerdown', e => this.begin(e));
    on('pointermove', e => this.move(e));
    on('touchstart', e => {
      // The touch fallback must not steer the pilot during placement.
      if (this.drag) this.consume(e);
    });
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) {
      on(type, e => {
        if (e.pointerId !== this.drag?.id) return;
        this.consume(e);
        const { unit, moved } = this.drag;
        this.endPlacement(type === 'pointerup');
        if (type === 'pointerup' && !moved && unit.team !== this.settings.team && e.pointerType === 'mouse') {
          const pilot = this.world.getLocalMech();
          this.cast(-1, Math.atan2(unit.y - pilot.y, unit.x - pilot.x));
        }
      });
    }
  }

  open(heroIdx, team, coreMod, slot) {
    this.settings = { heroIdx, team, coreMod, guidedView: this.app.soloAssist, scene: 'river' };
    this.app.hud.shell.toggleAttribute('data-practice', true);
    this.app.hud.hideOverlays();
    this.reset();
    const btn = slot === 'aa' ? this.app.input.attackButton : this.app.input.skillButtons[slot];
    btn?.focus({ preventScroll: true });
  }

  switchScene() {
    this.settings.scene = scenes[this.settings.scene].next;
    this.reset();
  }

  reset() {
    this.clearInput();
    const { app, settings } = this;
    this.world = app.world = createPracticeWorld(settings);
    this.world.setCameraMode(this.menu.cameraMode);
    const scene = scenes[settings.scene];
    const lane = settings.scene === 'siege' ? 'mid' : settings.scene === 'fang' ? 'bottom' : null;
    this.tower = lane && this.world.structures.find(s =>
      s.lane === lane && s.role === 'outer' && s.team !== settings.team);
    const pilot = this.world.getLocalMech();
    this.camp = settings.scene === 'fang' ? this.world.neutrals.find(c => c.kind === 'overlord')
      : settings.scene === 'jungle' && this.world.neutrals.find(c =>
        c.kind === 'blue_buff' && Math.hypot(c.x - pilot.x, c.y - pilot.y) < 200);
    this.suspended = false;
    this.running = settings.scene === 'siege' ? 3 : 0;
    this.defeatedFor = this.cameraTime = 0;
    this.pushes = this.healing = 0;
    this.feat = '';
    this.blockedAt = null;
    this.leap = null;
    this.resultAt = 0;
    this.waitForTide = this.fan = null;
    this.hint = settings.scene === 'river' ? openingHint[pilot.ownSkill] : scene.hint;
    this.help.textContent = this.hint;
    document.getElementById('practice-title').textContent = scene.title;
    document.getElementById('practice-scene').textContent = scene.action;
    app.hud.clearKillFeed();
    this.renderer.reset(0);
    app.syncPauseUI();
    app.fitCanvasFrame();
    this.world.snapCameraToLocal();
    this.paint();
  }

  clearInput() {
    this.endPlacement(false);
    this.app.input.resetInputs();
    this.app._handleSkillAim(null);
    this.world?.setCameraPeek(null);
    if (this.world) clearQueuedActions(this.world.getLocalMech());
    this.canvas.style.cursor = '';
    this.dirty = true;
  }

  suspend() {
    this.clearInput();
    this.suspended = true;
    this.help.textContent = '走位或出招继续';
    this.app._syncScreenAwake();
  }

  resume(duration = 3.2) {
    if (this.suspended) {
      this.suspended = false;
      this.help.textContent = this.hint;
      this.app._syncScreenAwake();
    }
    this.running = Math.max(this.running, duration);
  }

  cast(slot, angle) {
    this.endPlacement(true);
    const pilot = this.world.getLocalMech();
    if (pilot.dead) return false;
    const before = pilot.featHits || 0;
    const fired = castPracticeSkill(this.world, slot, angle);
    if (!fired) return false;
    // Keep the instruction while arrows converge or the body is still
    // travelling. A secondary splash must not replace a combo mid-cast.
    if (slot >= 0) {
      this.resultAt = this.world.simTime + .48;
      this.waitForTide = pilot.ownSkill === 'frost' && slot === 1 ? pilot.waterPushes : null;
    }
    this.clearBlockHint();
    this.resume(Math.max(3.2, (pilot[pilot.ownSkill + 'Timer'] || 0) + 2));
    if (pilot.landing?.skill.id === 'pulse_e') {
      if (this.leap !== pilot.landing) this.beforeLeap = before;
      this.leap = pilot.landing;
      this.help.textContent = this.leap.charged ? '重鼓已蓄 · 落地震退' : '现在接夔鼓震地';
    } else if (pilot.ownSkill === 'frost' && slot === 0) {
      this.help.textContent = '水到脚下再用回澜';
    } else if (pilot.ownSkill === 'frenzy' && slot === 1) {
      const arrows = (pilot.featHits || 0) - before;
      this.help.textContent = arrows ? '截住 ' + arrows + ' 支飞箭' : '等箭进圈再展羽';
      this.feat = pilotFeat(pilot);
    } else if (pilot.ownSkill === 'decoy' && slot === 0) {
      this.help.textContent = '按住共鸣看推拉方向';
    } else if (pilot.ownSkill === 'barrage' && slot === 0) {
      // Only the newly fired fan counts, even if a previous fan had more hits.
      const arrows = this.world.barrageArrows;
      this.fan = arrows[arrows.length - 1]?.volley;
      this.fanAt = this.world.simTime;
    } else if (pilot.ownSkill === 'barrage' && slot === 1) {
      const hits = this.fan && this.world.simTime - this.fanAt < .8 ? Math.max(0, ...this.fan.values()) : 0;
      this.help.textContent = pilot.shortGlide ? '岸上短跃 · 入水再试' :
        hits > 1 ? hits + ' 箭齐中 · 借水长跃' : '借水长跃';
      this.fan = null;
    } else if (slot === 2 && pilot.ownSkill === 'ghost') this.help.textContent = '穿过对手触发掠影';
    if (slot !== -1) this.app.vibrate(10);
    return true;
  }

  consume(e) {
    if (e.cancelable) e.preventDefault();
    e.stopImmediatePropagation();
  }

  grab(e) {
    if (this.world._camPeek || !this.renderer.camera) return null;
    const rect = this.canvas.getBoundingClientRect();
    const sx = this.renderer.logicalW / rect.width, sy = this.renderer.logicalH / rect.height;
    const px = (e.clientX - rect.left) * sx, py = (e.clientY - rect.top) * sy;
    const mm = this.renderer.minimapRect;
    if (mm && px >= mm.x && px <= mm.x + mm.w && py >= mm.y && py <= mm.y + mm.h) return null;
    const unit = this.renderer.pickTarget(px, py, this.world.mechs);
    if (!unit || unit.dead || unit === this.world.getLocalMech()) return null;
    const { x, y, combatDelay } = unit;
    const camera = this.renderer.camera;
    const zoom = camera.camZoom * viewSign(camera.team);
    return { unit, origin: { x, y, combatDelay }, sx: sx / zoom, sy: sy / (zoom * GROUND_SCALE) };
  }

  begin(e) {
    if (this.drag || e.button !== 0) return;
    const selection = this.grab(e);
    if (!selection) return;
    this.consume(e);
    this.drag = { ...selection, id: e.pointerId, x: e.clientX, y: e.clientY };
    this.canvas.style.cursor = 'grabbing';
    this.canvas.setPointerCapture(e.pointerId);
  }

  move(e) {
    const action = this.drag;
    if (!action) {
      if (e.pointerType === 'mouse') this.canvas.style.cursor = this.grab(e) ? 'grab' : '';
      return;
    }
    if (action.id !== e.pointerId) return;
    this.consume(e);
    if (!action.moved && Math.hypot(e.clientX - action.x, e.clientY - action.y) < 4) return;
    action.moved = true;
    const { unit, origin, sx, sy } = action;
    const rect = this.canvas.getBoundingClientRect();
    const x = clamp(e.clientX, rect.left + 28, rect.right - 28) - action.x;
    const y = clamp(e.clientY, rect.top + 30, rect.bottom - 28) - action.y;
    placePracticeTarget(this.world, unit, origin.x + x * sx, origin.y + y * sy);
    const { camp } = this;
    const pilot = this.world.getLocalMech();
    if (unit.team === pilot.team) {
      const r = getSkillAimSpec(pilot, 1, this.world).teamRadius;
      this.help.textContent = songRelay(this.world, pilot, r) ? '能接力 · 试试同声相和'
        : Math.hypot(pilot.x - unit.x, pilot.y - unit.y) <= r ? '队友在歌声内' : '相隔太远 · 靠近队友';
    } else if (camp?.kind === 'overlord' && (camp.alive || camp.dropTime > 0)) {
      this.help.textContent = inFangRing(camp, unit)
        ? '对手在圈内' : '对手在圈外';
    } else {
      this.help.textContent = isOnWater(this.world, unit) ? '水上 · 击退更远' : '岸上 · 普通击退';
    }
    this.dirty = true;
  }

  endPlacement(commit) {
    if (!this.drag) return;
    const { unit, origin, moved, id } = this.drag;
    if (!commit) Object.assign(unit, origin);
    else if (moved) stopPracticePush(unit);
    this.drag = null;
    if (this.canvas.hasPointerCapture(id)) this.canvas.releasePointerCapture(id);
    this.canvas.style.cursor = '';
    if (moved) {
      // A retry can start before the next frame. Rebuild the hit targets
      // now so a cancelled drag never turns into steering the pilot.
      if (!commit || unit.team !== this.settings.team) {
        this.help.textContent = this.camp ? this.drillHint(this.world.getLocalMech()) : this.hint;
      }
      this.paint();
    }
  }

  drillHint(pilot) {
    const { tower, camp, world } = this;
    if (camp?.alive) {
      if (inFangRing(camp, pilot)) return '守住圈 · 击败穷奇';
      if (world.mechs.some(m => m.team !== pilot.team && !m.dead && inFangRing(camp, m))) return '先进圈再打穷奇';
      return this.hint;
    }
    if (!tower) return pilot.blueBuffTimer > 0 ? '回气加快 · 无需拾取' : '归位再练';
    if (tower.destroyed) return '已破外塔 · 归位再练';
    if (tower.lockedTargetId === pilot.id) return '塔已锁定你 · 退圈';
    if (!world.minions.length) return '兵线已断 · 归位再练';
    if (camp) {
      if (camp.dropTime > 0) {
        if (pilot.ghostTimer > 0) return '现形后占圈';
        if (!inFangRing(camp, pilot)) return '走进金圈 · 夺牙';
        return fangControl(camp, world.mechs).contested ? '把对手逼出圈' : '守住圈 · 等牙落地';
      }
      if (pilot.overlordBuffTimer > 0) {
        return world.minions.some(u => ledByFang(u, world.mechs)) ? '金圈小兵 · 攻城翻倍'
          : '持牙靠近' + laneName(tower.lane, pilot.team) + '小兵';
      }
      if (world.mechs.some(m => m.team !== pilot.team && m.overlordBuffTimer > 0)) return '对手夺牙 · 归位再练';
      return '牙已消散 · 归位再练';
    }
    return hasSiegeWave(tower, world.minions) ? '塔已破甲 · 跟兵进攻' : '等盾兵先入塔圈';
  }

  clearBlockHint() {
    if (this.blockedAt == null) return;
    if (this.help.textContent === blockedHint) this.help.textContent = this.feat || this.hint;
    this.blockedAt = null;
  }

  feedback(pilot) {
    if (this.tower || this.camp) {
      const hint = this.drillHint(pilot);
      if (this.help.textContent !== hint) this.help.textContent = hint;
      return;
    }
    if (stoppedByRival(this.world, pilot)) {
      this.blockedAt ??= this.world.simTime;
      if (this.world.simTime - this.blockedAt > .22 && this.help.textContent !== blockedHint) {
        this.help.textContent = blockedHint;
      }
    } else this.clearBlockHint();
    if (this.leap && !pilot.landing) {
      const hits = (pilot.featHits || 0) - this.beforeLeap;
      this.help.textContent = hits > 0 ? '一鼓击中 ' + hits + ' 名对手' :
        this.leap.charged ? '未伤到对手 · 换个落点' : '试试在空中接鼓震';
      this.feat = pilotFeat(pilot);
      this.leap = null;
      return;
    }
    const ready = this.world.simTime >= this.resultAt;
    if (!ready && pilot.ownSkill === 'ghost') return;
    const result = pilotFeat(pilot);
    if (result !== this.feat) {
      this.feat = result;
      const reflected = pilot.ownSkill === 'shield' &&
        this.world.barrageArrows.some(a => a.owner === pilot.id && a.style === 'scute');
      this.help.textContent = reflected ? '格挡成功 · 飞箭弹回' : result || this.hint;
    } else if (!ready) {
      return;
    } else if (this.waitForTide != null && pilot.waterPushes === this.waitForTide) {
      this.waitForTide = null;
      this.help.textContent = '试试引水再推';
    } else if (!this.feat && pilot.waterPushes > this.pushes) {
      this.waitForTide = null;
      this.pushes = pilot.waterPushes;
      this.help.textContent = '借水击退 ' + this.pushes + ' 次';
    } else if (!this.feat && pilot.allyHealing > this.healing && pilot.ownSkill === 'greed') {
      this.healing = pilot.allyHealing;
      this.help.textContent = '为同伴恢复 ' + Math.round(this.healing) + ' 点';
    }
  }

  tick(dt) {
    if (document.hidden) return;
    const world = this.world;
    const pilot = world.getLocalMech();
    const step = Math.min(.06, dt);
    if (pilot.moveThrottle || pilot.input.attackHeld) this.resume(.8);
    if (world._camPeek || this.renderer._skillAim) this.cameraTime = 1.4;
    const active = !this.drag && !this.suspended;
    if (active && this.running > 0) {
      const count = Math.ceil(step * 60);
      for (let i = 0; i < count; i++) world.simulate(step / count);
      this.app._drainWorldAudioAndHaptics();
      this.feedback(pilot);
      this.running -= step;
      if ((this.tower && !this.tower.destroyed && world.minions.length) || this.camp?.dropTime > 0) this.resume(1);
      if (pilot.dead || (!this.tower && world.mechs.some(m => m.dead))) {
        this.defeatedFor += step;
        this.resume(.2);
        if (this.defeatedFor > 1.2) return this.reset();
      }
    } else if (active && this.cameraTime > 0) {
      world.updateCamera(step);
      this.cameraTime -= step;
    } else if (!this.dirty && this.art === artRevision && this.layout === this.app._hudLayout && this.renderer.camera) {
      return;
    }
    this.paint();
  }

  paint() {
    this.app.hud.syncHUD(this.world);
    this.app.hud.syncSkillPads(this.world);
    this.app.renderWorld();
    this.art = artRevision;
    this.layout = this.app._hudLayout;
    this.dirty = false;
  }

  destroy() {
    this.abort.abort();
    this.clearInput();
    this.app.world = this.menu;
    this.app.practice = null;
    this.app.hud.shell.removeAttribute('data-practice');
  }

  close() {
    this.destroy();
    this.app.returnToMenu();
    document.getElementById('try-skill').focus({ preventScroll: true });
  }
}
