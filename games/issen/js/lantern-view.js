import { COURTS, dailyCourt, LanternJourney, minimumSteps } from './lanterns.js';
import { getDailyDateKey } from './constants.js';
import { bindLampInput } from './lantern-input.js';
import { lanternLayout, paintCourt, paintScroll } from './lantern-art.js';

const STORAGE = 'issen_lanterns_v1';
const TODAY = 'issen_lantern_day_v1';

function loadJourney(date) {
  let data;
  try { data = JSON.parse(localStorage.getItem(date ? TODAY : STORAGE)); }
  catch { /* Storage can be disabled. Play in memory instead. */ }
  if (date) return new LanternJourney(data?.date === date ? data : null, [dailyCourt(date)]);
  return new LanternJourney(data);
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
  const undo = byId('garden-undo');
  const reset = byId('garden-reset');
  const story = loadJourney();
  let today, journey = story;
  function daily() {
    const date = getDailyDateKey();
    if (today?.court.date !== date) today = loadJourney(date);
    return today;
  }
  const abort = new AbortController();
  const listen = (el, event, fn, options) => el.addEventListener(event, fn, { ...options, signal: abort.signal });
  let action, focusId, hintId, layout, frame, buttonList = [];

  function caption() {
    launch.textContent = story.best.every(Boolean) ? '月下九庭' :
      story.index || story.path.length ? '继续点灯' : '月下点灯';
  }
  caption();

  function paint(now = performance.now()) {
    cancelAnimationFrame(frame);
    if (root.hidden || !layout) return;
    const target = focusId || hintId;
    paintCourt(ctx, journey, layout, document.body.dataset.theme, target, action, now);
    if (action && now < action.time + 1080) frame = requestAnimationFrame(paint);
    else action = null;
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
      btn.style.width = btn.style.height = Math.max(44, 55 * layout.size) + 'px';
    }
    paint();
  }

  const observer = new ResizeObserver(resize);
  observer.observe(canvas);

  function advice() {
    if (journey.solved) {
      if (journey === story && journey.index === COURTS.length - 1) return '九庭灯火，照亮归途。';
      const par = journey.plan.par;
      return journey.path.length === par ? '满庭灯火！只用 ' + par + ' 步，已是最短路线。'
        : '全亮了！最少 ' + par + ' 步，想试试吗？';
    }
    const { bloom, pair } = journey.court;
    if (hintId) return '点金色虚线尽头的灯，沿途的灯会一起亮。';
    if (bloom && !journey.isLit(bloom)) return '点亮花灯，金圈里的灯都会亮。';
    if (pair && !journey.isLit(pair[0])) return '蓝线牵着两盏灯，点亮一盏，另一盏也会亮。';
    if (!journey.path.length) return '点一盏灯，沿途都会亮。试试 ' + journey.plan.par + ' 步点完。';
    return '再点一盏没亮的灯。想换条路，可以退一步。';
  }

  function sync(message) {
    focusId = 0;
    hintId = journey === story && journey.index === 0 && !journey.solved ? journey.hint() : 0;
    title.textContent = (journey === story ? (journey.index + 1) + ' / ' + COURTS.length :
      journey.court.date.slice(5).replace('-', '/')) + '　' + journey.court.name + ' ﹀';
    title.setAttribute('aria-label', title.textContent + '，点此选庭');
    byId('garden-count').textContent = '亮灯 ' + journey.lit + ' / ' + (journey.court.points.length - 1)
      + '　已走 ' + journey.path.length + ' 步';
    for (const btn of buttonList) {
      const id = Number(btn.value);
      const n = journey.preview(id).length;
      btn.disabled = !n;
      const kind = journey.court.bloom === id ? '花灯' : journey.court.pair?.includes(id) ? '双灯' : '灯';
      btn.setAttribute('aria-label', kind + ' ' + id + (n ? '，可点亮 ' + n + ' 盏' : '，已点亮'));
    }
    undo.disabled = reset.disabled = !journey.path.length;
    if (journey.solved) {
      next.textContent = journey !== story ? '选择庭院' : journey.index === COURTS.length - 1 ? '领取灯笺' : '下一庭 →';
      tip.textContent = advice();
    } else {
      next.textContent = '给我提示';
      tip.textContent = message || advice();
    }
    const data = journey.snapshot();
    if (journey !== story) data.date = journey.court.date;
    try { localStorage.setItem(journey === story ? STORAGE : TODAY, JSON.stringify(data)); } catch { /* session only */ }
    caption();
    paint();
  }

  function openCourt(index) {
    cancelGesture();
    if (index !== undefined && !journey.open(index)) return;
    root.hidden = false;
    action = null;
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
    const from = journey.source;
    const before = journey.lit;
    if (!journey.light(id)) return;
    action = reduceMotion ? null : { from, time: performance.now(), added };
    audio.playLanterns(before, added.length, journey.solved);
    sync(added.length > 1 ? '一闪点亮 ' + added.length + ' 盏！再点一盏没亮的灯。' : null);
    if (journey.solved) next.focus({ preventScroll: true });
    else if (keyboard) buttonList.find(b => !b.disabled)?.focus({ preventScroll: true });
  }

  const cancelGesture = bindLampInput(targets, listen, {
    select: move,
    preview(id, held) {
      focusId = id;
      if (held) tip.textContent = id ? '松手点亮 ' + journey.preview(id).length + ' 盏 · 滑到空处取消' : advice();
      paint();
    },
    missed() {
      if (!journey.solved) tip.textContent = '点还没亮的灯。也可以按下方的「给我提示」。';
    },
  });
  listen(undo, 'click', () => {
    if (!journey.undo()) return;
    action = null;
    sync();
  });
  listen(reset, 'click', () => openCourt(journey.index));

  function showGift() {
    if (!story.best.every(Boolean)) return;
    gift.returnValue = '';
    gift.showModal();
    paintScroll(scroll, story, COURTS);
    const sky = new Image();
    sky.onload = () => { if (gift.open) paintScroll(scroll, story, COURTS, sky); };
    sky.src = new URL('../moon.webp', import.meta.url).href;
  }

  listen(next, 'click', () => {
    if (journey.solved) {
      if (journey !== story) showMap();
      else if (journey.index === COURTS.length - 1) showGift();
      else openCourt(journey.index + 1);
      return;
    }
    hintId = journey.hint();
    tip.textContent = advice();
    buttonList[hintId - 1]?.focus({ preventScroll: true });
    paint();
  });
  listen(byId('garden-save'), 'click', () => {
    const link = document.createElement('a');
    link.download = '一闪-九庭灯火.png';
    link.href = scroll.toDataURL('image/png');
    link.click();
  });
  listen(gift, 'submit', event => {
    if (root.hidden) return;
    const choice = event.submitter?.value;
    if (!choice) return;
    event.preventDefault();
    gift.close();
    if (choice === 'today') start(true);
    if (choice === 'finish' || choice === 'practice') onFinish(choice);
  });
  function showMap() {
    let perfect = 0;
    const list = COURTS.map(({ name }, i) => {
      const btn = document.createElement('button');
      btn.value = String(i);
      btn.disabled = i > 0 && !story.best[i - 1];
      const meta = document.createElement('small');
      const shortest = story.best[i] && story.best[i] === minimumSteps(COURTS[i]);
      if (shortest) {
        btn.className = 'perfect';
        perfect++;
      }
      meta.textContent = story.best[i] ? (shortest ? '最短 ' : '最佳 ') + story.best[i] + ' 步' :
        btn.disabled ? '待开启' : '已开启';
      btn.append(name, meta);
      if (journey === story && i === story.index) btn.setAttribute('aria-current', 'step');
      return btn;
    });
    byId('garden-courts').replaceChildren(...list);
    const done = story.best.filter(Boolean).length;
    byId('garden-map-info').textContent = '已点亮 ' + done + ' 庭 · ' + perfect + ' 庭走完最短路线';
    const best = daily().best[0];
    byId('garden-today').textContent = '今日一庭 · ' + (best ? '最佳 ' + best + ' 步' : '每天一幅新灯阵');
    byId('garden-keepsake').hidden = done < COURTS.length;
    menu.showModal();
  }
  listen(title, 'click', showMap);
  // Escape and the system Back gesture must never count as selecting court 0.
  listen(menu, 'submit', event => {
    const button = event.submitter;
    if (!button || button.value === 'close') return;
    event.preventDefault();
    menu.close();
    if (button.value === 'today') start(true);
    else if (button.value === 'gift') showGift();
    else if (button.closest('#garden-courts')) {
      const index = Number(button.value);
      journey = story;
      // Returning from the daily board must not erase an unfinished route.
      openCourt(index === story.index && !story.solved ? undefined : index);
    }
  });

  function start(playToday = false) {
    journey = playToday ? daily() : story;
    const finished = !playToday && story.solved;
    const complete = finished && story.best.every(Boolean);
    openCourt(finished && !complete ? story.index + 1 : undefined);
    if (complete) showMap();
  }

  function stop() {
    cancelGesture();
    root.hidden = true;
    cancelAnimationFrame(frame);
    menu.close();
    gift.close();
  }
  return {
    start, stop, paint: () => paint(),
    get journey() { return journey; },
    destroy() { stop(); observer.disconnect(); abort.abort(); },
  };
}
