import { audience, CURTAIN, Director, screenSubject } from '../core/director.js';
import { followAlly, projectShot } from '../engine/world-camera.js';
import { HERO_ROSTER, ROLE_ORDER } from '../core/constants.js';
import { portraitPosition } from '../core/heroes.js';
import { MatchReel, memoryScene, projectMemory } from '../render/match-reel.js';
import { terrainSheet } from '../render/sprites.js';
import { keyAction } from './key-layout.js';
import { FieldCalls } from './field-calls.js';

const INTERMISSION_SEC = 5;

// The director owns play time. These controls only live in the local
// battle runtime, and never save a spectator speed or zoom preference.
export class Theater {
  constructor(app) {
    this.app = app;
    this.shell = app.hud.shell;
    this.stage = document.getElementById('theater');
    this.chapter = document.getElementById('chapter');
    this.calls = new FieldCalls(this.chapter, app.sound);
    this.strip = document.getElementById('playback');
    this.skip = document.getElementById('film-skip');
    this.hint = this.skip.querySelector('.skip-hint');
    this.director = document.getElementById('film-director');
    this.choose = document.getElementById('film-choose');
    this.cast = document.getElementById('film-cast');
    this.take = document.getElementById('film-take');
    this.play = document.getElementById('film-play');
    this.speed = document.getElementById('film-speed');
    this.mode = document.getElementById('film-mode');
    this.again = document.getElementById('btn-play-again');
    this.autoplay = document.getElementById('btn-autoplay');
    this.memory = document.getElementById('btn-go-replay');
    app._listen(this.autoplay, 'click', () => this.setCountdown(this.nextMatch?.remainingSec ? 0 : INTERMISSION_SEC));
    // Stop on first contact, before a review opens a dialog or swaps the world.
    const readReport = e => {
      if (!this.nextMatch?.remainingSec) return;
      if (e.type !== 'wheel' && (this.again.contains(e.target) || this.autoplay.contains(e.target))) return;
      this.setCountdown(0);
    };
    for (const type of ['pointerdown', 'click', 'focusin', 'wheel']) {
      app._listen(app.hud.elOvOver, type, readReport, { capture: true, passive: true });
    }
    for (const type of ['fullscreenchange', 'webkitfullscreenchange']) {
      app._listen(document, type, () => {
        if (document.fullscreenElement || document.webkitFullscreenElement) return;
        if (this.report) this.holdReport = true;
        this.setCountdown(0);
      });
    }
    app._listen(this.memory, 'click', () => this.showMemory());
    app._listen(this.skip, 'click', () => this.skipScene());
    app._listen(this.strip, 'click', e => {
      const button = e.target.closest('button');
      const film = audience(app.world);
      if (!button || !film) return;
      this.wake();
      app.sound.unlock();
      if (button === this.choose) {
        this.setChooser(this.cast.hidden);
        if (!e.detail && !this.cast.hidden) this.cast.querySelector('[aria-pressed=true]')?.focus();
        return;
      }
      this.setChooser(false);
      if (button.dataset.hero != null) {
        this.followSeat(Number(button.dataset.hero));
        app.canvas.focus({ preventScroll: true });
        return;
      }
      switch (button.id) {
        case 'film-play': app.togglePause(); break;
        case 'film-speed': this.cycleRate(); break;
        case 'film-mode': this.swap(); break;
        case 'film-take':
          if (app.world.state === 'paused') app.togglePause();
          app._handleManualTakeover();
          break;
        case 'film-leave': app.returnToMenu(); return;
        case 'film-director':
          if (film.automatic) this.followSeat(film.followHero);
          else {
            film.automatic = true;
            app.world.setCameraPeek(null);
            app.world._camAlly = null;
            app.world.aiPlan = null;
            film.current.x = app.world.camX;
            film.current.y = app.world.camY;
            film.current.zoom = app.world.camZoom;
            film.held = 4;
            film.fly = film.scan = 0;
            this.showCamera(film);
          }
          break;
      }
      if (e.detail || !app.world.cinema) app.canvas.focus({ preventScroll: true });
    });
    app._listen(window, 'keydown', e => this.key(e), true);
    app._listen(this.shell, 'pointermove', () => {
      if (app.world.cinema) this.wake();
    }, { passive: true });
    app._listen(this.shell, 'pointerdown', e => {
      if (!this.cast.hidden && !this.strip.contains(e.target)) this.setChooser(false);
      if (!audience(app.world) || app.world.state !== 'playing') return;
      this.wake();
      // Re-project before a right-click order reads a world point.
      // A plain touch wakes the strip. Swiping still takes control.
      if (e.target === app.canvas && e.pointerType === 'mouse' &&
          (e.altKey || e.button === 2 && app.clickMove)) app._handleManualTakeover();
    }, true);
    app._listen(this.strip, 'focusin', () => this.wake());
  }

