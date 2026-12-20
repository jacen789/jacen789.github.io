import { FIVE_STONES_KEY, SIGNAL_LOOP_KEY, SKY_STACK_KEY, PRISM_POP_KEY,
  stageCounts, validCampaign } from '../../shared/campaign-record.js';
import { STORAGE_KEYS } from '../../shared/arena-storage.js';

const STAR_CORE_ARENA_KEY = STORAGE_KEYS.career;
const STAR_CORE_ARENA_BEST_KILLS_KEY = STORAGE_KEYS.bestKills;

const GOLDHAND_KEY = 'goldhand_records_v1';
const PACK_FORGE_KEY = 'pack_forge_v1';
const SPIRE_CORE_KEY = 'spire_core_v1';
const ABYSS_DOME_KEY = 'abyss_dome_v1';
const ASTRA_BLADE_KEY = 'astra_blade_v1';
const DICE_FORGE_KEY = 'dice_forge_v1';
const LUCKY_VAULT_KEY = 'lucky_vault_v1';
const ORBIT_METRO_KEY = 'orbit_metro_v1';
const TACTICAL_BREACH_KEY = 'tactical_breach_v1';
const HEXA_ISLE_KEY = 'hexa_isle_v1';
const TILE_ZEN_KEY = 'tile_zen_v1';
const STAR_MATCH_KEY = 'star_match_v1';
const ORBIT_SURVIVOR_KEY = 'orbit_survivor_v1';
const PLANET_MERGE_KEY = 'planet_merge_v1';
const AEGIS_DEFENSE_KEY = 'aegis_defense_v1';
const PDF_FORGE_KEY = 'pdf_forge_v1';
const CHROMA_LAB_KEY = 'chroma_lab_v1';
const QR_STUDIO_KEY = 'qr_studio_v1';

function read(key) {
  try { return JSON.parse(localStorage.getItem(key)); }
  catch { return null; }
}

// Remember only the labels replaced by records, so clearing storage restores the HTML defaults.
const originalLabels = new Map();

function setText(id, value) {
  const el = document.getElementById(id);
  if (!el) return;
  if (!originalLabels.has(el)) originalLabels.set(el, el.textContent);
  el.textContent = value;
}

