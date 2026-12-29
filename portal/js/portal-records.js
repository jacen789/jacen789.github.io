import { el } from '../../shared/app-kit.js';
import { STORAGE_KEYS, validRecentMatches } from '../../shared/battle-of-kunlun-storage.js?v=3';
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
  if (!validRecentMatches(record)) throw new Error('最近战绩格式或胜负场数有误。');
  // Only a subset of matches qualifies for a difficulty. Older careers
  // have no breakdown, so compare both bounds without requiring equality.
  if (!Object.hasOwn(record, 'soloLevels')) return;
  const { soloLevels } = record;
  if (!soloLevels || typeof soloLevels !== 'object' || Array.isArray(soloLevels)) {
    throw new Error('无法识别单人难度记录。');
  }
  let wins = record.wins;
  let losses = record.matches - wins;
  for (const level of Object.values(soloLevels)) {
    if (!validCount(level?.matches) || !validCount(level.wins) || level.wins > level.matches) {
      throw new Error('单人难度记录中的场次有误。');
    }
    wins -= level.wins;
    losses -= level.matches - level.wins;
    if (wins < 0 || losses < 0) throw new Error('单人难度记录中的胜负场数超过生涯总数。');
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

const resultText = record => record.matches + ' 场 ' + record.wins + ' 胜';
const expertText = record => record ? resultText(record) : '未分档';

function compareRecord({ key, previous }, incoming) {
  const describe = key === career ? resultText : count => count + ' 次';
  const row = { name: key === career ? '生涯' : '单局最高击败', local: '暂无', backup: describe(incoming) };
  if (previous === null) return [row];
  try {
    const record = JSON.parse(previous);
    checkRecord(key, record);
    row.local = describe(record);
    if (key === career && (record.soloLevels?.expert?.matches || incoming.soloLevels?.expert?.matches)) {
      const local = expertText(record.soloLevels?.expert);
      const backup = expertText(incoming.soloLevels?.expert);
      if (local !== backup) return [row, { name: '单人强敌', local, backup }];
    }
  } catch { row.local = '无法读取'; }
  return [row];
}

// A preview never writes. Only an explicit choice can replace a reviewed
// key. Counts cannot safely be added because two files may share matches.
export function restoreRecords(text, storage, review) {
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
  const items = recordKeys.filter(key => Object.hasOwn(backup.records, key)).map(key => {
    const previous = storage.getItem(key);
    const next = JSON.stringify(backup.records[key]);
    return { key, previous, next };
  });
  const different = items.filter(i => i.previous !== null && i.previous !== i.next);
  const missing = items.filter(i => i.previous === null);
  if (different.length && review) {
    const comparison = items.flatMap(item => compareRecord(item, backup.records[item.key]));
    return review({ comparison, missing: missing.length, keep: () => apply(false), replace: () => apply(true) });
  }
  return apply(false);

  function apply(replace) {
    if (items.some(({ key, previous }) => storage.getItem(key) !== previous)) {
      throw new Error('本机战绩已变化，请重新选择备份文件。');
    }
    const writes = replace ? missing.concat(different) : missing;
    const done = [];
    try {
      for (const item of writes) {
        storage.setItem(item.key, item.next);
        done.push(item);
      }
    } catch {
      let partial = false;
      for (const { key, previous, next } of done.reverse()) {
        try {
          if (storage.getItem(key) !== next) { partial = true; continue; }
          if (previous === null) storage.removeItem(key);
          else storage.setItem(key, previous);
        } catch { partial = true; }
      }
      throw new Error(partial ? '写入中断，部分记录可能已改变。请先核对本机战绩。' :
        '未更改战绩，请检查可用空间和存储权限后重试。');
    }
    const result = { added: missing.length, skipped: items.length - writes.length };
    if (replace) result.replaced = different.length;
    return result;
  }
}
