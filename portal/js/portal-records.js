import { el } from '../../shared/app-kit.js';
import { STORAGE_KEYS } from '../../shared/battle-of-kunlun-storage.js';
import { readJson } from '../../shared/game-storage.js';

const { career, bestKills } = STORAGE_KEYS;
const recordKeys = [career, bestKills];
const read = key => readJson(key, null, { silent: true });
const validCount = n => Number.isSafeInteger(n) && n >= 0;

function renderStats(slug, figures) {
  const node = document.getElementById('stat-' + slug);
  if (!node) return;
  if (!figures) node.replaceChildren();
  else node.replaceChildren(el('span', { text: figures[0] }), ' ', el('span', { text: figures[1] }));
}

export function syncProgress() {
  if (typeof document === 'undefined') return;
  const battleOfKunlunRecord = read(career);
  renderStats('battle-of-kunlun', battleOfKunlunRecord?.v === 1 && validCount(battleOfKunlunRecord.matches) && battleOfKunlunRecord.matches &&
    validCount(battleOfKunlunRecord.wins) && battleOfKunlunRecord.wins <= battleOfKunlunRecord.matches &&
    [`已完成 ${battleOfKunlunRecord.matches} 场`, `获胜 ${battleOfKunlunRecord.wins} 场`]);
}

function checkRecord(key, record) {
  if (key === bestKills) {
    if (!validCount(record)) throw new Error('无法识别最高击杀记录。');
    return;
  }
  if (key !== career || record?.v !== 1) throw new Error('无法识别战绩或生涯档案版本。');
  if (!validCount(record.matches) || !validCount(record.wins) || record.wins > record.matches) {
    throw new Error('战绩中的对局数或胜场有误。');
  }
}

// Only the two public record keys belong in a backup. Never scan the
// origin's storage or include player identity or preferences.
export function exportRecords(storage) {
  const records = {};
  for (const key of recordKeys) {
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
    throw new Error('请选择昆仑对战导出的战绩文件。');
  }
  const entries = Object.entries(backup.records);
  if (!entries.length) throw new Error('备份中没有战绩。');
  for (const [key, record] of entries) checkRecord(key, record);
  let added = 0;
  try {
    for (const [key, record] of entries) {
      if (storage.getItem(key) !== null) continue;
      storage.setItem(key, JSON.stringify(record));
      added++;
    }
  } catch {
    throw new Error(`已写入 ${added} 项。请检查可用空间和存储权限后重试。`);
  }
  return { added, skipped: entries.length - added };
}
