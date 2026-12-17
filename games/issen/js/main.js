import { bindCombatControls } from './controls.js';
import { IssenAudio } from './audio.js';
import { BLESSING_MAP, getDailyDateKey } from './constants.js';
import { IssenWorld } from './engine.js';
import { IssenRenderer } from './render.js';
import { bindLanterns } from './lantern-view.js';
import { restoreTrial, validTrial } from './trial.js';
import { bindTactics } from './tactics-view.js';

const STORAGE_KEY = 'issen_records_v1';
const THEME_KEY = 'issen_theme';
const TRIAL_KEY = 'issen_trial_v1';

function loadTrial() {
  try {
    const data = JSON.parse(localStorage.getItem(TRIAL_KEY));
    if (validTrial(data)) return data;
  } catch { /* A blocked or malformed save must never prevent play. */ }
  return null;
}

function loadRecords() {
  const fallback = { bestScore: 0, bestWave: 1, bestCombo: 0, daily: {}, relaxed: {} };
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return fallback;
    return {
      bestScore: Number.isFinite(Number(parsed.bestScore)) ? Number(parsed.bestScore) : 0,
      bestWave: Math.max(1, Number.isFinite(Number(parsed.bestWave)) ? Number(parsed.bestWave) : 1),
      bestCombo: Number.isFinite(Number(parsed.bestCombo)) ? Number(parsed.bestCombo) : 0,
      daily: parsed.daily && typeof parsed.daily === 'object' ? parsed.daily : {},
      relaxed: parsed.relaxed && typeof parsed.relaxed === 'object' ? parsed.relaxed : {},
    };
  } catch {
    return fallback;
  }
}

function saveRecords(rec) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(rec));
  } catch {
    // ignore private browsing storage failures
  }
}

function createBlessingCardNode(b, idx, stackCount, onChoose, recommend) {
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'blessing-card';
  btn.dataset.blessingId = b.id;

  const head = document.createElement('div');
  head.className = 'blessing-head';

  const seal = document.createElement('span');
  seal.className = 'blessing-seal';
  seal.textContent = b.seal;

  const keyHint = document.createElement('span');
  keyHint.className = 'blessing-key';
  keyHint.textContent = recommend ? '推荐' : `[${idx + 1}]`;
  head.append(seal, keyHint);

  const nameEl = document.createElement('strong');
  nameEl.className = 'blessing-name';
  nameEl.textContent = `${b.name}${stackCount > 0 ? ' II' : ''}`;

  const descEl = document.createElement('p');
  descEl.className = 'blessing-desc';
  descEl.textContent = stackCount ? b.upgrade : b.desc;

  btn.append(head, nameEl, descEl);
  btn.addEventListener('click', () => onChoose(b.id));
  return btn;
}

