import { gameStorage, getDailyStampDateKey, readJson, recordDailyStamp, writeJson } from '../../../shared/game-storage.js';
import { bindMuteToggle, createCanvasGame } from '../../../shared/game-shell.js';
import { celebrate } from '../../../shared/celebrate.js';
/**
 * 《晶穹三消 · STAR MATCH》浏览器控制器（支持 Node 安全导入测试，纯 DOM API 构建）
 */

import {
  GRID_SIZE,
  GEM_TYPES,
  BUFF_POOL,
  FEVER_MAX,
  StarMatchGame,
} from './engine.js';
import { StarMatchRenderer } from './render.js';
import { StarMatchAudio } from './audio.js';
import { bindDialogFallback, closeDialog, isImeEvent, openDialog, watchReducedMotion } from '../../../shared/app-kit.js';

export const STORAGE_KEY = 'star_match_v1';
export const IDLE_HINT_SEC = 4.5;

const GEM_SHAPE_GLYPHS = ['⬡', '◆', '■', '▲', '★', '●'];

export function createDefaultCareer() {
  return {
    bestScore: 0,
    bestStage: 0,
    bestBlitz: 0,
    bestCombo: 0,
    gamesPlayed: 0,
  };
}

export function loadCareer(storage = gameStorage()) {
  const parsed = readJson(STORAGE_KEY, null, { storage });
  if (!parsed || typeof parsed !== 'object') return createDefaultCareer();
  return {
    bestScore: Number.isFinite(parsed.bestScore) ? Math.max(0, Math.floor(parsed.bestScore)) : 0,
    bestStage: Number.isFinite(parsed.bestStage) ? Math.max(0, Math.floor(parsed.bestStage)) : 0,
    bestBlitz: Number.isFinite(parsed.bestBlitz) ? Math.max(0, Math.floor(parsed.bestBlitz)) : 0,
    bestCombo: Number.isFinite(parsed.bestCombo) ? Math.max(0, Math.floor(parsed.bestCombo)) : 0,
    gamesPlayed: Number.isFinite(parsed.gamesPlayed) ? Math.max(0, Math.floor(parsed.gamesPlayed)) : 0,
  };
}

export function saveCareer(career, storage = gameStorage()) {
  return writeJson(STORAGE_KEY, {
    bestScore: Math.max(0, Math.floor(career.bestScore || 0)),
    bestStage: Math.max(0, Math.floor(career.bestStage || 0)),
    bestBlitz: Math.max(0, Math.floor(career.bestBlitz || 0)),
    bestCombo: Math.max(0, Math.floor(career.bestCombo || 0)),
    gamesPlayed: Math.max(0, Math.floor(career.gamesPlayed || 0)),
  }, { storage });
}

export function recordRunResult(career, { mode = 'campaign', score = 0, stage = 1, bestCombo = 0 } = {}) {
  const prev = career || createDefaultCareer();
  const cleanScore = Math.max(0, Math.floor(score));
  const cleanStage = Math.max(1, Math.floor(stage));
  const cleanCombo = Math.max(0, Math.floor(bestCombo));

  const next = {
    bestScore: Math.max(prev.bestScore || 0, cleanScore),
    bestStage: mode === 'blitz' ? (prev.bestStage || 0) : Math.max(prev.bestStage || 0, cleanStage),
    bestBlitz: mode === 'blitz' ? Math.max(prev.bestBlitz || 0, cleanScore) : (prev.bestBlitz || 0),
    bestCombo: Math.max(prev.bestCombo || 0, cleanCombo),
    gamesPlayed: (prev.gamesPlayed || 0) + 1,
  };

  const isNewBest = mode === 'blitz'
    ? cleanScore > (prev.bestBlitz || 0) && cleanScore > 0
    : cleanScore > (prev.bestScore || 0) && cleanScore > 0;

  return { career: next, isNewBest };
}

export function parseInitialMode(search = '') {
  try {
    const params = new URLSearchParams(search || '');
    const m = (params.get('mode') || '').toLowerCase();
    if (m === 'daily' || m === 'blitz' || m === 'campaign') return m;
  } catch {
    // 忽略异常查询参数
  }
  return 'campaign';
}


