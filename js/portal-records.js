import { STORAGE_KEYS, LEGACY_STORAGE_KEYS } from '../games/star-core-arena/js/core/config.js';

const ARENA_KEY = STORAGE_KEYS.career;
const BEST_KILLS_KEY = STORAGE_KEYS.bestKills;
const legacyKeys = new Map([
  [ARENA_KEY, LEGACY_STORAGE_KEYS.career],
  [BEST_KILLS_KEY, LEGACY_STORAGE_KEYS.bestKills]
]);

function storedRecord(storage, key) {
  const value = storage.getItem(key);
  const legacy = legacyKeys.get(key);
  return value ?? (legacy ? storage.getItem(legacy) : null);
}

const GOLDHAND_KEY = 'goldhand_records_v1';
const PACKFORGE_KEY = 'pack_forge_v1';
const SPIRECORE_KEY = 'spire_core_v1';
const ABYSSDOME_KEY = 'abyss_dome_v1';
const ASTRABLADE_KEY = 'astra_blade_v1';
const DICEFORGE_KEY = 'dice_forge_v1';
const VAULT_KEY = 'lucky_vault_v1';
const METRO_KEY = 'orbit_metro_v1';
const BREACH_KEY = 'tactical_breach_v1';
const HEXA_KEY = 'hexa_isle_v1';
const TILEZEN_KEY = 'tile_zen_v1';
const STARMATCH_KEY = 'star_match_v1';
const SURVIVOR_KEY = 'orbit_survivor_v1';
const MERGE_KEY = 'planet_merge_v1';
const AEGIS_KEY = 'aegis_defense_v1';
const PDF_KEY = 'pdf_forge_v1';
const CHROMA_KEY = 'chroma_lab_v1';
const QR_KEY = 'qr_studio_v1';

function read(key) {
  try { return JSON.parse(storedRecord(localStorage, key)); }
  catch { return null; }
}

function setText(id, value) {
  const el = document.getElementById(id);
  if (el) el.textContent = value;
}