  key(e) {
    const { world } = this.app;
    if (e.target?.closest?.('[data-screen-toggle]') && ['Enter', ' '].includes(e.key)) return;
    if (this.nextMatch?.remainingSec && e.key === 'Escape' && !e.defaultPrevented) {
      e.preventDefault();
      this.setCountdown(0);
      return;
    }
    if (this.projection) {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      if (!e.repeat) this.stopView();
      return;
    }
    if (this.app._screenBlocked || (!world.cinema && !world.finale) || e.defaultPrevented ||
        e.ctrlKey || e.metaKey || e.altKey || e.target?.closest?.('dialog, input, select, textarea')) return;
    if (world.finale) {
      e.preventDefault();
      e.stopImmediatePropagation();
      if (!e.repeat) this.skipScene();
      return;
    }
    const film = audience(world);
    if (!film || world.state === 'gameover') return;
    // A key held across the handoff must not take the controls straight back.
    if (e.repeat) {
      e.preventDefault();
      return;
    }
    this.wake();
    const { code, key } = keyAction(e);
    if (!this.cast.hidden && code === 'Escape') {
      e.preventDefault();
      e.stopImmediatePropagation();
      this.setChooser(false);
      this.choose.focus({ preventScroll: true });
      return;
    }
    if (world.state === 'paused' && code === 'KeyT') this.app.togglePause();
    if (world.state === 'playing' && (/^(Arrow|Key[WASDQEFJHGZ]|Digit[1-7]|Shift)/.test(code) ||
        /^[wasdqefjhgz1-7]$/.test(key))) {
      this.app._handleManualTakeover();
      return;
    }
    if (film.intro && world.state === 'playing') {
      e.preventDefault();
      e.stopImmediatePropagation();
      this.skipScene();
    } else if (film.automatic && film.pure && code === 'KeyI' && world.state === 'playing') this.swap();
  }

  showMemory() {
    const { world, hud, multiplayer } = this.app;
    if (!this.reel?.ready || this.projection || world.state !== 'gameover' ||
        world.finale || world.duelMode || multiplayer?.active || !hud.elOvOver.classList.contains('visible')) return;
    // Keep the report, disclosure controls, stored result and scroll position intact.
    this.memory.blur();
    hud.hideOverlays();
    this.presentView(memoryScene(this.reel), projectMemory, () => {
      hud.elOvOver.classList.add('visible');
      hud.elOvOver.setAttribute('aria-hidden', 'false');
      this.memory.focus({ preventScroll: true });
      this.app.renderWorld();
    });
  }

