/**
 * 《千番金筹 · GOLDHAND》交互界面、逐拍连爆计分演出与烟花粒子控制器
 */
import { GoldhandAudio } from './audio.js';
import { GoldhandRun, WIN_ANTE, getDailyKey } from './engine.js';
import { celebrate } from '../../../shared/celebrate.js';
import { JuiceBox } from '../../../shared/juice.js';
import { HAND_MAP, HAND_TYPES, SUIT_META, getHandStats, rankLabel } from './hands.js';
import { ENHANCEMENTS, MAX_JOKERS, STARTER_DECKS, computeBlindTarget, getFurnaceMultiplier } from './jokers.js';
import {
  bindDialogFallback,
  bindIds,
  bindRadioGroup,
  el,
  isImeEvent,
  openDialog,
  registerServiceWorker,
  resizeCanvasDpr,
  watchReducedMotion,
} from '../../../shared/app-kit.js';
import { gameStorage, readJson, recordDailyStamp, writeJson } from '../../../shared/game-storage.js';

export const GOLDHAND_STORAGE_KEY = 'goldhand_records_v1';
const MAX_DAILY_RECORDS = 45;
const celebrationFxRegistry = new WeakMap();

function formatMult(mult) {
  return Number.isInteger(mult) ? String(mult) : Number(mult.toFixed(2)).toString();
}

function safeInt(val, min = 0) {
  const n = Number(val);
  return Number.isFinite(n) && n >= min ? Math.floor(n) : min;
}

export function pruneGoldhandDaily(daily, maxDays = MAX_DAILY_RECORDS) {
  if (!daily || typeof daily !== 'object' || Array.isArray(daily)) return {};
  const keys = Object.keys(daily)
    .filter((k) => /^\d{4}-\d{2}-\d{2}$/.test(k) && daily[k] && typeof daily[k] === 'object' && !Array.isArray(daily[k]))
    .sort();
  const out = {};
  for (const k of keys.slice(-maxDays)) {
    out[k] = {
      bestHand: safeInt(daily[k].bestHand, 0),
      ante: safeInt(daily[k].ante, 1),
    };
  }
  return out;
}

export function loadGoldhandRecords() {
  const fallback = { bestHand: 0, bestAnte: 1, wins: 0, daily: {} };
  const p = readJson(GOLDHAND_STORAGE_KEY, null);
  if (!p || typeof p !== 'object' || Array.isArray(p)) return fallback;
  return {
    bestHand: safeInt(p.bestHand, 0),
    bestAnte: safeInt(p.bestAnte, 1),
    wins: safeInt(p.wins, 0),
    daily: pruneGoldhandDaily(p.daily),
  };
}

export function saveGoldhandRecords(rec) {
  if (!rec || typeof rec !== 'object') return;
  rec.daily = pruneGoldhandDaily(rec.daily);
  writeJson(GOLDHAND_STORAGE_KEY, rec);
}

