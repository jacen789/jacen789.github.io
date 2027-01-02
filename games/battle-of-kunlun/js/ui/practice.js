import { closeLessons } from './lesson-library.js';
import { castPracticeSkill, createPracticeWorld } from '../engine/practice.js';
import { ValleyAtlas } from './atlas.js';
import { ComboAttempt, ComboLesson } from '../engine/combo-lesson.js';
import { ComboCoach } from './combo-coach.js';
import { setPracticeFrame } from '../engine/world-camera.js';
import { clearQueuedActions } from '../engine/unit.js';
import { artRevision, prepareLessonArt } from '../render/sprites.js';
import { bindPlacement, endPlacement } from './practice-placement.js';
import { changeTide, prepareScene, sceneFeedback, switchScene } from './practice-scenes.js';
import { exchangeFeedback, prepareDuel, RESULT_FADE } from './practice-duel.js';
import { describeCast, resetCast, reviewCast } from './practice-cast.js';
import { RiverTrial } from './river-trial.js';

// Keep the battle controller, canvas, camera, controls and HUD. Only the
// simulation is temporary. In particular the room still owns its old world.
export class TrainingGround {
  constructor(app) {
    this.app = app;
    this.menu = app.world;
    document.getElementById('practice-close').title = this.menu.state === 'gameover' ? '返回战报 (Esc)' : '返回备战 (Esc)';
    this.canvas = app.canvas;
    this.renderer = app.renderer;
    this.help = document.getElementById('practice-help');
    this.title = document.getElementById('practice-title');
    this.tide = document.getElementById('practice-tide');
    this.coach = new ComboCoach(this);
    bindPlacement(this);
  }

  open(heroIdx, team, coreMod, slot, scene = 'river', campKind, lessonMode, subject) {
    this.opener = !lessonMode ? 'try-skill' : subject === 'trait' ? 'learn-trait' :
      subject?.length === 1 ? 'learn-skill' : 'learn-combo';
    // Bring the existing speaker into the drill. Its pressed state and
    // keyboard shortcut belong to the same sound engine on both screens.
    this.speaker = document.getElementById('btn-lobby-sound');
    this.speaker.classList.add('icon-btn');
    document.getElementById('practice-camera').before(this.speaker);
    this.lessonMode = lessonMode;
    this.lastWins = new Map();
    this.settings = { heroIdx, team, coreMod, scene, campKind, subject };
    if (scene === 'thunder') {
      Object.assign(this.settings, { scene: 'weather', defending: true, wetStart: true });
      this.trial = new RiverTrial(this);
    }
    if (scene === 'roam') {
      this.atlas = new ValleyAtlas(this);
      this.music = document.getElementById('btn-lobby-bgm');
      this.musicHome = this.music.parentElement;
      this.musicAfter = this.music.nextSibling;
      document.getElementById('atlas-close').before(this.music);
    }
    this.app.hud.shell.toggleAttribute('data-practice', true);
    this.app.hud.hideOverlays();
    this.reset();
    if (this.trial) return this.trial.button.focus({ preventScroll: true });
    const btn = lessonMode ? this.coach.show : scene === 'portal' ? document.getElementById('btn-portal') :
      slot === 'aa' ? this.app.input.attackButton : this.app.input.skillButtons[slot];
    btn?.focus({ preventScroll: true });
  }

  startLesson(mode) {
    if (!this.world.practice.exchange) return;
    if (mode === this.lessonMode && this.suspended && !this.finished) return this.resume();
    // Switch the scene only after an explicit request. Recognising
    // another sequence cannot interrupt the player's current fight.
    const variant = this.world.practice.attempt?.variants?.choice;
    if (variant && (mode === 'follow' || mode === 'watch')) {
      this.settings.subject = variant.subject === 'combo' ? undefined : variant.subject;
      this.settings.skyIndex = undefined;
      this.settings.cover = 'open';
      this.settings.frontline = false;
    }
    if (!mode) this.settings.subject = this.settings.skyIndex = undefined;
    this.lessonMode = mode;
    this.reset();
  }

