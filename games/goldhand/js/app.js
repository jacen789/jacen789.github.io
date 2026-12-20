/**
 * 《千番金筹 · GOLDHAND》交互界面、逐拍连爆计分演出与烟花粒子控制器
 */
import { GoldhandAudio } from './audio.js';
import { GoldhandRun, WIN_ANTE, getDailyKey } from './engine.js';
import { HAND_MAP, HAND_TYPES, SUIT_META, getHandStats, rankLabel } from './hands.js';
import { ENHANCEMENTS, MAX_JOKERS, STARTER_DECKS, computeBlindTarget, getFurnaceMultiplier } from './jokers.js';

export const GOLDHAND_STORAGE_KEY = 'goldhand_records_v1';

function formatMult(mult) {
  return Number.isInteger(mult) ? String(mult) : Number(mult.toFixed(2)).toString();
}

export function loadGoldhandRecords() {
  const fallback = { bestHand: 0, bestAnte: 1, wins: 0, daily: {} };
  try {
    const raw = localStorage.getItem(GOLDHAND_STORAGE_KEY);
    if (!raw) return fallback;
    const p = JSON.parse(raw);
    if (!p || typeof p !== 'object') return fallback;
    return {
      bestHand: Math.max(0, Number(p.bestHand) || 0),
      bestAnte: Math.max(1, Number(p.bestAnte) || 1),
      wins: Math.max(0, Number(p.wins) || 0),
      daily: p.daily && typeof p.daily === 'object' ? p.daily : {},
    };
  } catch {
    return fallback;
  }
}

function saveGoldhandRecords(rec) {
  try {
    localStorage.setItem(GOLDHAND_STORAGE_KEY, JSON.stringify(rec));
  } catch { /* ignore private browsing */ }
}

function wait(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function createCelebrationFx(canvas, reduceMotion) {
  if (!canvas) return { burst() {}, destroy() {} };
  const ctx = canvas.getContext('2d');
  const particles = [];
  let rafId = null;
  let lastTs = 0;

  const resize = () => {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = Math.round(window.innerWidth * dpr);
    canvas.height = Math.round(window.innerHeight * dpr);
    ctx?.setTransform(dpr, 0, 0, dpr, 0, 0);
  };

  const loop = (now) => {
    rafId = null;
    if (!ctx) return;
    const dt = lastTs ? Math.min(0.05, Math.max(0.001, (now - lastTs) * 0.001)) : 0.016;
    lastTs = now;
    ctx.clearRect(0, 0, window.innerWidth, window.innerHeight);

    for (let i = particles.length - 1; i >= 0; i--) {
      const p = particles[i];
      p.life -= dt;
      if (p.life <= 0) {
        particles.splice(i, 1);
        continue;
      }
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vy += 460 * dt;
      p.rot += p.vrot * dt;
      ctx.save();
      ctx.globalAlpha = Math.min(1, p.life / (p.maxLife * 0.5));
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rot);
      ctx.fillStyle = p.color;
      ctx.fillRect(-p.w * 0.5, -p.h * 0.5, p.w, p.h);
      ctx.restore();
    }

    if (particles.length > 0) {
      rafId = requestAnimationFrame(loop);
    }
  };

  const burst = (count = 36, originY = 0.45) => {
    if (reduceMotion) return;
    resize();
    const colors = ['#fde047', '#e2a84b', '#38bdf8', '#e5484d', '#f8f4ea'];
    const cx = window.innerWidth * 0.5;
    const cy = window.innerHeight * originY;
    for (let i = 0; i < count; i++) {
      const a = -Math.PI * 0.5 + (Math.random() - 0.5) * Math.PI * 1.4;
      const sp = 180 + Math.random() * 440;
      const maxLife = 0.65 + Math.random() * 0.55;
      particles.push({
        x: cx + (Math.random() - 0.5) * 140,
        y: cy,
        vx: Math.cos(a) * sp,
        vy: Math.sin(a) * sp - 90,
        rot: Math.random() * Math.PI * 2,
        vrot: (Math.random() - 0.5) * 12,
        w: 5 + Math.random() * 6,
        h: 4 + Math.random() * 5,
        color: colors[i % colors.length],
        life: maxLife,
        maxLife,
      });
    }
    if (rafId === null) {
      lastTs = performance.now();
      rafId = requestAnimationFrame(loop);
    }
  };

  window.addEventListener('resize', resize);
  return {
    burst,
    destroy() {
      window.removeEventListener('resize', resize);
      if (rafId !== null) cancelAnimationFrame(rafId);
    },
  };
}

