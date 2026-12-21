/**
 * Portal Daily Tour (今日巡礼) — unifies all 16 ?mode=daily games into a live
 * daily progress bar, next-unplayed launcher, card stamp badges, and shareable summary card.
 */

import { el, shareContent } from '../../shared/app-kit.js';
import { readDailyStamps } from '../../shared/game-storage.js';

export function buildDailyTourState(dailyWorks, stamps) {
  const list = Array.isArray(dailyWorks) ? dailyWorks : [];
  const todayMap = stamps?.today && typeof stamps.today === 'object' ? stamps.today : {};
  const items = list.map((w) => {
    const rec = todayMap[w.slug] || null;
    return {
      slug: w.slug,
      title: w.title,
      href: w.dailyHref,
      done: Boolean(rec),
      label: rec?.label || '',
    };
  });
  const completed = items.filter((it) => it.done);
  const next = items.find((it) => !it.done) || items[0] || null;
  return {
    dateKey: stamps?.dateKey || '',
    total: items.length,
    doneCount: completed.length,
    streakDays: Number(stamps?.streakDays) || 0,
    allDone: items.length > 0 && completed.length === items.length,
    next,
    items,
  };
}

export function formatDailyShareText(tour) {
  const dots = tour.items.map((it) => (it.done ? '◆' : '◇')).join('');
  const clearedNames = tour.items.filter((it) => it.done).map((it) => it.title);
  const streak = tour.streakDays > 0 ? ` · 连续 ${tour.streakDays} 天` : '';
  const detail = clearedNames.length
    ? `\n已破：${clearedNames.join(' / ')}`
    : '\n今日尚未打卡，挑一局开启连胜！';
  return `✦ jacen789 今日挑战巡礼 (${tour.dateKey})\n${dots} ${tour.doneCount}/${tour.total}${streak}${detail}`;
}

export function bindDailyTour(cards) {
  const bar = document.getElementById('daily-tour');
  const countEl = document.getElementById('daily-tour-count');
  const streakEl = document.getElementById('daily-tour-streak');
  const progressEl = document.getElementById('daily-tour-bar');
  const pipsEl = document.getElementById('daily-tour-pips');
  const nextLink = document.getElementById('daily-tour-next');
  const shareBtn = document.getElementById('daily-tour-share');
  const statusEl = document.getElementById('daily-tour-status');
  if (!bar || !progressEl) return () => {};

  const dailyWorks = cards
    .map((card) => {
      const dailyAnchor = card.querySelector('a[href*="mode=daily"]');
      if (!dailyAnchor) return null;
      return {
        slug: card.id,
        title: card.querySelector('h3 a')?.textContent?.trim() || card.id,
        dailyHref: dailyAnchor.getAttribute('href'),
        anchor: dailyAnchor,
      };
    })
    .filter(Boolean);

  if (!dailyWorks.length) {
    bar.hidden = true;
    return () => {};
  }

  let currentTour = null;
  let statusTimer = 0;

  function sync() {
    const stamps = readDailyStamps();
    currentTour = buildDailyTourState(dailyWorks, stamps);

    progressEl.max = Math.max(1, currentTour.total);
    progressEl.value = currentTour.doneCount;
    if (countEl) countEl.textContent = `${currentTour.doneCount} / ${currentTour.total}`;
    if (streakEl) {
      streakEl.hidden = currentTour.streakDays <= 0;
      streakEl.textContent = `连签 ${currentTour.streakDays} 天`;
    }
    if (nextLink && currentTour.next) {
      nextLink.href = currentTour.next.href;
      nextLink.textContent = currentTour.allDone
        ? '今日全满贯 · 重温每日'
        : `下一局：${currentTour.next.title} →`;
    }

    if (pipsEl) {
      pipsEl.replaceChildren(
        ...currentTour.items.map((it) => el('a', {
          href: it.href,
          class: `daily-pip${it.done ? ' is-done' : ''}`,
          title: it.done ? `${it.title} · 今日已打卡${it.label ? ` (${it.label})` : ''}` : `${it.title} · 前往今日挑战`,
          'aria-label': it.done ? `${it.title} 今日已打卡` : `前往 ${it.title} 每日挑战`,
        })),
      );
    }

    for (const work of dailyWorks) {
      const done = Boolean(stamps.today[work.slug]);
      work.anchor.classList.toggle('is-daily-done', done);
      work.anchor.textContent = done ? '每日 ✓' : '每日';
    }
  }

  shareBtn?.addEventListener('click', async () => {
    if (!currentTour) sync();
    const res = await shareContent({
      title: 'jacen789 今日挑战巡礼',
      text: formatDailyShareText(currentTour),
      url: location.href.split('#')[0],
    });
    if (statusEl) {
      clearTimeout(statusTimer);
      statusEl.textContent = res === 'shared' ? '已分享巡礼卡' : res === 'copied' ? '巡礼战报已复制' : '当前浏览器不支持分享';
      statusTimer = setTimeout(() => { statusEl.textContent = ''; }, 2400);
    }
  });

  sync();
  return sync;
}
