const GOLDHAND_STORAGE_KEY = 'goldhand_records_v1';
const BREAKER_STORAGE_KEY = 'star_core_breaker_v1';
const COMMAND_STORAGE_KEY = 'star_command_v1';

function read(key) {
  try { return JSON.parse(localStorage.getItem(key)); }
  catch { return null; }
}

export function syncProgress() {
  if (typeof document === 'undefined') return;
  const gh = read(GOLDHAND_STORAGE_KEY);
  const bk = read(BREAKER_STORAGE_KEY);
  const cmd = read(COMMAND_STORAGE_KEY);

  const ghStat = document.getElementById('stat-goldhand');
  const ghCta = document.getElementById('cta-goldhand');
  if (Number(gh?.bestHand) > 0) {
    if (ghStat) {
      ghStat.textContent = `单手最高 ${Number(gh.bestHand).toLocaleString()} · 第 ${Math.max(1, Number(gh.bestAnte) || 1)} 关`;
    }
    if (ghCta) ghCta.textContent = '继续牌局';
  }

  const bkStat = document.getElementById('stat-breaker');
  const bkCta = document.getElementById('cta-breaker');
  if (Number(bk?.bestScore) > 0) {
    if (bkStat) {
      bkStat.textContent = `最佳第 ${Math.max(1, Number(bk.bestWave) || 1)} 波 · 连击 ×${Math.max(0, Number(bk.bestCombo) || 0)}`;
    }
    if (bkCta) bkCta.textContent = '继续弹射';
  }

  const cmdStat = document.getElementById('stat-command');
  const cmdCta = document.getElementById('cta-command');
  if (Array.isArray(cmd)) {
    const cleared = cmd.filter((x) => x && Number(x.steps) > 0).length;
    if (cleared > 0) {
      if (cmdStat) cmdStat.textContent = `已通关 ${cleared} / 3 站 · 支持撤回重算`;
      if (cmdCta) cmdCta.textContent = '继续指挥';
    }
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