function buildCardElement(card, { selected = false, scoring = false, onClick = null, disabled = false } = {}) {
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'gh-card';
  btn.dataset.cardId = String(card.id);
  btn.disabled = disabled;

  if (card.faceDown) {
    btn.classList.add('is-facedown');
    if (selected) btn.classList.add('is-selected');
    const q = document.createElement('span');
    q.className = 'gh-card-center';
    q.textContent = '✦';
    btn.append(q);
    btn.setAttribute('aria-label', '暗置手牌');
    if (onClick) btn.addEventListener('click', () => onClick(card.id));
    return btn;
  }

  const suit = SUIT_META[card.suit];
  btn.dataset.suit = card.suit;
  if (card.enhance) btn.dataset.enhance = card.enhance;
  if (selected) btn.classList.add('is-selected');
  if (scoring) btn.classList.add('is-scoring');

  const corner = document.createElement('div');
  corner.className = 'gh-card-corner';
  const rEl = document.createElement('span');
  rEl.className = 'gh-card-rank';
  rEl.textContent = rankLabel(card.rank);
  const sEl = document.createElement('span');
  sEl.className = 'gh-card-suit-sm';
  sEl.textContent = suit.symbol;
  corner.append(rEl, sEl);

  const center = document.createElement('div');
  center.className = 'gh-card-center';
  center.textContent = suit.symbol;

  const foot = document.createElement('div');
  foot.className = 'gh-card-foot';
  if (card.enhance && ENHANCEMENTS[card.enhance]) {
    const tag = document.createElement('span');
    tag.className = 'gh-card-enh-tag';
    tag.textContent = ENHANCEMENTS[card.enhance].name;
    foot.append(tag);
  }
  if (card.seal) {
    const dot = document.createElement('span');
    dot.className = 'gh-card-seal-dot';
    dot.title = '红印：计分重触发两次';
    foot.append(dot);
  }

  btn.setAttribute('aria-label', `${suit.name}${rankLabel(card.rank)}${card.enhance ? ' ' + ENHANCEMENTS[card.enhance].name : ''}${card.seal ? ' 红印' : ''}`);
  btn.setAttribute('aria-pressed', String(selected));
  btn.append(corner, center, foot);
  if (onClick) btn.addEventListener('click', () => onClick(card.id));
  return btn;
}

function attachPopTag(targetEl, text, variant = '') {
  if (!targetEl) return;
  const tag = document.createElement('span');
  tag.className = `gh-pop-tag${variant ? ' ' + variant : ''}`;
  tag.textContent = text;
  targetEl.append(tag);
  setTimeout(() => tag.remove(), 580);
}