  showDemo() {
    if (this.lesson?.watching && !this.finished) return this.suspended ? this.resume() : this.suspend();
    this.startLesson(this.lessonMode === 'watch' ? 'realtime' : 'watch');
  }

  switchScene() {
    this.trial?.leave();
    return switchScene(this);
  }

  changeTide() {
    this.trial?.leave();
    return changeTide(this);
  }

  endPlacement(commit) {
    endPlacement(this, commit);
  }

  get finished() {
    return Boolean(this.trial?.stopped || this.world?.practice?.exchange?.done);
  }

  showResult(visible) {
    this.app.hud.shell.toggleAttribute('data-exchange-end', visible);
    document.getElementById('practice-reset').textContent = visible ? '再练' : '归位';
  }

  reset() {
    if (this.atlas && this.world) return this.atlas.returnToSite();
    this.clearInput();
    this.showResult(false);
    const { app, settings } = this;
    this.coach.clear();
    this.world = app.world = createPracticeWorld({ ...settings, teaching: Boolean(this.lessonMode) });
    const manual = this.lessonMode === 'manual';
    this.lesson = this.lessonMode && !manual ? new ComboLesson(this.world, this.lessonMode) : null;
    if (manual) this.world.practice.attempt = new ComboAttempt(this.world);
    const demo = this.lesson;
    if (demo?.watching) {
      demo.waitForArt = 2.5;
      prepareLessonArt(this.world.mechs).then(() => { demo.waitForArt = 0; });
    }
    this.world.setCameraMode(this.menu.cameraMode);
    this.suspended = false;
    this.fade = this.defeatedFor = this.cameraTime = 0;
    resetCast(this);
    this.trial?.reset();
    const scene = prepareScene(this, manual);
    app.hud.clearKillFeed();
    this.renderer.reset(0);
    prepareDuel(this, scene, manual);
    app.syncPauseUI();
    app.fitCanvasFrame();
    this.paint();
  }

  fitOpening() {
    setPracticeFrame(this.world, this.tower);
    if (!this.world.simTime && !this.world._camPeek && !this.world._camSkillAim && !this.world._camAttackAim) {
      this.world.snapCameraToLocal();
    }
    this.cameraTime = 1.4;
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
    if (this.lesson) this.coach.sync();
    else if (!this.finished) this.help.textContent = '走位或出招继续';
    this.app._syncScreenAwake();
  }

  resume(duration = 3.2) {
    if (this.finished) return;
    if (this.suspended) {
      this.suspended = false;
      if (this.lesson) this.coach.sync();
      else this.help.textContent = this.hint;
      this.app._syncScreenAwake();
    }
    this.running = Math.max(this.running, duration);
  }

  cast(slot, angle, aimDistance) {
    if (this.finished) return false;
    if (this.lesson) {
      if (this.lesson.mode !== 'follow') return false;
      if (this.suspended) this.resume();
      const fired = this.lesson.press(slot);
      this.coach.sync();
      if (fired) this.app.vibrate(10);
      this.dirty = true;
      return fired;
    }
    this.endPlacement(true);
    const pilot = this.world.getLocalMech();
    if (pilot.dead) return false;
    const before = pilot.featHits || 0;
    const fired = castPracticeSkill(this.world, slot, angle, aimDistance);
    if (fired && this.atlas && slot >= 0) {
      const point = this.world.zones.findLast(z => z.caster === pilot && z.sk.slot === slot && z.sk.aim === 'spot');
      if (point) {
        this.world.practice.roam.placement = { x: point.x, y: point.y };
        this.world.practice.opening = null;
        this.fitOpening();
      }
    }
    if (this.world.practice.liveCooldowns) {
      // Even a press inside the attack cooldown can queue a real follow-up.
      this.resume();
      if (slot >= 0 && fired) this.app.vibrate(10);
      return fired;
    }
    if (!fired) return false;
    describeCast(this, pilot, slot, before, aimDistance);
    if (slot !== -1) this.app.vibrate(10);
    return true;
  }

