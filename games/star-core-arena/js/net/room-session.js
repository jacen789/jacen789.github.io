import { APP_VERSION } from '../core/config.js';
import {
  CORE_MODULES,
  DEFAULT_HERO_IDX,
  DEFAULT_HERO_SKIN,
  HERO_ROSTER,
  MAX_ARENA_MECHS,
  TEAM_BLUE,
  TEAM_RED,
  WIN_KILLS,
} from '../core/constants.js';
import { parseRoomCode } from '../core/math.js';
import { findFreeHeroForTeam, getHeroRole } from '../core/roster.js';
import { cleanName, loadLocalProfile, saveLocalProfile } from './room-view.js';
import { loadPeer, randomCode } from './transport.js';

const PUBLIC_ARENA_URL = 'https://jacen789.github.io/games/star-core-arena/';

function normalizeCoreMod(raw) {
  const modCount = CORE_MODULES?.length || 3;
  return Number.isInteger(raw) && raw >= 0 && raw < modCount ? raw : 0;
}

export function buildRoomInviteUrl(
  code,
  appVersion = APP_VERSION,
  loc = typeof location !== 'undefined' ? location : null,
  win = typeof window !== 'undefined' ? window : null
) {
  const cleanCode = String(code || '').trim();
  const ver = String(appVersion || '').trim();
  const isCapacitorNative = Boolean(win?.Capacitor?.isNativePlatform?.());
  if (loc && typeof loc.href === 'string') {
    try {
      const link = new URL(loc.href);
      const isHttp = link.protocol === 'http:' || link.protocol === 'https:';
      const isNativeLocal =
        Boolean(win?.Capacitor) &&
        (link.hostname === 'localhost' || link.hostname === '127.0.0.1');
      if (isHttp && !isCapacitorNative && !isNativeLocal) {
        link.search = ver ? `?v=${ver}` : '';
        link.hash = `room=${cleanCode}`;
        return link.href;
      }
    } catch {
      // Fallback to public URL below
    }
  }
  const fallback = new URL(PUBLIC_ARENA_URL);
  if (ver) fallback.search = `?v=${ver}`;
  fallback.hash = `room=${cleanCode}`;
  return fallback.href;
}

export function isHeroRoleTakenOnTeam(ctrl, heroIdx) {
  const me = (ctrl.players || []).find((p) => p.id === ctrl.localId);
  const myTeam = me ? me.team : (ctrl.localProfile.team === TEAM_RED ? TEAM_RED : TEAM_BLUE);
  const targetRole = getHeroRole(heroIdx);
  return (ctrl.players || []).some(
    (p) => p.id !== ctrl.localId && p.team === myTeam && getHeroRole(p.color) === targetRole
  );
}

export function syncTeamArraysFromPlayers(ctrl) {
  if (!Array.isArray(ctrl.players) || ctrl.players.length === 0) return;
  for (const p of ctrl.players) {
    ctrl.profiles[p.id] = {
      name: p.name,
      color: p.color,
      team: p.team,
      coreMod: normalizeCoreMod(p.coreMod),
    };
  }
  ctrl.readyFlags = [
    Boolean(ctrl.players.find((p) => p.id === 0)?.ready),
    Boolean(ctrl.players.find((p) => p.id !== 0)?.ready),
  ];
  if (ctrl.players.length === 2) {
    const p0 = ctrl.players.find((p) => p.id === 0);
    const p1 = ctrl.players.find((p) => p.id !== 0);
    if (p0 && p1) ctrl.duelCoop = p0.team === p1.team;
  } else {
    ctrl.duelCoop = false;
  }
}

export function hostBroadcastLobbyState(ctrl) {
  if (!ctrl.host) return;
  syncTeamArraysFromPlayers(ctrl);
  ctrl.transport.sendAll(
    {
      type: 'lobby',
      round: ctrl.round,
      ready: ctrl.readyFlags,
      profiles: ctrl.profiles,
      players: ctrl.players.map((p) => ({
        id: p.id,
        name: p.name,
        color: p.color,
        coreMod: normalizeCoreMod(p.coreMod),
        team: p.team,
        ready: Boolean(p.ready),
        isHost: p.id === 0,
      })),
      coop: ctrl.duelCoop,
      rules: {
        winKills: ctrl.roomRules?.winKills || WIN_KILLS,
        allowAI: ctrl.roomRules?.allowAI !== false,
      },
    },
    true
  );
}

