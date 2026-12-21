import { STORAGE_KEYS } from '../../shared/arena-storage.js';
import { readJson } from '../../shared/game-storage.js';

const STAR_CORE_ARENA_KEY = STORAGE_KEYS.career;
const STAR_CORE_ARENA_BEST_KILLS_KEY = STORAGE_KEYS.bestKills;
const GOLDHAND_KEY = 'goldhand_records_v1';
const PACK_FORGE_KEY = 'pack_forge_v1';
const SPIRE_CORE_KEY = 'spire_core_v1';
const ABYSS_DOME_KEY = 'abyss_dome_v1';
const ASTRA_BLADE_KEY = 'astra_blade_v1';
const DICE_FORGE_KEY = 'dice_forge_v1';
const ORBIT_METRO_KEY = 'orbit_metro_v1';
const TACTICAL_BREACH_KEY = 'tactical_breach_v1';
const HEXA_ISLE_KEY = 'hexa_isle_v1';
const STAR_MATCH_KEY = 'star_match_v1';
const ORBIT_SURVIVOR_KEY = 'orbit_survivor_v1';
const PLANET_MERGE_KEY = 'planet_merge_v1';
const AEGIS_DEFENSE_KEY = 'aegis_defense_v1';
const PULSE_BEAT_KEY = 'pulse_beat_v1';
const APEX_DRIFT_KEY = 'apex_drift_v1';
const ZEN_ORBIT_KEY = 'zen_orbit_v1';
const SHADOW_STEP_KEY = 'shadow_step_v1';
const PRISM_RUNNER_KEY = 'prism_runner_v1';
const PDF_FORGE_KEY = 'pdf_forge_v1';
const QR_STUDIO_KEY = 'qr_studio_v1';
const FOCUS_PULSE_KEY = 'focus_pulse_v1';

const num = (v) => Number(v) || 0;
const fmt = (v) => num(v).toLocaleString();
const read = (key) => readJson(key, null, { silent: true });