export class StarMatchApp {
  constructor(doc = typeof document !== 'undefined' ? document : null) {
    this.doc = doc;
    this.game = new StarMatchGame();
    this.audio = new StarMatchAudio();
    this.canvas = doc ? doc.getElementById('sm-canvas') : null;
    this.renderer = new StarMatchRenderer(this.canvas);
    this.career = loadCareer();

    this.selected = null;
    this.cursor = null;
    this.dragState = null;
    this.idleTimer = 0;
    this.activeHint = null;
    this.lastFrameTs = 0;
    this.rafId = 0;
    this.runRecorded = false;
    this.lastScoreShown = 0;
    this.deltaTimer = null;
    this._syncMuteBtn = null;
    this._lastGoalChipsKey = '';
    this._lastBuffsKey = '';
    this._lastCounterText = '';

    if (doc && this.canvas) {
      this._cacheElements();
      this._bindEvents();
      this._handleResize();
      const initialMode = parseInitialMode(typeof window !== 'undefined' ? window.location.search : '');
      this.startMode(initialMode);
      this._startLoop();
    }
  }

  _cacheElements() {
    const $ = (id) => this.doc.getElementById(id);
    this.els = {
      boardFrame: $('sm-board-frame'),
      modeBtns: [...this.doc.querySelectorAll('[data-mode]')],
      rulesBtn: $('sm-rules-btn'),
      muteBtn: $('sm-mute-btn'),
      restartBtn: $('sm-restart-btn'),
      hintBtn: $('sm-hint-btn'),

      scoreVal: $('sm-score'),
      scoreDelta: $('sm-score-delta'),
      bestLabel: $('sm-best-label'),
      bestVal: $('sm-best'),
      primaryBadge: $('sm-primary-badge'),
      primaryCounterCard: $('sm-counter-card'),
      primaryCounterLabel: $('sm-counter-label'),
      primaryCounterVal: $('sm-counter-val'),
      goalPct: $('sm-goal-pct'),
      progressFill: $('sm-progress-fill'),
      goalChips: $('sm-goal-chips'),
      comboBadge: $('sm-combo-badge'),
      buffStrip: $('sm-buff-strip'),
      tipText: $('sm-tip'),
      bestComboFoot: $('sm-foot-combo'),
      stageFoot: $('sm-foot-stage'),

      rulesDialog: $('sm-rules-dialog'),
      buffDialog: $('sm-buff-dialog'),
      overDialog: $('sm-over-dialog'),

      careerBestScore: $('sm-career-score'),
      careerBestStage: $('sm-career-stage'),
      careerBestBlitz: $('sm-career-blitz'),
      careerBestCombo: $('sm-career-combo'),
      careerGames: $('sm-career-games'),

      buffStageTitle: $('sm-buff-title'),
      buffBonusText: $('sm-buff-bonus'),
      buffGrid: $('sm-buff-grid'),

      overEyebrow: $('sm-over-eyebrow'),
      overTitle: $('sm-over-title'),
      overScore: $('sm-over-score'),
      overNewBest: $('sm-over-newbest'),
      overStat1Label: $('sm-over-s1-label'),
      overStat1Val: $('sm-over-s1-val'),
      overStat2Val: $('sm-over-s2-val'),
      overStat3Val: $('sm-over-s3-val'),
      overRetryBtn: $('sm-over-retry'),
      overSwitchBtn: $('sm-over-switch'),
    };
  }

  _anyDialogOpen() {
    if (!this.els) return false;
    return Boolean(
      (this.els.rulesDialog && this.els.rulesDialog.open) ||
      (this.els.buffDialog && this.els.buffDialog.open) ||
      (this.els.overDialog && this.els.overDialog.open)
    );
  }

  _bindEvents() {
    watchReducedMotion((reduced) => this.renderer.setReducedMotion(reduced));

    // 对话框关闭按钮与 Safari closedby 兜底
    for (const dlg of [this.els.rulesDialog, this.els.buffDialog, this.els.overDialog]) {
      if (!dlg) continue;
      bindDialogFallback(dlg);
      dlg.querySelectorAll('[data-close-dialog]').forEach((btn) => {
        btn.addEventListener('click', () => closeDialog(dlg));
      });
    }

    // 防止用户直接关闭 3 选 1 祝福弹窗导致停留在 stage_clear 状态
    if (this.els.buffDialog) {
      this.els.buffDialog.addEventListener('close', () => {
        if (this.game.phase === 'stage_clear') {
          const first = this.game.pendingBuffChoices[0];
          this._applyBuffChoice(first ? first.id : BUFF_POOL[0].id);
        }
      });
    }

    // 模式切换
    for (const btn of this.els.modeBtns) {
      btn.addEventListener('click', () => {
        const mode = btn.dataset.mode;
        if (mode) this.startMode(mode);
      });
    }

    // 顶部操作按钮
    this.els.rulesBtn?.addEventListener('click', () => this._openRules());
    this._syncMuteBtn = bindMuteToggle(this.els.muteBtn, this.audio);
    this.els.restartBtn?.addEventListener('click', () => this.startMode(this.game.mode));
    this.els.hintBtn?.addEventListener('click', () => this._triggerManualHint());

    // 结算弹窗按钮
    this.els.overRetryBtn?.addEventListener('click', () => {
      closeDialog(this.els.overDialog);
      this.startMode(this.game.mode);
    });
    this.els.overSwitchBtn?.addEventListener('click', () => {
      closeDialog(this.els.overDialog);
      const nextMode = this.game.mode === 'blitz' ? 'campaign' : 'blitz';
      this.startMode(nextMode);
    });

    // 画布点击两格交换 + 拖拽滑动交换（统一 Pointer Events，桌面与触屏丝滑一致）
    this.canvas.addEventListener('pointerdown', (e) => this._onPointerDown(e));
    this.canvas.addEventListener('pointermove', (e) => this._onPointerMove(e));
    this.canvas.addEventListener('pointerup', (e) => this._onPointerUp(e));
    const cancel = e => {
      if (this.dragState?.pointerId === e.pointerId) this.dragState = null;
    };
    this.canvas.addEventListener('pointercancel', cancel);
    this.canvas.addEventListener('lostpointercapture', cancel);

    // 键盘快捷键与无障碍棋盘操控
    this.doc.addEventListener('keydown', (e) => this._onKeyDown(e));
  }