export function bootGoldhand() {
  if (typeof document === 'undefined') return null;
  const root = document.getElementById('gh-app');
  if (!root) return null;

  const reduceMotion = typeof window !== 'undefined' &&
    Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
  const run = new GoldhandRun();
  const audio = new GoldhandAudio();
  const fx = createCelebrationFx(document.getElementById('gh-fx-canvas'), reduceMotion);
  let records = loadGoldhandRecords();
  let selectedDeckId = STARTER_DECKS[0].id;
  let inspectedJokerUid = null;
  let animating = false;

  const els = {
    ante: document.getElementById('gh-ante'),
    blind: document.getElementById('gh-blind'),
    bossPill: document.getElementById('gh-boss-pill'),
    jokerTray: document.getElementById('gh-joker-tray'),
    inspector: document.getElementById('gh-joker-inspector'),
    jiName: document.getElementById('gh-ji-name'),
    jiDesc: document.getElementById('gh-ji-desc'),
    jiLeft: document.getElementById('gh-ji-left'),
    jiRight: document.getElementById('gh-ji-right'),
    jiSell: document.getElementById('gh-ji-sell'),
    jiClose: document.getElementById('gh-ji-close'),
    guideBtn: document.getElementById('gh-guide-btn'),
    muteBtn: document.getElementById('gh-mute-btn'),
    restartBtn: document.getElementById('gh-restart-btn'),
    target: document.getElementById('gh-target'),
    progressFill: document.getElementById('gh-progress-fill'),
    roundScore: document.getElementById('gh-round-score'),
    formula: document.getElementById('gh-formula'),
    handName: document.getElementById('gh-hand-name'),
    handLv: document.getElementById('gh-hand-lv'),
    eqChips: document.getElementById('gh-eq-chips'),
    eqMult: document.getElementById('gh-eq-mult'),
    handsLeft: document.getElementById('gh-hands-left'),
    discardsLeft: document.getElementById('gh-discards-left'),
    gold: document.getElementById('gh-gold'),
    deckLeft: document.getElementById('gh-deck-left'),
    stageHint: document.getElementById('gh-stage-hint'),
    playedRow: document.getElementById('gh-played-row'),
    totalBurst: document.getElementById('gh-total-burst'),
    handRow: document.getElementById('gh-hand-row'),
    previewPill: document.getElementById('gh-preview-pill'),
    pvPlaceholder: document.getElementById('gh-pv-placeholder'),
    pvCalc: document.getElementById('gh-pv-calc'),
    pvHand: document.getElementById('gh-pv-hand'),
    pvChips: document.getElementById('gh-pv-chips'),
    pvMult: document.getElementById('gh-pv-mult'),
    pvTotal: document.getElementById('gh-pv-total'),
    pvClear: document.getElementById('gh-pv-clear'),
    sortRank: document.getElementById('gh-sort-rank'),
    sortSuit: document.getElementById('gh-sort-suit'),
    hintBtn: document.getElementById('gh-hint-btn'),
    playBtn: document.getElementById('gh-play-btn'),
    discardBtn: document.getElementById('gh-discard-btn'),
    titleOverlay: document.getElementById('gh-title'),
    deckBar: document.getElementById('gh-deck-bar'),
    deckDesc: document.getElementById('gh-deck-desc'),
    startBtn: document.getElementById('gh-start-btn'),
    dailyBtn: document.getElementById('gh-daily-btn'),
    titleRecord: document.getElementById('gh-title-record'),
    victoryOverlay: document.getElementById('gh-victory'),
    vicEyebrow: document.getElementById('gh-vic-eyebrow'),
    vicTitle: document.getElementById('gh-vic-title'),
    rewardList: document.getElementById('gh-reward-list'),
    toShopBtn: document.getElementById('gh-to-shop-btn'),
    vicRestartBtn: document.getElementById('gh-vic-restart-btn'),
    shopOverlay: document.getElementById('gh-shop'),
    shopNextInfo: document.getElementById('gh-shop-next-info'),
    shopSlots: document.getElementById('gh-shop-slots'),
    shopGold: document.getElementById('gh-shop-gold'),
    shopShelves: document.getElementById('gh-shop-shelves'),
    shopJokers: document.getElementById('gh-shop-jokers'),
    shopScrolls: document.getElementById('gh-shop-scrolls'),
    shopGlyphs: document.getElementById('gh-shop-glyphs'),
    glyphPicker: document.getElementById('gh-glyph-picker'),
    gpTitle: document.getElementById('gh-gp-title'),
    gpSub: document.getElementById('gh-gp-sub'),
    gpCards: document.getElementById('gh-gp-cards'),
    gpConfirm: document.getElementById('gh-gp-confirm'),
    gpCancel: document.getElementById('gh-gp-cancel'),
    rerollBtn: document.getElementById('gh-reroll-btn'),
    freeRerollBadge: document.getElementById('gh-free-reroll-badge'),
    nextBlindBtn: document.getElementById('gh-next-blind-btn'),
    overOverlay: document.getElementById('gh-over'),
    overLabel: document.getElementById('gh-over-label'),
    overBestHand: document.getElementById('gh-over-best-hand'),
    overNew: document.getElementById('gh-over-new'),
    overAnte: document.getElementById('gh-over-ante'),
    overTotal: document.getElementById('gh-over-total'),
    overFav: document.getElementById('gh-over-fav'),
    overRetry: document.getElementById('gh-over-retry'),
    overTitleBtn: document.getElementById('gh-over-title-btn'),
    guideDialog: document.getElementById('gh-guide-dialog'),
    guideList: document.getElementById('gh-guide-list'),
  };

  try {
    if (localStorage.getItem('goldhand_muted') === 'true') {
      audio.setMuted(true);
      els.muteBtn?.classList.add('is-muted');
      els.muteBtn?.setAttribute('aria-pressed', 'true');
    }
  } catch { /* ignore */ }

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
    }
    saveGoldhandRecords(records);
    renderTitleRecords();
    return isNewBest;
  };

  const renderDeckPicker = () => {
    const btns = STARTER_DECKS.map((d) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = `gh-deck-pill${d.id === selectedDeckId ? ' is-selected' : ''}`;
      b.setAttribute('role', 'radio');
      b.setAttribute('aria-checked', String(d.id === selectedDeckId));
      b.textContent = d.name;
      b.addEventListener('click', () => {
        selectedDeckId = d.id;
        renderDeckPicker();
      });
      return b;
    });
    els.deckBar.replaceChildren(...btns);
    const active = STARTER_DECKS.find((d) => d.id === selectedDeckId) || STARTER_DECKS[0];
    els.deckDesc.textContent = active.summary;
  };

  const renderTitleRecords = () => {
    records = loadGoldhandRecords();
    const parts = [];
    if (records.bestHand > 0) {
      parts.push(`单手最高 ${records.bestHand.toLocaleString()} · 最高第 ${records.bestAnte} 关`);
    }
    if (records.wins > 0) parts.push(`已通关 ${records.wins} 次`);
    const today = records.daily[getDailyKey()]?.bestHand || 0;
    if (today > 0) parts.push(`今日单手 ${today.toLocaleString()}`);
    els.titleRecord.textContent = parts.length > 0
      ? parts.join('　')
      : '点选 1–5 张手牌即可实时预览牌型与倍率 · 内置「提示最佳」助你 3 秒上手。';
  };

  const closeInspector = () => {
    inspectedJokerUid = null;
    els.inspector.hidden = true;
    renderJokerTray();
  };

  const getJokerDynamicNote = (j, idx = -1) => {
    if (j.id === 'mirror_seal' && idx >= 0) {
      const right = run.jokers[idx + 1];
      if (right && right.id !== 'mirror_seal') return `（当前复制右侧「${right.name}」）`;
      return '（右侧暂无可复制奇印，点 ◀ 左移至目标奇印左侧）';
    }
    if (j.id === 'furnace_core') {
      return `（当前 ×${formatMult(getFurnaceMultiplier(run.blindsCleared))}，已破 ${run.blindsCleared} 盲注）`;
    }
    if (j.id === 'gold_fortune') {
      const gx = Number((1 + Math.floor(Math.max(0, run.gold) / 5) * 0.25).toFixed(2));
      return `（当前 ×${formatMult(gx)}）`;
    }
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
    const nodes = [];
    for (let i = 0; i < MAX_JOKERS; i++) {
      const j = run.jokers[i];
      if (!j) {
        const empty = document.createElement('div');
        empty.className = 'gh-joker-slot';
        empty.textContent = '奇印位';
        nodes.push(empty);
        continue;
      }
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `gh-joker-chip${j.uid === inspectedJokerUid ? ' is-inspected' : ''}`;
      btn.dataset.rarity = j.rarity;
      btn.dataset.jokerUid = String(j.uid);
      const dynamicNote = getJokerDynamicNote(j, i);
      btn.title = `${j.name}：${j.desc}${dynamicNote}`;

      const seal = document.createElement('span');
      seal.className = 'gh-jk-seal';
      seal.textContent = j.seal;
      const name = document.createElement('span');
      name.className = 'gh-jk-name';
      name.textContent = j.name;
      btn.append(seal, name);

      if (j.id === 'mirror_seal') {
        const right = run.jokers[i + 1];
        if (right && right.id !== 'mirror_seal') {
          btn.dataset.mirrorLinked = 'true';
          const badge = document.createElement('span');
          badge.className = 'gh-jk-badge';
          badge.textContent = `→${right.seal}`;
          btn.append(badge);
        }
      } else if (j.id === 'furnace_core') {
        const badge = document.createElement('span');
        badge.className = 'gh-jk-badge';
        badge.textContent = `×${formatMult(getFurnaceMultiplier(run.blindsCleared))}`;
        btn.append(badge);
      }

      btn.addEventListener('click', () => {
        if (animating) return;
        inspectedJokerUid = inspectedJokerUid === j.uid ? null : j.uid;
        renderJokerTray();
        renderInspector();
      });
      nodes.push(btn);
    }
    els.jokerTray.replaceChildren(...nodes);
  };

  const renderFormulaPreview = () => {
    const pv = run.getSelectionPreview();
    const projected = run.roundScore + (pv.valid ? pv.estimatedTotal : 0);
    const gap = Math.max(0, run.targetScore - projected);
    const track = els.progressFill.parentElement;
    track.style.setProperty('--projected', Math.min(100, projected * 100 / run.targetScore) + '%');
    track.classList.toggle('is-short', gap > 0 && run.handsLeft === 1);
    els.target.textContent = pv.valid ? (gap ? '差 ' + gap.toLocaleString() : '预计过关')
      : run.targetScore.toLocaleString();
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
        els.pvPlaceholder.textContent = pv.reason || '点选 1–5 张手牌，实时查看奇印连锁预计得分';
        els.pvCalc.hidden = true;
        els.pvClear.hidden = true;
        els.previewPill.classList.remove('is-active', 'is-clear');
      }
    }
    els.playBtn.classList.toggle('is-clear', Boolean(pv.valid && pv.willClearBlind));

    if (pv.reason) {
      els.stageHint.textContent = pv.reason;
    } else if (run.boss) {
      els.stageHint.textContent = `首领规则 · ${run.boss.name}：${run.boss.desc}`;
    } else {
      els.stageHint.textContent = '点选 1–5 张手牌凑成牌型，或点「提示最佳」快速推荐。';
    }
    return pv;
  };

  const renderHand = (pv = null) => {
    const preview = pv || run.getSelectionPreview();
    const selSet = new Set(run.selectedIds);
    const scoreSet = new Set(preview.scoringIds || []);
    const cards = run.hand.map((c) =>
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
      })
    );
    els.handRow.replaceChildren(...cards);
  };

  const renderScoreboard = () => {
    els.ante.textContent = run.endless ? `无尽 · 第 ${run.ante} 关` : `第 ${run.ante} / ${WIN_ANTE} 关`;
    els.blind.textContent = run.getBlindLabel();
    els.bossPill.hidden = !run.boss;
    if (run.boss) els.bossPill.textContent = run.boss.desc;

    els.target.textContent = run.targetScore.toLocaleString();
    els.roundScore.textContent = run.roundScore.toLocaleString();
    const pct = Math.min(100, Math.round((run.roundScore / Math.max(1, run.targetScore)) * 100));
    els.progressFill.style.width = `${pct}%`;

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
    els.sortSuit.classList.toggle('is-active', run.sortMode === 'suit');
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
    ];
    if (r.oneShotBonus > 0) rows.push(['一击清台速通赏金', `+$${r.oneShotBonus}`, 'is-bonus']);
    if (r.goldCardBonus > 0) rows.push(['鎏金手牌奖励', `+$${r.goldCardBonus}`, '']);
    rows.push(['合计获得', `+$${r.totalGold}`, 'is-total']);

    const nodes = rows.map(([k, v, cls]) => {
      const div = document.createElement('div');
      div.className = `gh-reward-row${cls ? ' ' + cls : ''}`;
      const s1 = document.createElement('span');
      s1.textContent = k;
      const s2 = document.createElement('strong');
      s2.textContent = v;
      div.append(s1, s2);
      return div;
    });
    els.rewardList.replaceChildren(...nodes);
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

    // Glyph picker active?
    if (run.pendingGlyph) {
      els.shopShelves.hidden = true;
      els.glyphPicker.hidden = false;
      const { item, sampleCards, pickedIds } = run.pendingGlyph;
      els.gpTitle.textContent = `${item.name}：请选最多 ${item.pickCount} 张牌`;
      els.gpSub.textContent = `${item.desc}（已选 ${pickedIds.length}/${item.pickCount}）`;
      const pickSet = new Set(pickedIds);
      const cardEls = sampleCards.map((c) =>
        buildCardElement(c, {
          selected: pickSet.has(c.id),
          onClick: (id) => {
            audio.unlock();
            if (run.toggleGlyphCard(id)) {
              audio.playCardTick(!pickSet.has(id));
              renderShop();
            }
          },
        })
      );
      els.gpCards.replaceChildren(...cardEls);
      els.gpConfirm.disabled = pickedIds.length === 0;
      els.gpConfirm.textContent = `确认铭刻 (-$${item.cost})`;
      return;
    }

    els.shopShelves.hidden = false;
    els.glyphPicker.hidden = true;

    const makeShopCard = ({ seal, title, desc, price, sold, disabled, rarity = '', onBuy }) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'gh-shop-item';
      if (rarity) btn.dataset.rarity = rarity;
      btn.disabled = sold || disabled;
      const left = document.createElement('div');
      left.className = 'gh-si-left';
      const sEl = document.createElement('span');
      sEl.className = 'gh-si-seal';
      sEl.textContent = seal;
      const meta = document.createElement('div');
      meta.className = 'gh-si-meta';
      const st = document.createElement('strong');
      st.textContent = title;
      const p = document.createElement('p');
      p.textContent = desc;
      meta.append(st, p);
      left.append(sEl, meta);
      const pr = document.createElement('span');
      pr.className = 'gh-si-price';
      pr.textContent = sold ? '已购' : `$${price}`;
      btn.append(left, pr);
      if (!sold && !disabled) btn.addEventListener('click', onBuy);
      return btn;
    };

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
          onBuy: () => {
            audio.unlock();
            if (run.buyJoker(idx)) {
              audio.playCoin();
              renderShop();
            }
          },
        })
      )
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
          onBuy: () => {
            audio.unlock();
            if (run.buyScroll(idx)) {
              audio.playCoin();
              renderShop();
            }
          },
        });
      })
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
          onBuy: () => {
            audio.unlock();
            if (run.openGlyphPicker(idx)) {
              audio.playCardTick(true);
              renderShop();
            }
          },
        })
      )
    );
  };

  const renderHandGuide = () => {
    const rows = HAND_TYPES.map((h) => {
      const st = getHandStats(h.id, run.handLevels[h.id] || 1);
      const count = run.handCounts[h.id] || 0;
      const row = document.createElement('div');
      row.className = 'gh-guide-row';
      const name = document.createElement('strong');
      name.textContent = st.name;
      const lv = document.createElement('span');
      lv.className = 'gh-hand-lv';
      lv.textContent = `Lv.${st.level}`;
      const desc = document.createElement('span');
      desc.className = 'gh-guide-desc';
      desc.textContent = `${h.desc}${count > 0 ? `（已出 ${count} 次）` : ''}`;
      const eq = document.createElement('span');
      eq.className = 'gh-guide-eq';
      eq.textContent = `${st.chips} × ${st.mult}`;
      row.append(name, lv, desc, eq);
      return row;
    });
    els.guideList.replaceChildren(...rows);
  };

  /**
   * Cascading step-by-step Balatro-style scoring animation with ascending pitch chimes.
   */
  const onPlayHand = async () => {
    if (animating || !run.canPlay()) return;
    audio.unlock();
    closeInspector();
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
      const el = buildCardElement(c, { selected: false, scoring: false, disabled: true });
      if (!scoringSet.has(c.id)) el.classList.add('is-dim');
      playedMap.set(c.id, el);
      return el;
    });
    els.playedRow.replaceChildren(...playedNodes);

    // Keep held cards visible in hand during cascade
    const heldMap = new Map();
    const heldNodes = outcome.heldCards.map((c) => {
      const el = buildCardElement(c, { disabled: true });
      heldMap.set(c.id, el);
      return el;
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
      if (step.kind === 'base') {
        els.handName.textContent = step.handName;
        els.handLv.hidden = false;
        els.handLv.textContent = `Lv.${step.level}`;
        bumpFormula(step.chips, step.mult, true, true);
        audio.playScoreStep(0);
        await wait(stepDelay);
      } else if (step.kind === 'card' || step.kind === 'retrigger' || step.kind === 'card_debuff') {
        const el = playedMap.get(step.cardId);
        if (el) {
          el.classList.add('is-pop');
          const variant = step.xMult > 1 ? 'is-xmult' : step.addMult > 0 ? 'is-mult' : 'is-chips';
          attachPopTag(el, step.label, variant);
          setTimeout(() => el.classList.remove('is-pop'), Math.max(90, stepDelay));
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
      } else if (step.kind === 'shatter') {
        const el = playedMap.get(step.cardId);
        if (el) {
          el.classList.add('is-shatter');
          attachPopTag(el, step.label, 'is-mult');
        }
        audio.playShatter();
        await wait(stepDelay);
      } else if (step.kind === 'held_steel') {
        const el = heldMap.get(step.cardId);
        if (el) {
          el.classList.add('is-pop');
          attachPopTag(el, step.label, 'is-xmult');
          setTimeout(() => el.classList.remove('is-pop'), 200);
        }
        bumpFormula(step.chips, step.mult, false, true);
        audio.playScoreStep(chimeIdx++, { isXMult: true });
        await wait(stepDelay);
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
          setTimeout(() => fx.burst(38, 0.48), 160);
        } else if (outcome.blindCleared || step.total >= run.targetScore * 0.7) {
          fx.burst(outcome.blindCleared ? 54 : 26, 0.42);
        }
        if (outcome.blindCleared) audio.playBlindClear();
        else if (outcome.gameOver) audio.playGameOver();
        else audio.playCoin();
        await wait(reduceMotion ? 160 : isOneShot ? 740 : 580);
      }
    }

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
    audio.unlock();
    closeInspector();
    els.titleOverlay.hidden = true;
    els.victoryOverlay.hidden = true;
    els.shopOverlay.hidden = true;
    els.overOverlay.hidden = true;
    els.playedRow.replaceChildren();
    els.totalBurst.hidden = true;
    els.stageHint.hidden = false;
    run.start({ deckId: selectedDeckId, mode, dailyKey: getDailyKey() });
    audio.playCardTick(true);
    syncPlayingUi();
  };

  const toTitle = () => {
    closeInspector();
    els.victoryOverlay.hidden = true;
    els.shopOverlay.hidden = true;
    els.overOverlay.hidden = true;
    els.titleOverlay.hidden = false;
    run.state = 'title';
    renderTitleRecords();
  };

  // Wire events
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
    els.guideDialog.showModal();
  });
  els.muteBtn.addEventListener('click', () => {
    audio.setMuted(!audio.muted);
    els.muteBtn.classList.toggle('is-muted', audio.muted);
    els.muteBtn.setAttribute('aria-pressed', String(audio.muted));
    try { localStorage.setItem('goldhand_muted', String(audio.muted)); } catch { /* ignore */ }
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

  window.addEventListener('keydown', (e) => {
    if (e.repeat || e.metaKey || e.ctrlKey || e.altKey) return;
    if (els.guideDialog.open) return;
    const k = String(e.key || '').toLowerCase();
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
  });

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

  window.__GOLDHAND__ = { run, startNewRun, audio, fx };
  return { run, startNewRun };
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', bootGoldhand, { once: true });
  } else {
    bootGoldhand();
  }
}

if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator && typeof window !== 'undefined') {
  window.addEventListener('load', () => {
    if (/^https?:$/.test(window.location?.protocol || '')) {
      navigator.serviceWorker.register('./sw.js').catch(() => {});
    }
  });
}