export function syncProgress() {
  if (typeof document === 'undefined') return;
  for (const [el, label] of originalLabels) el.textContent = label;
  originalLabels.clear();

  const starCoreArenaRecord = read(STAR_CORE_ARENA_KEY);
  if (starCoreArenaRecord?.matches > 0) {
    setText('stat-star-core-arena', `已完成 ${Number(starCoreArenaRecord.matches)} 场 · 获胜 ${Number(starCoreArenaRecord.wins) || 0} 场`);
  }

  const goldhandRecord = read(GOLDHAND_KEY);
  if (Number(goldhandRecord?.bestHand) > 0) {
    setText('stat-goldhand', `单手最高 ${Number(goldhandRecord.bestHand).toLocaleString()} · 第 ${Math.max(1, Number(goldhandRecord.bestAnte) || 1)} 关`);
    setText('cta-goldhand', '继续牌局');
  }

  const packForgeRecord = read(PACK_FORGE_KEY);
  if (Number(packForgeRecord?.bestWins) > 0 || Number(packForgeRecord?.bestRound) > 0) {
    const wins = Math.max(0, Number(packForgeRecord.wins) || 0);
    setText(
      'stat-pack-forge',
      wins > 0
        ? `已夺冠 ${wins} 次 · 峰值 DPS ${Math.round(Number(packForgeRecord.bestDps) || 0)}`
        : `最高 ${Math.max(0, Number(packForgeRecord.bestWins) || 0)} 胜 · 已锻造 ${Math.max(0, Number(packForgeRecord.forgedCount) || 0)} 件`
    );
    setText('cta-packforge', '继续配舱');
  }

  const spireCoreRecord = read(SPIRE_CORE_KEY);
  if (Number(spireCoreRecord?.bestFloor) > 0) {
    const wins = Math.max(0, Number(spireCoreRecord.wins) || 0);
    setText(
      'stat-spire-core',
      wins > 0
        ? `已登顶 ${wins} 次 · 最高单伤 ${Number(spireCoreRecord.bestDamage || 0)}`
        : `最高第 ${Math.max(1, Number(spireCoreRecord.bestFloor))} 层 · 第 ${Math.max(1, Number(spireCoreRecord.bestAct) || 1)} 幕`
    );
    setText('cta-spirecore', '继续登塔');
  }

  const abyssDomeRecord = read(ABYSS_DOME_KEY);
  if (Number(abyssDomeRecord?.bestWave) > 0 || Number(abyssDomeRecord?.bestScore) > 0) {
    const wins = Math.max(0, Number(abyssDomeRecord.wins) || 0);
    setText(
      'stat-abyss-dome',
      wins > 0
        ? `已通关 ${wins} 次 · 最高 ${Number(abyssDomeRecord.bestScore || 0).toLocaleString()}`
        : `最高第 ${Math.max(1, Number(abyssDomeRecord.bestWave) || 1)} 波 · 遗物 ${Number(abyssDomeRecord.relicsFound || 0)}`
    );
    setText('cta-abyssdome', '继续深潜');
  }

  const astraBladeRecord = read(ASTRA_BLADE_KEY);
  if (Number(astraBladeRecord?.bestRoom) > 0 || Number(astraBladeRecord?.bestScore) > 0) {
    const wins = Math.max(0, Number(astraBladeRecord.wins) || 0);
    setText(
      'stat-astra-blade',
      wins > 0
        ? `已斩破星殿 ${wins} 次 · 极限闪避 ${Number(astraBladeRecord.perfectDodges || 0)}`
        : `最高第 ${Math.max(1, Number(astraBladeRecord.bestRoom) || 1)} 室 · 积分 ${Number(astraBladeRecord.bestScore || 0).toLocaleString()}`
    );
    setText('cta-astrablade', '继续出剑');
  }

  const diceForgeRecord = read(DICE_FORGE_KEY);
  if (Number(diceForgeRecord?.bestFloor) > 0) {
    const wins = Math.max(0, Number(diceForgeRecord.wins) || 0);
    setText('stat-dice-forge', wins > 0 ? `已通关 ${wins} 次 · 最高单伤 ${Number(diceForgeRecord.bestDamage || 0)}` : `最高抵达第 ${Math.max(1, Number(diceForgeRecord.bestFloor))} 层`);
    setText('cta-diceforge', '继续闯关');
  }

  for (const [key, id, label] of [
    [FIVE_STONES_KEY, 'stat-five-stones', '人机胜场'],
    [SIGNAL_LOOP_KEY, 'stat-signal-loop', '最佳得分'],
    [SKY_STACK_KEY, 'stat-sky-stack', '最高层数'],
    [PRISM_POP_KEY, 'stat-prism-pop', '最高分']
  ]) {
    const record = read(key);
    if (!validCampaign(key, record)) continue;
    const cleared = Object.keys(record.stars || {}).length;
    setText(id, label + ' ' + record.bestScore + ' · 已通过 ' + cleared + ' 关');
  }

  const luckyVaultRecord = read(LUCKY_VAULT_KEY);
  if (Number(luckyVaultRecord?.bestCoins) > 0) {
    setText('stat-lucky-vault', `最高金库 ${Number(luckyVaultRecord.bestCoins).toLocaleString()} · 单转 ${Number(luckyVaultRecord.bestSpin || 0).toLocaleString()}`);
    setText('cta-luckyvault', '继续旋转');
  }

  const orbitMetroRecord = read(ORBIT_METRO_KEY);
  if (Number(orbitMetroRecord?.bestPassengers) > 0) {
    const days = Math.max(1, Number(orbitMetroRecord.bestDays) || 1);
    setText('stat-orbit-metro', `最高运送 ${Number(orbitMetroRecord.bestPassengers).toLocaleString()} 人 · 第 ${days} 天`);
    setText('cta-orbitmetro', '继续调度');
  }

  const tacticalBreachRecord = read(TACTICAL_BREACH_KEY);
  if (Number(tacticalBreachRecord?.bestScore) > 0) {
    const wins = Math.max(0, Number(tacticalBreachRecord.wins) || 0);
    setText('stat-tactical-breach', wins > 0 ? `已通关 ${wins} 次 · 最高 ${Number(tacticalBreachRecord.bestScore).toLocaleString()}` : `最佳第 ${Math.max(1, Number(tacticalBreachRecord.bestSector) || 1)} 区 · 击破 ${Number(tacticalBreachRecord.totalKills || 0)}`);
    setText('cta-tacticalbreach', '继续指挥');
  }

  const hexaIsleRecord = read(HEXA_ISLE_KEY);
  if (Number(hexaIsleRecord?.bestScore) > 0) {
    setText('stat-hexa-isle', `最高 ${Number(hexaIsleRecord.bestScore).toLocaleString()} · 完美六契 ${Number(hexaIsleRecord.bestPerfects || 0)}`);
    setText('cta-hexaisle', '继续拓境');
  }

  const tileZenRecord = read(TILE_ZEN_KEY);
  if (Number(tileZenRecord?.bestScore) > 0) {
    const wins = Math.max(0, Number(tileZenRecord.wins) || 0);
    setText('stat-tile-zen', wins > 0 ? `已通关 ${wins} 局 · 最高 ${Number(tileZenRecord.bestScore).toLocaleString()}` : `最高分 ${Number(tileZenRecord.bestScore).toLocaleString()}`);
    setText('cta-tilezen', '继续连消');
  }

  const starMatchRecord = read(STAR_MATCH_KEY);
  if (Number(starMatchRecord?.bestScore) > 0) {
    setText('stat-star-match', `最高 ${Number(starMatchRecord.bestScore).toLocaleString()} · 第 ${Math.max(1, Number(starMatchRecord.bestStage) || 1)} 关`);
    setText('cta-starmatch', '继续三消');
  }

  const orbitSurvivorRecord = read(ORBIT_SURVIVOR_KEY);
  if (Number(orbitSurvivorRecord?.bestKills) > 0 || Number(orbitSurvivorRecord?.bestTime) > 0) {
    const secs = Math.max(0, Math.floor(Number(orbitSurvivorRecord.bestTime) || 0));
    const mm = String(Math.floor(secs / 60)).padStart(2, '0');
    const ss = String(secs % 60).padStart(2, '0');
    setText('stat-orbit-survivor', `最佳 ${mm}:${ss} · 击破 ${Number(orbitSurvivorRecord.bestKills || 0).toLocaleString()}`);
    setText('cta-survivor', '继续生存');
  }

  const planetMergeRecord = read(PLANET_MERGE_KEY);
  if (Number(planetMergeRecord?.bestScore) > 0) {
    setText('stat-planet-merge', `最高 ${Number(planetMergeRecord.bestScore).toLocaleString()} · 最高 ${Math.max(1, Number(planetMergeRecord.bestTier) + 1 || 1)} 阶`);
    setText('cta-planetmerge', '继续合星');
  }

  const aegisDefenseRecord = read(AEGIS_DEFENSE_KEY);
  if (Number(aegisDefenseRecord?.bestScore) > 0) {
    const cleared = Array.isArray(aegisDefenseRecord.clearedMaps) ? aegisDefenseRecord.clearedMaps.length : 0;
    setText('stat-aegis-defense', cleared > 0 ? `已通关 ${cleared}/3 图 · 最高 ${Number(aegisDefenseRecord.bestScore).toLocaleString()}` : `最高分 ${Number(aegisDefenseRecord.bestScore).toLocaleString()}`);
    setText('cta-aegis', '继续守卫');
  }

  const pdfForgeRecord = read(PDF_FORGE_KEY);
  if (Number(pdfForgeRecord?.exportedPdfs) > 0) {
    setText('stat-pdf-forge', `已离线生成 ${Number(pdfForgeRecord.exportedPdfs)} 份 PDF · 共 ${Number(pdfForgeRecord.totalPagesExported || 0)} 页`);
  }

  const chromaLabRecord = read(CHROMA_LAB_KEY);
  const lutCount = Math.max(0, Number(chromaLabRecord?.savedLutsCount) || 0);
  const expCount = Math.max(0, Number(chromaLabRecord?.exportsCount) || 0);
  if (lutCount > 0 || expCount > 0) {
    setText('stat-chroma-lab', `已导出 ${expCount} 张色卡 · ${lutCount} 份 .cube LUT`);
  }

  const qrStudioRecord = read(QR_STUDIO_KEY);
  const histLen = Array.isArray(qrStudioRecord?.history) ? qrStudioRecord.history.length : 0;
  if (histLen > 0) {
    setText('stat-qr-studio', `本地已存 ${histLen} 条历史 · 永不过期`);
  }
}