export function syncRoomRulesView(ctrl) {
  const inLobbyOrOver = Boolean(ctrl.active && ctrl.connected && (!ctrl.match || ctrl.match.phase === 'over'));
  const inMatch = Boolean(ctrl.match && ctrl.match.phase !== 'over');
  const bar = ctrl.lobby.$('duel-rules-bar');
  const killsSel = ctrl.lobby.$('duel-rule-kills');
  const aiChk = ctrl.lobby.$('duel-rule-ai');
  const summary = ctrl.lobby.$('duel-rules-summary');
  if (bar) bar.hidden = !inLobbyOrOver;

  const rules = ctrl.roomRules || { winKills: WIN_KILLS, allowAI: true };
  if (killsSel) {
    killsSel.value = String(rules.winKills || WIN_KILLS);
    killsSel.disabled = !ctrl.host || inMatch;
  }
  if (aiChk) {
    aiChk.checked = rules.allowAI !== false;
    aiChk.disabled = !ctrl.host || inMatch;
  }
  if (summary) {
    summary.textContent = `攻陷敌方基地胜 · ${rules.allowAI !== false ? '允许 AI' : '禁用 AI'}`;
  }
  const emoteBar = ctrl.lobby.$('duel-emotes');
  if (emoteBar) emoteBar.hidden = !inLobbyOrOver;
}

export function syncControllerLocalProfile(ctrl) {
  const latest = loadLocalProfile();
  if (latest && Number.isInteger(latest.coreMod)) {
    ctrl.localProfile.coreMod = normalizeCoreMod(latest.coreMod);
  }
  const id = ctrl.localId || 0;
  const fallback = `玩家 ${id + 1}`;
  const defaultHero = id === 0 ? DEFAULT_HERO_IDX : (id % HERO_ROSTER.length);
  const occupant = ctrl.players.find((p) => p.id === id);
  const chosenTeam = ctrl.localProfile.team === TEAM_RED ? TEAM_RED : TEAM_BLUE;
  const curTeam = ctrl.connected ? (occupant?.team ?? chosenTeam) : chosenTeam;
  const nextColor = ctrl.localProfile.color ?? defaultHero;
  const nextName = cleanName(ctrl.localProfile.name, fallback);
  const nextMod = normalizeCoreMod(ctrl.localProfile.coreMod);
  ctrl.profiles[id] = { name: nextName, color: nextColor, team: curTeam, coreMod: nextMod };
  // The host is already seated while the first guest is still connecting.
  if (!ctrl.connected && occupant) Object.assign(occupant, ctrl.profiles[id]);
  if (ctrl.connected) {
    if (ctrl.host) {
      const me = ctrl.players.find((p) => p.id === 0);
      if (me) {
        me.name = nextName;
        me.coreMod = nextMod;
        const { heroIdx } = findFreeHeroForTeam(me.team, ctrl.players, 0, nextColor);
        me.color = heroIdx;
        ctrl.profiles[0].color = heroIdx;
      }
      ctrl._hostBroadcastLobby();
    } else {
      ctrl.sendProfile();
    }
    if (ctrl.match?.phase === 'over') ctrl.renderScoreboard();
    ctrl.showReady();
  }
}

export function applyTeamSelection(ctrl, team) {
  const targetTeam = team === TEAM_RED ? TEAM_RED : TEAM_BLUE;
  ctrl.localProfile.team = targetTeam;
  saveLocalProfile(ctrl.localProfile);
  if (!ctrl.connected) syncControllerLocalProfile(ctrl);
  ctrl.refreshDuelModeUI();
  if (!ctrl.connected) {
    ctrl.refreshSwatches();
    return;
  }
  if (ctrl.host) {
    const me = ctrl.players.find((p) => p.id === 0);
    if (!me) return;
    if (me.team === targetTeam) {
      ctrl.showReady();
      return;
    }
    if (ctrl._teamPlayers(targetTeam).length >= 5) {
      ctrl.status(`${targetTeam === TEAM_BLUE ? '🔵 蓝队' : '🔴 红队'}已满（5/5），请留在当前阵营或让队友换队。`, true);
      return;
    }
    const { heroIdx, switched } = findFreeHeroForTeam(targetTeam, ctrl.players, 0, me.color);
    me.team = targetTeam;
    me.color = heroIdx;
    me.ready = false;
    ctrl.localProfile.color = heroIdx;
    saveLocalProfile(ctrl.localProfile);
    ctrl.refreshSwatches();
    if (switched) {
      const hero = HERO_ROSTER[heroIdx] || DEFAULT_HERO_SKIN;
      ctrl.status(`目标阵营已有相同职业，已自动切换为同阵营空缺职业：${hero.roleIcon}${hero.name}`);
    }
    ctrl._hostBroadcastLobby();
    ctrl.showReady();
  } else {
    ctrl.transport.send({ type: 'team', team: targetTeam }, true);
  }
}