export function syncProgress() {
  if (typeof document === 'undefined') return;

  const arena = read(ARENA_KEY);
  if (arena?.matches > 0) {
    setText('stat-arena', `已完成 ${Number(arena.matches)} 场 · 获胜 ${Number(arena.wins) || 0} 场`);
  }

  const gh = read(GOLDHAND_KEY);
  if (Number(gh?.bestHand) > 0) {
    setText('stat-goldhand', `单手最高 ${Number(gh.bestHand).toLocaleString()} · 第 ${Math.max(1, Number(gh.bestAnte) || 1)} 关`);
    setText('cta-goldhand', '继续牌局');
  }

  const pfGame = read(PACKFORGE_KEY);
  if (Number(pfGame?.bestWins) > 0 || Number(pfGame?.bestRound) > 0) {
    const wins = Math.max(0, Number(pfGame.wins) || 0);
    setText(
      'stat-packforge',
      wins > 0
        ? `已夺冠 ${wins} 次 · 峰值 DPS ${Math.round(Number(pfGame.bestDps) || 0)}`
        : `最高 ${Math.max(0, Number(pfGame.bestWins) || 0)} 胜 · 已锻造 ${Math.max(0, Number(pfGame.forgedCount) || 0)} 件`
    );
    setText('cta-packforge', '继续配舱');
  }

  const sc = read(SPIRECORE_KEY);
  if (Number(sc?.bestFloor) > 0) {
    const wins = Math.max(0, Number(sc.wins) || 0);
    setText(
      'stat-spirecore',
      wins > 0
        ? `已登顶 ${wins} 次 · 最高单伤 ${Number(sc.bestDamage || 0)}`
        : `最高第 ${Math.max(1, Number(sc.bestFloor))} 层 · 第 ${Math.max(1, Number(sc.bestAct) || 1)} 幕`
    );
    setText('cta-spirecore', '继续登塔');
  }

  const abDome = read(ABYSSDOME_KEY);
  if (Number(abDome?.bestWave) > 0 || Number(abDome?.bestScore) > 0) {
    const wins = Math.max(0, Number(abDome.wins) || 0);
    setText(
      'stat-abyssdome',
      wins > 0
        ? `已通关 ${wins} 次 · 最高 ${Number(abDome.bestScore || 0).toLocaleString()}`
        : `最高第 ${Math.max(1, Number(abDome.bestWave) || 1)} 波 · 遗物 ${Number(abDome.relicsFound || 0)}`
    );
    setText('cta-abyssdome', '继续深潜');
  }

  const abBlade = read(ASTRABLADE_KEY);
  if (Number(abBlade?.bestRoom) > 0 || Number(abBlade?.bestScore) > 0) {
    const wins = Math.max(0, Number(abBlade.wins) || 0);
    setText(
      'stat-astrablade',
      wins > 0
        ? `已斩破星殿 ${wins} 次 · 极限闪避 ${Number(abBlade.perfectDodges || 0)}`
        : `最高第 ${Math.max(1, Number(abBlade.bestRoom) || 1)} 室 · 积分 ${Number(abBlade.bestScore || 0).toLocaleString()}`
    );
    setText('cta-astrablade', '继续出剑');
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

  const sv = read(SURVIVOR_KEY);
  if (Number(sv?.bestKills) > 0 || Number(sv?.bestTime) > 0) {
    const secs = Math.max(0, Math.floor(Number(sv.bestTime) || 0));
    const mm = String(Math.floor(secs / 60)).padStart(2, '0');
    const ss = String(secs % 60).padStart(2, '0');
    setText('stat-survivor', `最佳 ${mm}:${ss} · 击破 ${Number(sv.bestKills || 0).toLocaleString()}`);
    setText('cta-survivor', '继续生存');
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

// Explicit allowlist. Never enumerate the origin's storage (it also contains tool data).
const recordFields = new Map([
  [ARENA_KEY, 'matches'], [BEST_KILLS_KEY, null], [GOLDHAND_KEY, 'bestHand'], [PACKFORGE_KEY, 'bestRound'], [SPIRECORE_KEY, 'bestFloor'],
  [ABYSSDOME_KEY, 'bestWave'], [ASTRABLADE_KEY, 'bestRoom'], [DICEFORGE_KEY, 'bestFloor'],
  [VAULT_KEY, 'bestCoins'], [METRO_KEY, 'bestPassengers'], [SURVIVOR_KEY, 'bestTime'],
  ...[BREACH_KEY, HEXA_KEY, TILEZEN_KEY, STARMATCH_KEY, MERGE_KEY, AEGIS_KEY].map(key => [key, 'bestScore'])
]);

function checkRecord(key, record) {
  if (key === BEST_KILLS_KEY) {
    if (!Number.isSafeInteger(record) || record < 0) throw new Error('无法识别最高击杀记录。');
    return;
  }
  if (key === ARENA_KEY && record?.v !== 1) throw new Error('无法识别生涯档案版本。');
  if (!recordFields.has(key) || !Number.isFinite(record?.[recordFields.get(key)])) {
    throw new Error('无法识别战绩，请检查文件及版本。');
  }
}

function encodeRecords(records) {
  return JSON.stringify({ format: 'jacen789-game-records', version: 1, records });
}

// Decode old migration codes in isolation, then apply the same no-overwrite policy as files.
export async function restoreLegacyCode(code, storage) {
  const { CareerStore } = await import('../games/star-core-arena/js/platform/career.js');
  const isolated = new CareerStore(null);
  const result = isolated.importCode(code);
  if (!result.ok) throw new Error(result.error);
  return restoreRecords(encodeRecords({ [ARENA_KEY]: isolated.data }), storage);
}

export function exportRecords(storage) {
  const records = {};
  for (const key of recordFields.keys()) {
    const raw = storedRecord(storage, key);
    if (raw === null) continue;
    const record = JSON.parse(raw);
    checkRecord(key, record);
    records[key] = record;
  }
  if (!Object.keys(records).length) throw new Error('本机还没有可备份的游戏战绩。');
  return encodeRecords(records);
}

export function restoreRecords(text, storage) {
  const backup = JSON.parse(text, (key, value) => {
    if (['__proto__', 'prototype', 'constructor'].includes(key)) throw new Error('无效的备份字段。');
    return value;
  });
  if (backup?.format !== 'jacen789-game-records' || backup.version !== 1 ||
      !backup.records || typeof backup.records !== 'object' || Array.isArray(backup.records)) {
    throw new Error('请选择作品库导出的战绩文件。');
  }
  const entries = Object.entries(backup.records);
  if (!entries.length) throw new Error('备份中没有战绩。');
  for (const [key, record] of entries) checkRecord(key, record);
  // Multiple storage keys may belong to one game. Restore each missing key independently.
  const games = new Set();
  const added = new Set();
  try {
    for (const [key, record] of entries) {
      const game = key === BEST_KILLS_KEY ? ARENA_KEY : key;
      games.add(game);
      if (storedRecord(storage, key) !== null) continue;
      storage.setItem(key, JSON.stringify(record));
      added.add(game);
    }
  } catch {
    throw new Error(`已写入 ${added.size} 款的部分或全部记录。请检查可用空间和存储权限后重试。`);
  }
  return { added: added.size, skipped: games.size - added.size };
}
