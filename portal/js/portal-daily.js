import { el, openDialog, shareContent } from '../../shared/app-kit.js';
import { readDailyStamps } from '../../shared/game-storage.js';
import { formatLocalDateKey, formatUtcDateKey } from '../../shared/rng.js';

export function buildDailyTourState(dailyWorks, stamps, utcStamps = stamps) {
  const list = Array.isArray(dailyWorks) ? dailyWorks : [];
  const items = list.map(work => {
    // Match the date used by each game's generator and saved result.
    const ledger = work.clock === 'utc' ? utcStamps : stamps;
    const rec = ledger?.today?.[work.slug];
    return {
      slug: work.slug,
      title: work.title,
      href: work.dailyHref,
      done: Boolean(rec),
      label: typeof rec?.label === 'string' ? rec.label : '',
    };
  });
  const doneCount = items.filter(it => it.done).length;
  return {
    dateKey: stamps?.dateKey || '',
    total: items.length,
    doneCount,
    streakDays: Number(stamps?.streakDays) || 0,
    allDone: items.length > 0 && doneCount === items.length,
    next: items.find(it => !it.done) || items[0] || null,
    items,
  };
}

export function formatDailyShareText(tour) {
  const dots = tour.items.map(it => it.done ? '◆' : '◇').join('');
  const clearedNames = tour.items.filter(it => it.done).map(it => it.title);
  const streak = tour.streakDays > 0 ? ` · 连续 ${tour.streakDays} 天` : '';
  const detail = clearedNames.length
    ? `已完成 ${clearedNames.join(' / ')}`
    : '一起来试试今天的挑战吧！';
  return `Jacen 的每日挑战 · ${tour.dateKey}\n${dots} ${tour.doneCount}/${tour.total}${streak}\n${detail}`;
}

export function bindDailyTour(works) {
  const trigger = document.getElementById('daily-tour');
  const dialog = document.getElementById('daily-dialog');
  const count = document.getElementById('daily-tour-count');
  const streak = document.getElementById('daily-tour-streak');
  const entries = document.getElementById('daily-tour-pips');
  const nextLink = document.getElementById('daily-tour-next');
  const share = document.getElementById('daily-tour-share');
  const status = document.getElementById('daily-tour-status');
  if (!works.length) {
    trigger.hidden = true;
    return () => {};
  }

  const challenges = works.map(work => {
    const result = el('small');
    const link = el('a', { class: 'daily-pip', href: work.dailyHref },
      el('img', { width: 60, height: 38, alt: '', loading: 'lazy', src: work.card.querySelector('img').src }),
      work.title, result);
    entries.append(link);
    return { ...work, clock: work.daily.dataset.clock, result, entry: link };
  });

  let tour;
  let refreshTimer;
  function sync() {
    const now = new Date();
    const local = formatLocalDateKey(now);
    const utc = formatUtcDateKey(now);
    const stamps = readDailyStamps(local);
    tour = buildDailyTourState(challenges, stamps, local === utc ? stamps : readDailyStamps(utc));
    count.textContent = `${tour.doneCount}/${tour.total}`;
    streak.hidden = tour.streakDays <= 0;
    streak.textContent = ` 连续挑战 ${tour.streakDays} 天。`;
    nextLink.href = tour.next.href;
    nextLink.textContent = tour.allDone ? '再玩一轮' : `下一局 · ${tour.next.title}`;
    tour.items.forEach((item, i) => {
      const { daily, entry, result } = challenges[i];
      entry.classList.toggle('is-done', item.done);
      result.textContent = item.done ? '✓ ' + (item.label || '已完成') : '未完成';
      daily.classList.toggle('is-daily-done', item.done);
      daily.querySelector('use').setAttribute('href', item.done ? '#complete' : '#calendar');
      daily.title = item.done ? '每日挑战已完成' : '每日挑战';
      daily.setAttribute('aria-label', item.title + daily.title);
    });

    clearTimeout(refreshTimer);
    const nextDay = Math.min(new Date(now).setHours(24, 0, 0, 0), new Date(now).setUTCHours(24, 0, 0, 0));
    refreshTimer = setTimeout(sync, nextDay - now.getTime() + 100);
  }

  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) sync();
  });
  trigger.addEventListener('click', () => {
    sync();
    status.textContent = '';
    openDialog(dialog);
  });
  share.addEventListener('click', async () => {
    // Keep both the progress and the link when Web Share falls back to plain text.
    const text = formatDailyShareText(tour) + '\n' + new URL('./#games', document.baseURI).href;
    const result = await shareContent({ title: 'Jacen 的每日挑战', text });
    status.textContent = {
      shared: '已分享挑战进度。',
      copied: '已复制挑战进度和链接。',
      cancelled: '',
      unsupported: '无法分享，请检查浏览器的剪贴板权限。',
    }[result];
  });
  return sync;
}