export function applyHostSwapState(ctrl, auto = false) {
  const [prevK0, prevK1] = ctrl.kills();
  ctrl.host = !ctrl.host;
  ctrl.localId = ctrl.host ? 0 : 1;
  ctrl.profiles = [ctrl.profiles[1], ctrl.profiles[0]];
  if (Array.isArray(ctrl.players) && ctrl.players.length === 2) {
    const p0 = ctrl.players.find((p) => p.id === 0);
    const p1 = ctrl.players.find((p) => p.id !== 0);
    if (p0 && p1) {
      ctrl.players = [
        { ...p1, id: 0, isHost: true, ready: false },
        { ...p0, id: 1, isHost: false, ready: false },
      ];
    }
  }
  if (ctrl.host && ctrl.transport.conn) {
    const prevClient = [...ctrl.transport.clients.values()][0];
    ctrl.transport.clients.clear();
    ctrl.transport.clients.set(1, {
      id: 1,
      peerId: ctrl.transport.conn.peer || prevClient?.peerId || '',
      conn: ctrl.transport.conn,
      fastConn: ctrl.transport.fastConn,
      connected: true,
      lastHeard: performance.now(),
      lastInput: performance.now(),
      ping: null,
      pingToken: null,
      remotePhase: 0,
      remoteS1: 0,
      remoteS2: 0,
      remoteRec: 0,
      overAcked: false,
      device: ctrl.remoteDevice,
    });
  } else if (!ctrl.host) {
    const first = [...ctrl.transport.clients.values()][0];
    if (first) {
      ctrl.transport.conn = first.conn;
      ctrl.transport.fastConn = first.fastConn;
    }
    ctrl.transport.clients.clear();
  }
  ctrl.hostKills = prevK1;
  if (ctrl.match && ctrl.match.phase === 'over') {
    if (!ctrl.match.isTeamWin) {
      if (ctrl.match.winner === 0) ctrl.match.winner = 1;
      else if (ctrl.match.winner === 1) ctrl.match.winner = 0;
    }
    if (Array.isArray(ctrl.match.summary?.players) && ctrl.match.summary.players.length === 2) {
      ctrl.match.summary.players = [
        { ...ctrl.match.summary.players[1], id: 0 },
        { ...ctrl.match.summary.players[0], id: 1 },
      ];
      if (ctrl.match.summary.mvpId === 0) ctrl.match.summary.mvpId = 1;
      else if (ctrl.match.summary.mvpId === 1) ctrl.match.summary.mvpId = 0;
      if (ctrl.match.summary.svpId === 0) ctrl.match.summary.svpId = 1;
      else if (ctrl.match.summary.svpId === 1) ctrl.match.summary.svpId = 0;
    }
    ctrl.overSyncLeft = 0;
    ctrl.overRetries = 0;
    ctrl.overAcked = true;
  }
  ctrl.readyFlags = [false, false];
  ctrl.sync.reset();
  ctrl.refreshSwatches();
  ctrl.showReady();
  if (ctrl.match?.phase === 'over') {
    ctrl.renderSettlement(ctrl.match, true);
  } else {
    ctrl.renderScoreboard();
  }
  const hostName = ctrl.playerName(0);
  const roleTip = ctrl.host ? '你已为主机（零延迟算力）' : `${hostName} 为主机`;
  ctrl.status(auto ? `已根据设备/网络自动优选主机：${roleTip}。双方准备即可开战。` : `已切换主机：${roleTip}。`);
  void prevK0;
}

