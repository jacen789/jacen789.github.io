import { el } from '../../shared/app-kit.js';
import { STORAGE_KEYS } from '../../shared/arena-storage.js';
import { STORY_KEYS, validStory } from '../../shared/story-records.js';
import { readJson } from '../../shared/game-storage.js';

const STAR_CORE_ARENA_KEY = STORAGE_KEYS.career;
const STAR_CORE_ARENA_BEST_KILLS_KEY = STORAGE_KEYS.bestKills;
const ORBIT_METRO_KEY = 'orbit_metro_v1';
const HEXA_ISLE_KEY = 'hexa_isle_v1';
const APEX_DRIFT_KEY = 'apex_drift_v1';
const PDF_FORGE_KEY = 'pdf_forge_v1';

const num = (v) => Number(v) || 0;
const fmt = (v) => num(v).toLocaleString();
const read = (key) => readJson(key, null, { silent: true });

// Story wins and classic scores are independent. Prefer the main game on
// the card and keep the classic figure available beside its own launch link.
const PROGRESS_SPECS = [
  ['star-core-arena', STAR_CORE_ARENA_KEY,
    r => r?.matches > 0 && [`已完成 ${num(r.matches)} 场`, `获胜 ${num(r.wins)} 场`],
    r => [`守住两村 ${fmt(r.runs)} 次`, `最多入海 ${r.best}%`]],
  ['orbit-metro', ORBIT_METRO_KEY,
    r => num(r?.bestPassengers) > 0 && [`最高运送 ${fmt(r.bestPassengers)} 人`, `第 ${Math.max(1, num(r.bestDays))} 天`],
    r => [`已相会 ${fmt(r.runs)} 次`, `最多余 ${r.best} 步`]],
  ['hexa-isle', HEXA_ISLE_KEY,
    r => num(r?.bestScore) > 0 && [`最高 ${fmt(r.bestScore)}`, `完美六契 ${num(r.bestPerfects)}`],
    r => [`护舟 ${fmt(r.runs)} 艘`, `最少往返 ${fmt(r.best)} 趟`]],
  ['apex-drift', APEX_DRIFT_KEY,
    r => num(r?.bestScore) > 0 && [`最高 ${fmt(r.bestScore)}`, `金牌 ${num(r.goldMedals)} 枚`],
    r => [`逐日 ${fmt(r.runs)} 回`, `最多为 ${r.best} 人遮荫`]],
  ['pdf-forge', PDF_FORGE_KEY,
    r => num(r?.exportedPdfs) > 0 && [`已导出 ${num(r.exportedPdfs)} 份 PDF`, `共 ${num(r.totalPagesExported)} 页`]],
];

function renderStats(id, figures) {
  const node = document.getElementById(id);
  if (!node) return;
  if (!figures) {
    node.replaceChildren();
    return;
  }
  // Keep each figure with its unit when a narrow card needs a second line.
  node.replaceChildren(el('span', { text: figures[0] }), ' ', el('span', { text: figures[1] }));
}

export function syncProgress() {
  if (typeof document === 'undefined') return;
  for (const [slug, key, format, formatStory] of PROGRESS_SPECS) {
    let figures = format(read(key));
    if (formatStory) {
      renderStats('classic-stat-' + slug, figures);
      const storyKey = STORY_KEYS[slug];
      const record = read(storyKey);
      if (validStory(record, storyKey) && record.runs) figures = formatStory(record);
      else if (figures) figures = ['经典 · ' + figures[0], figures[1]];
    }
    renderStats('stat-' + slug, figures);
  }
}

// Explicit allowlist. Never enumerate the origin's storage (it also contains tool data).
const baseKeys = new Map([
  [STAR_CORE_ARENA_BEST_KILLS_KEY, STAR_CORE_ARENA_KEY],
  [STORY_KEYS['star-core-arena'], STAR_CORE_ARENA_KEY],
  [STORY_KEYS['hexa-isle'], HEXA_ISLE_KEY],
  [STORY_KEYS['orbit-metro'], ORBIT_METRO_KEY],
  [STORY_KEYS['apex-drift'], APEX_DRIFT_KEY],
]);

const recordFields = new Map([
  ...Object.values(STORY_KEYS).map(key => [key, 'runs']),
  [STAR_CORE_ARENA_KEY, 'matches'],
  [STAR_CORE_ARENA_BEST_KILLS_KEY, null],
  [ORBIT_METRO_KEY, 'bestPassengers'],
  ...[
    HEXA_ISLE_KEY, APEX_DRIFT_KEY,
  ].map((key) => [key, 'bestScore']),
]);

function checkRecord(key, record) {
  if (Object.values(STORY_KEYS).includes(key) && !validStory(record, key)) {
    throw new Error('无法识别故事记录，请检查文件版本。');
  }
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
      const game = baseKeys.get(key) || key;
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