export function syncHeroRecordBadge(handCount = 9) {
  if (typeof document === 'undefined') return;
  const badge = document.getElementById('hero-record-badge');
  if (!badge) return;
  const goldhandRecord = read(GOLDHAND_KEY);
  if (Number(goldhandRecord?.bestHand) > 0) {
    const best = Number(goldhandRecord.bestHand).toLocaleString();
    const ante = Math.max(1, Number(goldhandRecord.bestAnte) || 1);
    const wins = Math.max(0, Number(goldhandRecord.wins) || 0);
    badge.textContent = `个人纪录：单手最高 ${best} · 抵达第 ${ante} 关${wins > 0 ? ` · 已通关 ${wins} 次` : ''}`;
  } else {
    badge.textContent = `内置 ${handCount} 种经典牌型实时预览、3 种初始牌盒、8 关首领挑战与每日同局。`;
  }
}

// Explicit allowlist. Never enumerate the origin's storage (it also contains tool data).
const recordFields = new Map([
  [STAR_CORE_ARENA_KEY, 'matches'], [STAR_CORE_ARENA_BEST_KILLS_KEY, null], [GOLDHAND_KEY, 'bestHand'], [PACK_FORGE_KEY, 'bestRound'], [SPIRE_CORE_KEY, 'bestFloor'],
  [ABYSS_DOME_KEY, 'bestWave'], [ASTRA_BLADE_KEY, 'bestRoom'], [DICE_FORGE_KEY, 'bestFloor'],
  [LUCKY_VAULT_KEY, 'bestCoins'], [ORBIT_METRO_KEY, 'bestPassengers'], [ORBIT_SURVIVOR_KEY, 'bestTime'],
  ...[...stageCounts.keys(),
    TACTICAL_BREACH_KEY, HEXA_ISLE_KEY, TILE_ZEN_KEY, STAR_MATCH_KEY, PLANET_MERGE_KEY, AEGIS_DEFENSE_KEY].map(key => [key, 'bestScore'])
]);