  _handleResize() {
    if (!this.canvas || !this.els?.boardFrame) return;
    const rect = this.els.boardFrame.getBoundingClientRect();
    const size = Math.max(260, Math.floor(Math.min(rect.width, rect.height || rect.width)));
    const dpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;
    this.renderer.resize(size, size, dpr);
    this.renderer.render();
  }

  startMode(mode = 'campaign') {
    this.renderer.clearAnimations();
    this.selected = null;
    this.cursor = null;
    this.dragState = null;
    this.activeHint = null;
    this.idleTimer = 0;
    this.runRecorded = false;
    this._lastGoalChipsKey = '';
    this._lastBuffsKey = '';
    this._lastCounterText = '';

    const snap = this.game.start({ mode });
    this.lastScoreShown = snap.score;
    this.renderer.setSelection(null);
    this.renderer.setCursor(null);
    this.renderer.setHint(null);
    this.renderer.setBoardState(snap.grid, snap.ice, { feverActive: snap.feverActive });

    // 更新 URL 查询参数（仅使用纯前端 query，保留每日/极速分享能力）
    if (typeof window !== 'undefined' && window.history && typeof window.history.replaceState === 'function') {
      try {
        const url = new URL(window.location.href);
        if (snap.mode === 'campaign') url.searchParams.delete('mode');
        else url.searchParams.set('mode', snap.mode);
        window.history.replaceState(null, '', url.pathname + url.search + url.hash);
      } catch {
        // 忽略受限环境下的 replaceState
      }
    }

    this._syncModeButtons();
    this._syncHud();

    if (snap.mode === 'blitz') {
      this._setTip('60 秒极速爽消！4 连以上或特效爆破自动 +2s，蓄满狂热条触发双倍得分！');
    } else if (snap.mode === 'daily') {
      this._setTip(`今日星阵种子已同步（${snap.seed.slice(-10)}），与全球玩家同盘冲击最高星能！`);
    } else {
      this._setTip('点击两格或直接滑动交换晶石；任意两颗特效晶可直接互换触发超能组合！');
    }
  }

  _syncModeButtons() {
    if (!this.els) return;
    for (const btn of this.els.modeBtns) {
      const active = btn.dataset.mode === this.game.mode;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-pressed', active ? 'true' : 'false');
    }
  }

  _setTip(msg) {
    if (this.els?.tipText) {
      this.els.tipText.textContent = msg;
    }
  }

  _toggleMute() {
    this.audio.toggleMute();
    this._syncMuteBtn?.();
  }

  _openRules() {
    if (!this.els?.rulesDialog) return;
    this.els.careerBestScore.textContent = this.career.bestScore.toLocaleString();
    this.els.careerBestStage.textContent = `第 ${this.career.bestStage || 0} 关`;
    this.els.careerBestBlitz.textContent = this.career.bestBlitz.toLocaleString();
    this.els.careerBestCombo.textContent = `×${this.career.bestCombo || 0}`;
    this.els.careerGames.textContent = `${this.career.gamesPlayed || 0} 局`;
    openDialog(this.els.rulesDialog);
  }

