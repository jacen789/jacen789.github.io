const GOLDHAND_STORAGE_KEY = 'goldhand_records_v1';
const BREAKER_STORAGE_KEY = 'star_core_breaker_v1';

function read(key) {
  try { return JSON.parse(localStorage.getItem(key)); }
  catch { return null; }
}

export function syncProgress() {
  if (typeof document === 'undefined') return;
  const gh = read(GOLDHAND_STORAGE_KEY);
  const bk = read(BREAKER_STORAGE_KEY);

  const ghLink = document.getElementById('play-goldhand');
  const ghTag = document.getElementById('goldhand-tag');
  if (ghLink) {
    ghLink.href = './games/goldhand/';
    const span = ghLink.querySelector('span');
    if (span) span.textContent = Number(gh?.bestHand) > 0 ? '再来一局' : '开始牌局';
  }
  if (ghTag) {
    ghTag.textContent = Number(gh?.bestHand) > 0
      ? `单手最高 ${Number(gh.bestHand).toLocaleString()} · 第 ${Math.max(1, Number(gh.bestAnte) || 1)} 关`
      : '零瞄准纸牌肉鸽';
  }

  const arenaLink = document.getElementById('play-command');
  const arenaTag = document.getElementById('command-tag');
  if (arenaLink) {
    arenaLink.href = './games/star-core-arena/';
    const span = arenaLink.querySelector('span');
    if (span) span.textContent = Number(bk?.bestScore) > 0 ? '继续弹射' : '开始弹射';
  }
  if (arenaTag) {
    arenaTag.textContent = Number(bk?.bestScore) > 0
      ? `最佳第 ${Math.max(1, Number(bk.bestWave) || 1)} 波 · 连击 ×${Math.max(0, Number(bk.bestCombo) || 0)}`
      : '物理弹射肉鸽';
  }
}

export function syncHeroRecordBadge(handCount = 9) {
  if (typeof document === 'undefined') return;
  const badge = document.getElementById('hero-record-badge');
  if (!badge) return;
  const gh = read(GOLDHAND_STORAGE_KEY);
  if (Number(gh?.bestHand) > 0) {
    const best = Number(gh.bestHand).toLocaleString();
    const ante = Math.max(1, Number(gh.bestAnte) || 1);
    const wins = Math.max(0, Number(gh.wins) || 0);
    badge.textContent = `个人纪录：单手最高 ${best} · 抵达第 ${ante} 关${wins > 0 ? ` · 已通关 ${wins} 次` : ''}`;
  } else {
    badge.textContent = `内置 ${handCount} 种经典牌型实时预览、3 种初始牌盒、8 关首领挑战与每日同局。`;
  }
}