export function openRoomOverlay(ctrl) {
  if (ctrl.active) return;
  ctrl.active = true;
  ctrl.localProfile = loadLocalProfile();
  ctrl.onSetAI(false);
  ctrl.onResetInputs();
  ctrl.onStopBGM();
  if (ctrl.world) ctrl.world.state = 'menu';
  ctrl.onSyncPauseUI();

  const $ = (id) => ctrl.lobby.$(id);
  const shell = ctrl.lobby.qs('.app-shell');
  shell?.setAttribute?.('data-duel', 'true');
  if (shell?.dataset) shell.dataset.duel = 'true';
  $('overlay-start')?.classList?.remove?.('visible');
  $('overlay-gameover')?.classList?.remove?.('visible');
  $('overlay-pause')?.classList?.remove?.('visible');
  $('side-panel')?.classList?.remove?.('open');
  $('overlay-duel')?.classList?.add?.('visible');
  if ($('btn-leave-duel')) $('btn-leave-duel').hidden = false;
  ctrl.onTopBarClearance();

  loadPeer().catch(() => {});
  ctrl.wins = [0, 0];
  ctrl.round = 0;
  ctrl.match = null;
  ctrl.roomRules = { winKills: WIN_KILLS, allowAI: true };
  ctrl.localId = 0;
  ctrl.history = [];
  ctrl.overAcked = false;
  ctrl.overRetries = 0;
  ctrl.lastAction = null;
  ctrl.profiles = [
    {
      name: cleanName(ctrl.localProfile.name, '玩家 1'),
      color: ctrl.localProfile.color ?? DEFAULT_HERO_IDX,
      coreMod: normalizeCoreMod(ctrl.localProfile.coreMod),
      team: ctrl.localProfile.team === TEAM_RED ? TEAM_RED : TEAM_BLUE,
    },
    { name: '玩家 2', color: 1, coreMod: 0, team: TEAM_RED },
  ];
  ctrl.players = [{ id: 0, ...ctrl.profiles[0], ready: false, isHost: true }];
  ctrl.refreshSwatches();
  ctrl.refreshDuelModeUI();
  ctrl.resetLobby();
  ctrl._syncRoomRulesUI();
  ($('duel-room') || $('duel-create'))?.focus?.({ preventScroll: true });
}

export function leaveRoomOverlay(ctrl) {
  ctrl.cleanup();
  ctrl.active = false;
  ctrl.match = null;
  ctrl.seenEventId = 0;
  ctrl.killFeed = [];
  ctrl._lastSyncedPaused = null;
  ctrl.overSyncLeft = 0;
  ctrl.overAcked = false;
  ctrl.overRetries = 0;
  ctrl.history = [];
  ctrl._hudCache = {};
  ctrl.roomRules = { winKills: WIN_KILLS, allowAI: true };
  if (ctrl.lobby.$('duel-emote-toast')) ctrl.lobby.$('duel-emote-toast').hidden = true;
  ctrl._syncRoomRulesUI();
  ctrl.lobby.setCardView('lobby');

  const $ = (id) => ctrl.lobby.$(id);
  $('overlay-duel')?.classList?.remove?.('visible');
  if ($('btn-leave-duel')) $('btn-leave-duel').hidden = true;
  const shell = ctrl.lobby.qs('.app-shell');
  if (shell?.dataset) shell.dataset.duel = 'false';
  if (typeof location !== 'undefined' && location.hash?.startsWith('#room=')) {
    history.replaceState(null, '', location.pathname + location.search);
  }

  ctrl.onTopBarClearance();
  ctrl.onSetAI(false);
  const soloHeroIdx = ctrl.getSoloHeroIdx();
  ctrl.onSelectHero(soloHeroIdx, false);
  ctrl.onSetSoloSkinFallback(soloHeroIdx);

  if (ctrl.world) {
    ctrl.world.duelMode = false;
    ctrl.world.state = 'menu';
    ctrl.world.preferredHeroIdx = soloHeroIdx;
    ctrl.world.preferredTeam = ctrl.getSoloTeam();
  }
  ctrl.onReturnToMenuOverlay();
  ctrl.onSyncPauseUI();
  ctrl.onSyncHudUI();
  const pill = ctrl.lobby.qs('.pause-pill-text');
  if (pill) pill.textContent = '已暂停 · 击破敌方灵玉获胜 · 阵亡泉水计时复活';
  $('btn-multiplayer')?.focus?.();
}