  // Tours and memories own a disposable drawing scene. Neither replaces
  // app.world or steps the pilot, the server, the coach or the report.
  presentView(scene, advance, exit) {
    const app = this.app;
    if (this.projection || scene === app.world || app.world.duelMode || app.multiplayer?.active) return;
    app.input.resetInputs();
    app.sound.unlock();
    this.projection = { scene, advance, exit, age: 0 };
    this.shell.dataset.film = 'pure';
    this.stage.dataset.projection = scene.presentation;
    this.skip.hidden = false;
    this.strip.hidden = true;
    this.hint.textContent = scene.presentation === 'tour' ? '轻点结束巡游' : '轻点返回战报';
    this.skip.setAttribute('aria-label', this.hint.textContent);
    this.skip.focus({ preventScroll: true });
    app.renderer.reset(0);
    app._syncScreenAwake();
    this.advanceView(0);
  }

  advanceView(dt) {
    const shot = this.projection;
    if (!shot || document.hidden) return;
    const { renderer, sound } = this.app;
    if (shot.advance(shot.scene, dt, renderer._reducedMotion) === false) return this.stopView();
    if (shot.scene.presentation === 'memory') {
      this.stage.toggleAttribute('data-moment', shot.scene.slow);
      const line = shot.scene.caption || '';
      if (line && line !== this.chapter.textContent) this.chapter.textContent = line;
      this.chapter.toggleAttribute('data-line', Boolean(line));
    }
    shot.age += dt;
    if (shot.age >= 3 && shot.age - dt < 3) this.stage.dataset.idle = '';
    renderer.render(shot.scene, { projection: true });
    sound.listenToValley(shot.scene, renderer);
  }

  stopView() {
    const shot = this.projection;
    if (!shot) return;
    this.projection = null;
    delete this.shell.dataset.film;
    this.calls.clear();
    delete this.stage.dataset.projection;
    delete this.stage.dataset.moment;
    delete this.stage.dataset.idle;
    this.skip.hidden = true;
    this.hint.textContent = '轻点跳过';
    this.app.sound.listenToValley(null);
    this.app.renderer.reset(0);
    shot.exit();
    this.app._syncScreenAwake();
  }

  wake() {
    const film = this.app.world.cinema;
    if (!film) return;
    this.hideAt = film.clock + 3;
    if (this.stage.hasAttribute('data-idle')) this.stage.removeAttribute('data-idle');
  }

  start(watching, handoff = null) {
    const { world, renderer } = this.app;
    const next = handoff ?? this.nextMatch;
    this.hasReturned = Boolean(handoff);
    // A team recording can continue in the theater, never the reverse.
    this.clear(watching, this.hasReturned);
    if (!this.reel && !world.duelMode && !world.practice) this.reel = new MatchReel(world.getLocalMech().team);
    if (!watching || !world.aiEnabled || world.duelMode || world.practice) return;
    const pilot = world.getLocalMech();
    const film = world.cinema = new Director(pilot, renderer._reducedMotion);
    if (next) {
      film.rate = next.rate;
      film.pure = next.pure;
    }
    if (handoff) {
      film.intro = 0;
      followAlly(world, handoff.followHero);
      const team = screenSubject(world).team;
      if (this.reel.team !== team) this.reel = new MatchReel(team);
    }
    this.speed.textContent = film.rate + '×';
    this.waitForValley = film.intro && !terrainSheet() ? 1 : 0;
    this.stage.toggleAttribute('data-loading', this.waitForValley > 0);
    this.showCamera(film, false);
    this.wake();
    this.skip.setAttribute('aria-label', '昆仑对战 · 跳过片头');
    this.opening(film);
    projectShot(world, 0);
  }

  clear(replay = false, keepRecording = false) {
    this.setChooser(false);
    this.handoff = null;
    this.nextMatch = null;
    this.autoplay.hidden = true;
    this.again.firstChild.nodeValue = replay ? '连播下一场' : '再来一局';
    if (!keepRecording) this.reel = null;
    this.memory.hidden = !this.reel?.ready;
    this.replay = replay;
    this.report = null;
    this.app.world.cinema = this.app.world.finale = null;
    this.app.sound.slowMotion(false);
    delete this.shell.dataset.film;
    this.shell.removeAttribute('data-follow');
    this.skip.hidden = this.strip.hidden = true;
    for (const key of ['idle', 'moment', 'wide', 'fade', 'paused', 'loading']) delete this.stage.dataset[key];
    this.calls.clear();
  }

