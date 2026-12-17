const ISSEN_STORAGE_KEY = 'issen_records_v1';
const POZHEN_STORAGE_KEY = 'issen_pozhen_v1';
const BREAKER_STORAGE_KEY = 'star_core_breaker_v1';

function read(key) {
  try { return JSON.parse(localStorage.getItem(key)); }
  catch { return null; }
}

// Update hero tags & CTAs cleanly (including on back-forward cache return).
export function syncProgress() {
  if (typeof document === 'undefined') return;
  const pz = read(POZHEN_STORAGE_KEY);
  const bk = read(BREAKER_STORAGE_KEY);

  const issenLink = document.getElementById('play-lanterns');
  const issenTag = document.getElementById('lantern-tag');
  if (issenLink) {
    issenLink.href = './games/issen/';
    const span = issenLink.querySelector('span');
    if (span) span.textContent = Number(pz?.bestScore) > 0 ? '再战破阵' : '开始破阵';
  }
  if (issenTag) {
    issenTag.textContent = Number(pz?.bestScore) > 0
      ? `最佳第 ${Math.max(1, Number(pz.bestWave) || 1)} 阵 · ${Number(pz.bestScore).toLocaleString()}`
      : '回合制剑道肉鸽';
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

export function syncHeroRecordBadge() {
  if (typeof document === 'undefined') return;
  const badge = document.getElementById('hero-record-badge');
  if (!badge) return;
  const pz = read(POZHEN_STORAGE_KEY);
  const rec = read(ISSEN_STORAGE_KEY);
  const parts = [];
  if (Number(pz?.bestScore) > 0) {
    parts.push(`破阵最佳 ${Number(pz.bestScore).toLocaleString()}（第 ${Math.max(1, Number(pz.bestWave) || 1)} 阵）`);
  }
  if (Number(rec?.bestScore) > 0) {
    parts.push(`试炼最佳 ${Number(rec.bestScore).toLocaleString()}（最高 ${Math.max(0, Number(rec.bestCombo) || 0)} 连斩）`);
  }
  badge.textContent = parts.length > 0
    ? parts.join('　·　')
    : '这里可以反复练习，不计分。无尽试炼中可随时暂停，调慢敌人。';
}