  _triggerManualHint() {
    if (this.game.phase !== 'playing' || this.renderer.isAnimating()) return;
    const options = this.game.findAllValidSwaps().slice(0, 3);
    if (!options.length) return;
    const index = this.activeHint ? ((this.activeHint.choiceIndex ?? -1) + 1) % options.length : 0;
    const best = { ...options[index], choiceIndex: index };
    this.selected = null;
    this.renderer.setSelection(null);
    this.activeHint = best;
    this.idleTimer = 0;
    this.renderer.setHint(best);
    this.audio.playHint();
    const direction = best.r1 === best.r2 ? '右' : '下';
    this._setTip(`方案 ${index + 1}/${options.length} · ${best.r1 + 1}行${best.c1 + 1}列向${direction} · ${best.reason}`);
  }

  _clearHint() {
    this.idleTimer = 0;
    if (this.activeHint) {
      this.activeHint = null;
      this.renderer.setHint(null);
    }
  }

  _canvasLocalPoint(e) {
    const rect = this.canvas.getBoundingClientRect();
    const scaleX = this.renderer.width / Math.max(1, rect.width);
    const scaleY = this.renderer.height / Math.max(1, rect.height);
    return {
      x: (e.clientX - rect.left) * scaleX,
      y: (e.clientY - rect.top) * scaleY,
    };
  }

  _onPointerDown(e) {
    if (this.dragState) return;
    if (this.game.phase !== 'playing' || this.renderer.isAnimating() || this._anyDialogOpen()) return;
    if (e.button !== undefined && e.button !== 0) return;

    const pt = this._canvasLocalPoint(e);
    const cell = this.renderer.localToCell(pt.x, pt.y);
    if (!cell) return;

    this._clearHint();
    this.cursor = null;
    this.renderer.setCursor(null);

    if (typeof this.canvas.setPointerCapture === 'function' && e.pointerId !== undefined) {
      try {
        this.canvas.setPointerCapture(e.pointerId);
      } catch {
        // 忽略捕获失败
      }
    }

    this.dragState = {
      r: cell.r,
      c: cell.c,
      clientX: e.clientX,
      clientY: e.clientY,
      pointerId: e.pointerId,
      swiped: false,
    };
  }

  _onPointerMove(e) {
    if (!this.dragState || this.dragState.swiped) return;
    if (this.dragState.pointerId !== undefined && e.pointerId !== this.dragState.pointerId) return;

    const dx = e.clientX - this.dragState.clientX;
    const dy = e.clientY - this.dragState.clientY;
    const rect = this.canvas.getBoundingClientRect();
    const cssCell = rect.width / GRID_SIZE;
    const threshold = Math.max(14, cssCell * 0.28);

    if (Math.hypot(dx, dy) < threshold) return;

    let dr = 0;
    let dc = 0;
    if (Math.abs(dx) >= Math.abs(dy)) dc = dx > 0 ? 1 : -1;
    else dr = dy > 0 ? 1 : -1;

    const nr = this.dragState.r + dr;
    const nc = this.dragState.c + dc;
    this.dragState.swiped = true;

    if (nr >= 0 && nr < GRID_SIZE && nc >= 0 && nc < GRID_SIZE) {
      this.selected = null;
      this.renderer.setSelection(null);
      this._attemptSwap(this.dragState.r, this.dragState.c, nr, nc);
    }
  }

  _onPointerUp(e) {
    if (!this.dragState || this.dragState.pointerId !== e.pointerId) return;
    const state = this.dragState;
    this.dragState = null;
    if (state.swiped) return;

    const pt = this._canvasLocalPoint(e);
    const cell = this.renderer.localToCell(pt.x, pt.y) || { r: state.r, c: state.c };
    this._handleCellClick(cell.r, cell.c);
  }

  _handleCellClick(r, c) {
    if (this.game.phase !== 'playing' || this.renderer.isAnimating()) return;

    if (!this.selected) {
      this.selected = { r, c };
      this.renderer.setSelection(this.selected);
      this.audio.playSelect();
      return;
    }

    if (this.selected.r === r && this.selected.c === c) {
      this.selected = null;
      this.renderer.setSelection(null);
      return;
    }

    const dist = Math.abs(this.selected.r - r) + Math.abs(this.selected.c - c);
    if (dist === 1) {
      const from = this.selected;
      this.selected = null;
      this.renderer.setSelection(null);
      this._attemptSwap(from.r, from.c, r, c);
    } else {
      this.selected = { r, c };
      this.renderer.setSelection(this.selected);
      this.audio.playSelect();
    }
  }