  takeControl() {
    const { world } = this.app;
    const { rate, pure, followHero } = world.cinema;
    this.clear();
    const pilot = world.getLocalMech();
    this.handoff = { pilot, rate, pure, followHero };
    // Discard omniscient history before the first frame under team sight.
    this.reel = new MatchReel(pilot.team);
    this.syncView();
  }

  get canReturn() {
    const { world, multiplayer, practice } = this.app;
    return !!this.handoff && !world.aiEnabled && !world.duelMode && !multiplayer?.active &&
      !practice && !world.practice && !world.finale && !this.projection &&
      (world.state === 'playing' || world.state === 'paused') && world.getLocalMech() === this.handoff.pilot;
  }

  returnToTheater() {
    const app = this.app;
    if (!this.canReturn || app._screenBlocked) return;
    app.input.resetInputs();
    app._handleSkillAim(null);
    app.runtime.clearQueuedActions(this.handoff.pilot);
    app.setAI(true, true);
    this.start(true, this.handoff);
    app.syncPauseUI();
    this.syncView();
    app.canvas.focus({ preventScroll: true });
  }

  syncView() {
    const { world, renderer, input } = this.app;
    this.app._clearConfirm();
    document.getElementById('arena-settings').open = false;
    world.banner = world.aiPlan = null;
    world.popups.length = 0;
    input.endPeek?.();
    world.setCameraPeek(null);
    world.snapCameraToLocal();
    world._camPunchX = world._camPunchY = world._camZoomPunch = world._hitStopTimer = 0;
    renderer.reset(screenSubject(world).angle);
    this.app.toggleLeaderboard(false);
    this.app.hud.clearKillFeed?.();
    this.app.updateTopBarClearance();
    this.app.hud.syncSkillPads(world);
    this.app.hud.syncHUD(world, { multiplayerActive: false, bestKills: this.app.bestKills });
    this.app.renderWorld();
    this.app.sound.listenToValley(world, renderer);
  }

  cycleRate() {
    const film = audience(this.app.world);
    if (!film) return;
    film.rate = film.rate === 2 ? .5 : film.rate * 2;
    this.speed.textContent = film.rate + '×';
  }

  swap() {
    const film = audience(this.app.world);
    this.app.toggleLeaderboard(false);
    this.app.world.setCameraPeek(null);
    film.pure = !film.pure;
    this.syncFormat(film);
    this.app.updateTopBarClearance();
    this.app.renderWorld();
  }

  syncFormat(film) {
    this.shell.dataset.film = film.automatic && film.pure ? 'pure' : 'tactical';
    this.shell.toggleAttribute('data-follow', !film.automatic);
    this.mode.hidden = !film.automatic;
    this.mode.textContent = film.pure ? '战术界面' : '剧场纯享';
  }

  followSeat(choice) {
    const { world } = this.app;
    const film = audience(world);
    // Space recentres the beast in view. It must not jump to the pilot.
    if (!followAlly(world, choice ?? film?.followHero ?? null)) return false;
    if (film) {
      this.setChooser(false);
      this.showCamera(film);
      this.wake();
    }
    return true;
  }

