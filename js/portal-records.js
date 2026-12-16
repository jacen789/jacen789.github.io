const ISSEN_STORAGE_KEY = 'issen_records_v1';

export function syncHeroRecordBadge() {
  if (typeof document === 'undefined') return;
  const badge = document.getElementById('hero-record-badge');
  if (!badge) return;
  try {
    const raw = localStorage.getItem(ISSEN_STORAGE_KEY);
    if (!raw) return;
    const rec = JSON.parse(raw);
    if (rec && Number(rec.bestScore) > 0) {
      const score = Number(rec.bestScore).toLocaleString();
      const wave = Math.max(1, Number(rec.bestWave) || 1);
      const combo = Math.max(0, Number(rec.bestCombo) || 0);
      badge.textContent = `个人最佳 ${score} · 第 ${wave} 阵 · 最高 ${combo} 连斩`;
    }
  } catch {
    // ignore storage errors in restricted browsing contexts
  }
}