  _onKeyDown(e) {
    if (e.ctrlKey || e.metaKey || e.altKey || isImeEvent(e)) return;
    if (this._anyDialogOpen()) return;
    const key = e.key;
    const lower = key.toLowerCase();

    if (lower === 'h') {
      e.preventDefault();
      if (!e.repeat) this._triggerManualHint();
      return;
    }
    if (lower === 'm') {
      e.preventDefault();
      this._toggleMute();
      return;
    }
    if (lower === 'r') {
      e.preventDefault();
      this.startMode(this.game.mode);
      return;
    }

    // 键盘方向键 / WASD 棋盘无障碍操作
    const dirMap = {
      ArrowUp: [-1, 0],
      ArrowDown: [1, 0],
      ArrowLeft: [0, -1],
      ArrowRight: [0, 1],
      w: [-1, 0],
      s: [1, 0],
      a: [0, -1],
      d: [0, 1],
    };

    if (dirMap[key] || dirMap[lower]) {
      e.preventDefault();
      this._clearHint();
      const [dr, dc] = dirMap[key] || dirMap[lower];
      if (!this.cursor) {
        this.cursor = { r: 3, c: 3 };
        this.renderer.setCursor(this.cursor);
        return;
      }
      const nr = Math.max(0, Math.min(GRID_SIZE - 1, this.cursor.r + dr));
      const nc = Math.max(0, Math.min(GRID_SIZE - 1, this.cursor.c + dc));

      // 若已选中当前格，按方向键直接向该方向交换
      if (this.selected && this.selected.r === this.cursor.r && this.selected.c === this.cursor.c && (nr !== this.cursor.r || nc !== this.cursor.c)) {
        const from = this.selected;
        this.selected = null;
        this.cursor = { r: nr, c: nc };
        this.renderer.setSelection(null);
        this.renderer.setCursor(this.cursor);
        this._attemptSwap(from.r, from.c, nr, nc);
      } else {
        this.cursor = { r: nr, c: nc };
        this.renderer.setCursor(this.cursor);
      }
      return;
    }

    if (key === 'Enter' || key === ' ') {
      if (this.doc.activeElement === this.canvas || this.cursor) {
        e.preventDefault();
        const pos = this.cursor || { r: 3, c: 3 };
        this.cursor = pos;
        this.renderer.setCursor(pos);
        this._handleCellClick(pos.r, pos.c);
      }
    } else if (key === 'Escape') {
      this.selected = null;
      this.renderer.setSelection(null);
    }
  }

  _attemptSwap(r1, c1, r2, c2) {
    if (this.game.phase !== 'playing' || this.renderer.isAnimating()) return;
    this._clearHint();

    const prevScore = this.game.score;
    const res = this.game.swap(r1, c1, r2, c2);

    if (!res.ok) {
      if (res.reason === 'invalid_swap' && res.steps.length > 0) {
        this.audio.playInvalid();
        this._setTip('无效交换已自动回弹，不消耗步数！按 H 可查看最佳交换提示。');
        this.renderer.enqueueSteps(res.steps, {
          onComplete: () => {
            if (this.game.phase === 'gameover') {
              this._finalizeGameOver();
            }
          },
        });
      }
      return;
    }

    this.audio.playSwap();

    this.renderer.enqueueSteps(res.steps, {
      onStepStart: (step) => {
        if (step.type === 'combo_transform') {
          this.audio.playCore();
        } else if (step.type === 'clear') {
          const hasCore = (step.effects || []).some((fx) => fx.type === 'lightning' || fx.type === 'supernova_wipe');
          const hasBomb = (step.effects || []).some((fx) => fx.type === 'nova');
          const hasBeam = (step.effects || []).some((fx) => fx.type === 'beam_h' || fx.type === 'beam_v');
          if (hasCore) this.audio.playCore();
          else if (hasBomb) this.audio.playBomb();
          else if (hasBeam) this.audio.playBeam();
          else this.audio.playMatch(step.chain || 1, (step.cleared || []).length);

          if (step.feverTriggered) {
            this.audio.playFever();
            this._setTip('狂热能量已满！FEVER 2× 双倍星能开启并空降特效晶！');
          }
        } else if (step.type === 'shuffle') {
          this.audio.playShuffle();
          this._setTip('检测到棋盘无可消步，已自动触发金色星阵重排！');
        }
      },
      onComplete: () => {
        const snap = this.game.getSnapshot();
        this.renderer.setBoardState(snap.grid, snap.ice, { feverActive: snap.feverActive });
        this._syncHud(snap.score - prevScore);

        if (res.stageCleared) {
          this.audio.playStageClear();
          celebrate('milestone');
          this._openBuffDialog();
        } else if (res.gameOver || this.game.phase === 'gameover') {
          this._finalizeGameOver();
        } else if (res.maxChain >= 3) {
          this._setTip(`超爽 ${res.maxChain} 连瀑布暴击！本次共收获 +${res.totalScore} 星能！`);
        } else if (res.comboType) {
          this._setTip(`双特效超能联动引爆！本次狂斩 +${res.totalScore} 星能！`);
        }
      },
    });
  }

