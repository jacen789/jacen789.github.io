import { STORAGE_KEYS } from '../../shared/arena-storage.js';
import { readJson } from '../../shared/game-storage.js';

const STAR_CORE_ARENA_KEY = STORAGE_KEYS.career;
const STAR_CORE_ARENA_BEST_KILLS_KEY = STORAGE_KEYS.bestKills;
const ORBIT_METRO_KEY = 'orbit_metro_v1';
const HEXA_ISLE_KEY = 'hexa_isle_v1';
const ORBIT_SURVIVOR_KEY = 'orbit_survivor_v1';
const PLANET_MERGE_KEY = 'planet_merge_v1';
const AEGIS_DEFENSE_KEY = 'aegis_defense_v1';
const PULSE_BEAT_KEY = 'pulse_beat_v1';
const APEX_DRIFT_KEY = 'apex_drift_v1';
const PDF_FORGE_KEY = 'pdf_forge_v1';
const QR_STUDIO_KEY = 'qr_studio_v1';
const FOCUS_PULSE_KEY = 'focus_pulse_v1';

const num = (v) => Number(v) || 0;
const fmt = (v) => num(v).toLocaleString();
const read = (key) => readJson(key, null, { silent: true });

// Declarative portal progress table: [statId, storageKey, formatText, ctaId?, ctaLabel?]
const PROGRESS_SPECS = [
  ['stat-star-core-arena', STAR_CORE_ARENA_KEY, (r) => r?.matches > 0 && `已完成 ${num(r.matches)} 场 · 获胜 ${num(r.wins)} 场`],
  ['stat-orbit-metro', ORBIT_METRO_KEY, (r) => num(r?.bestPassengers) > 0 && `最高运送 ${fmt(r.bestPassengers)} 人 · 第 ${Math.max(1, num(r.bestDays))} 天`, 'cta-orbitmetro', '继续调度'],
  ['stat-hexa-isle', HEXA_ISLE_KEY, (r) => num(r?.bestScore) > 0 && `最高 ${fmt(r.bestScore)} · 完美六契 ${num(r.bestPerfects)}`, 'cta-hexaisle', '继续拓境'],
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

// Explicit allowlist. Never enumerate the origin's storage (it also contains tool data).
const recordFields = new Map([
  [STAR_CORE_ARENA_KEY, 'matches'],
  [STAR_CORE_ARENA_BEST_KILLS_KEY, null],
  [ORBIT_METRO_KEY, 'bestPassengers'],
  [ORBIT_SURVIVOR_KEY, 'bestTime'],
  ...[
    HEXA_ISLE_KEY, PLANET_MERGE_KEY, AEGIS_DEFENSE_KEY, PULSE_BEAT_KEY, APEX_DRIFT_KEY,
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