  feedback(pilot) {
    if (this.atlas) return this.atlas.sync();
    const round = this.world.practice?.exchange;
    if (round) return exchangeFeedback(this, pilot, round);
    if (!sceneFeedback(this, pilot)) reviewCast(this, pilot);
  }

  tick(dt) {
    if (document.hidden) return;
    const world = this.world;
    const pilot = world.getLocalMech();
    const step = Math.min(.06, dt);
    if (!this.lesson && (pilot.moveThrottle || pilot.input.attackHeld)) this.resume(.8);
    if (world._camPeek || world._camAttackAim || this.renderer._skillAim) this.cameraTime = 1.4;
    const active = !this.drag && !this.suspended && !this.trial?.loading(step);
    if (active && this.finished && this.fade > 0) {
      // Leave the hit count and time available for comparison without
      // freezing a white impact or damage numerals over the character.
      this.fade -= step;
      // A lethal tap can end the simulation in the same frame it lit up.
      if (this.lesson && this.coach.lit) this.coach.sync(RESULT_FADE - this.fade);
      world.stepVFX(step);
      world.updateCamera(step);
    } else if (this.lesson && active && !this.finished) {
      if (this.lesson.waitForArt > 0) this.lesson.waitForArt -= step;
      else this.lesson.advance(step);
      this.coach.sync();
      this.app._drainWorldAudioAndHaptics();
      if (this.finished) this.fade = RESULT_FADE;
    } else if (active && !this.finished && this.running > 0) {
      world.advanceFrame(step);
      this.app._drainWorldAudioAndHaptics();
      this.feedback(pilot);
      this.running -= step;
      const camp = this.camp;
      if (camp && world.neutrals.some(n => (n === camp || n.parentId === camp.id) && n.alive &&
          (n.aggroTargetId || n.strike || n.aoeWindup > 0 || n.pushTime > 0 ||
           Math.hypot(n.x - n.homeX, n.y - n.homeY) > .25))) this.resume(.3);
      if (world.portals[0]?.cd > 0 || (!world.practice.firstStone && world.zones.some(z => z.team === -1))) this.resume(.2);
      if (world.practice.scene === 'defense' && (world.mechs[1].sniperTimer > 0 || world.swoops.length)) this.resume(.3);
      if ((this.tower && !this.tower.destroyed && world.minions.length) || this.camp?.dropTime > 0) this.resume(1);
      if (!this.finished && (pilot.dead || (!this.tower && world.mechs.some(m => m.dead)))) {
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
    this.trial?.leave();
    this.app.theater.stopView();
    this.abort.abort();
    this.sparring?.close();
    closeLessons();
    this.atlas?.close();
    if (this.music) {
      this.musicHome.insertBefore(this.music, this.musicAfter);
      this.app.sound.stopBGM(.1);
    }
    this.speaker.classList.remove('icon-btn');
    document.getElementById('btn-lobby-bgm').before(this.speaker);
    this.clearInput();
    this.coach.clear();
    this.app.world = this.menu;
    this.app.practice = null;
    this.showResult(false);
    this.app.hud.shell.removeAttribute('data-practice');
  }

  close() {
    this.destroy();
    if (this.menu.state === 'gameover') {
      // Restore the original report, without settling this match a second time.
      const report = this.app.hud.elOvOver;
      report.classList.add('visible');
      report.setAttribute('aria-hidden', 'false');
      this.app.syncPauseUI();
      this.renderer.reset(0);
      if (this.resumeReport) return this.resumeReport();
      document.getElementById('go-note-try').focus({ preventScroll: true });
      return;
    }
    this.app.returnToMenu();
    if (this.resumeGuide) return this.resumeGuide();
    document.getElementById(this.atlas ? 'training-menu' : this.opener).focus({ preventScroll: true });
  }
}