  _showScoreDelta(delta) {
    if (!this.els?.scoreDelta || delta <= 0) return;
    this.els.scoreDelta.textContent = `+${delta}`;
    this.els.scoreDelta.classList.remove('is-pop');
    // 强制重排以重新触发动画
    void this.els.scoreDelta.offsetWidth;
    this.els.scoreDelta.classList.add('is-pop');
    if (this.deltaTimer) clearTimeout(this.deltaTimer);
    this.deltaTimer = setTimeout(() => {
      if (this.els?.scoreDelta) this.els.scoreDelta.textContent = '';
    }, 900);
  }

  _syncHud(scoreDelta = 0) {
    if (!this.els) return;
    const g = this.game;

    this.els.scoreVal.textContent = g.score.toLocaleString();
    if (scoreDelta > 0) this._showScoreDelta(scoreDelta);

    const isBlitz = g.mode === 'blitz';
    const currentBest = isBlitz
      ? Math.max(this.career.bestBlitz, g.score)
      : Math.max(this.career.bestScore, g.score);
    this.els.bestLabel.textContent = isBlitz ? '极速纪录' : '最高纪录';
    this.els.bestVal.textContent = currentBest.toLocaleString();

    let isDanger = false;
    if (isBlitz) {
      this.els.primaryBadge.textContent = g.feverActive ? 'FEVER ×2 狂热中' : '极速狂热模式';
      this.els.primaryBadge.classList.toggle('is-fever', g.feverActive);
      this.els.primaryCounterLabel.textContent = '剩余时间';
      const counterText = `${g.timeRemaining.toFixed(1)}s`;
      if (counterText !== this._lastCounterText) {
        this._lastCounterText = counterText;
        this.els.primaryCounterVal.textContent = counterText;
      }
      isDanger = g.timeRemaining <= 10;
      this.els.primaryCounterVal.classList.toggle('is-danger', isDanger);

      const pct = Math.max(0, Math.min(100, (g.fever / FEVER_MAX) * 100));
      const pctRounded = Math.round(pct);
      this.els.progressFill.style.width = `${pct}%`;
      this.els.progressFill.classList.toggle('is-fever', g.feverActive);
      if (this.els.goalPct) {
        this.els.goalPct.textContent = g.feverActive ? '×2.0' : `${pctRounded}%`;
        this.els.goalPct.classList.toggle('is-fever', g.feverActive);
      }

      const feverSec = Math.ceil(g.feverTimer);
      const goalKey = `blitz|${g.feverActive ? 1 : 0}|${g.feverActive ? feverSec : pctRounded}|${g.blitzBonusTotal}`;
      if (goalKey !== this._lastGoalChipsKey) {
        this._lastGoalChipsKey = goalKey;
        const chips = [];
        const feverChip = this.doc.createElement('span');
        feverChip.className = `sm-goal-chip${g.feverActive ? ' is-done' : ''}`;
        feverChip.textContent = g.feverActive
          ? `⚡ 双倍狂热 ${feverSec}s`
          : `⚡ 狂热充能 ${pctRounded}%`;
        chips.push(feverChip);

        const bonusChip = this.doc.createElement('span');
        bonusChip.className = 'sm-goal-chip';
        bonusChip.textContent = `⏱ 累计加时 +${g.blitzBonusTotal}s`;
        chips.push(bonusChip);

        this.els.goalChips.replaceChildren(...chips);
      }
    } else {
      const modeTag = g.mode === 'daily' ? `每日同局 · 第 ${g.stage} 关` : `第 ${g.stage} 关`;
      this.els.primaryBadge.textContent = modeTag;
      this.els.primaryBadge.classList.remove('is-fever');
      this.els.primaryCounterLabel.textContent = '剩余步数';
      const counterText = `${g.movesRemaining}`;
      if (counterText !== this._lastCounterText) {
        this._lastCounterText = counterText;
        this.els.primaryCounterVal.textContent = counterText;
      }
      isDanger = g.movesRemaining <= 5;
      this.els.primaryCounterVal.classList.toggle('is-danger', isDanger);

      const stageNeed = Math.max(1, g.stageTargetScore - g.stageStartScore);
      const stageHave = Math.max(0, g.score - g.stageStartScore);
      const pct = Math.max(0, Math.min(100, (stageHave / stageNeed) * 100));
      this.els.progressFill.style.width = `${pct}%`;
      this.els.progressFill.classList.remove('is-fever');
      if (this.els.goalPct) {
        this.els.goalPct.textContent = `${Math.round(pct)}%`;
        this.els.goalPct.classList.remove('is-fever');
      }

      const iceLeft = g.getIceRemaining();
      const goalKey = `stage|${g.stage}|${g.score}|${g.stageTargetScore}|${iceLeft}|${g.goalGemColor}|${g.goalGemCollected}|${g.goalGemTarget}`;
      if (goalKey !== this._lastGoalChipsKey) {
        this._lastGoalChipsKey = goalKey;
        const chips = [];

        const scoreChip = this.doc.createElement('span');
        const scoreDone = g.score >= g.stageTargetScore;
        scoreChip.className = `sm-goal-chip${scoreDone ? ' is-done' : ''}`;
        scoreChip.textContent = `★ ${g.score.toLocaleString()}/${g.stageTargetScore.toLocaleString()}`;
        chips.push(scoreChip);

        const iceChip = this.doc.createElement('span');
        iceChip.className = `sm-goal-chip${iceLeft === 0 ? ' is-done' : ''}`;
        iceChip.textContent = iceLeft === 0 ? '❄ 破冰达成' : `❄ 冰晶剩 ${iceLeft}`;
        chips.push(iceChip);

        if (g.goalGemColor !== null) {
          const meta = GEM_TYPES[g.goalGemColor];
          const done = g.goalGemCollected >= g.goalGemTarget;
          const gemChip = this.doc.createElement('span');
          gemChip.className = `sm-goal-chip${done ? ' is-done' : ''}`;
          gemChip.style.setProperty('--chip-accent', meta.color);
          gemChip.textContent = `${GEM_SHAPE_GLYPHS[meta.id]} ${Math.min(g.goalGemCollected, g.goalGemTarget)}/${g.goalGemTarget}`;
          chips.push(gemChip);
        }

        this.els.goalChips.replaceChildren(...chips);
      }
    }

    this.els.primaryCounterCard?.classList.toggle('is-danger', isDanger);
    this.els.boardFrame?.classList.toggle('is-danger', isDanger);
    this.els.boardFrame?.classList.toggle('is-fever', Boolean(isBlitz && g.feverActive));

    // 最高连锁角标
    if (g.bestCombo >= 2) {
      this.els.comboBadge.hidden = false;
      this.els.comboBadge.textContent = `最高连消 ×${g.bestCombo}`;
    } else {
      this.els.comboBadge.hidden = true;
    }

    // 祝福徽章条（仅在祝福集合变动时重建 DOM）
    const buffsKey = g.activeBuffs.list.join(',');
    if (buffsKey !== this._lastBuffsKey) {
      this._lastBuffsKey = buffsKey;
      const buffCounts = new Map();
      for (const id of g.activeBuffs.list) {
        buffCounts.set(id, (buffCounts.get(id) || 0) + 1);
      }
      const buffNodes = [];
      for (const [id, count] of buffCounts.entries()) {
        const def = BUFF_POOL.find((b) => b.id === id);
        if (!def) continue;
        const chip = this.doc.createElement('span');
        chip.className = 'sm-buff-pill';
        chip.textContent = count > 1 ? `${def.icon} ${def.name} ×${count}` : `${def.icon} ${def.name}`;
        buffNodes.push(chip);
      }
      this.els.buffStrip.replaceChildren(...buffNodes);
      this.els.buffStrip.hidden = buffNodes.length === 0;
    }

    // 底部轻数据条
    this.els.bestComboFoot.textContent = `×${g.bestCombo}`;
    this.els.stageFoot.textContent = `${g.totalCleared} 颗`;
  }

