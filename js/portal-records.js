const GOLDHAND_KEY = 'goldhand_records_v1';
const DICEFORGE_KEY = 'dice_forge_v1';
const VAULT_KEY = 'lucky_vault_v1';
const METRO_KEY = 'orbit_metro_v1';
const BREACH_KEY = 'tactical_breach_v1';
const HEXA_KEY = 'hexa_isle_v1';
const TILEZEN_KEY = 'tile_zen_v1';
const STARMATCH_KEY = 'star_match_v1';
const FUSION_KEY = 'fusion_2048_v1';
const SWEEP_KEY = 'sweep_zero_v1';
const SURVIVOR_KEY = 'orbit_survivor_v1';
const SLITHER_KEY = 'neon_slither_v1';
const STACK_KEY = 'core_stack_v1';
const MERGE_KEY = 'planet_merge_v1';
const AEGIS_KEY = 'aegis_defense_v1';
const PDF_KEY = 'pdf_forge_v1';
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

  const lv = read(VAULT_KEY);
  if (Number(lv?.bestCoins) > 0) {
    setText('stat-luckyvault', `最高金库 ${Number(lv.bestCoins).toLocaleString()} · 单转 ${Number(lv.bestSpin || 0).toLocaleString()}`);
    setText('cta-luckyvault', '继续旋转');
  }

  const om = read(METRO_KEY);
  if (Number(om?.bestPassengers) > 0) {
    const days = Math.max(1, Number(om.bestDays) || 1);
    setText('stat-orbitmetro', `最高运送 ${Number(om.bestPassengers).toLocaleString()} 人 · 第 ${days} 天`);
    setText('cta-orbitmetro', '继续调度');
  }

  const tb = read(BREACH_KEY);
  if (Number(tb?.bestScore) > 0) {
    const wins = Math.max(0, Number(tb.wins) || 0);
    setText('stat-tacticalbreach', wins > 0 ? `已通关 ${wins} 次 · 最高 ${Number(tb.bestScore).toLocaleString()}` : `最佳第 ${Math.max(1, Number(tb.bestSector) || 1)} 区 · 击破 ${Number(tb.totalKills || 0)}`);
    setText('cta-tacticalbreach', '继续指挥');
  }

  const hi = read(HEXA_KEY);
  if (Number(hi?.bestScore) > 0) {
    setText('stat-hexaisle', `最高 ${Number(hi.bestScore).toLocaleString()} · 完美六契 ${Number(hi.bestPerfects || 0)}`);
    setText('cta-hexaisle', '继续拓境');
  }

  const tz = read(TILEZEN_KEY);
  if (Number(tz?.bestScore) > 0) {
    const wins = Math.max(0, Number(tz.wins) || 0);
    setText('stat-tilezen', wins > 0 ? `已通关 ${wins} 局 · 最高 ${Number(tz.bestScore).toLocaleString()}` : `最高分 ${Number(tz.bestScore).toLocaleString()}`);
    setText('cta-tilezen', '继续连消');
  }

  const sm = read(STARMATCH_KEY);
  if (Number(sm?.bestScore) > 0) {
    setText('stat-starmatch', `最高 ${Number(sm.bestScore).toLocaleString()} · 第 ${Math.max(1, Number(sm.bestStage) || 1)} 关`);
    setText('cta-starmatch', '继续三消');
  }

  const f2 = read(FUSION_KEY);
  if (Number(f2?.bestScore) > 0) {
    setText('stat-fusion2048', `最高 ${Number(f2.bestScore).toLocaleString()} · 最大 ${Math.max(2, Number(f2.bestTile) || 2)}`);
    setText('cta-fusion2048', '继续合成');
  }

  const sz = read(SWEEP_KEY);
  if (Number(sz?.wins) > 0) {
    const easy = Number(sz?.bestTimes?.easy);
    setText('stat-sweepzero', easy > 0 ? `已扫清 ${Number(sz.wins)} 局 · 9×9 最佳 ${easy}s` : `已扫清 ${Number(sz.wins)} 局`);
    setText('cta-sweepzero', '继续扫雷');
  }

  const sv = read(SURVIVOR_KEY);
  if (Number(sv?.bestKills) > 0 || Number(sv?.bestTime) > 0) {
    const secs = Math.max(0, Math.floor(Number(sv.bestTime) || 0));
    const mm = String(Math.floor(secs / 60)).padStart(2, '0');
    const ss = String(secs % 60).padStart(2, '0');
    setText('stat-survivor', `最佳 ${mm}:${ss} · 击破 ${Number(sv.bestKills || 0).toLocaleString()}`);
    setText('cta-survivor', '继续生存');
  }

  const ns = read(SLITHER_KEY);
  if (Number(ns?.bestLength) > 0) {
    setText('stat-neonslither', `最长 ${Number(ns.bestLength).toLocaleString()} · 单局击破 ${Number(ns.bestKills || 0)}`);
    setText('cta-neonslither', '继续吞噬');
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

  const pf = read(PDF_KEY);
  if (Number(pf?.exportedPdfs) > 0) {
    setText('stat-pdfforge', `已离线生成 ${Number(pf.exportedPdfs)} 份 PDF · 共 ${Number(pf.totalPagesExported || 0)} 页`);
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
