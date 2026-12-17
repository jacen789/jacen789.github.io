import { COURTS, LanternJourney, SEASON_COURTS, dailyCourt, describeMove, minimumSteps } from './lanterns.js';
import { getDailyDateKey } from './constants.js';
import { bindLampInput } from './lantern-input.js';
import { createAmbientPool, lanternLayout, paintCourt, paintScroll } from './lantern-art.js';

const STORAGE = 'issen_lanterns_v1';
const SEASONS = 'issen_seasons_v1';
const TODAY = 'issen_lantern_day_v1';
const DAILY_LOG = 'issen_daily_log_v1';

function readJson(key) {
  try { return JSON.parse(localStorage.getItem(key)); }
  catch { return null; }
}

function writeJson(key, value) {
  try { localStorage.setItem(key, JSON.stringify(value)); }
  catch { /* session only */ }
}

function loadJourney(kind, date) {
  if (kind === 'today') {
    const data = readJson(TODAY);
    return new LanternJourney(data?.date === date ? data : null, [dailyCourt(date)]);
  }
  if (kind === 'seasons') return new LanternJourney(readJson(SEASONS), SEASON_COURTS);
  return new LanternJourney(readJson(STORAGE), COURTS);
}

function loadDailyLog() {
  const raw = readJson(DAILY_LOG);
  if (!Array.isArray(raw)) return [];
  return raw.filter(d => typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d)).slice(-60);
}

function installLightDismiss(dialog, signal) {
  if (!dialog || typeof HTMLDialogElement === 'undefined' || 'closedBy' in HTMLDialogElement.prototype) return;
  dialog.addEventListener('click', (event) => {
    if (event.target !== dialog) return;
    const r = dialog.getBoundingClientRect();
    const inside = r.top <= event.clientY && event.clientY <= r.bottom &&
      r.left <= event.clientX && event.clientX <= r.right;
    if (!inside) dialog.close();
  }, { signal });
}