  _openBuffDialog() {
    if (!this.els?.buffDialog) return;
    this.els.buffStageTitle.textContent = `第 ${this.game.stage} 关 晶穹贯通！`;
    this.els.buffBonusText.textContent = this.game.stageMoveBonus > 0
      ? `剩余步数折算奖励 +${this.game.stageMoveBonus.toLocaleString()} 星能！请选择 1 项爽消祝福进入第 ${this.game.stage + 1} 关：`
      : `目标全部达成！请选择 1 项爽消祝福进入第 ${this.game.stage + 1} 关：`;

    const cards = this.game.pendingBuffChoices.map((buff) => {
      const btn = this.doc.createElement('button');
      btn.type = 'button';
      btn.className = 'sm-buff-card';
      btn.addEventListener('click', () => {
        this._applyBuffChoice(buff.id);
        closeDialog(this.els.buffDialog);
      });

      const head = this.doc.createElement('div');
      head.className = 'sm-buff-card-head';

      const icon = this.doc.createElement('span');
      icon.className = 'sm-buff-icon';
      icon.setAttribute('aria-hidden', 'true');
      icon.textContent = buff.icon;

      const tag = this.doc.createElement('span');
      tag.className = 'sm-buff-tag';
      tag.textContent = buff.tag;

      head.append(icon, tag);

      const title = this.doc.createElement('strong');
      title.className = 'sm-buff-name';
      title.textContent = buff.name;

      const desc = this.doc.createElement('p');
      desc.className = 'sm-buff-desc';
      desc.textContent = buff.desc;

      btn.append(head, title, desc);
      return btn;
    });

    this.els.buffGrid.replaceChildren(...cards);
    openDialog(this.els.buffDialog);
  }

