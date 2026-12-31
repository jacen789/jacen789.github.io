import { RECENT_LIMIT, validRecentMatches } from '../../../../shared/battle-of-kunlun-storage.js';
import { HERO_ROSTER, SOLO_LEVELS, STORAGE_KEYS } from '../core/constants.js';
import { FIELD_FEATS } from '../core/field-feats.js';
import { defaultStorage, readStorageItem, writeStorageItem } from './storage.js';

export const CAREER_STORAGE_KEY = STORAGE_KEYS.career;

export const ACHIEVEMENTS = Object.freeze([
  Object.freeze({ id: 'first_win', icon: '🏆', name: '昆仑首胜', desc: '赢下第 1 场 5v5 对局', check: (s) => s.wins >= 1 }),
  Object.freeze({ id: 'expert_win', icon: '⛰️', name: '力克强敌', desc: '亲自赢下 1 场单人强敌局，全程未托管', check: (s) => s.soloLevels.expert.wins >= 1 }),
  Object.freeze({ id: 'triple_kill', icon: '🔥', name: '三连决胜', desc: '单局最高达成 3 连杀', check: (s) => s.bestCombo >= 3 }),
  Object.freeze({ id: 'penta_kill', icon: '👑', name: '五连绝世', desc: '单局最高达成 5 连杀', check: (s) => s.bestCombo >= 5 }),
  Object.freeze({ id: 'slayer_100', icon: '⚔️', name: '百杀战神', desc: '生涯累计击杀达到 100', check: (s) => s.totalKills >= 100 }),
  Object.freeze({ id: 'veteran_10', icon: '🛡️', name: '百折不挠', desc: '完成至少 10 场完整对局', check: (s) => s.matches >= 10 }),
  Object.freeze({ id: 'angel_healer', icon: '💚', name: '团队守护', desc: '累计为自己和同伴恢复 500 点生命', check: (s) => s.totalHealing >= 500 }),
  Object.freeze({ id: 'mvp_3', icon: '⭐', name: '全场焦点', desc: '累计获得 3 次 MVP', check: (s) => s.totalMvps >= 3 }),
  Object.freeze({ id: 'versatile', icon: '🎨', name: '驾驭群灵', desc: '使用至少 5 位不同神兽出战', check: (s) => Object.keys(s.heroMatches || {}).length >= 5 }),
  Object.freeze({ id: 'squad_up', icon: '🤝', name: '开黑先锋', desc: '完成至少 1 场好友联机对局', check: (s) => s.mpMatches >= 1 }),
  Object.freeze({ id: 'flawless', icon: '💎', name: '金身大捷', desc: '以 0 阵亡赢下 1 场胜利', check: (s) => s.flawlessWins >= 1 }),
  Object.freeze({ id: 'colossus', icon: '⚡', name: '灵印主宰', desc: '单局升至 21 级', check: (s) => s.bestLength >= 160 }),
  Object.freeze({ id: 'ai_commander', icon: '🤖', name: '战术指挥官', desc: '指挥 AI 托管赢下 1 场对局', check: (s) => s.aiWins >= 1 }),
  ...Object.entries(FIELD_FEATS).map(([key, { icon, name, desc }]) => Object.freeze({
    id: 'field_' + key, icon, name, desc, check: (_, feats) => feats?.has(key),
  })),
]);

const MASTERY_LEVELS = [
  { lv: 1, minExp: 0, title: '见习' },
  { lv: 2, minExp: 40, title: '熟练' },
  { lv: 3, minExp: 100, title: '精英' },
  { lv: 4, minExp: 200, title: '大师' },
  { lv: 5, minExp: 350, title: '宗师' },
];

// Earlier records have no difficulty. Preserve the totals without
// guessing the level of those matches from the current preferences.
function levelRecords(levels) {
  const count = n => Number.isSafeInteger(n) && n > 0 ? n : 0;
  return Object.fromEntries(Object.keys(SOLO_LEVELS).map(id => {
    const record = levels?.[id];
    const matches = count(record?.matches);
    return [id, { matches, wins: Math.min(matches, count(record?.wins)) }];
  }));
}

function emptyCareerState() {
  return {
    v: 1,
    recentMatches: [],
    matches: 0,
    wins: 0,
    mpMatches: 0,
    soloLevels: levelRecords(),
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
  constructor(storage = defaultStorage()) {
    this.storage = storage || null;
    this.data = this.load();
  }

  load() {
    const base = emptyCareerState();
    try {
      const raw = readStorageItem(CAREER_STORAGE_KEY, this.storage);
      if (!raw) return base;
      const parsed = JSON.parse(raw);
      if (parsed?.v !== 1) return base;
      return {
        ...base,
        recentMatches: validRecentMatches(parsed) ? parsed.recentMatches ?? [] : [],
        matches: Math.max(0, Number(parsed.matches) || 0),
        wins: Math.max(0, Number(parsed.wins) || 0),
        soloLevels: levelRecords(parsed.soloLevels),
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
    coreMod = 0,
    teamKills = 0,
    maxCombo = 0,
    maxLen = 5,
    isMultiplayer = false,
    cooperative = false,
    durationSec = 0,
    difficulty,
    usedAI = false,
    fieldFeats,
    isMvp = false,
  } = {}) {
    const d = this.data;
    const hKey = String(((heroIdx % HERO_ROSTER.length) + HERO_ROSTER.length) % HERO_ROSTER.length);
    const count = n => Number.isSafeInteger(Math.round(n)) && n > 0 ? Math.round(n) : 0;
    d.recentMatches.unshift({
      heroIdx: count(hKey), win: !!win, usedAI: !!usedAI, isMvp: !!isMvp,
      kills: count(kills), deaths: count(deaths), assists: count(assists), durationSec: count(durationSec),
      damageDealt: count(damageDealt), healingDone: count(healingDone),
      coreMod: coreMod === 1 || coreMod === 2 ? coreMod : 0, teamKills: count(teamKills),
      mode: isMultiplayer ? (cooperative ? 'coop' : 'versus') : 'solo',
      difficulty: Object.hasOwn(SOLO_LEVELS, difficulty) ? difficulty : null,
    });
    if (d.recentMatches.length > RECENT_LIMIT) d.recentMatches.pop();
    d.matches += 1;
    if (win) d.wins += 1;
    if (isMultiplayer) d.mpMatches += 1;
    if (!isMultiplayer && !usedAI && Object.hasOwn(SOLO_LEVELS, difficulty)) {
      const level = d.soloLevels[difficulty];
      level.matches += 1;
      if (win) level.wins += 1;
    }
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
      if (!have.has(ach.id) && ach.check(d, usedAI ? null : fieldFeats)) {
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
      recentMatches: d.recentMatches.map(match => ({ ...match })),
      soloLevels: levelRecords(d.soloLevels),
      winRate,
      unlockedCount: unlockedSet.size,
      totalAchievements: ACHIEVEMENTS.length,
      achievements: ACHIEVEMENTS.map((a) => ({ ...a, done: unlockedSet.has(a.id) })),
    };
  }
}
