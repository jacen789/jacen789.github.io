import { HERO_ROSTER, LEGACY_STORAGE_KEYS, STORAGE_KEYS } from '../core/constants.js';
import { readStorageItem, writeStorageItem } from './storage.js';

export const CAREER_STORAGE_KEY = STORAGE_KEYS.career;

export const ACHIEVEMENTS = Object.freeze([
  Object.freeze({ id: 'first_win', icon: '🏆', name: '星海首胜', desc: '赢下第 1 场 5v5 对局', check: (s) => s.wins >= 1 }),
  Object.freeze({ id: 'triple_kill', icon: '🔥', name: '三连决胜', desc: '单局最高达成 3 连杀', check: (s) => s.bestCombo >= 3 }),
  Object.freeze({ id: 'penta_kill', icon: '👑', name: '五连绝世', desc: '单局最高达成 5 连杀', check: (s) => s.bestCombo >= 5 }),
  Object.freeze({ id: 'slayer_100', icon: '⚔️', name: '百杀战神', desc: '生涯累计击杀达到 100', check: (s) => s.totalKills >= 100 }),
  Object.freeze({ id: 'veteran_10', icon: '🛡️', name: '百折不挠', desc: '完成至少 10 场完整对局', check: (s) => s.matches >= 10 }),
  Object.freeze({ id: 'angel_healer', icon: '💚', name: '团队守护', desc: '生涯累计治疗队友/自身 500 HP', check: (s) => s.totalHealing >= 500 }),
  Object.freeze({ id: 'mvp_3', icon: '⭐', name: '全场焦点', desc: '累计获得 3 次 MVP', check: (s) => s.totalMvps >= 3 }),
  Object.freeze({ id: 'versatile', icon: '🎨', name: '全能英雄', desc: '使用至少 5 位不同英雄出战', check: (s) => Object.keys(s.heroMatches || {}).length >= 5 }),
  Object.freeze({ id: 'squad_up', icon: '🤝', name: '开黑先锋', desc: '完成至少 1 场好友联机对局', check: (s) => s.mpMatches >= 1 }),
  Object.freeze({ id: 'flawless', icon: '💎', name: '金身大捷', desc: '以 0 阵亡赢下 1 场胜利', check: (s) => s.flawlessWins >= 1 }),
  Object.freeze({ id: 'colossus', icon: '⚡', name: '星核主宰', desc: '单局星能突破 160', check: (s) => s.bestLength >= 160 }),
  Object.freeze({ id: 'ai_commander', icon: '🤖', name: '战术指挥官', desc: '指挥 AI 托管赢下 1 场对局', check: (s) => s.aiWins >= 1 }),
]);

const MASTERY_LEVELS = [
  { lv: 1, minExp: 0, title: '见习' },
  { lv: 2, minExp: 40, title: '熟练' },
  { lv: 3, minExp: 100, title: '精英' },
  { lv: 4, minExp: 200, title: '大师' },
  { lv: 5, minExp: 350, title: '宗师' },
];

function fnv1aHex(str) {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, '0');
}