  _applyBuffChoice(buffId) {
    const res = this.game.chooseBuff(buffId);
    if (!res.ok) return;
    this.selected = null;
    this.activeHint = null;
    this.idleTimer = 0;
    this.renderer.setSelection(null);
    this.renderer.setHint(null);
    this.renderer.setBoardState(res.snapshot.grid, res.snapshot.ice, { feverActive: false });
    this._syncHud();
    this._setTip(`已装配祝福【${res.buff.name}】！第 ${res.stage} 关晶阵已就绪！`);
  }

  _finalizeGameOver() {
    if (this.runRecorded) return;
    this.runRecorded = true;
    this.audio.playGameOver();

    const { career, isNewBest } = recordRunResult(this.career, {
      mode: this.game.mode,
      score: this.game.score,
      stage: this.game.stage,
      bestCombo: this.game.bestCombo,
    });
    this.career = career;
    saveCareer(this.career);
    if (this.game.mode === 'daily') {
      const dateMatch = /(\d{4}-\d{2}-\d{2})$/.exec(this.game.seed || '');
      const dateKey = dateMatch ? dateMatch[1] : getDailyStampDateKey();
      recordDailyStamp('star-match', { dateKey, score: this.game.score, label: `${this.game.score} 分` });
    }
    this._syncHud();

    if (!this.els?.overDialog) return;
    const isBlitz = this.game.mode === 'blitz';
    const isDaily = this.game.mode === 'daily';

    this.els.overEyebrow.textContent = isBlitz
      ? 'BLITZ 60S · 极速结算'
      : isDaily
        ? 'DAILY CHALLENGE · 每日同局结算'
        : 'STAGE CAMPAIGN · 闯关结算';
    this.els.overTitle.textContent = isBlitz ? '60 秒极速收官' : '星轨步数耗尽';
    this.els.overScore.textContent = this.game.score.toLocaleString();
    this.els.overNewBest.hidden = !isNewBest;

    this.els.overStat1Label.textContent = isBlitz ? '累计加时' : '抵达关卡';
    this.els.overStat1Val.textContent = isBlitz ? `+${this.game.blitzBonusTotal}s` : `第 ${this.game.stage} 关`;
    this.els.overStat2Val.textContent = `×${this.game.bestCombo}`;
    this.els.overStat3Val.textContent = `${this.game.totalCleared}`;
    this.els.overSwitchBtn.textContent = isBlitz ? '切换闯关模式' : '挑战 60 秒极速';

    openDialog(this.els.overDialog);
  }

  _startLoop() {
    this._shell = createCanvasGame({
      canvas: this.canvas,
      resizeTarget: this.els.boardFrame,
      manageCanvasSize: false,
      onResize: () => this._handleResize(),
      onInputReset: () => {
        this.dragState = null;
      },
      isActive: () => this.game.phase === 'playing' && !this._anyDialogOpen(),
      onFrame: (dt) => {
        const modalOpen = this._anyDialogOpen();

        // 实时倒计时与狂热衰减（打开规则弹窗时自动暂停计时）
        if (this.game.phase === 'playing' && !modalOpen) {
          const tRes = this.game.tick(dt);
          if (tRes.changed) {
            this.renderer.feverActive = this.game.feverActive;
            this._syncHud();
          }
          if (tRes.gameOver && !this.renderer.isAnimating()) {
            this._finalizeGameOver();
          }

          // 4.5s 空闲智能微光提示
          if (!this.renderer.isAnimating() && !this.activeHint) {
            this.idleTimer += dt;
            if (this.idleTimer >= IDLE_HINT_SEC) {
              const best = this.game.findBestSwap();
              if (best) {
                this.activeHint = best;
                this.renderer.setHint(best);
              }
            }
          }
        } else if (this.game.phase === 'gameover' && !this.runRecorded && !this.renderer.isAnimating()) {
          this._finalizeGameOver();
        }

        this.renderer.step(dt);
        this.renderer.render();
      },
    });
  }
}

if (typeof window !== 'undefined' && typeof document !== 'undefined') {
  const boot = () => {
    window.__starMatchApp = new StarMatchApp(document);
  };
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot, { once: true });
  } else {
    boot();
  }
}