export function bindLanterns(audio, reduceMotion, onFinish) {
  const byId = id => document.getElementById(id);
  const root = byId('lanterns');
  const launch = byId('btn-lanterns');
  const canvas = byId('garden-art');
  const ctx = canvas.getContext('2d');
  const targets = byId('garden-targets');
  const menu = byId('garden-map');
  const gift = byId('garden-gift');
  const scroll = byId('garden-scroll');
  const next = byId('garden-next');
  const tip = byId('garden-tip');
  const title = byId('garden-choose');
  const pipsEl = byId('garden-pips');
  const verseEl = byId('garden-verse');
  const undo = byId('garden-undo');
  const reset = byId('garden-reset');
  const saveCardBtn = byId('garden-card');
  const copyGiftBtn = byId('garden-copy');
  const giftSeasonsBtn = byId('gift-seasons');
  const diaryEl = byId('garden-diary');

  const story = loadJourney('story');
  const seasons = loadJourney('seasons');
  let today;
  let dailyLog = loadDailyLog();
  let chapter = 'story'; // 'story' | 'seasons' | 'today'
  let mapChapter = 'story'; // 'story' | 'seasons'
  let journey = story;
  const pool = createAmbientPool();

  function daily() {
    const date = getDailyDateKey();
    if (today?.court.date !== date) today = loadJourney('today', date);
    return today;
  }

  const abort = new AbortController();
  const listen = (el, event, fn, options) => el?.addEventListener(event, fn, { ...options, signal: abort.signal });
  let action = null;
  let solvedAt = 0;
  let focusId = 0;
  let lastHoverId = 0;
  let hintId = 0;
  let layout = null;
  let frame = null;
  let buttonList = [];
  let giftContext = null;

  function caption() {
    const storyDone = story.best.every(Boolean);
    const seasonsDone = seasons.best.every(Boolean);
    launch.textContent = storyDone && seasonsDone ? '四季灯火' :
      storyDone ? '四季别院' :
      story.index || story.path.length ? '继续点灯' : '月下点灯';
  }
  caption();

  function needsLoop() {
    if (root.hidden || !layout || document.hidden) return false;
    if (!reduceMotion) return true;
    return Boolean(action && performance.now() < action.time + 1300);
  }

  function paint(now = performance.now()) {
    if (frame !== null) {
      cancelAnimationFrame(frame);
      frame = null;
    }
    if (root.hidden || !layout) return;
    if (action && now >= action.time + 1400) action = null;
    const target = focusId || hintId;
    paintCourt(ctx, journey, layout, document.body.dataset.theme, target, action, now, {
      reduced: reduceMotion,
      hintId,
      pool,
      solvedAt,
    });
    if (needsLoop()) frame = requestAnimationFrame(paint);
  }

  function resize() {
    if (root.hidden) return;
    const w = canvas.clientWidth, h = canvas.clientHeight;
    if (!w || !h) return;
    const dpr = Math.min(devicePixelRatio || 1, 2);
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    layout = lanternLayout(journey.court.points, w, h);
    for (const btn of buttonList) {
      const { x, y } = layout.points[btn.value];
      btn.style.left = x + 'px';
      btn.style.top = y + 'px';
      btn.style.width = btn.style.height = Math.max(48, 58 * layout.size) + 'px';
    }
    paint();
  }

  const observer = new ResizeObserver(resize);
  observer.observe(canvas);

  function advice() {
    if (journey.solved) {
      const par = journey.plan.par;
      if (chapter === 'story' && journey.index === COURTS.length - 1) return '九庭灯火，照亮归途。可领取你的专属灯笺。';
      if (chapter === 'seasons' && journey.index === SEASON_COURTS.length - 1) return '四季十二庭已全数点亮，愿岁岁常明。';
      return journey.path.length === par
        ? `满庭灯火！只用 ${par} 步，恰是最短路线。`
        : `全亮了！最少 ${par} 步，想再试试，还是继续前行？`;
    }
    const { bloom, pair } = journey.court;
    if (hintId) return '点金色光圈里的灯，沿途的灯会依次亮起。';
    if (bloom && !journey.isLit(bloom)) return '穿过花灯，金圈里的邻灯都会一齐绽放。';
    if (pair && !journey.isLit(pair[0])) return '蓝线牵着两盏灯，点亮其一，另一盏也会呼应。';
    if (!journey.path.length) return `点一盏未亮的灯，沿途都会亮。试试 ${journey.plan.par} 步点完。`;
    return '再点一盏未亮的灯。走偏了可以随时退一步。';
  }

  function renderPips() {
    if (!pipsEl) return;
    const par = journey.plan.par;
    const steps = journey.path.length;
    const nodes = [];
    for (let i = 0; i < par; i++) {
      const dot = document.createElement('i');
      dot.className = i < steps ? 'pip is-used' : 'pip';
      nodes.push(dot);
    }
    for (let i = par; i < Math.min(steps, par + 4); i++) {
      const dot = document.createElement('i');
      dot.className = 'pip is-extra';
      nodes.push(dot);
    }
    pipsEl.replaceChildren(...nodes);
    pipsEl.title = `最短参考 ${par} 步 · 已走 ${steps} 步`;
  }

  function sync(message) {
    focusId = 0;
    hintId = chapter === 'story' && journey.index === 0 && !journey.solved ? journey.hint() : 0;
    const total = journey.courts.length;
    const prefix = chapter === 'today'
      ? journey.court.date.slice(5).replace('-', '/')
      : `${journey.index + 1} / ${total}`;
    title.textContent = `${prefix}　${journey.court.name} ﹀`;
    title.setAttribute('aria-label', `${title.textContent}，点此选择庭院`);
    byId('garden-count').textContent = `亮灯 ${journey.lit} / ${journey.court.points.length - 1}`;
    renderPips();

    if (verseEl) {
      const lineText = journey.solved ? journey.court.clearVerse : journey.court.verse;
      verseEl.textContent = lineText || '';
      verseEl.classList.toggle('is-solved', journey.solved);
    }

    for (const btn of buttonList) {
      const id = Number(btn.value);
      const n = journey.preview(id).length;
      btn.disabled = !n;
      const kind = journey.court.bloom === id ? '花灯' : journey.court.pair?.includes(id) ? '双灯' : '灯';
      btn.setAttribute('aria-label', `${kind} ${id}${n ? `，可点亮 ${n} 盏` : '，已点亮'}`);
    }
    undo.disabled = reset.disabled = !journey.path.length;
    if (saveCardBtn) saveCardBtn.hidden = !(chapter === 'today' && journey.solved);

    if (journey.solved) {
      const atEnd = journey.index === total - 1;
      next.textContent = chapter === 'today' ? '选择庭院' : atEnd ? '领取灯笺' : '下一庭 →';
      tip.textContent = advice();
    } else {
      next.textContent = '给我提示';
      tip.textContent = message || advice();
    }

    const data = journey.snapshot();
    if (chapter === 'today') data.date = journey.court.date;
    writeJson(chapter === 'story' ? STORAGE : chapter === 'seasons' ? SEASONS : TODAY, data);
    if (chapter === 'today' && journey.solved && !dailyLog.includes(journey.court.date)) {
      dailyLog = [...dailyLog, journey.court.date].sort().slice(-60);
      writeJson(DAILY_LOG, dailyLog);
    }
    caption();
    paint();
  }

  function openCourt(index) {
    cancelGesture();
    if (index !== undefined && !journey.open(index)) return;
    root.hidden = false;
    action = null;
    solvedAt = journey.solved ? performance.now() - 2000 : 0;
    buttonList = journey.court.points.slice(1).map((_, i) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.value = String(i + 1);
      return btn;
    });
    targets.replaceChildren(...buttonList);
    layout = null;
    sync();
    resize();
    title.focus({ preventScroll: true });
  }

  function move(id, keyboard) {
    const added = journey.preview(id);
    if (!added.length) return;
    const from = journey.source;
    const beforeMask = journey.mask;
    const before = journey.lit;
    const plan = describeMove(journey.court, beforeMask, from, id);
    if (!journey.light(id)) return;
    const now = performance.now();
    action = reduceMotion ? null : {
      from,
      to: id,
      time: now,
      added,
      plan,
      timingMap: new Map(plan.ordered.map(e => [e.id, e])),
    };
    if (journey.solved) solvedAt = now;
    audio.playLanterns(before, added.length, journey.solved, plan.ordered.map(e => e.delayMs));
    if (journey.solved && journey.path.length === journey.plan.par) audio.playSealStamp?.();

    const praise = added.length >= 5
      ? `一闪点亮 ${added.length} 盏，满庭生花！`
      : added.length > 1
        ? `一闪连亮 ${added.length} 盏！再点一盏未亮的灯。`
        : null;
    sync(praise);
    if (journey.solved) next.focus({ preventScroll: true });
    else if (keyboard) buttonList.find(b => !b.disabled)?.focus({ preventScroll: true });
  }

  const cancelGesture = bindLampInput(targets, listen, {
    select: move,
    preview(id, held) {
      focusId = id;
      if (id && id !== lastHoverId) audio.playLanternHover?.();
      lastHoverId = id;
      if (held) tip.textContent = id ? `松手点亮 ${journey.preview(id).length} 盏 · 滑到空处取消` : advice();
      paint();
    },
    missed() {
      if (!journey.solved) tip.textContent = '点还没亮的灯。也可以按下方「给我提示」。';
    },
  });

  function doUndo() {
    if (!journey.undo()) return;
    action = null;
    solvedAt = 0;
    audio.playLanternUndo?.();
    sync();
  }

  function doHint() {
    if (journey.solved) return;
    hintId = journey.hint();
    tip.textContent = advice();
    buttonList[hintId - 1]?.focus({ preventScroll: true });
    paint();
  }

  listen(undo, 'click', doUndo);
  listen(reset, 'click', () => {
    audio.playLanternUndo?.();
    openCourt(journey.index);
  });
  listen(saveCardBtn, 'click', () => showGift('today'));

  listen(window, 'keydown', (e) => {
    if (root.hidden || e.repeat || e.metaKey || e.ctrlKey || e.altKey) return;
    if (menu.open || gift.open) return;
    const k = e.key.toLowerCase();
    if (k === 'z' || k === 'backspace') {
      if (journey.path.length) {
        e.preventDefault();
        doUndo();
      }
    } else if (k === 'h' && !journey.solved) {
      e.preventDefault();
      doHint();
    } else if (k === 'r' && journey.path.length) {
      e.preventDefault();
      openCourt(journey.index);
    }
  });

  listen(document, 'visibilitychange', () => {
    if (!root.hidden && !document.hidden) paint();
    else if (document.hidden && frame !== null) {
      cancelAnimationFrame(frame);
      frame = null;
    }
  });

  installLightDismiss(menu, abort.signal);
  installLightDismiss(gift, abort.signal);

  function showGift(kind = chapter) {
    const isToday = kind === 'today';
    const isSeasons = kind === 'seasons';
    const srcJourney = isToday ? daily() : isSeasons ? seasons : story;
    const srcCourts = isToday ? [srcJourney.court] : isSeasons ? SEASON_COURTS : COURTS;
    if (!isToday && !srcJourney.best.every(Boolean)) return;
    if (isToday && !srcJourney.solved && !srcJourney.best[0]) return;

    giftContext = {
      kind,
      filename: isToday ? `一闪-今日一庭-${srcJourney.court.date}.png` : isSeasons ? '一闪-四季别院.png' : '一闪-九庭灯火.png',
    };
    const theme = document.body.dataset.theme;
    const opts = {
      title: isToday ? '今日一庭' : isSeasons ? '四季别院' : '九庭灯火',
      theme,
      single: isToday,
      dateLabel: isToday ? srcJourney.court.date.replace(/-/g, '.') : undefined,
      pars: srcCourts.map(c => minimumSteps(c)),
    };
    if (giftSeasonsBtn) giftSeasonsBtn.hidden = isSeasons;
    if (copyGiftBtn) copyGiftBtn.hidden = !navigator.clipboard?.write || typeof ClipboardItem === 'undefined';

    gift.returnValue = '';
    gift.showModal();
    paintScroll(scroll, srcJourney, srcCourts, null, opts);
    if (theme !== 'paper') {
      const sky = new Image();
      sky.onload = () => { if (gift.open) paintScroll(scroll, srcJourney, srcCourts, sky, opts); };
      sky.src = new URL('../moon.webp', import.meta.url).href;
    }
  }

  listen(next, 'click', () => {
    if (journey.solved) {
      if (chapter === 'today') showMap();
      else if (journey.index === journey.courts.length - 1) showGift(chapter);
      else openCourt(journey.index + 1);
      return;
    }
    doHint();
  });

  listen(byId('garden-save'), 'click', () => {
    const link = document.createElement('a');
    link.download = giftContext?.filename || '一闪-九庭灯火.png';
    link.href = scroll.toDataURL('image/png');
    link.click();
  });

  listen(copyGiftBtn, 'click', () => {
    scroll.toBlob(async (blob) => {
      if (!blob) return;
      try {
        await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
        copyGiftBtn.textContent = '已复制 ✓';
        setTimeout(() => { copyGiftBtn.textContent = '复制灯笺'; }, 1800);
      } catch {
        copyGiftBtn.textContent = '请点击保存';
        setTimeout(() => { copyGiftBtn.textContent = '复制灯笺'; }, 1800);
      }
    }, 'image/png');
  });

  listen(gift, 'submit', event => {
    if (root.hidden) return;
    const choice = event.submitter?.value;
    if (!choice) return;
    event.preventDefault();
    gift.close();
    if (choice === 'today') start('today');
    else if (choice === 'seasons') start('seasons');
    else if (choice === 'finish' || choice === 'practice') onFinish(choice);
  });

  function renderMap() {
    const isSeasons = mapChapter === 'seasons';
    const targetJourney = isSeasons ? seasons : story;
    const courts = isSeasons ? SEASON_COURTS : COURTS;

    for (const tab of menu.querySelectorAll('[data-chapter]')) {
      tab.setAttribute('aria-selected', String(tab.dataset.chapter === mapChapter));
    }
    byId('garden-map-title').textContent = isSeasons ? '四季别院' : '月下九庭';

    let perfect = 0;
    const list = courts.map(({ name, season }, i) => {
      const btn = document.createElement('button');
      btn.value = String(i);
      btn.disabled = i > 0 && !targetJourney.best[i - 1];
      const meta = document.createElement('small');
      const shortest = targetJourney.best[i] && targetJourney.best[i] === minimumSteps(courts[i]);
      if (shortest) {
        btn.className = 'perfect';
        perfect++;
      }
      meta.textContent = targetJourney.best[i]
        ? `${shortest ? '★ 最短 ' : '最佳 '}${targetJourney.best[i]} 步`
        : btn.disabled ? '待开启' : '已开启';
      const label = document.createElement('span');
      label.textContent = season ? name.replace(/^.*?·\s*/, `${season} · `) : name;
      btn.append(label, meta);
      if (chapter === mapChapter && i === journey.index) btn.setAttribute('aria-current', 'step');
      return btn;
    });
    const grid = byId('garden-courts');
    grid.classList.toggle('is-seasons', isSeasons);
    grid.replaceChildren(...list);

    const done = targetJourney.best.filter(Boolean).length;
    byId('garden-map-info').textContent = `已点亮 ${done} / ${courts.length} 庭 · ${perfect} 庭达成最短路线`;
    const best = daily().best[0];
    byId('garden-today').textContent = `今日一庭 · ${best ? `最佳 ${best} 步` : '每天一幅新灯阵'}`;
    byId('garden-keepsake').hidden = done < courts.length;

    // Warm 7-night lantern diary (no guilt for skipped days)
    if (diaryEl) {
      const now = new Date();
      const dots = [];
      for (let d = 6; d >= 0; d--) {
        const dt = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - d));
        const key = getDailyDateKey(dt);
        const lit = dailyLog.includes(key);
        const cell = document.createElement('span');
        cell.className = lit ? 'diary-day is-lit' : 'diary-day';
        cell.title = `${key}${lit ? ' · 已点亮' : ''}`;
        cell.textContent = d === 0 ? '今' : String(dt.getUTCDate());
        dots.push(cell);
      }
      diaryEl.replaceChildren(...dots);
      byId('garden-diary-label').textContent = dailyLog.length
        ? `近七夜赏灯 · 累计点亮 ${dailyLog.length} 夜`
        : '近七夜赏灯 · 点亮今日一庭即可落印';
    }
  }

  for (const tab of menu.querySelectorAll('[data-chapter]')) {
    listen(tab, 'click', (e) => {
      e.preventDefault();
      mapChapter = tab.dataset.chapter;
      renderMap();
    });
  }

  function showMap() {
    mapChapter = chapter === 'seasons' ? 'seasons' : 'story';
    renderMap();
    menu.showModal();
  }

  listen(title, 'click', showMap);

  // Escape and the system Back gesture must never count as selecting court 0.
  listen(menu, 'submit', event => {
    const button = event.submitter;
    if (!button || button.value === 'close' || button.dataset.chapter) return;
    event.preventDefault();
    menu.close();
    if (button.value === 'today') start('today');
    else if (button.value === 'gift') showGift(mapChapter);
    else if (button.closest('#garden-courts')) {
      const index = Number(button.value);
      chapter = mapChapter;
      journey = chapter === 'seasons' ? seasons : story;
      openCourt(index === journey.index && !journey.solved ? undefined : index);
    }
  });

  function start(mode = false) {
    let targetMode = mode === true ? 'today' : mode === 'seasons' || mode === 'today' ? mode : 'story';
    if (targetMode === 'story' && story.best.every(Boolean) && !seasons.best.every(Boolean)) {
      targetMode = 'seasons';
    }
    chapter = targetMode;
    if (chapter === 'today') {
      journey = daily();
      openCourt(undefined);
      return;
    }
    journey = chapter === 'seasons' ? seasons : story;
    const finished = journey.solved;
    const complete = finished && journey.best.every(Boolean);
    openCourt(finished && !complete ? journey.index + 1 : undefined);
    if (complete) showMap();
  }

  function stop() {
    cancelGesture();
    root.hidden = true;
    if (frame !== null) {
      cancelAnimationFrame(frame);
      frame = null;
    }
    menu.close();
    gift.close();
  }

  return {
    start, stop, paint: () => paint(),
    get journey() { return journey; },
    destroy() { stop(); observer.disconnect(); abort.abort(); },
  };
}
