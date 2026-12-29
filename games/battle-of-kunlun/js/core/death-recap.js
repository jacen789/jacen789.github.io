import { combatantName, laneStrike } from './battle-log.js';

const landmarks = new Map([
  ['outer', '外门'], ['inner', '内门'], ['high', '高地门'], ['base', '木禾'], ['spring', '归泉'],
]);

export function damageSourceName(id) {
  return landmarks.get(id) || combatantName(id);
}

export function newDamageRecord() {
  return { basic: 0, skill: 0, env: 0, hits: [] };
}

// A quiet gap isn't required. Expire every hit individually, even in a
// long exchange. Healing never reinstates damage that was overkill.
function trim(rec, now) {
  const hits = rec.hits;
  let n = 0;
  while (n < hits.length && now - hits[n].at > 6) {
    const { bucket, amount } = hits[n++];
    rec[bucket] = Math.max(0, rec[bucket] - amount);
  }
  if (n) hits.splice(0, n);
}

export function recordDamage(target, at, amount, attacker, opts) {
  if (!(amount > 0)) return;
  const rec = target.dmgRec ??= newDamageRecord();
  trim(rec, at);
  const bucket = opts.dmgSource === 'basic' ? 'basic' : opts.dmgSource === 'env' ? 'env' : 'skill';
  const id = attacker?.heroIdx ?? opts.killerHeroIdx ?? opts.structureRole ?? opts.campKind ??
    laneStrike(opts.minionStrike)?.species ?? opts.fieldSource ?? 'field';
  rec[bucket] += amount;
  rec.hits.push({ at, amount, bucket, id: damageSourceName(id) ? id : 'field' });
}

export function deathRecap(rec, now) {
  if (!rec?.hits?.length) return null;
  trim(rec, now);
  const total = rec.basic + rec.skill + rec.env;
  if (!rec.hits.length || !(total > 0)) return null;
  const basicPct = Math.round(rec.basic * 100 / total);
  const skillPct = Math.min(100 - basicPct, Math.round(rec.skill * 100 / total));
  const amounts = new Map();
  for (const { id, amount } of rec.hits) amounts.set(id, (amounts.get(id) || 0) + amount);
  const sources = [...amounts].sort((a, b) => b[1] - a[1]).slice(0, 3)
    .map(([id, n]) => ({ id, amount: Math.round(n) }));
  return { basicPct, skillPct, envPct: 100 - basicPct - skillPct, total: Math.round(total), sources };
}

// Only roster indices and known field IDs cross the channel. The guest
// resolves names locally. No nicknames, positions or event history.
export function validDeathRecap(report) {
  if (!report || !Number.isSafeInteger(report.total) || report.total <= 0) return false;
  const { basicPct, skillPct, envPct, sources } = report;
  return [basicPct, skillPct, envPct].every(n => Number.isInteger(n) && n >= 0 && n <= 100) &&
    basicPct + skillPct + envPct === 100 && Array.isArray(sources) && sources.length > 0 && sources.length <= 3 &&
    sources.every(s => s && (Number.isInteger(s.id) || typeof s.id === 'string') &&
      typeof damageSourceName(s.id) === 'string' && Number.isSafeInteger(s.amount) &&
      s.amount >= 0 && s.amount <= report.total);
}