// Declarative portal progress table: [statId, storageKey, formatText, ctaId?, ctaLabel?]
const PROGRESS_SPECS = [
  ['stat-star-core-arena', STAR_CORE_ARENA_KEY, (r) => r?.matches > 0 && `已完成 ${num(r.matches)} 场 · 获胜 ${num(r.wins)} 场`],
  ['stat-goldhand', GOLDHAND_KEY, (r) => num(r?.bestHand) > 0 && `单手最高 ${fmt(r.bestHand)} · 第 ${Math.max(1, num(r.bestAnte))} 关`, 'cta-goldhand', '继续牌局'],
  ['stat-pack-forge', PACK_FORGE_KEY, (r) => (num(r?.bestWins) > 0 || num(r?.bestRound) > 0) && (num(r.wins) > 0 ? `已夺冠 ${num(r.wins)} 次 · 峰值 DPS ${Math.round(num(r.bestDps))}` : `最高 ${Math.max(0, num(r.bestWins))} 胜 · 已锻造 ${Math.max(0, num(r.forgedCount))} 件`), 'cta-packforge', '继续配舱'],
  ['stat-spire-core', SPIRE_CORE_KEY, (r) => num(r?.bestFloor) > 0 && (num(r.wins) > 0 ? `已登顶 ${num(r.wins)} 次 · 最高单伤 ${num(r.bestDamage)}` : `最高第 ${Math.max(1, num(r.bestFloor))} 层 · 第 ${Math.max(1, num(r.bestAct))} 幕`), 'cta-spirecore', '继续登塔'],
  ['stat-abyss-dome', ABYSS_DOME_KEY, (r) => (num(r?.bestWave) > 0 || num(r?.bestScore) > 0) && (num(r.wins) > 0 ? `已通关 ${num(r.wins)} 次 · 最高 ${fmt(r.bestScore)}` : `最高第 ${Math.max(1, num(r.bestWave))} 波 · 遗物 ${num(r.relicsFound)}`), 'cta-abyssdome', '继续深潜'],
  ['stat-astra-blade', ASTRA_BLADE_KEY, (r) => (num(r?.bestRoom) > 0 || num(r?.bestScore) > 0) && (num(r.wins) > 0 ? `已斩破星殿 ${num(r.wins)} 次 · 极限闪避 ${num(r.perfectDodges)}` : `最高第 ${Math.max(1, num(r.bestRoom))} 室 · 积分 ${fmt(r.bestScore)}`), 'cta-astrablade', '继续出剑'],
  ['stat-dice-forge', DICE_FORGE_KEY, (r) => num(r?.bestFloor) > 0 && (num(r.wins) > 0 ? `已通关 ${num(r.wins)} 次 · 最高单伤 ${num(r.bestDamage)}` : `最高抵达第 ${Math.max(1, num(r.bestFloor))} 层`), 'cta-diceforge', '继续闯关'],
  ['stat-orbit-metro', ORBIT_METRO_KEY, (r) => num(r?.bestPassengers) > 0 && `最高运送 ${fmt(r.bestPassengers)} 人 · 第 ${Math.max(1, num(r.bestDays))} 天`, 'cta-orbitmetro', '继续调度'],
  ['stat-tactical-breach', TACTICAL_BREACH_KEY, (r) => num(r?.bestScore) > 0 && (num(r.wins) > 0 ? `已通关 ${num(r.wins)} 次 · 最高 ${fmt(r.bestScore)}` : `最佳第 ${Math.max(1, num(r.bestSector))} 区 · 击破 ${num(r.totalKills)}`), 'cta-tacticalbreach', '继续指挥'],
  ['stat-hexa-isle', HEXA_ISLE_KEY, (r) => num(r?.bestScore) > 0 && `最高 ${fmt(r.bestScore)} · 完美六契 ${num(r.bestPerfects)}`, 'cta-hexaisle', '继续拓境'],
  ['stat-star-match', STAR_MATCH_KEY, (r) => num(r?.bestScore) > 0 && `最高 ${fmt(r.bestScore)} · 第 ${Math.max(1, num(r.bestStage))} 关`, 'cta-starmatch', '继续三消'],
  ['stat-orbit-survivor', ORBIT_SURVIVOR_KEY, (r) => {
    if (num(r?.bestKills) <= 0 && num(r?.bestTime) <= 0) return false;
    const secs = Math.max(0, Math.floor(num(r.bestTime)));
    return `最佳 ${String(Math.floor(secs / 60)).padStart(2, '0')}:${String(secs % 60).padStart(2, '0')} · 击破 ${fmt(r.bestKills)}`;
  }, 'cta-survivor', '继续生存'],
  ['stat-planet-merge', PLANET_MERGE_KEY, (r) => num(r?.bestScore) > 0 && `最高 ${fmt(r.bestScore)} · 最高 ${Math.max(1, num(r.bestTier) + 1)} 阶`, 'cta-planetmerge', '继续合星'],
  ['stat-aegis-defense', AEGIS_DEFENSE_KEY, (r) => {
    if (num(r?.bestScore) <= 0) return false;
    const cleared = Array.isArray(r.clearedMaps) ? r.clearedMaps.length : 0;
    return cleared > 0 ? `已通关 ${cleared}/3 图 · 最高 ${fmt(r.bestScore)}` : `最高分 ${fmt(r.bestScore)}`;
  }, 'cta-aegis', '继续守卫'],
  ['stat-pulse-beat', PULSE_BEAT_KEY, (r) => num(r?.bestScore) > 0 && `最高 ${fmt(r.bestScore)} · 全连 ${num(r.fullCombos)} 次`, 'cta-pulsebeat', '继续演奏'],
  ['stat-apex-drift', APEX_DRIFT_KEY, (r) => num(r?.bestScore) > 0 && `最高 ${fmt(r.bestScore)} · 金牌 ${num(r.goldMedals)} 枚`, 'cta-apexdrift', '继续冲刺'],
  ['stat-zen-orbit', ZEN_ORBIT_KEY, (r) => (num(r?.bestScore) > 0 || (Array.isArray(r?.clearedStages) && r.clearedStages.length > 0)) && `已通关 ${Array.isArray(r.clearedStages) ? r.clearedStages.length : 0}/15 · 一杆入港 ${num(r.oneShotClears)} 次`, 'cta-zenorbit', '继续拉弦'],
  ['stat-shadow-step', SHADOW_STEP_KEY, (r) => (num(r?.bestScore) > 0 || (Array.isArray(r?.clearedVaults) && r.clearedVaults.length > 0)) && `已通关 ${Array.isArray(r.clearedVaults) ? r.clearedVaults.length : 0}/12 · 幽灵 ${Array.isArray(r.ghostVaults) ? r.ghostVaults.length : 0} 关`, 'cta-shadowstep', '继续潜行'],
  ['stat-prism-runner', PRISM_RUNNER_KEY, (r) => (num(r?.bestScore) > 0 || num(r?.bestDistance) > 0) && `最佳 ${fmt(r.bestScore)} 分 · 最远 ${fmt(r.bestDistance)} m`, 'cta-prismrunner', '继续冲刺'],
  ['stat-pdf-forge', PDF_FORGE_KEY, (r) => num(r?.exportedPdfs) > 0 && `已离线生成 ${num(r.exportedPdfs)} 份 PDF · 共 ${num(r.totalPagesExported)} 页`],
  ['stat-qr-studio', QR_STUDIO_KEY, (r) => Array.isArray(r?.history) && r.history.length > 0 && `本地已存 ${r.history.length} 条历史 · 永不过期`],
  ['stat-focus-pulse', FOCUS_PULSE_KEY, (r) => num(r?.totalRounds) > 0 && `已完成 ${num(r.totalRounds)} 轮专注 · 轨道计时`],
];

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

  for (const [statId, key, format, ctaId, ctaLabel] of PROGRESS_SPECS) {
    const text = format(read(key));
    if (text) {
      setText(statId, text);
      if (ctaId) setText(ctaId, ctaLabel);
    }
  }
}