export function bootIssen() {
  if (typeof document === 'undefined') return null;
  const canvas = document.getElementById('issen-canvas');
  if (!canvas) return null;

  const world = new IssenWorld();
  const renderer = new IssenRenderer(canvas);
  const audio = new IssenAudio();
  const records = loadRecords();
  let savedTrial = loadTrial();

  const els = {
    hud: document.getElementById('issen-hud'),
    hearts: document.getElementById('hud-hearts'),
    wave: document.getElementById('hud-wave'),
    score: document.getElementById('hud-score'),
    rankSeal: document.getElementById('hud-rank-seal'),
    combo: document.getElementById('hud-combo'),
    blessings: document.getElementById('hud-blessings'),
    banner: document.getElementById('wave-banner'),
    themeBtn: document.getElementById('btn-theme'),
    muteBtn: document.getElementById('btn-mute'),
    pauseBtn: document.getElementById('btn-pause'),
    titleOverlay: document.getElementById('overlay-title'),
    titleBest: document.getElementById('title-best'),
    startEndless: document.getElementById('btn-start-endless'),
    startPozhen: document.getElementById('btn-start-pozhen'),
    startPozhenDaily: document.getElementById('btn-start-pozhen-daily'),
    lanternBtn: document.getElementById('btn-lanterns'),
    backBtn: document.getElementById('btn-back'),
    continueBtn: document.getElementById('btn-continue'),
    advice: document.getElementById('go-advice'),
    startDaily: document.getElementById('btn-start-daily'),
    blessingOverlay: document.getElementById('overlay-blessing'),
    blessingCards: document.getElementById('blessing-cards'),
    bankBtn: document.getElementById('btn-bank-trial'),
    pressOn: document.getElementById('btn-press-on'),
    later: document.getElementById('btn-store-trial'),
    pauseOverlay: document.getElementById('overlay-pause'),
    resumeBtn: document.getElementById('btn-resume'),
    restartPauseBtn: document.getElementById('btn-restart-pause'),
    gameoverOverlay: document.getElementById('overlay-gameover'),
    goModeLabel: document.getElementById('go-mode-label'),
    goRank: document.getElementById('go-rank'),
    goScore: document.getElementById('go-score'),
    goNewBest: document.getElementById('go-new-best'),
    goWave: document.getElementById('go-wave'),
    goCombo: document.getElementById('go-combo'),
    goParries: document.getElementById('go-parries'),
    retryBtn: document.getElementById('btn-retry'),
    switchDailyBtn: document.getElementById('btn-switch-daily'),
  };

  const controls = bindCombatControls(canvas, world, renderer, () => audio.unlock());
  const garden = bindLanterns(audio, renderer.reduceMotion, (action) => {
    if (action === 'practice') {
      setPace(true);
      startMode('endless', true);
    } else toTitle();
  });
  const pozhen = bindTactics(audio, renderer.reduceMotion, () => toTitle());
  const guide = document.getElementById('run-guide');
  const charges = document.getElementById('charge-meter');
  const focus = document.getElementById('focus-meter');
  const paceSettings = document.querySelectorAll('.pace-setting input');
  let relaxed = false;
  try { relaxed = localStorage.getItem('issen_relaxed') === 'true'; } catch { /* session only */ }
  const onPace = event => setPace(event.target.checked);
  function setPace(slow) {
    relaxed = slow;
    world.setRelaxed(relaxed);
    syncTrial();
    try { localStorage.setItem('issen_relaxed', String(relaxed)); } catch { /* session only */ }
    syncTitleRecords();
  }
  let lastHeartsKey = '';
  let lastBlessingsKey = '';
  let lastStatsKey = '';
  let lastBannerText = '';
  let lastBannerHidden = true;
  let lastState = '';
  let recordUpdatedForRun = false;
  let rafId = null;
  let lastTs = performance.now();
  let destroyed = false;

  const isLoopActive = () =>
    !destroyed &&
    !document.hidden &&
    world.state === 'playing';

  const syncAudioSuspension = () => {
    const shouldSuspend = Boolean(document.hidden || world.state === 'paused' || world.state === 'gameover');
    audio.setSuspended(shouldSuspend);
  };

  const renderStaticFrame = () => {
    if (destroyed) return;
    if (world.state === 'lanterns') garden.paint();
    else if (world.state === 'pozhen') pozhen.paint();
    else if (world.state !== 'title') renderer.render(world);
    syncOverlays();
    syncHud();
  };

  const ensureLoop = () => {
    syncAudioSuspension();
    if (!isLoopActive()) {
      if (rafId !== null) {
        cancelAnimationFrame(rafId);
        rafId = null;
      }
      renderStaticFrame();
      return;
    }
    if (rafId === null) {
      lastTs = performance.now();
      rafId = requestAnimationFrame(loop);
    }
  };

  const applyTheme = (id, persist = true) => {
    const valid = id === 'paper' ? 'paper' : 'ink';
    document.body.dataset.theme = valid;
    renderer.setTheme(valid);
    pozhen.setTheme(valid);
    if (els.themeBtn) els.themeBtn.textContent = valid === 'paper' ? '宣纸' : '墨金';
    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) metaTheme.setAttribute('content', valid === 'paper' ? '#f2ece0' : '#0c0d11');
    if (persist) {
      try {
        localStorage.setItem(THEME_KEY, valid);
      } catch {
        // ignore
      }
    }
    if (world.state === 'lanterns') garden.paint();
    else if (world.state === 'pozhen') pozhen.paint();
    else if (!isLoopActive() && world.state !== 'title') renderer.render(world);
  };

  const urlParams = new URLSearchParams(window.location?.search || '');
  const qTheme = urlParams.get('theme');
  const savedTheme = (() => {
    try {
      return localStorage.getItem(THEME_KEY) || 'ink';
    } catch {
      return 'ink';
    }
  })();
  applyTheme(qTheme === 'paper' || qTheme === 'ink' ? qTheme : savedTheme, false);

  const syncTitleRecords = () => {
    if (!els.titleBest) return;
    if (els.startEndless) els.startEndless.textContent = savedTrial ? '继续试炼' : '无尽试炼';
    const pzRec = pozhen.getRecords();
    const parts = [];
    if (pzRec.bestScore > 0) {
      parts.push(`破阵最高 ${pzRec.bestScore.toLocaleString()} · 第 ${pzRec.bestWave} 阵 · 单刀 ×${pzRec.bestSingle}`);
    }
    const pzDaily = pzRec.daily?.[getDailyDateKey()]?.score;
    if (Number.isSafeInteger(pzDaily) && pzDaily > 0) {
      parts.push(`今日破阵 ${pzDaily.toLocaleString()}`);
    }
    els.titleBest.textContent = parts.length > 0
      ? parts.join('　')
      : '零倒计时 · 悬停即看精确斩杀与连锁预览 · 每阵可免费回溯 1 次。';
  };

  function syncTrial() {
    if (world.mode !== 'endless' || world.state === 'title' || world.state === 'lanterns' || world.state === 'pozhen') return;
    const trial = world.state === 'gameover' ? null : world.trial;
    if (trial === savedTrial) return;
    savedTrial = trial;
    try {
      if (trial) localStorage.setItem(TRIAL_KEY, JSON.stringify(trial));
      else localStorage.removeItem(TRIAL_KEY);
    } catch { /* The slot is still available in this tab. */ }
    syncTitleRecords();
  }

  const handleChooseBlessing = (id) => {
    audio.unlock();
    if (world.chooseBlessing(id)) {
      syncOverlays();
      syncHud();
      ensureLoop();
    }
  };

  const syncBlessingCards = () => {
    if (!els.blessingCards) return;
    els.later.hidden = world.mode !== 'endless';
    els.later.textContent = world.atMilestone ? '稍后再选' : '稍后再选，回到标题';
    els.bankBtn.hidden = !world.atMilestone;
    els.pressOn.hidden = Boolean(world.blessingChoices.length);
    document.getElementById('blessing-heading').textContent = !els.pressOn.hidden ? '剑意已满，去留由你' :
      world.atMilestone ? '选一种能力再战五阵' : '选一种本局能力';
    const milestone = world.wave % 5 === 0;
    document.getElementById('blessing-progress').textContent = milestone
      ? '已破 ' + world.wave + ' 阵 · ' + world.score.toLocaleString() + ' 分'
      : '第 ' + world.wave + ' 阵已破 · 选好后继续';
    const nodes = world.blessingChoices.map((b, idx) =>
      createBlessingCardNode(b, idx, world.getBlessing(b.id), handleChooseBlessing,
        !idx && world.mode === 'endless' && (world.wave === 2 || world.wave === 4))
    );
    els.blessingCards.replaceChildren(...nodes);
  };

  const syncOverlays = () => {
    syncTrial();
    if (world.state === lastState) return;
    const prevState = lastState;
    lastState = world.state;

    const isModal = world.state === 'blessing' || world.state === 'paused' || world.state === 'gameover';
    document.body.dataset.state = world.state;
    const inGarden = world.state === 'lanterns';
    const inPozhen = world.state === 'pozhen';
    if (prevState === 'lanterns' && !inGarden) garden.stop();
    if (prevState === 'pozhen' && !inPozhen) {
      pozhen.stop();
      syncTitleRecords();
    }
    els.backBtn.setAttribute('aria-label', inGarden || inPozhen ? '回到标题' : '返回作品库');
    els.backBtn.title = els.backBtn.getAttribute('aria-label');
    if (world.state !== 'playing') controls.cancel();
    canvas.inert = isModal || inGarden || inPozhen || world.state === 'title';
    if (els.hud) els.hud.inert = isModal;

    els.titleOverlay?.classList.toggle('is-hidden', world.state !== 'title');
    els.titleOverlay?.setAttribute('aria-hidden', String(world.state !== 'title'));
    els.blessingOverlay?.classList.toggle('is-hidden', world.state !== 'blessing');
    els.blessingOverlay?.setAttribute('aria-hidden', String(world.state !== 'blessing'));
    els.pauseOverlay?.classList.toggle('is-hidden', world.state !== 'paused');
    els.pauseOverlay?.setAttribute('aria-hidden', String(world.state !== 'paused'));
    els.gameoverOverlay?.classList.toggle('is-hidden', world.state !== 'gameover');
    els.gameoverOverlay?.setAttribute('aria-hidden', String(world.state !== 'gameover'));
    for (const input of paceSettings) {
      if (input.parentElement.id === 'title-pace') {
        input.parentElement.hidden = true;
      } else {
        input.parentElement.hidden = world.mode !== 'endless';
      }
      input.checked = relaxed;
    }

    if (world.state === 'blessing') {
      syncBlessingCards();
      (els.blessingCards.querySelector('button') || els.pressOn).focus({ preventScroll: true });
    } else if (world.state === 'paused') {
      document.getElementById('pause-to-title').textContent = savedTrial && world.mode === 'endless'
        ? '保留本阵，回标题' : '回到标题';
      els.resumeBtn?.focus?.();
    } else if (world.state === 'gameover') {
      let isNewBest = false;
      if (!recordUpdatedForRun) {
        recordUpdatedForRun = true;
        if (world.mode === 'daily') {
          records.daily = records.daily || {};
          const prev = records.daily[world.dailyKey]?.score || 0;
          if (world.score > prev) {
            records.daily[world.dailyKey] = { score: world.score, wave: world.wave };
            isNewBest = true;
          }
        } else {
          const best = world.usedRelaxed ? records.relaxed : records;
          if (world.score > (best.bestScore || 0)) {
            best.bestScore = world.score;
            isNewBest = true;
          }
          best.bestWave = Math.max(best.bestWave || 1, world.wave);
          best.bestCombo = Math.max(best.bestCombo || 0, world.maxCombo);
        }
        saveRecords(records);
        syncTitleRecords();
      }

      if (els.goModeLabel) {
        els.goModeLabel.textContent = world.banked ? '凯旋 · ' + world.wave + ' 阵全胜' + (world.usedRelaxed ? ' · 慢速' : '') :
          world.mode === 'daily' ? `每日一闪 · ${world.dailyKey}` :
          world.usedRelaxed ? '无尽试炼 · 慢速' : '无尽试炼 · 终局印记';
      }
      if (els.goRank) els.goRank.textContent = world.getRank();
      if (els.goScore) els.goScore.textContent = world.score.toLocaleString();
      if (els.goWave) els.goWave.textContent = `第 ${world.wave} 阵`;
      if (els.goCombo) els.goCombo.textContent = `×${world.maxCombo}`;
      if (els.goParries) els.goParries.textContent = String(world.parries);
      els.goNewBest?.classList.toggle('is-hidden', !isNewBest);
      if (els.switchDailyBtn) {
        els.switchDailyBtn.textContent = world.mode === 'daily' ? '无尽试炼' : '每日一闪';
      }
      els.advice.textContent = world.banked
        ? '击破 ' + (world.wave / 5) + ' 只鬼面 · 余 ' + world.player.hp + ' 格生命'
        : world.lastHurt;
      els.continueBtn.hidden = !world.canResumeRun;
      els.retryBtn.classList.toggle('btn-brass', !world.canResumeRun);
      els.retryBtn.classList.toggle('btn-ink', world.canResumeRun);
      (world.canResumeRun ? els.continueBtn : els.retryBtn).focus();
    } else if (world.state === 'title' && prevState === 'lanterns') {
      els.lanternBtn.focus({ preventScroll: true });
    } else if (prevState === 'blessing' || prevState === 'paused' || prevState === 'gameover') {
      if (world.state === 'title') els.startEndless.focus();
      else canvas.focus({ preventScroll: true });
    }

    syncAudioSuspension();
  };

  const syncHud = () => {
    const player = world.player;
    if (charges.childElementCount !== player.maxCharges) {
      charges.replaceChildren(...Array.from({ length: player.maxCharges }, () => document.createElement('i')));
    }
    for (let i = 0; i < player.maxCharges; i++) {
      const fraction = i < player.charges ? 1 : i === player.charges ? player.chargeProgress : 0;
      const level = Math.round(fraction * 100) + '%';
      const style = charges.children[i].style;
      if (style.getPropertyValue('--fill') !== level) style.setProperty('--fill', level);
    }
    const remaining = player.focus / player.maxFocus;
    if (focus.value !== remaining) focus.value = remaining;
    let text = world.hintTime > 0 ? world.hint : '';
    if (world.awaitingInput) {
      if (world.mode === 'daily') text = '每日一闪 · 点红圈出击，按住可放慢时间';
      else if (!text) text = '准备好后，点一个目标继续。';
    }
    const hidden = !text || world.state !== 'playing';
    if (guide.hidden !== hidden) guide.hidden = hidden;
    if (!hidden && guide.textContent !== text) guide.textContent = text;
    const heartsKey = `${world.player.hp}/${world.player.maxHp}`;
    if (heartsKey !== lastHeartsKey && els.hearts) {
      lastHeartsKey = heartsKey;
      const seals = [];
      for (let i = 0; i < world.player.maxHp; i++) {
        const s = document.createElement('span');
        s.className = `hp-seal${i < world.player.hp ? '' : ' is-lost'}`;
        seals.push(s);
      }
      els.hearts.replaceChildren(...seals);
    }

    const blessingsKey = Object.entries(world.blessings)
      .filter(([, count]) => count > 0)
      .map(([id, c]) => `${id}:${c}`)
      .join(',');
    if (blessingsKey !== lastBlessingsKey && els.blessings) {
      lastBlessingsKey = blessingsKey;
      const pips = [];
      for (const [id, count] of Object.entries(world.blessings)) {
        if (count <= 0) continue;
        const def = BLESSING_MAP[id];
        if (!def) continue;
        const pip = document.createElement('span');
        pip.className = 'blessing-pip';
        pip.textContent = def.seal;
        pip.title = `${def.name}${count > 1 ? ' II' : ''}：${def.desc}`;
        pips.push(pip);
      }
      els.blessings.replaceChildren(...pips);
    }

    const statsKey = `${world.wave}|${world.score}|${world.combo}|${world.relaxed}`;
    if (statsKey !== lastStatsKey) {
      lastStatsKey = statsKey;
      if (els.wave) {
        els.wave.textContent = world.wave % 5 === 0 ? `第 ${world.wave} 阵 · 鬼面` : `第 ${world.wave} 阵`;
        if (world.relaxed) els.wave.textContent += ' · 慢速';
      }
      if (els.score) {
        const score = world.score.toLocaleString();
        els.score.textContent = world.score >= 1000000 && window.innerWidth < 390
          ? Math.floor(world.score / 10000) + ' 万' : score;
        els.score.setAttribute('aria-label', score + ' 分');
      }
      const comboRank = world.getComboRank();
      if (els.rankSeal) {
        els.rankSeal.textContent = comboRank.kanji;
        els.rankSeal.title = comboRank.label;
        els.rankSeal.classList.toggle('is-hidden', world.combo < 2);
      }
      if (els.combo) {
        els.combo.textContent =
          world.combo >= 3 ? `×${world.combo} · ${comboRank.label}` : `×${world.combo} 连斩`;
        els.combo.classList.toggle('is-hidden', world.combo < 2);
      }
    }

    if (els.banner) {
      const hidden = !(world.wave > 1 && world.waveBannerTimer > 0 && world.state === 'playing' && !world.awaitingInput);
      if (!hidden) {
        const isBoss = world.wave % 5 === 0;
        const text = isBoss
          ? `第 ${world.wave} 阵 · 机巧鬼面现身`
          : `第 ${world.wave} 阵`;
        if (text !== lastBannerText) {
          lastBannerText = text;
          els.banner.textContent = text;
        }
      }
      if (hidden !== lastBannerHidden) {
        lastBannerHidden = hidden;
        els.banner.classList.toggle('is-hidden', hidden);
      }
    }
  };

  const startMode = (mode, resume = false) => {
    audio.unlock();
    recordUpdatedForRun = false;
    controls.cancel();
    if (mode === 'pozhen' || mode === 'pozhen-daily') {
      world.state = 'pozhen';
      world.awaitingInput = false;
      syncOverlays();
      pozhen.start(mode === 'pozhen-daily' ? 'daily' : 'endless');
      ensureLoop();
      return;
    }
    if (mode === 'lanterns' || mode === 'garden-today' || mode === 'seasons') {
      world.state = 'lanterns';
      world.awaitingInput = false;
      syncOverlays();
      garden.start(mode === 'garden-today' ? 'today' : mode === 'seasons' ? 'seasons' : 'story');
      ensureLoop();
      return;
    }
    renderer.resize(world);
    if (mode === 'endless' && resume && restoreTrial(world, savedTrial)) world.setRelaxed(relaxed);
    else world.startRun({ mode, dailyKey: getDailyDateKey(), waitForInput: true, relaxed });
    syncOverlays();
    if (world.state === 'playing') canvas.focus({ preventScroll: true });
    syncHud();
    ensureLoop();
  };

  const toTitle = () => {
    world.state = 'title';
    world.awaitingInput = false;
    audio.setBulletTime(false);
    ensureLoop();
  };

  const pauseActiveRun = () => {
    controls.cancel();
    if (world.state === 'playing') {
      audio.setBulletTime(false);
      world.state = 'paused';
      syncOverlays();
      ensureLoop();
    }
  };

  const togglePause = () => {
    audio.unlock();
    if (world.state === 'playing') {
      pauseActiveRun();
    } else if (world.resumeFromPause()) {
      syncOverlays();
      ensureLoop();
    }
  };

  const toggleMute = () => {
    audio.setMuted(!audio.muted);
    if (!audio.muted) audio.unlock();
    els.muteBtn?.classList.toggle('is-muted', audio.muted);
    els.muteBtn?.setAttribute('aria-pressed', String(audio.muted));
    try { localStorage.setItem('issen_muted', String(audio.muted)); } catch { /* private mode */ }
  };

  const onStartPozhen = () => startMode('pozhen');
  const onStartPozhenDaily = () => startMode('pozhen-daily');
  const onGarden = () => startMode('lanterns');
  const onBack = e => {
    if (world.state !== 'lanterns' && world.state !== 'pozhen') return;
    e.preventDefault();
    toTitle();
  };
  const onContinue = () => {
    if (!world.resumeRun()) return;
    recordUpdatedForRun = false;
    syncOverlays();
    syncHud();
    ensureLoop();
  };
  const onMilestone = e => {
    audio.unlock();
    const changed = e.currentTarget === els.bankBtn ? world.bankTrial() : world.continueTrial();
    if (!changed) return;
    syncOverlays();
    syncHud();
    ensureLoop();
  };
  const onStartEndless = () => startMode('endless', true);
  const onStartDaily = () => startMode('daily');
  const onRestart = () => startMode(world.mode);
  const onSwitchDaily = () => startMode(world.mode === 'daily' ? 'endless' : 'daily', true);
  const onToggleTheme = () => applyTheme(renderer.themeId === 'ink' ? 'paper' : 'ink');

  const onKeyDown = (e) => {
    if (e.repeat || e.metaKey || e.ctrlKey || e.altKey) return;
    const k = String(e.key || '').toLowerCase();
    if (k === 't') {
      onToggleTheme();
      return;
    }
    if (k === 'm') {
      toggleMute();
      return;
    }
    if (world.state === 'pozhen' && pozhen.active) {
      if (k === ' ' && !e.target?.closest?.('button, a')) e.preventDefault();
      if (pozhen.handleKey(k)) return;
    }
    if (world.state === 'lanterns' && k === 'escape' && !document.querySelector('dialog[open]')) {
      toTitle();
      return;
    }
    if (k === 'p' || k === 'escape') {
      togglePause();
    } else if (k === 'r' && (world.state === 'gameover' || world.state === 'paused')) {
      startMode(world.mode);
    } else if (
      (k === ' ' || k === 'enter') &&
      world.state === 'title' &&
      !e.target?.closest?.('button, a, input, select, textarea, [tabindex]')
    ) {
      e.preventDefault();
      startMode('pozhen');
    } else if ((k === '1' || k === '2' || k === '3') && world.state === 'blessing') {
      const idx = Number(k) - 1;
      const choice = world.blessingChoices[idx];
      if (choice) handleChooseBlessing(choice.id);
    }
  };

  const onResize = () => {
    if (world.state === 'lanterns' || world.state === 'pozhen') return;
    lastStatsKey = '';
    renderer.resize(world);
    if (!isLoopActive() && world.state !== 'title') renderer.render(world);
  };

  const onVisibilityChange = () => {
    if (document.hidden) {
      pauseActiveRun();
      syncAudioSuspension();
    } else {
      ensureLoop();
    }
  };

  const onWindowBlur = () => {
    pauseActiveRun();
  };

  const returns = document.querySelectorAll('.to-title');
  try { if (localStorage.getItem('issen_muted') === 'true') toggleMute(); } catch { /* private mode */ }
  els.backBtn.addEventListener('click', onBack);
  els.startPozhen?.addEventListener('click', onStartPozhen);
  els.startPozhenDaily?.addEventListener('click', onStartPozhenDaily);
  els.lanternBtn.addEventListener('click', onGarden);
  els.continueBtn.addEventListener('click', onContinue);
  els.bankBtn.addEventListener('click', onMilestone);
  els.pressOn.addEventListener('click', onMilestone);
  returns.forEach(btn => btn.addEventListener('click', toTitle));
  els.startEndless?.addEventListener('click', onStartEndless);
  els.startDaily?.addEventListener('click', onStartDaily);
  els.resumeBtn?.addEventListener('click', togglePause);
  els.restartPauseBtn?.addEventListener('click', onRestart);
  els.retryBtn?.addEventListener('click', onRestart);
  els.switchDailyBtn?.addEventListener('click', onSwitchDaily);
  els.themeBtn?.addEventListener('click', onToggleTheme);
  els.muteBtn?.addEventListener('click', toggleMute);
  els.pauseBtn?.addEventListener('click', togglePause);
  paceSettings.forEach(input => input.addEventListener('change', onPace));
  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('resize', onResize);
  window.addEventListener('blur', onWindowBlur);
  document.addEventListener('visibilitychange', onVisibilityChange);

  renderer.resize(world);
  syncTitleRecords();

  const qMode = urlParams.get('mode');
  if (qMode === 'pozhen') {
    startMode('pozhen');
  } else if (qMode === 'pozhen-daily') {
    startMode('pozhen-daily');
  } else if (qMode === 'garden-today') {
    startMode('garden-today');
  } else if (qMode === 'seasons') {
    startMode('seasons');
  } else if (qMode === 'lanterns') {
    onGarden();
  } else if (qMode === 'daily') {
    startMode('daily');
  } else if (urlParams.get('play') === '1') {
    onStartEndless();
  }

  function drainAudioEvents() {
    for (const ev of world.drainEvents()) {
      if (ev.type === 'bullet_time') audio.playBulletTimeEnter();
      else if (ev.type === 'perfect_iai') audio.playPerfectIaiGlint();
      else if (ev.type === 'finisher') audio.playFinisher();
      else if (ev.type === 'slash') audio.playSlash(ev);
      else if (ev.type === 'wave') {
        if (ev.boss) audio.playWaveGong();
        else audio.playHyoshigi();
      } else if (ev.type === 'clang') audio.playClang();
      else if (ev.type === 'hurt') audio.playHurt();
    }
  }

  function loop(now) {
    rafId = null;
    if (!isLoopActive()) return;

    const dt = Math.min(0.05, Math.max(0.001, (now - lastTs) * 0.001));
    lastTs = now;

    controls.track();
    world.step(dt);
    if (!world.aim.active || world.player.focus <= 0) audio.setBulletTime(false);
    drainAudioEvents();
    renderer.render(world);
    syncOverlays();
    syncHud();

    if (isLoopActive()) {
      rafId = requestAnimationFrame(loop);
    }
  }

  ensureLoop();

  const destroy = () => {
    if (destroyed) return;
    destroyed = true;
    if (rafId !== null) {
      cancelAnimationFrame(rafId);
      rafId = null;
    }
    controls.destroy();
    garden.destroy();
    pozhen.destroy();
    els.backBtn.removeEventListener('click', onBack);
    els.startPozhen?.removeEventListener('click', onStartPozhen);
    els.startPozhenDaily?.removeEventListener('click', onStartPozhenDaily);
    els.lanternBtn.removeEventListener('click', onGarden);
    els.continueBtn.removeEventListener('click', onContinue);
    els.bankBtn.removeEventListener('click', onMilestone);
    els.pressOn.removeEventListener('click', onMilestone);
    returns.forEach(btn => btn.removeEventListener('click', toTitle));
    els.startEndless?.removeEventListener('click', onStartEndless);
    els.startDaily?.removeEventListener('click', onStartDaily);
    els.resumeBtn?.removeEventListener('click', togglePause);
    els.restartPauseBtn?.removeEventListener('click', onRestart);
    els.retryBtn?.removeEventListener('click', onRestart);
    els.switchDailyBtn?.removeEventListener('click', onSwitchDaily);
    els.themeBtn?.removeEventListener('click', onToggleTheme);
    els.muteBtn?.removeEventListener('click', toggleMute);
    els.pauseBtn?.removeEventListener('click', togglePause);
    paceSettings.forEach(input => input.removeEventListener('change', onPace));
    window.removeEventListener('keydown', onKeyDown);
    window.removeEventListener('resize', onResize);
    window.removeEventListener('blur', onWindowBlur);
    document.removeEventListener('visibilitychange', onVisibilityChange);
    audio.dispose();
  };

  window.__ISSEN__ = { world, renderer, garden, pozhen, startMode, destroy };
  return { world, renderer, pozhen, startMode, destroy };
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', bootIssen, { once: true });
  } else {
    bootIssen();
  }
}

if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator && typeof window !== 'undefined') {
  window.addEventListener('load', () => {
    if (/^https?:$/.test(window.location?.protocol || '')) {
      navigator.serviceWorker.register('./sw.js').catch(() => {});
    }
  });
}