export function failRoomConnection(ctrl, message) {
  if (!ctrl.active) return;
  ctrl.cleanup();
  ctrl.match = null;
  ctrl.seenEventId = 0;
  ctrl.killFeed = [];
  ctrl.overSyncLeft = 0;
  ctrl.overAcked = false;
  ctrl.overRetries = 0;
  if (ctrl.world) {
    ctrl.world.duelMode = false;
    ctrl.world.state = 'menu';
  }
  ctrl.onResetInputs();
  ctrl.onSyncPauseUI();
  ctrl.lobby.$('overlay-pause')?.classList?.remove?.('visible');
  ctrl.onStopBGM();
  ctrl.resetLobby();
  ctrl.status(message, true);
  const retryBtn = ctrl.lobby.$('duel-retry');
  if (retryBtn && ctrl.lastAction) {
    retryBtn.hidden = false;
    retryBtn.textContent = `重连房间 ${ctrl.lastAction.code}`;
  }
  ctrl.lobby.$('overlay-duel')?.classList?.add?.('visible');
}

export async function connectToRoom(ctrl, mode = 'auto', forcedCode = null) {
  const normMode = mode === true ? 'create' : mode === false ? 'auto' : (mode || 'auto');
  if (!ctrl.active || ctrl.lobby.$('duel-join')?.disabled) return;
  const roomVal = ctrl.lobby.$('duel-room')?.value || '';
  const code = forcedCode || (normMode === 'create' ? randomCode() : parseRoomCode(roomVal));
  if (!code) {
    ctrl.status('请输入 2–16 位字母/数字房间号（如 8888），或粘贴邀请链接。', true);
    return;
  }
  ctrl.lastAction = { mode: normMode, code };
  if (ctrl.lobby.$('duel-retry')) ctrl.lobby.$('duel-retry').hidden = true;
  ctrl.cleanup();
  ctrl.match = null;
  ctrl.wins = [0, 0];
  ctrl.round = 0;
  ctrl.history = [];
  ctrl.code = code;
  ctrl.readyFlags = [false, false];
  ctrl._setRole(true);
  const generation = ctrl.transport.generation;
  if (ctrl.lobby.$('duel-create')) ctrl.lobby.$('duel-create').disabled = true;
  if (ctrl.lobby.$('duel-join')) ctrl.lobby.$('duel-join').disabled = true;
  ctrl.status(normMode === 'create' ? '正在随机创建房间…' : `正在进入房间 ${code}…`);
  try {
    if (!ctrl.transport.PeerCtor) await loadPeer();
    if (!ctrl.active || ctrl.transport.generation !== generation) return;
    ctrl.transport.openPeer('host', code, generation, normMode, normMode === 'auto' ? 1 : 0);
  } catch (error) {
    if (ctrl.transport.generation === generation) {
      ctrl.fail(error.message || '无法加载联机组件，请刷新重试。');
    }
  }
}

export function handleIncomingClientSlot(ctrl, slotId) {
  const hostTeam = ctrl.players.find((p) => p.id === 0)?.team ?? TEAM_BLUE;
  const blueN = ctrl._teamPlayers(TEAM_BLUE).length;
  const redN = ctrl._teamPlayers(TEAM_RED).length;
  let defTeam = blueN <= redN ? TEAM_BLUE : TEAM_RED;
  if (ctrl.players.length === 1 && ctrl.duelCoop) defTeam = hostTeam;
  if (ctrl._teamPlayers(defTeam).length >= 5) defTeam = 1 - defTeam;
  const { heroIdx } = findFreeHeroForTeam(defTeam, ctrl.players, slotId, slotId % HERO_ROSTER.length);
  ctrl.players.push({
    id: slotId,
    name: `玩家 ${slotId + 1}`,
    color: heroIdx,
    coreMod: 0,
    team: defTeam,
    ready: false,
    isHost: false,
  });
  syncTeamArraysFromPlayers(ctrl);
}

export function handleClientDroppedSlot(ctrl, slotId, reasonMsg) {
  const leftPlayer = ctrl.players.find((p) => p.id === slotId);
  ctrl.players = ctrl.players.filter((p) => p.id !== slotId);
  syncTeamArraysFromPlayers(ctrl);
  if (ctrl.transport.clients.size === 0) {
    ctrl.fail(reasonMsg);
    return;
  }
  if (ctrl.match && ctrl.match.phase !== 'over') {
    ctrl.world?.convertRemoteHumanToBot?.(slotId);
  }
  ctrl._hostBroadcastLobby();
  ctrl.showReady();
  ctrl.status(`${leftPlayer?.name || `玩家 ${slotId + 1}`} 已离开房间（剩余 ${ctrl.players.length} 人）。`);
}