export function syncHeroRecordBadge(handCount = 9) {
  if (typeof document === 'undefined') return;
  const badge = document.getElementById('hero-record-badge');
  if (!badge) return;
  const r = read(GOLDHAND_KEY);
  badge.textContent = num(r?.bestHand) > 0
    ? `个人纪录：单手最高 ${fmt(r.bestHand)} · 抵达第 ${Math.max(1, num(r.bestAnte))} 关${num(r.wins) > 0 ? ` · 已通关 ${num(r.wins)} 次` : ''}`
    : `内置 ${handCount} 种经典牌型实时预览、3 种初始牌盒、8 关首领挑战与每日同局。`;
}

// Explicit allowlist. Never enumerate the origin's storage (it also contains tool data).
const recordFields = new Map([
  [STAR_CORE_ARENA_KEY, 'matches'], [STAR_CORE_ARENA_BEST_KILLS_KEY, null], [GOLDHAND_KEY, 'bestHand'],
  [PACK_FORGE_KEY, 'bestRound'], [SPIRE_CORE_KEY, 'bestFloor'], [ABYSS_DOME_KEY, 'bestWave'],
  [ASTRA_BLADE_KEY, 'bestRoom'], [DICE_FORGE_KEY, 'bestFloor'], [ORBIT_METRO_KEY, 'bestPassengers'],
  [ORBIT_SURVIVOR_KEY, 'bestTime'],
  ...[
    TACTICAL_BREACH_KEY, HEXA_ISLE_KEY, STAR_MATCH_KEY, PLANET_MERGE_KEY,
    AEGIS_DEFENSE_KEY, PULSE_BEAT_KEY, APEX_DRIFT_KEY, ZEN_ORBIT_KEY,
    SHADOW_STEP_KEY, PRISM_RUNNER_KEY,
  ].map((key) => [key, 'bestScore']),
]);

function checkRecord(key, record) {
  if (key === STAR_CORE_ARENA_BEST_KILLS_KEY) {
    if (!Number.isSafeInteger(record) || record < 0) throw new Error('无法识别最高击杀记录。');
    return;
  }
  if (key === STAR_CORE_ARENA_KEY && record?.v !== 1) throw new Error('无法识别生涯档案版本。');
  if (!recordFields.has(key) || !Number.isFinite(record?.[recordFields.get(key)])) {
    throw new Error('无法识别战绩，请检查文件及版本。');
  }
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
  return JSON.stringify({ format: 'jacen789-game-records', version: 1, records });
}

export function restoreRecords(text, storage) {
  const backup = JSON.parse(text, (key, value) => {
    if (['__proto__', 'prototype', 'constructor'].includes(key)) throw new Error('无效的备份字段。');
    return value;
  });
  if (backup?.format !== 'jacen789-game-records' || backup.version !== 1
    || !backup.records || typeof backup.records !== 'object' || Array.isArray(backup.records)) {
    throw new Error('请选择作品库导出的战绩文件。');
  }
  const entries = Object.entries(backup.records);
  if (!entries.length) throw new Error('备份中没有战绩。');
  for (const [key, record] of entries) checkRecord(key, record);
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