function checkRecord(key, record) {
  if (key === STAR_CORE_ARENA_BEST_KILLS_KEY) {
    if (!Number.isSafeInteger(record) || record < 0) throw new Error('无法识别最高击杀记录。');
    return;
  }
  if (key === STAR_CORE_ARENA_KEY && record?.v !== 1) throw new Error('无法识别生涯档案版本。');
  if (stageCounts.has(key) && !validCampaign(key, record)) throw new Error('关卡战绩无效，请检查分数和星级。');
  if (!recordFields.has(key) || !Number.isFinite(record?.[recordFields.get(key)])) {
    throw new Error('无法识别战绩，请检查文件及版本。');
  }
}

function encodeRecords(records) {
  return JSON.stringify({ format: 'jacen789-game-records', version: 1, records });
}

export function exportRecords(storage) {
  const records = {};
  for (const key of recordFields.keys()) {
    const raw = storage.getItem(key);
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
      const game = key === STAR_CORE_ARENA_BEST_KILLS_KEY ? STAR_CORE_ARENA_KEY : key;
      games.add(game);
      if (storage.getItem(key) !== null) continue;
      storage.setItem(key, JSON.stringify(record));
      added.add(game);
    }
  } catch {
    throw new Error(`已写入 ${added.size} 款的部分或全部记录。请检查可用空间和存储权限后重试。`);
  }
  return { added: added.size, skipped: games.size - added.size };
}