function toBase64Url(str) {
  const bytes = typeof TextEncoder !== 'undefined'
    ? new TextEncoder().encode(str)
    : Array.from(unescape(encodeURIComponent(str)), (c) => c.charCodeAt(0));
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  const b64 = typeof btoa === 'function'
    ? btoa(bin)
    : Buffer.from(bytes).toString('base64');
  return b64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(b64url) {
  const b64 = b64url.replace(/-/g, '+').replace(/_/g, '/');
  const padded = b64 + '==='.slice((b64.length + 3) % 4);
  if (typeof atob === 'function') {
    const bin = atob(padded);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return typeof TextDecoder !== 'undefined'
      ? new TextDecoder().decode(bytes)
      : decodeURIComponent(escape(bin));
  }
  return Buffer.from(padded, 'base64').toString('utf8');
}

function emptyCareerState() {
  return {
    v: 1,
    matches: 0,
    wins: 0,
    mpMatches: 0,
    aiWins: 0,
    flawlessWins: 0,
    totalKills: 0,
    totalDeaths: 0,
    totalAssists: 0,
    totalDamage: 0,
    totalHealing: 0,
    totalMvps: 0,
    bestCombo: 0,
    bestLength: 5,
    heroExp: {},
    heroMatches: {},
    heroWins: {},
    unlocked: [],
  };
}

export class CareerStore {
  constructor(storage = typeof globalThis !== 'undefined' ? globalThis.localStorage : null) {
    this.storage = storage || null;
    this.data = this.load();
  }

  load() {
    const base = emptyCareerState();
    try {
      const raw = readStorageItem(CAREER_STORAGE_KEY, LEGACY_STORAGE_KEYS.career, this.storage);
      if (!raw) return base;
      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== 'object') return base;
      return {
        ...base,
        matches: Math.max(0, Number(parsed.matches) || 0),
        wins: Math.max(0, Number(parsed.wins) || 0),
        mpMatches: Math.max(0, Number(parsed.mpMatches) || 0),
        aiWins: Math.max(0, Number(parsed.aiWins) || 0),
        flawlessWins: Math.max(0, Number(parsed.flawlessWins) || 0),
        totalKills: Math.max(0, Number(parsed.totalKills) || 0),
        totalDeaths: Math.max(0, Number(parsed.totalDeaths) || 0),
        totalAssists: Math.max(0, Number(parsed.totalAssists) || 0),
        totalDamage: Math.max(0, Number(parsed.totalDamage) || 0),
        totalHealing: Math.max(0, Number(parsed.totalHealing) || 0),
        totalMvps: Math.max(0, Number(parsed.totalMvps) || 0),
        bestCombo: Math.max(0, Number(parsed.bestCombo) || 0),
        bestLength: Math.max(5, Number(parsed.bestLength) || 5),
        heroExp: parsed.heroExp && typeof parsed.heroExp === 'object' ? { ...parsed.heroExp } : {},
        heroMatches: parsed.heroMatches && typeof parsed.heroMatches === 'object' ? { ...parsed.heroMatches } : {},
        heroWins: parsed.heroWins && typeof parsed.heroWins === 'object' ? { ...parsed.heroWins } : {},
        unlocked: Array.isArray(parsed.unlocked) ? [...new Set(parsed.unlocked)] : [],
      };
    } catch {
      return base;
    }
  }

  save() {
    writeStorageItem(CAREER_STORAGE_KEY, JSON.stringify(this.data), this.storage);
  }

  getHeroMastery(heroIdx) {
    const exp = Math.max(0, Number(this.data.heroExp[String(heroIdx)]) || 0);
    let current = MASTERY_LEVELS[0];
    let next = MASTERY_LEVELS[1] || null;
    for (let i = 0; i < MASTERY_LEVELS.length; i++) {
      if (exp >= MASTERY_LEVELS[i].minExp) {
        current = MASTERY_LEVELS[i];
        next = MASTERY_LEVELS[i + 1] || null;
      }
    }
    return {
      heroIdx,
      exp,
      level: current.lv,
      title: current.title,
      nextExp: next ? next.minExp : current.minExp,
      matches: Number(this.data.heroMatches[String(heroIdx)]) || 0,
      wins: Number(this.data.heroWins[String(heroIdx)]) || 0,
    };
  }

  recordMatch({
    heroIdx = 4,
    win = false,
    kills = 0,
    deaths = 0,
    assists = 0,
    damageDealt = 0,
    healingDone = 0,
    maxCombo = 0,
    maxLen = 5,
    isMultiplayer = false,
    usedAI = false,
    isMvp = false,
  } = {}) {
    const d = this.data;
    const hKey = String(((heroIdx % HERO_ROSTER.length) + HERO_ROSTER.length) % HERO_ROSTER.length);
    d.matches += 1;
    if (win) d.wins += 1;
    if (isMultiplayer) d.mpMatches += 1;
    if (win && usedAI) d.aiWins += 1;
    if (win && deaths === 0) d.flawlessWins += 1;
    d.totalKills += Math.max(0, Math.round(kills));
    d.totalDeaths += Math.max(0, Math.round(deaths));
    d.totalAssists += Math.max(0, Math.round(assists));
    d.totalDamage += Math.max(0, Math.round(damageDealt));
    d.totalHealing += Math.max(0, Math.round(healingDone));
    if (isMvp) d.totalMvps += 1;
    d.bestCombo = Math.max(d.bestCombo, Math.max(0, Math.round(maxCombo)));
    d.bestLength = Math.max(d.bestLength, Math.max(5, Math.round(maxLen)));

    const gained = 10 + (win ? 30 : 0) + Math.max(0, kills) * 4 + Math.max(0, assists) * 2 + (isMvp ? 15 : 0);
    d.heroExp[hKey] = (Number(d.heroExp[hKey]) || 0) + gained;
    d.heroMatches[hKey] = (Number(d.heroMatches[hKey]) || 0) + 1;
    if (win) d.heroWins[hKey] = (Number(d.heroWins[hKey]) || 0) + 1;

    const newlyUnlocked = [];
    const have = new Set(d.unlocked);
    for (const ach of ACHIEVEMENTS) {
      if (!have.has(ach.id) && ach.check(d)) {
        have.add(ach.id);
        newlyUnlocked.push(ach);
      }
    }
    d.unlocked = Array.from(have);
    this.save();
    return { gainedExp: gained, newlyUnlocked, summary: this.getSummary() };
  }

  getSummary() {
    const d = this.data;
    const winRate = d.matches > 0 ? Math.round((d.wins / d.matches) * 100) : 0;
    const unlockedSet = new Set(d.unlocked);
    return {
      ...d,
      winRate,
      unlockedCount: unlockedSet.size,
      totalAchievements: ACHIEVEMENTS.length,
      achievements: ACHIEVEMENTS.map((a) => ({ ...a, done: unlockedSet.has(a.id) })),
    };
  }

  exportCode() {
    const json = JSON.stringify(this.data);
    const payload = toBase64Url(json);
    const sum = fnv1aHex(payload);
    return `SC1-${sum}-${payload}`;
  }

  importCode(rawCode) {
    const code = String(rawCode || '').trim();
    const parts = code.split('-');
    if (parts.length !== 3 || (parts[0] !== 'SC1' && parts[0] !== 'PS1') || !/^[0-9a-f]{8}$/i.test(parts[1])) {
      return { ok: false, error: '战绩口令格式无效（须以 SC1- 或旧版 PS1- 开头）。' };
    }
    const [, sum, payload] = parts;
    if (fnv1aHex(payload).toLowerCase() !== sum.toLowerCase()) {
      return { ok: false, error: '战绩校验码不匹配，数据可能已损坏。' };
    }
    try {
      const parsed = JSON.parse(fromBase64Url(payload));
      if (!parsed || typeof parsed !== 'object' || parsed.v !== 1) {
        return { ok: false, error: '无法识别战绩数据版本。' };
      }
      const cur = this.data;
      const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
      const copySafeMap = (src, target, maxKeys = 128) => {
        if (!src || typeof src !== 'object' || Array.isArray(src)) return;
        for (const k of Object.keys(src)) {
          if (FORBIDDEN_KEYS.has(k) || k.length > 64) continue;
          if (!Object.prototype.hasOwnProperty.call(target, k) && Object.keys(target).length >= maxKeys) break;
          const num = Number(src[k]);
          if (!Number.isFinite(num) || num < 0) continue;
          const prev = Object.prototype.hasOwnProperty.call(target, k) ? target[k] : 0;
          target[k] = Math.max(prev, Math.floor(num));
        }
      };
      const mergeMapMax = (a, b) => {
        const out = {};
        copySafeMap(a, out);
        copySafeMap(b, out);
        return out;
      };
      this.data = {
        v: 1,
        matches: Math.max(cur.matches, Number(parsed.matches) || 0),
        wins: Math.max(cur.wins, Number(parsed.wins) || 0),
        mpMatches: Math.max(cur.mpMatches, Number(parsed.mpMatches) || 0),
        aiWins: Math.max(cur.aiWins, Number(parsed.aiWins) || 0),
        flawlessWins: Math.max(cur.flawlessWins, Number(parsed.flawlessWins) || 0),
        totalKills: Math.max(cur.totalKills, Number(parsed.totalKills) || 0),
        totalDeaths: Math.max(cur.totalDeaths, Number(parsed.totalDeaths) || 0),
        totalAssists: Math.max(cur.totalAssists, Number(parsed.totalAssists) || 0),
        totalDamage: Math.max(cur.totalDamage, Number(parsed.totalDamage) || 0),
        totalHealing: Math.max(cur.totalHealing, Number(parsed.totalHealing) || 0),
        totalMvps: Math.max(cur.totalMvps, Number(parsed.totalMvps) || 0),
        bestCombo: Math.max(cur.bestCombo, Number(parsed.bestCombo) || 0),
        bestLength: Math.max(cur.bestLength, Number(parsed.bestLength) || 5),
        heroExp: mergeMapMax(cur.heroExp, parsed.heroExp),
        heroMatches: mergeMapMax(cur.heroMatches, parsed.heroMatches),
        heroWins: mergeMapMax(cur.heroWins, parsed.heroWins),
        unlocked: Array.from(new Set([...(cur.unlocked || []), ...(Array.isArray(parsed.unlocked) ? parsed.unlocked : [])])),
      };
      const unlockedSet = new Set(this.data.unlocked);
      for (const a of ACHIEVEMENTS) {
        if (!unlockedSet.has(a.id) && a.check(this.data)) {
          unlockedSet.add(a.id);
        }
      }
      this.data.unlocked = Array.from(unlockedSet);
      this.save();
      return { ok: true, summary: this.getSummary() };
    } catch {
      return { ok: false, error: '战绩口令解码失败，请确认粘贴完整。' };
    }
  }
}