  // Build only on demand. Keep buttons stable as the respawn clock ticks.
  setChooser(open) {
    if (open === !this.cast.hidden) return;
    this.cast.hidden = !open;
    this.choose.setAttribute('aria-expanded', String(open));
    this.cast.replaceChildren();
    this.seats = [];
    if (!open) return;
    const { world } = this.app;
    const pilot = screenSubject(world);
    for (const side of [0, 1]) {
      const label = document.createElement('span');
      label.textContent = side ? '红方' : '蓝方';
      this.cast.append(label);
      for (const role of ROLE_ORDER) {
        const unit = world.mechs.find(m => m.team === (pilot.team ^ side) && m.role === role);
        if (!unit) continue;
        const button = document.createElement('button');
        button.type = 'button';
        button.dataset.hero = unit.heroIdx;
        button.style.setProperty('--portrait', portraitPosition(unit.heroIdx));
        button.setAttribute('aria-pressed', String(unit.heroIdx === world.cinema.followHero));
        button.setAttribute('aria-label', '跟随' + label.textContent + unit.skin.name);
        button.textContent = unit.skin.name;
        this.cast.append(button);
        this.seats.push({ unit, button });
      }
    }
    this.syncSeats();
  }

  syncSeats() {
    for (const seat of this.seats) {
      const wait = seat.unit.dead ? Math.ceil(seat.unit.respawnTimer) : 0;
      if (seat.wait === wait) continue;
      seat.wait = wait;
      if (wait) seat.button.dataset.wait = wait + 's';
      else delete seat.button.dataset.wait;
    }
  }

  showCamera(film, refresh = true) {
    const { world } = this.app;
    const id = world._camAlly;
    const pilot = HERO_ROSTER[world.getLocalMech().heroIdx];
    const changed = this.follow !== id || this.automatic !== film.automatic;
    if (changed) {
      const previous = world.mechs.find(m => m.heroIdx === (this.follow ?? pilot.idx));
      if (previous) previous.recentCasts = null;
    }
    this.syncFormat(film);
    const fromDirector = this.automatic && !film.automatic;
    this.follow = id;
    this.automatic = film.automatic;
    const remembered = HERO_ROSTER[film.followHero].name;
    this.take.textContent = '接管' + HERO_ROSTER[id ?? pilot.idx].name;
    this.director.textContent = film.automatic ? '导播' : '跟' + remembered;
    this.director.title = film.automatic ? '跟随' + remembered + ' · Tab 换兽' : '切回自动导播';
    if (film.automatic && film.followHero !== pilot.idx) this.director.dataset.resume = '跟' + remembered;
    else delete this.director.dataset.resume;
    this.director.setAttribute('aria-label', this.director.textContent + ' · ' + this.director.title);
    this.director.setAttribute('aria-pressed', String(film.automatic));
    if (!refresh || !changed) return;
    // A cut must not carry over a slow-down, preview or map contact from
    // an all-seeing camera. Refresh now even when the clock is stopped.
    const team = screenSubject(world).team;
    if (fromDirector || this.reel?.team !== team) this.reel = new MatchReel(team);
    film.cut();
    this.calls.clear();
    this.stage.removeAttribute('data-moment');
    this.syncView();
  }

  syncPause() {
    const paused = this.app.world.state === 'paused';
    this.stage.toggleAttribute('data-paused', paused);
    this.play.setAttribute('aria-label', paused ? '播放' : '暂停');
    this.play.title = (paused ? '播放' : '暂停') + ' (P)';
    this.wake();
    this.opening(this.app.world.cinema);
  }

  opening(film) {
    const intro = film.intro > 0 && this.app.world.state === 'playing';
    this.skip.hidden = !intro;
    this.strip.hidden = intro;
    this.stage.toggleAttribute('data-fade', film.intro < .5);
  }

  skipScene() {
    if (this.projection) return this.stopView();
    const { world } = this.app;
    this.app.sound.unlock();
    if (world.finale) return this.present();
    const film = audience(world);
    if (!film?.intro) return;
    film.intro = 0;
    this.stage.removeAttribute('data-loading');
    this.opening(film);
    this.wake();
    projectShot(world, 1);
    this.app.canvas.focus({ preventScroll: true });
  }