function wait(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function createCelebrationFx(canvas, initialReduceMotion) {
  if (!canvas) return { burst() {}, setReducedMotion() {}, destroy() {} };
  celebrationFxRegistry.get(canvas)?.();

  const ctx = canvas.getContext('2d');
  const juice = new JuiceBox({ maxParticles: 180 });
  const palette = ['#fde047', '#e2a84b', '#38bdf8', '#e5484d', '#f8f4ea'];
  let reduceMotion = Boolean(initialReduceMotion);
  let rafId = null;
  let lastTs = 0;

  const resize = () => {
    const { dpr } = resizeCanvasDpr(canvas, window.innerWidth, window.innerHeight, 2);
    ctx?.setTransform(dpr, 0, 0, dpr, 0, 0);
  };

  const stopLoop = () => {
    if (rafId !== null) {
      cancelAnimationFrame(rafId);
      rafId = null;
    }
  };

  const loop = (now) => {
    rafId = null;
    if (!ctx || reduceMotion || (typeof document !== 'undefined' && document.hidden)) return;
    const dt = lastTs ? Math.min(0.05, Math.max(0.001, (now - lastTs) * 0.001)) : 0.016;
    lastTs = now;
    juice.step(dt);
    ctx.clearRect(0, 0, window.innerWidth, window.innerHeight);
    juice.render(ctx, window.innerWidth, window.innerHeight);
    if (juice.particles.length > 0 || juice.rings.length > 0 || juice.flashAlpha > 0.005) {
      rafId = requestAnimationFrame(loop);
    }
  };

  const burst = (count = 36, originY = 0.45) => {
    if (reduceMotion) return;
    resize();
    const cx = window.innerWidth * 0.5;
    const cy = window.innerHeight * originY;
    const perColor = Math.max(4, Math.ceil(count / palette.length));
    for (const color of palette) {
      juice.burst(cx, cy, { count: perColor, color, speed: 340, size: 4.5, life: 0.9, gravity: 380, drag: 1.4 });
    }
    juice.ring(cx, cy, { color: '#fde047', startRadius: 12, maxRadius: count >= 50 ? 180 : 120, life: 0.42, lineWidth: 3 });
    if (count >= 50) juice.flash('#fde047', 0.14, 4.5);
    if (rafId === null) {
      lastTs = performance.now();
      rafId = requestAnimationFrame(loop);
    }
  };

  const setReducedMotion = (reduced) => {
    reduceMotion = Boolean(reduced);
    if (reduceMotion) {
      stopLoop();
      juice.clear();
      ctx?.clearRect(0, 0, window.innerWidth, window.innerHeight);
    }
  };

  const destroy = () => {
    window.removeEventListener('resize', resize);
    stopLoop();
    juice.clear();
    if (celebrationFxRegistry.get(canvas) === destroy) {
      celebrationFxRegistry.delete(canvas);
    }
  };

  window.addEventListener('resize', resize);
  celebrationFxRegistry.set(canvas, destroy);
  return { burst, setReducedMotion, destroy };
}

function buildCardElement(card, { selected = false, scoring = false, onClick = null, disabled = false } = {}) {
  const clickProp = onClick ? () => onClick(card.id) : null;
  if (card.faceDown) {
    return el(
      'button',
      {
        type: 'button',
        className: `gh-card is-facedown${selected ? ' is-selected' : ''}`,
        dataset: { cardId: String(card.id) },
        disabled,
        'aria-label': '暗置手牌',
        onClick: clickProp,
      },
      el('span', 'gh-card-center', '✦'),
    );
  }

  const suit = SUIT_META[card.suit];
  const enh = card.enhance ? ENHANCEMENTS[card.enhance] : null;
  return el(
    'button',
    {
      type: 'button',
      className: ['gh-card', selected && 'is-selected', scoring && 'is-scoring'].filter(Boolean).join(' '),
      dataset: { cardId: String(card.id), suit: card.suit, enhance: card.enhance || null },
      disabled,
      'aria-label': `${suit.name}${rankLabel(card.rank)}${enh ? ' ' + enh.name : ''}${card.seal ? ' 红印' : ''}`,
      'aria-pressed': String(selected),
      onClick: clickProp,
    },
    el('div', 'gh-card-corner', el('span', 'gh-card-rank', rankLabel(card.rank)), el('span', 'gh-card-suit-sm', suit.symbol)),
    el('div', 'gh-card-center', suit.symbol),
    el(
      'div',
      'gh-card-foot',
      enh ? el('span', 'gh-card-enh-tag', enh.name) : null,
      card.seal ? el('span', { className: 'gh-card-seal-dot', title: '红印：计分重触发两次' }) : null,
    ),
  );
}

function attachPopTag(targetEl, text, variant = '') {
  if (!targetEl) return;
  const tag = el('span', `gh-pop-tag${variant ? ' ' + variant : ''}`, text);
  targetEl.append(tag);
  setTimeout(() => tag.remove(), 580);
}

export function bootGoldhand() {
  if (typeof document === 'undefined') return null;
  const root = document.getElementById('gh-app');
  if (!root) return null;
  window.__GOLDHAND__?.destroy?.();

  let reduceMotion = false;
  const run = new GoldhandRun();
  const audio = new GoldhandAudio();
  const fx = createCelebrationFx(document.getElementById('gh-fx-canvas'), reduceMotion);
  const unwatchReducedMotion = watchReducedMotion((reduced) => {
    reduceMotion = reduced;
    fx.setReducedMotion(reduced);
  });
  let records = loadGoldhandRecords();
  let selectedDeckId = STARTER_DECKS[0].id;
  let inspectedJokerUid = null;
  let animating = false;
  let runToken = 0;

  const els = bindIds('gh-', `
    ante blind bossPill jokerTray jiName jiDesc jiLeft jiRight jiSell jiClose guideBtn
    muteBtn restartBtn target progressFill roundScore formula handName handLv eqChips eqMult
    handsLeft discardsLeft gold deckLeft stageHint playedRow totalBurst handRow previewPill
    pvPlaceholder pvCalc pvHand pvChips pvMult pvTotal pvClear sortRank sortSuit hintBtn
    playBtn discardBtn deckBar deckDesc startBtn dailyBtn titleRecord vicEyebrow vicTitle
    rewardList toShopBtn vicRestartBtn shopNextInfo shopSlots shopGold shopShelves
    shopJokers shopScrolls shopGlyphs glyphPicker gpTitle gpSub gpCards gpConfirm gpCancel
    rerollBtn freeRerollBadge nextBlindBtn overLabel overBestHand overNew overAnte overTotal
    overFav overRetry overTitleBtn guideDialog guideList
  `, {
    inspector: 'gh-joker-inspector', titleOverlay: 'gh-title', victoryOverlay: 'gh-victory',
    shopOverlay: 'gh-shop', overOverlay: 'gh-over',
  });

  const syncMuteButton = () => {
    const muted = audio.isMuted();
    els.muteBtn?.classList.toggle('is-muted', muted);
    els.muteBtn?.setAttribute('aria-pressed', String(muted));
    els.muteBtn?.setAttribute('aria-label', muted ? '开启音效 (M)' : '关闭音效 (M)');
    if (els.muteBtn) {
      els.muteBtn.title = muted ? '开启音效 (M)' : '关闭音效 (M)';
      els.muteBtn.textContent = muted ? '🔇' : '♪';
    }
  };

  try {
    if (gameStorage({ silent: true })?.getItem('goldhand_muted') === 'true') {
      audio.setMuted(true);
    }
  } catch { /* ignore */ }
  syncMuteButton();

  const persistRecords = (isWin = false) => {
    records = loadGoldhandRecords();
    let isNewBest = false;
    if (run.bestHandScore > records.bestHand) {
      records.bestHand = run.bestHandScore;
      isNewBest = true;
    }
    if (run.ante > records.bestAnte) {
      records.bestAnte = run.ante;
    }
    if (isWin) records.wins += 1;
    if (run.mode === 'daily') {
      const prev = records.daily[run.dailyKey]?.bestHand || 0;
      if (run.bestHandScore > prev) {
        records.daily[run.dailyKey] = { bestHand: run.bestHandScore, ante: run.ante };
      }
      recordDailyStamp('goldhand', { dateKey: run.dailyKey, score: run.bestHandScore, label: `第 ${run.ante} 关` });
    }
    saveGoldhandRecords(records);
    renderTitleRecords();
    return isNewBest;
  };

  const renderDeckPicker = () => {
    const hadFocus = els.deckBar.contains(document.activeElement);
    els.deckBar.replaceChildren(
      ...STARTER_DECKS.map((d) => {
        const selected = d.id === selectedDeckId;
        return el('button', {
          type: 'button',
          className: `gh-deck-pill${selected ? ' is-selected' : ''}`,
          role: 'radio',
          'aria-checked': String(selected),
          tabindex: selected ? '0' : '-1',
          onClick: () => {
            selectedDeckId = d.id;
            renderDeckPicker();
          },
        }, d.name);
      }),
    );
    if (hadFocus) {
      els.deckBar.querySelector('[aria-checked="true"]')?.focus();
    }
    const active = STARTER_DECKS.find((d) => d.id === selectedDeckId) || STARTER_DECKS[0];
    els.deckDesc.textContent = active.summary;
  };

  const renderTitleRecords = () => {
    records = loadGoldhandRecords();
    const parts = [];
    if (records.bestHand > 0) parts.push(`单手最高 ${records.bestHand.toLocaleString()} · 最高第 ${records.bestAnte} 关`);
    if (records.wins > 0) parts.push(`已通关 ${records.wins} 次`);
    const today = records.daily[getDailyKey()]?.bestHand || 0;
    if (today > 0) parts.push(`今日单手 ${today.toLocaleString()}`);
    els.titleRecord.textContent = parts.length > 0 ? parts.join('　') : '选牌可预览得分，点「提示最佳」查看推荐组合。';
  };

  const closeInspector = () => {
    inspectedJokerUid = null;
    els.inspector.hidden = true;
    renderJokerTray();
  };

  const getJokerDynamicNote = (j, idx = -1) => {
    if (j.id === 'mirror_seal' && idx >= 0) {
      const right = run.jokers[idx + 1];
      return right && right.id !== 'mirror_seal'
        ? `（当前复制右侧「${right.name}」）`
        : '（右侧暂无可复制奇印，点 ◀ 左移至目标奇印左侧）';
    }
    if (j.id === 'furnace_core') return `（当前 ×${formatMult(getFurnaceMultiplier(run.blindsCleared))}，已破 ${run.blindsCleared} 盲注）`;
    if (j.id === 'gold_fortune') return `（当前 ×${formatMult(Number((1 + Math.floor(Math.max(0, run.gold) / 5) * 0.25).toFixed(2)))}）`;
    return '';
  };

  const renderInspector = () => {
    const j = run.jokers.find((it) => it.uid === inspectedJokerUid);
    if (!j || animating) {
      els.inspector.hidden = true;
      return;
    }
    const idx = run.jokers.indexOf(j);
    const refund = Math.max(2, Math.floor(j.cost / 2));
    els.jiName.textContent = `【${j.seal}】${j.name}`;
    els.jiDesc.textContent = `${j.desc}${getJokerDynamicNote(j, idx)}`;
    els.jiLeft.disabled = idx <= 0;
    els.jiRight.disabled = idx >= run.jokers.length - 1;
    els.jiSell.textContent = `卖出 +$${refund}`;
    els.inspector.hidden = false;
  };

  const renderJokerTray = () => {
    const nodes = Array.from({ length: MAX_JOKERS }, (_, i) => {
      const j = run.jokers[i];
      if (!j) return el('div', 'gh-joker-slot', '奇印位');
      const right = j.id === 'mirror_seal' ? run.jokers[i + 1] : null;
      const mirrorLinked = Boolean(right && right.id !== 'mirror_seal');
      const badgeText = mirrorLinked
        ? `→${right.seal}`
        : j.id === 'furnace_core'
          ? `×${formatMult(getFurnaceMultiplier(run.blindsCleared))}`
          : null;
      return el(
        'button',
        {
          type: 'button',
          className: `gh-joker-chip${j.uid === inspectedJokerUid ? ' is-inspected' : ''}`,
          dataset: { rarity: j.rarity, jokerUid: String(j.uid), mirrorLinked: mirrorLinked ? 'true' : null },
          title: `${j.name}：${j.desc}${getJokerDynamicNote(j, i)}`,
          onClick: () => {
            if (animating) return;
            inspectedJokerUid = inspectedJokerUid === j.uid ? null : j.uid;
            renderJokerTray();
            renderInspector();
          },
        },
        el('span', 'gh-jk-seal', j.seal),
        el('span', 'gh-jk-name', j.name),
        badgeText ? el('span', 'gh-jk-badge', badgeText) : null,
      );
    });
    els.jokerTray.replaceChildren(...nodes);
  };

  const renderFormulaPreview = () => {
    const pv = run.getSelectionPreview();
    const projected = run.roundScore + (pv.valid ? pv.estimatedTotal : 0);
    const gap = Math.max(0, run.targetScore - projected);
    const track = els.progressFill.parentElement;
    track.style.setProperty('--projected', Math.min(100, projected * 100 / run.targetScore) + '%');
    track.classList.toggle('is-short', gap > 0 && run.handsLeft === 1);
    els.target.textContent = pv.valid ? (gap ? '差 ' + gap.toLocaleString() : '预计过关') : run.targetScore.toLocaleString();
    els.target.previousElementSibling.textContent = pv.valid ? (run.handsLeft === 1 ? '末手' : '出牌后') : '目标';
    els.formula.classList.remove('is-fire');
    els.formula.classList.toggle('is-ready-clear', Boolean(pv.valid && pv.willClearBlind));
    els.handName.textContent = pv.handName;
    els.handLv.hidden = !pv.valid;
    if (pv.valid) els.handLv.textContent = `Lv.${pv.level}`;
    els.eqChips.textContent = String(pv.chips);
    els.eqMult.textContent = String(pv.mult);

    if (els.previewPill) {
      if (pv.valid) {
        els.pvPlaceholder.hidden = true;
        els.pvCalc.hidden = false;
        els.pvHand.textContent = pv.handName;
        els.pvChips.textContent = pv.estimatedChips.toLocaleString();
        els.pvMult.textContent = formatMult(pv.estimatedMult);
        els.pvTotal.textContent = `+${pv.estimatedTotal.toLocaleString()}`;
        els.pvClear.hidden = !pv.willClearBlind;
        els.previewPill.classList.add('is-active');
        els.previewPill.classList.toggle('is-clear', pv.willClearBlind);
      } else {
        els.pvPlaceholder.hidden = false;
        els.pvPlaceholder.textContent = run.selectedIds.length ? pv.reason : '选牌后预览得分 · 筹码 × 倍率';
        els.pvCalc.hidden = true;
        els.pvClear.hidden = true;
        els.previewPill.classList.remove('is-active', 'is-clear');
      }
    }
    els.playBtn.classList.toggle('is-clear', Boolean(pv.valid && pv.willClearBlind));
    els.stageHint.textContent = pv.reason
      || (run.boss ? `首领规则 · ${run.boss.name}：${run.boss.desc}` : '点选 1–5 张手牌凑成牌型，或点「提示最佳」快速推荐。');
    return pv;
  };

  const renderHand = (pv = null) => {
    const preview = pv || run.getSelectionPreview();
    const selSet = new Set(run.selectedIds);
    const scoreSet = new Set(preview.scoringIds || []);
    els.handRow.replaceChildren(
      ...run.hand.map((c) =>
        buildCardElement(c, {
          selected: selSet.has(c.id),
          scoring: selSet.has(c.id) && scoreSet.has(c.id),
          disabled: animating || run.state !== 'playing',
          onClick: (id) => {
            if (animating || run.state !== 'playing') return;
            audio.unlock();
            const wasSelected = run.selectedIds.includes(id);
            if (run.toggleSelect(id)) {
              audio.playCardTick(!wasSelected);
              syncPlayingUi();
            }
          },
        }),
      ),
    );
  };

  const renderScoreboard = () => {
    els.ante.textContent = run.endless ? `无尽 · 第 ${run.ante} 关` : `第 ${run.ante} / ${WIN_ANTE} 关`;
    els.blind.textContent = run.getBlindLabel();
    els.bossPill.hidden = !run.boss;
    if (run.boss) els.bossPill.textContent = run.boss.desc;

    els.target.textContent = run.targetScore.toLocaleString();
    els.roundScore.textContent = run.roundScore.toLocaleString();
    els.progressFill.style.width = `${Math.min(100, Math.round((run.roundScore / Math.max(1, run.targetScore)) * 100))}%`;
    els.target.previousElementSibling.textContent = '目标';
    els.progressFill.parentElement.style.removeProperty('--projected');
    els.handsLeft.textContent = String(run.handsLeft);
    els.discardsLeft.textContent = String(run.discardsLeft);
    els.gold.textContent = `$${run.gold}`;
    els.deckLeft.textContent = String(run.drawPile.length);
  };

  const syncPlayingUi = () => {
    renderScoreboard();
    renderJokerTray();
    renderInspector();
    const pv = renderFormulaPreview();
    renderHand(pv);
    els.sortRank.classList.toggle('is-active', run.sortMode === 'rank');
    els.sortRank.setAttribute('aria-pressed', String(run.sortMode === 'rank'));
    els.sortSuit.classList.toggle('is-active', run.sortMode === 'suit');
    els.sortSuit.setAttribute('aria-pressed', String(run.sortMode === 'suit'));
    els.playBtn.disabled = animating || !run.canPlay();
    els.discardBtn.disabled = animating || !run.canDiscard();
    els.hintBtn.disabled = animating || run.state !== 'playing';
  };

  const showVictoryModal = (isRunWin) => {
    const r = run.lastReward;
    els.vicEyebrow.textContent = isRunWin
      ? `第 ${WIN_ANTE} 关首领已破 · 通关凯旋`
      : r.oneShot
        ? `第 ${run.ante} 关 · ${run.getBlindLabel()} 一手速通`
        : `第 ${run.ante} 关 · ${run.getBlindLabel()} 告捷`;
    els.vicTitle.textContent = isRunWin ? '千番加冕！' : r.oneShot ? '一击清台！' : '金筹落袋';
    const rows = [
      ['过关底薪', `+$${r.basePayout}`, ''],
      ['剩余出牌赏金', `+$${r.handsBonus}`, ''],
      ['金币利息（每 $5 息 $1）', `+$${r.interest}`, ''],
      ...(r.oneShotBonus > 0 ? [['一击清台速通赏金', `+$${r.oneShotBonus}`, 'is-bonus']] : []),
      ...(r.goldCardBonus > 0 ? [['鎏金手牌奖励', `+$${r.goldCardBonus}`, '']] : []),
      ['合计获得', `+$${r.totalGold}`, 'is-total'],
    ];
    els.rewardList.replaceChildren(...rows.map(([k, v, cls]) => el('div', `gh-reward-row${cls ? ' ' + cls : ''}`, el('span', null, k), el('strong', null, v))));
    els.toShopBtn.textContent = isRunWin ? '进入青天井无尽（第 9 关+）→' : '进入奇印工坊 →';
    els.vicRestartBtn.hidden = !isRunWin;
    els.victoryOverlay.hidden = false;
    els.toShopBtn.focus({ preventScroll: true });
  };

  const showGameOverModal = () => {
    const isNewBest = persistRecords(false);
    let favId = 'high_card';
    let favCount = -1;
    for (const [id, c] of Object.entries(run.handCounts)) {
      if (c > favCount) { favCount = c; favId = id; }
    }
    els.overLabel.textContent = run.mode === 'daily' ? `每日同局 · ${run.dailyKey}` : '牌局终结';
    els.overBestHand.textContent = run.bestHandScore.toLocaleString();
    els.overNew.hidden = !isNewBest;
    els.overAnte.textContent = `第 ${run.ante} 关 · ${run.getBlindLabel()}`;
    els.overTotal.textContent = run.totalScore.toLocaleString();
    els.overFav.textContent = HAND_MAP[favId]?.name || '高牌';
    els.overOverlay.hidden = false;
    els.overRetry.focus({ preventScroll: true });
  };

  const renderShop = () => {
    const nextIdx = run.blindIndex < 2 ? run.blindIndex + 1 : 0;
    const nextAnte = run.blindIndex < 2 ? run.ante : run.ante + 1;
    const nextLabel = nextIdx === 0 ? '小盲注' : nextIdx === 1 ? '大盲注' : '首领盲注';
    const estTarget = computeBlindTarget(nextAnte, nextIdx, null);
    els.shopNextInfo.textContent = `下一关：第 ${nextAnte} 关 · ${nextLabel}（目标约 ${estTarget.toLocaleString()}）`;
    els.shopSlots.textContent = `奇印 ${run.jokers.length}/${MAX_JOKERS}`;
    els.shopGold.textContent = `$${run.gold}`;

    const rerollCost = run.getRerollCost();
    const hasFreeReroll = run.freeRerolls > 0;
    els.rerollBtn.textContent = hasFreeReroll ? '免费刷新工坊 ($0)' : `刷新工坊 ($${rerollCost})`;
    els.rerollBtn.classList.toggle('is-free', hasFreeReroll);
    els.rerollBtn.disabled = run.gold < rerollCost || Boolean(run.pendingGlyph);
    if (els.freeRerollBadge) els.freeRerollBadge.hidden = !hasFreeReroll;

    renderScoreboard();
    renderJokerTray();
    renderInspector();

    if (run.pendingGlyph) {
      els.shopShelves.hidden = true;
      els.glyphPicker.hidden = false;
      const { item, sampleCards, pickedIds } = run.pendingGlyph;
      els.gpTitle.textContent = `${item.name}：请选最多 ${item.pickCount} 张牌`;
      els.gpSub.textContent = `${item.desc}（已选 ${pickedIds.length}/${item.pickCount}）`;
      const pickSet = new Set(pickedIds);
      els.gpCards.replaceChildren(
        ...sampleCards.map((c) =>
          buildCardElement(c, {
            selected: pickSet.has(c.id),
            onClick: (id) => {
              audio.unlock();
              if (run.toggleGlyphCard(id)) {
                audio.playCardTick(!pickSet.has(id));
                renderShop();
              }
            },
          }),
        ),
      );
      els.gpConfirm.disabled = pickedIds.length === 0;
      els.gpConfirm.textContent = `确认铭刻 (-$${item.cost})`;
      return;
    }

    els.shopShelves.hidden = false;
    els.glyphPicker.hidden = true;

    const makeShopCard = ({ seal, title, desc, price, sold, disabled, rarity = '', onBuy }) =>
      el(
        'button',
        {
          type: 'button',
          className: 'gh-shop-item',
          dataset: { rarity: rarity || null },
          disabled: sold || disabled,
          onClick: !sold && !disabled ? onBuy : null,
        },
        el('div', 'gh-si-left', el('span', 'gh-si-seal', seal), el('div', 'gh-si-meta', el('strong', null, title), el('p', null, desc))),
        el('span', 'gh-si-price', sold ? '已购' : `$${price}`),
      );

    els.shopJokers.replaceChildren(
      ...run.shop.jokers.map((j, idx) =>
        makeShopCard({
          seal: j.seal,
          title: j.name,
          desc: `${j.desc}${getJokerDynamicNote(j)}`,
          price: j.cost,
          sold: j.sold,
          rarity: j.rarity,
          disabled: run.gold < j.cost || run.jokers.length >= MAX_JOKERS,
          onBuy: () => { audio.unlock(); if (run.buyJoker(idx)) { audio.playCoin(); renderShop(); } },
        }),
      ),
    );
    els.shopScrolls.replaceChildren(
      ...run.shop.scrolls.map((sc, idx) => {
        const curLv = run.handLevels[sc.handId] || 1;
        return makeShopCard({
          seal: '谱',
          title: `${sc.name} (Lv.${curLv}→${curLv + 1})`,
          desc: `该牌型永久 +${sc.stepChips} 筹码、+${sc.stepMult} 倍率`,
          price: sc.cost,
          sold: sc.sold,
          disabled: run.gold < sc.cost,
          onBuy: () => { audio.unlock(); if (run.buyScroll(idx)) { audio.playCoin(); renderShop(); } },
        });
      }),
    );
    els.shopGlyphs.replaceChildren(
      ...run.shop.glyphs.map((gl, idx) =>
        makeShopCard({
          seal: gl.seal,
          title: gl.name,
          desc: gl.desc,
          price: gl.cost,
          sold: gl.sold,
          disabled: run.gold < gl.cost,
          onBuy: () => { audio.unlock(); if (run.openGlyphPicker(idx)) { audio.playCardTick(true); renderShop(); } },
        }),
      ),
    );
  };

  const renderHandGuide = () => {
    els.guideList.replaceChildren(
      ...HAND_TYPES.map((h) => {
        const st = getHandStats(h.id, run.handLevels[h.id] || 1);
        const count = run.handCounts[h.id] || 0;
        return el(
          'div',
          'gh-guide-row',
          el('strong', null, st.name),
          el('span', 'gh-hand-lv', `Lv.${st.level}`),
          el('span', 'gh-guide-desc', `${h.desc}${count > 0 ? `（已出 ${count} 次）` : ''}`),
          el('span', 'gh-guide-eq', `${st.chips} × ${st.mult}`),
        );
      }),
    );
  };

  /**
   * Cascading step-by-step Balatro-style scoring animation with ascending pitch chimes.
   */
  const onPlayHand = async () => {
    if (animating || !run.canPlay()) return;
    audio.unlock();
    closeInspector();
    const token = runToken;
    const scoreBefore = run.roundScore;
    const outcome = run.playSelected();
    if (!outcome) return;

    animating = true;
    els.playBtn.disabled = true;
    els.playBtn.classList.remove('is-clear');
    els.discardBtn.disabled = true;
    els.hintBtn.disabled = true;
    els.stageHint.hidden = true;
    els.totalBurst.hidden = true;
    els.totalBurst.classList.remove('is-oneshot');
    if (els.previewPill) {
      els.pvPlaceholder.hidden = false;
      els.pvPlaceholder.textContent = '奇印连锁结算中…';
      els.pvCalc.hidden = true;
      els.pvClear.hidden = true;
      els.previewPill.classList.remove('is-active', 'is-clear');
    }

    // Render played cards into center stage
    const scoringSet = new Set(outcome.scoreRes.scoringIds);
    const playedMap = new Map();
    const playedNodes = outcome.playedCards.map((c) => {
      const node = buildCardElement(c, { selected: false, scoring: false, disabled: true });
      if (!scoringSet.has(c.id)) node.classList.add('is-dim');
      playedMap.set(c.id, node);
      return node;
    });
    els.playedRow.replaceChildren(...playedNodes);

    // Keep held cards visible in hand during cascade
    const heldMap = new Map();
    const heldNodes = outcome.heldCards.map((c) => {
      const node = buildCardElement(c, { disabled: true });
      heldMap.set(c.id, node);
      return node;
    });
    els.handRow.replaceChildren(...heldNodes);

    // Update hands left immediately
    els.handsLeft.textContent = String(run.handsLeft);

    const stepDelay = reduceMotion ? 20 : 155;
    let chimeIdx = 0;

    const bumpFormula = (chips, mult, isC, isM) => {
      els.eqChips.textContent = String(chips);
      els.eqMult.textContent = formatMult(mult);
      if (isC) {
        els.eqChips.classList.add('is-bump');
        setTimeout(() => els.eqChips.classList.remove('is-bump'), 120);
      }
      if (isM) {
        els.eqMult.classList.add('is-bump');
        setTimeout(() => els.eqMult.classList.remove('is-bump'), 120);
      }
      if (scoreBefore + chips * mult >= run.targetScore) {
        els.formula.classList.add('is-fire');
      }
    };

    for (const step of outcome.scoreRes.steps) {
      if (token !== runToken) return;
      if (step.kind === 'base') {
        els.handName.textContent = step.handName;
        els.handLv.hidden = false;
        els.handLv.textContent = `Lv.${step.level}`;
        bumpFormula(step.chips, step.mult, true, true);
        audio.playScoreStep(0);
        await wait(stepDelay);
        if (token !== runToken) return;
      } else if (step.kind === 'card' || step.kind === 'retrigger' || step.kind === 'card_debuff') {
        const node = playedMap.get(step.cardId);
        if (node) {
          node.classList.add('is-pop');
          const variant = step.xMult > 1 ? 'is-xmult' : step.addMult > 0 ? 'is-mult' : 'is-chips';
          attachPopTag(node, step.label, variant);
          setTimeout(() => node.classList.remove('is-pop'), Math.max(90, stepDelay));
        }
        if (step.kind === 'retrigger' && step.jokerUid) {
          const jEl = els.jokerTray.querySelector(`[data-joker-uid="${step.jokerUid}"]`);
          if (jEl) {
            jEl.classList.add('is-pop');
            attachPopTag(jEl, step.label, 'is-xmult');
            setTimeout(() => jEl.classList.remove('is-pop'), 220);
          }
        }
        bumpFormula(step.chips, step.mult, Boolean(step.addChips), Boolean(step.addMult || step.xMult > 1));
        audio.playScoreStep(chimeIdx++, {
          isMult: Boolean(step.addMult),
          isXMult: Boolean(step.xMult > 1),
          isRetrigger: step.kind === 'retrigger',
        });
        await wait(Math.max(55, stepDelay - Math.min(55, chimeIdx * 5)));
        if (token !== runToken) return;
      } else if (step.kind === 'shatter') {
        const node = playedMap.get(step.cardId);
        if (node) {
          node.classList.add('is-shatter');
          attachPopTag(node, step.label, 'is-mult');
        }
        audio.playShatter();
        await wait(stepDelay);
        if (token !== runToken) return;
      } else if (step.kind === 'held_steel') {
        const node = heldMap.get(step.cardId);
        if (node) {
          node.classList.add('is-pop');
          attachPopTag(node, step.label, 'is-xmult');
          setTimeout(() => node.classList.remove('is-pop'), 200);
        }
        bumpFormula(step.chips, step.mult, false, true);
        audio.playScoreStep(chimeIdx++, { isXMult: true });
        await wait(stepDelay);
        if (token !== runToken) return;
      } else if (step.kind === 'joker') {
        const jEl = els.jokerTray.querySelector(`[data-joker-uid="${step.jokerUid}"]`);
        if (jEl) {
          jEl.classList.add('is-pop');
          const variant = step.xMult > 1 ? 'is-xmult' : step.addMult > 0 ? 'is-mult' : 'is-chips';
          attachPopTag(jEl, step.label, variant);
          setTimeout(() => jEl.classList.remove('is-pop'), 220);
        }
        if (step.held && step.cardId) {
          const hEl = heldMap.get(step.cardId);
          if (hEl) {
            hEl.classList.add('is-pop');
            attachPopTag(hEl, step.label, 'is-xmult');
            setTimeout(() => hEl.classList.remove('is-pop'), 220);
          }
        }
        bumpFormula(step.chips, step.mult, Boolean(step.addChips), Boolean(step.addMult || step.xMult > 1));
        audio.playScoreStep(chimeIdx++, {
          isMult: Boolean(step.addMult),
          isXMult: Boolean(step.xMult > 1),
        });
        await wait(Math.max(70, stepDelay - Math.min(45, chimeIdx * 4)));
        if (token !== runToken) return;
      } else if (step.kind === 'total') {
        const isOneShot = Boolean(outcome.blindCleared && outcome.reward?.oneShot);
        els.totalBurst.textContent = isOneShot
          ? `一击清台! +${step.total.toLocaleString()}`
          : `+${step.total.toLocaleString()}`;
        els.totalBurst.classList.toggle('is-oneshot', isOneShot);
        els.totalBurst.hidden = false;
        els.roundScore.textContent = run.roundScore.toLocaleString();
        const pct = Math.min(100, Math.round((run.roundScore / Math.max(1, run.targetScore)) * 100));
        els.progressFill.style.width = `${pct}%`;
        if (isOneShot) {
          fx.burst(76, 0.38);
          setTimeout(() => {
            if (token === runToken) fx.burst(38, 0.48);
          }, 160);
        } else if (outcome.blindCleared || step.total >= run.targetScore * 0.7) {
          fx.burst(outcome.blindCleared ? 54 : 26, 0.42);
        }
        if (outcome.blindCleared) {
          audio.playBlindClear();
          celebrate('gold');
        }
        else if (outcome.gameOver) audio.playGameOver();
        else audio.playCoin();
        await wait(reduceMotion ? 160 : isOneShot ? 740 : 580);
        if (token !== runToken) return;
      }
    }

    if (token !== runToken) return;
    els.playedRow.replaceChildren();
    els.totalBurst.hidden = true;
    els.totalBurst.classList.remove('is-oneshot');
    els.stageHint.hidden = false;
    animating = false;

    if (outcome.runWon) {
      persistRecords(true);
      syncPlayingUi();
      showVictoryModal(true);
    } else if (outcome.blindCleared) {
      persistRecords(false);
      syncPlayingUi();
      showVictoryModal(false);
    } else if (outcome.gameOver) {
      syncPlayingUi();
      showGameOverModal();
    } else {
      syncPlayingUi();
    }
  };

  const onDiscard = () => {
    if (animating || !run.canDiscard()) return;
    audio.unlock();
    const res = run.discardSelected();
    if (!res) return;
    audio.playDiscard();
    syncPlayingUi();
  };

  const startNewRun = (mode = 'standard') => {
    runToken += 1;
    animating = false;
    audio.unlock();
    closeInspector();
    els.titleOverlay.hidden = true;
    els.victoryOverlay.hidden = true;
    els.shopOverlay.hidden = true;
    els.overOverlay.hidden = true;
    els.playedRow.replaceChildren();
    els.totalBurst.hidden = true;
    els.totalBurst.classList.remove('is-oneshot');
    els.stageHint.hidden = false;
    run.start({ deckId: selectedDeckId, mode, dailyKey: getDailyKey() });
    audio.playCardTick(true);
    syncPlayingUi();
  };

  const toTitle = () => {
    runToken += 1;
    animating = false;
    closeInspector();
    els.victoryOverlay.hidden = true;
    els.shopOverlay.hidden = true;
    els.overOverlay.hidden = true;
    els.playedRow.replaceChildren();
    els.totalBurst.hidden = true;
    els.totalBurst.classList.remove('is-oneshot');
    els.stageHint.hidden = false;
    els.titleOverlay.hidden = false;
    run.state = 'title';
    renderTitleRecords();
  };

  // Wire events
  const unbindDeckRadio = bindRadioGroup(els.deckBar);
  bindDialogFallback(els.guideDialog);
  els.startBtn.addEventListener('click', () => startNewRun('standard'));
  els.dailyBtn.addEventListener('click', () => startNewRun('daily'));
  els.restartBtn.addEventListener('click', () => startNewRun(run.mode));
  els.playBtn.addEventListener('click', onPlayHand);
  els.discardBtn.addEventListener('click', onDiscard);
  els.sortRank.addEventListener('click', () => {
    if (animating) return;
    run.setSortMode('rank');
    audio.playCardTick(true);
    syncPlayingUi();
  });
  els.sortSuit.addEventListener('click', () => {
    if (animating) return;
    run.setSortMode('suit');
    audio.playCardTick(true);
    syncPlayingUi();
  });
  els.hintBtn.addEventListener('click', () => {
    if (animating || run.state !== 'playing') return;
    audio.unlock();
    run.selectSuggested();
    audio.playCardTick(true);
    syncPlayingUi();
  });
  els.guideBtn.addEventListener('click', () => {
    renderHandGuide();
    openDialog(els.guideDialog);
  });
  els.muteBtn.addEventListener('click', () => {
    audio.toggleMute();
    syncMuteButton();
    try { gameStorage({ silent: true })?.setItem('goldhand_muted', String(audio.isMuted())); } catch { /* ignore */ }
  });

  els.jiLeft.addEventListener('click', () => {
    if (run.moveJoker(inspectedJokerUid, -1)) {
      audio.playCardTick(true);
      renderJokerTray();
      renderInspector();
      if (run.state === 'playing') renderFormulaPreview();
    }
  });
  els.jiRight.addEventListener('click', () => {
    if (run.moveJoker(inspectedJokerUid, 1)) {
      audio.playCardTick(true);
      renderJokerTray();
      renderInspector();
      if (run.state === 'playing') renderFormulaPreview();
    }
  });
  els.jiSell.addEventListener('click', () => {
    const refund = run.sellJoker(inspectedJokerUid);
    if (refund > 0) {
      audio.playCoin();
      inspectedJokerUid = null;
      els.inspector.hidden = true;
      if (run.state === 'shop') renderShop();
      else syncPlayingUi();
    }
  });
  els.jiClose.addEventListener('click', closeInspector);

  els.toShopBtn.addEventListener('click', () => {
    audio.unlock();
    const contEndless = run.state === 'victory_run';
    if (run.enterShop({ continueEndless: contEndless })) {
      els.victoryOverlay.hidden = true;
      els.shopOverlay.hidden = false;
      audio.playCoin();
      renderShop();
    }
  });
  els.vicRestartBtn.addEventListener('click', () => startNewRun(run.mode));
  els.rerollBtn.addEventListener('click', () => {
    audio.unlock();
    if (run.rerollShop()) {
      audio.playCardTick(true);
      renderShop();
    }
  });
  els.gpConfirm.addEventListener('click', () => {
    audio.unlock();
    if (run.confirmGlyph()) {
      audio.playCoin();
      renderShop();
    }
  });
  els.gpCancel.addEventListener('click', () => {
    run.cancelGlyphPicker();
    renderShop();
  });
  els.nextBlindBtn.addEventListener('click', () => {
    audio.unlock();
    closeInspector();
    if (run.nextBlind()) {
      els.shopOverlay.hidden = true;
      audio.playCardTick(true);
      syncPlayingUi();
    }
  });
  els.overRetry.addEventListener('click', () => startNewRun(run.mode));
  els.overTitleBtn.addEventListener('click', toTitle);

  const onKeyDown = (e) => {
    if (isImeEvent(e) || e.repeat || e.metaKey || e.ctrlKey || e.altKey) return;
    if (els.guideDialog.open) return;
    const k = String(e.key || '').toLowerCase();
    if (k === 'escape') {
      if (run.pendingGlyph && !els.glyphPicker.hidden) {
        e.preventDefault();
        run.cancelGlyphPicker();
        renderShop();
        return;
      }
      if (!els.inspector.hidden) {
        e.preventDefault();
        closeInspector();
        return;
      }
      return;
    }
    if (k === 'm') {
      els.muteBtn.click();
      return;
    }
    if (run.state === 'playing' && !animating) {
      if ((k === 'enter' || k === ' ') && !e.target?.closest?.('button, a')) {
        if (run.canPlay()) {
          e.preventDefault();
          onPlayHand();
        }
      } else if (k === 'd' && run.canDiscard()) {
        onDiscard();
      } else if (k === 'h') {
        els.hintBtn.click();
      } else if (k === 's') {
        run.setSortMode(run.sortMode === 'rank' ? 'suit' : 'rank');
        syncPlayingUi();
      }
    }
  };
  window.addEventListener('keydown', onKeyDown);

  const destroy = () => {
    runToken += 1;
    animating = false;
    window.removeEventListener('keydown', onKeyDown);
    window.removeEventListener('pagehide', onPageHide);
    unbindDeckRadio?.();
    unwatchReducedMotion?.();
    fx.destroy();
  };

  const onPageHide = (e) => {
    if (!e?.persisted) destroy();
  };
  window.addEventListener('pagehide', onPageHide);

  renderDeckPicker();
  renderTitleRecords();

  // Seed initial background board so table behind title looks alive
  run.start({ deckId: selectedDeckId, mode: 'standard', seed: 2026 });
  run.state = 'title';
  syncPlayingUi();

  const urlParams = new URLSearchParams(window.location?.search || '');
  if (urlParams.get('mode') === 'daily') {
    startNewRun('daily');
  } else if (urlParams.get('play') === '1') {
    startNewRun('standard');
  }

  window.__GOLDHAND__ = { run, startNewRun, audio, fx, destroy };
  return { run, startNewRun, destroy };
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', bootGoldhand, { once: true });
  } else {
    bootGoldhand();
  }
}

registerServiceWorker();
