const GOLDHAND_KEY = 'goldhand_records_v1';
const DICEFORGE_KEY = 'dice_forge_v1';
const METRO_KEY = 'orbit_metro_v1';
const SURVIVOR_KEY = 'orbit_survivor_v1';
const STACK_KEY = 'core_stack_v1';
const MERGE_KEY = 'planet_merge_v1';
const AEGIS_KEY = 'aegis_defense_v1';
const CHROMA_KEY = 'chroma_lab_v1';
const QR_KEY = 'qr_studio_v1';

function read(key) {
  try { return JSON.parse(localStorage.getItem(key)); }
  catch { return null; }
}

function setText(id, value) {
  const el = document.getElementById(id);
  if (el) el.textContent = value;
}

export function syncProgress() {
  if (typeof document === 'undefined') return;

  const gh = read(GOLDHAND_KEY);
  if (Number(gh?.bestHand) > 0) {
    setText('stat-goldhand', `单手最高 ${Number(gh.bestHand).toLocaleString()} · 第 ${Math.max(1, Number(gh.bestAnte) || 1)} 关`);
    setText('cta-goldhand', '继续牌局');
  }

  const df = read(DICEFORGE_KEY);
  if (Number(df?.bestFloor) > 0) {
    const wins = Math.max(0, Number(df.wins) || 0);
    setText('stat-diceforge', wins > 0 ? `已通关 ${wins} 次 · 最高单伤 ${Number(df.bestDamage || 0)}` : `最高抵达第 ${Math.max(1, Number(df.bestFloor))} 层`);
    setText('cta-diceforge', '继续闯关');
  }

  const om = read(METRO_KEY);
  if (Number(om?.bestPassengers) > 0) {
    const days = Math.max(1, Number(om.bestDays) || 1);
    setText('stat-orbitmetro', `最高运送 ${Number(om.bestPassengers).toLocaleString()} 人 · 第 ${days} 天`);
    setText('cta-orbitmetro', '继续调度');
  }

  const sv = read(SURVIVOR_KEY);
  if (Number(sv?.bestKills) > 0 || Number(sv?.bestTime) > 0) {
    const secs = Math.max(0, Math.floor(Number(sv.bestTime) || 0));
    const mm = String(Math.floor(secs / 60)).padStart(2, '0');
    const ss = String(secs % 60).padStart(2, '0');
    setText('stat-survivor', `最佳 ${mm}:${ss} · 击破 ${Number(sv.bestKills || 0).toLocaleString()}`);
    setText('cta-survivor', '继续生存');
  }

  const cs = read(STACK_KEY);
  if (Number(cs?.bestScore) > 0) {
    setText('stat-corestack', `最高 ${Number(cs.bestScore).toLocaleString()} · 连消 ×${Math.max(1, Number(cs.bestCombo) || 1)}`);
    setText('cta-corestack', '继续拼放');
  }

  const pm = read(MERGE_KEY);
  if (Number(pm?.bestScore) > 0) {
    setText('stat-planetmerge', `最高 ${Number(pm.bestScore).toLocaleString()} · 最高 ${Math.max(1, Number(pm.bestTier) + 1 || 1)} 阶`);
    setText('cta-planetmerge', '继续合星');
  }

  const ad = read(AEGIS_KEY);
  if (Number(ad?.bestScore) > 0) {
    const cleared = Array.isArray(ad.clearedMaps) ? ad.clearedMaps.length : 0;
    setText('stat-aegis', cleared > 0 ? `已通关 ${cleared}/3 图 · 最高 ${Number(ad.bestScore).toLocaleString()}` : `最高分 ${Number(ad.bestScore).toLocaleString()}`);
    setText('cta-aegis', '继续守卫');
  }

  const cl = read(CHROMA_KEY);
  const lutCount = Math.max(0, Number(cl?.savedLutsCount) || 0);
  const expCount = Math.max(0, Number(cl?.exportsCount) || 0);
  if (lutCount > 0 || expCount > 0) {
    setText('stat-chromalab', `已导出 ${expCount} 张色卡 · ${lutCount} 份 .cube LUT`);
  }

  const qr = read(QR_KEY);
  const histLen = Array.isArray(qr?.history) ? qr.history.length : 0;
  if (histLen > 0) {
    setText('stat-qrstudio', `本地已存 ${histLen} 条历史 · 永不过期`);
  }
}

export function syncHeroRecordBadge(handCount = 9) {
  if (typeof document === 'undefined') return;
  const badge = document.getElementById('hero-record-badge');
  if (!badge) return;
  const gh = read(GOLDHAND_KEY);
  if (Number(gh?.bestHand) > 0) {
    const best = Number(gh.bestHand).toLocaleString();
    const ante = Math.max(1, Number(gh.bestAnte) || 1);
    const wins = Math.max(0, Number(gh.wins) || 0);
    badge.textContent = `个人纪录：单手最高 ${best} · 抵达第 ${ante} 关${wins > 0 ? ` · 已通关 ${wins} 次` : ''}`;
  } else {
    badge.textContent = `内置 ${handCount} 种经典牌型实时预览、3 种初始牌盒、8 关首领挑战与每日同局。`;
  }
}