  tick(dt) {
    const { world, renderer } = this.app;
    if (this.nextMatch?.remainingSec) {
      if (document.hidden || this.app._screenBlocked) return;
      if (this.nextMatch.remainingSec > dt) return this.setCountdown(this.nextMatch.remainingSec - dt);
      if (world.state !== 'gameover' || this.app.multiplayer?.active || this.app.practice || this.projection ||
          !this.app.hud.elOvOver.classList.contains('visible') || document.querySelector('dialog[open]')) return this.setCountdown(0);
      if (this.again.matches(':active') || this.autoplay.matches(':active')) return;
      this.nextMatch.remainingSec = 0;
      return this.app.startGame(true);
    }
    if (world.finale) {
      world.finale.time += dt;
      if (renderer._reducedMotion || world.finale.time >= CURTAIN) return this.present();
      projectShot(world, dt);
      return;
    }
    const film = audience(world);
    if (!film || world.state !== 'playing') return;
    if (!this.cast.hidden) this.syncSeats();
    const opening = film.intro > 0;
    if (opening && this.waitForValley > 0) {
      this.waitForValley = renderer._reducedMotion || terrainSheet() ? 0 : this.waitForValley - dt;
      if (this.waitForValley > 0) return;
      this.stage.removeAttribute('data-loading');
    }
    film.tick(world, dt, renderer._reducedMotion);
    if (opening) {
      this.opening(film);
      this.wake();
    }
    projectShot(world, dt);
    if (this.follow !== world._camAlly || this.automatic !== film.automatic) this.showCamera(film);
    this.calls.update(world, dt);
    this.stage.toggleAttribute('data-moment', film.slow > 0 || (!!film.insert && !film.reduced));
    this.stage.toggleAttribute('data-idle', this.cast.hidden && film.clock >= this.hideAt && !this.strip.contains(document.activeElement));
  }

  // The result is already recorded. Only its presentation may be deferred.
  finish(report) {
    const { world, renderer } = this.app;
    const base = world.structures.find(s => s.kind === 'base' && s.team !== world.winnerTeam);
    const film = audience(world);
    this.replay = Boolean(film);
    this.app.world.cinema = null;
    this.shell.removeAttribute('data-follow');
    this.holdReport = false;
    this.report = () => {
      this.app.hud.elOvOver?.toggleAttribute?.('data-watching', !!film);
      report();
      if (this.hasReturned && !film) this.app.hud.elOverEyebrow.textContent = '自由接管 · 不计战绩';
      if (!film) return;
      this.nextMatch = { rate: film.rate, pure: film.pure, remainingSec: 0 };
      this.app.hud.elOverEyebrow.textContent = '整局观战 · 不计战绩';
      this.autoplay.hidden = false;
      this.setCountdown(INTERMISSION_SEC);
      if (this.holdReport) this.setCountdown(0);
    };
    if (!base || world.duelMode || world.practice || renderer._reducedMotion) return this.present();
    const wide = film?.pure;
    world.finale = { base, wide: !!wide, x: world.camX, y: world.camY, zoom: world.camZoom, time: 0 };
    this.strip.hidden = true;
    this.calls.clear();
    this.stage.removeAttribute('data-moment');
    this.skip.hidden = false;
    this.shell.dataset.film = 'end';
    this.stage.toggleAttribute('data-wide', !!wide);
    this.skip.setAttribute('aria-label', '跳过落幕，查看战报');
  }

  present() {
    const report = this.report;
    this.clear(this.replay, true);
    report?.();
  }

  // Only visible presentation time counts. No background timer can outlive a match.
  setCountdown(seconds) {
    if (!this.nextMatch) return;
    const before = Math.ceil(this.nextMatch.remainingSec);
    this.nextMatch.remainingSec = seconds;
    const left = Math.ceil(seconds);
    if (left === before) return;
    this.again.firstChild.nodeValue = left ? left + ' 秒后连播下一场' : '连播下一场';
    if (!left || !before) this.autoplay.textContent = left ? '取消连播' : '恢复连播';
  }
}
