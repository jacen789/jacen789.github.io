import { APP_VERSION } from '../core/config.js';
import {
  CORE_MODULES,
  DEFAULT_HERO_IDX,
  HERO_ROSTER,
  TEAM_BLUE,
  TEAM_RED,
} from '../core/constants.js';
import { roomRules, roomCapacity } from './room-rules.js';
import { parseRoomCode } from '../core/math.js';
import { assignedTeam, findFreeHeroForTeam, getHeroRole } from '../core/roster.js';
import { cleanName, loadLocalProfile } from './room-view.js';
import { loadPeer, randomCode } from './transport.js';

const PUBLIC_ARENA_URL = 'https://jacen789.github.io/games/battle-of-kunlun/';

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
  if (!me) return false;
  const myTeam = me.team;
  const targetRole = getHeroRole(heroIdx);
  return (ctrl.players || []).some(
    (p) => p.id !== ctrl.localId && p.team === myTeam && getHeroRole(p.color) === targetRole
  );
}

export function syncRoomProfiles(ctrl) {
  // A vacant ID may be reused later. Rebuild the table without departed names.
  ctrl.profiles = [];
  for (const p of ctrl.players) {
    ctrl.profiles[p.id] = {
      name: p.name,
      color: p.color,
      team: p.team,
      coreMod: normalizeCoreMod(p.coreMod),
    };
  }
}

// Re-seat only between rounds. A departure can leave the last two humans
// on the same side, even though every original arrival took the smaller team.
function balanceSeats(ctrl) {
  if (ctrl.match && ctrl.match.phase !== 'over') return;
  if (ctrl.roomRules?.teamMode === 'coop') {
    // Reserve one original pick per role before moving the conflicting picks.
    const team = assignedTeam(ctrl.players, Math.random, 'coop');
    const roles = new Set();
    const conflicts = [];
    for (const p of ctrl.players) {
      p.team = team;
      const role = getHeroRole(p.color);
      if (roles.has(role)) conflicts.push(p);
      roles.add(role);
    }
    for (const p of conflicts) {
      p.color = findFreeHeroForTeam(team, ctrl.players, p.id, p.color).heroIdx;
      p.ready = false;
      const client = ctrl.transport.clients.get(p.id);
      if (client) ctrl.transport.sendOnChannel(client, {
        type: 'notice',
        message: '同队职责重复，已换神兽，可重新选择。',
      }, true);
    }
    return;
  }
  if (ctrl.manualTeams && ctrl.players.some(p => p.team !== ctrl.players[0].team)) return;
  ctrl.manualTeams = false; // A departure must not turn versus into co-op.
  const teams = [[], []];
  for (const p of ctrl.players) teams[p.team].push(p);
  const [small, large] = teams.sort((a, b) => a.length - b.length);
  while (large.length > small.length + 1) {
    const other = 1 - large[0].team;
    const roles = new Set(small.map(p => getHeroRole(p.color)));
    // Keep the host and existing picks stable. Prefer the last arrival
    // who has not readied and whose role is still free.
    const guests = large.filter(p => p.id !== 0).reverse();
    const eligible = guests.filter(p => !roles.has(getHeroRole(p.color)));
    const moved = eligible.find(p => !p.ready) || eligible[0] || guests[0];
    const pick = findFreeHeroForTeam(other, ctrl.players, moved.id, moved.color);
    large.splice(large.indexOf(moved), 1);
    small.push(moved);
    moved.team = other;
    moved.color = pick.heroIdx;
    moved.ready = false;
    const client = ctrl.transport.clients.get(moved.id);
    if (client) ctrl.transport.sendOnChannel(client, {
      type: 'notice',
      message: '人数有变，系统已调整队友，请重新准备。',
    }, true);
  }
}

export function hostBroadcastLobbyState(ctrl) {
  if (!ctrl.host) return;
  balanceSeats(ctrl);
  syncRoomProfiles(ctrl);
  ctrl.transport.sendAll(
    {
      type: 'lobby',
      round: ctrl.round,
      players: ctrl.players.map((p) => ({
        id: p.id,
        name: p.name,
        color: p.color,
        coreMod: normalizeCoreMod(p.coreMod),
        team: p.team,
        ready: Boolean(p.ready),
        ...(p.offline ? { offline: true } : {}),
        isHost: p.id === 0,
      })),
      rules: roomRules(ctrl.roomRules),
    },
    true
  );
}

function notifySeat(ctrl, id, message) {
  if (id === ctrl.localId) ctrl.status(message);
  else ctrl.transport.sendOnChannel(ctrl.transport.clients.get(id), { type: 'notice', message }, true);
}

function commitTeams(ctrl, moved) {
  // Resolve roles after vacating both seats, never swap IDs or tickets.
  const changed = [];
  for (const seat of moved) {
    const pick = findFreeHeroForTeam(seat.team, ctrl.players, seat.id, seat.color);
    if (seat.color !== pick.heroIdx) changed.push(seat);
    seat.color = pick.heroIdx;
    if (seat.id === ctrl.localId) ctrl.localProfile.color = seat.color;
  }
  ctrl.manualTeams = true;
  const rules = roomRules(ctrl.roomRules);
  ctrl.roomRules = { ...rules, revision: rules.revision + 1 };
  for (const player of ctrl.players) player.ready = false;
  ctrl._hostBroadcastLobby();
  ctrl.showReady();
  for (const seat of changed) {
    notifySeat(ctrl, seat.id, '同队职责重复，已换为' + HERO_ROSTER[seat.color].name + '，可重新选择。');
  }
  return true;
}

function arranging(ctrl) {
  return ctrl.active && ctrl.connected && (!ctrl.match || ctrl.match.phase === 'over');
}

// Only toggle the authenticated seat. The host resolves its team and role.
export function switchRoomTeam(ctrl, id = ctrl.localId) {
  const rules = roomRules(ctrl.roomRules);
  if (!arranging(ctrl) || rules.teamMode !== 'versus' || ctrl.players.length < 2) return false;
  const seat = ctrl.players.find(p => p.id === id);
  if (!seat || seat.offline || (!ctrl.host && id !== ctrl.localId)) return false;
  if (!ctrl.players.some(p => p !== seat && p.team === seat.team && !p.offline)) {
    notifySeat(ctrl, id, '对抗双方都要有人，想一起玩请房主选「同队打电脑」。');
    return false;
  }
  const team = 1 - seat.team;
  if (ctrl.players.filter(p => p.team === team).length >= roomCapacity('coop')) return false;
  if (!ctrl.host) {
    ctrl.transport.send({ type: 'swap_team', round: ctrl.round, revision: rules.revision }, true);
    return true;
  }
  seat.team = team;
  return commitTeams(ctrl, [seat]);
}

export function exchangeRoomSeats(ctrl, a, b) {
  if (!ctrl.host || !arranging(ctrl) || ctrl.roomRules.teamMode !== 'versus') return false;
  const [x, y] = [a, b].map(id => ctrl.players.find(p => p.id === id && !p.offline));
  if (!x || !y || x.team === y.team) return false;
  [x.team, y.team] = [y.team, x.team];
  return commitTeams(ctrl, [x, y]);
}

export function removeOfflineSeat(ctrl, id) {
  if (!ctrl.host || !arranging(ctrl) || !id || ctrl.clients.has(id) ||
      !ctrl.players.some(p => p.id === id && p.offline)) return false;
  ctrl.recovery.seats.delete(id);
  handleClientDroppedSlot(ctrl, id);
  return true;
}

export function changeRoomRule(ctrl, key, value) {
  if (!ctrl.host || (ctrl.match && ctrl.match.phase !== 'over')) return;
  const previous = roomRules(ctrl.roomRules);
  const next = roomRules({ ...previous, [key]: value });
  if (ctrl.players.length > roomCapacity(next.teamMode)) {
    ctrl.status('同队最多五人，请先调整人数。', true);
    syncRoomRulesView(ctrl);
    return;
  }
  if (next[key] === previous[key]) return;
  if (key === 'teamMode') ctrl.manualTeams = false;
  next.revision++;
  ctrl.roomRules = next;
  for (const p of ctrl.players) p.ready = false;
  ctrl._hostBroadcastLobby();
  if (ctrl.connected) ctrl.showReady();
  else {
    syncRoomRulesView(ctrl);
    ctrl.status(next.teamMode === 'coop' ? '同队 2 至 5 人，空位按所选强度补齐。' : '自动对抗 2 至 10 人，两边电脑强度一致。');
  }
}

export function syncRoomRulesView(ctrl) {
  const hasRoom = ctrl.connected || (ctrl.host && ctrl.code && ctrl.players.length);
  const inLobbyOrOver = Boolean(ctrl.active && hasRoom && (!ctrl.match || ctrl.match.phase === 'over'));
  const inMatch = Boolean(ctrl.match && ctrl.match.phase !== 'over');
  const bar = ctrl.lobby.$('duel-rules-bar');
  const aiChk = ctrl.lobby.$('duel-rule-ai');
  if (bar) bar.hidden = !inLobbyOrOver;
  const swap = ctrl.lobby.$('duel-switch');
  if (swap) {
    const me = ctrl.players.find(p => p.id === ctrl.localId);
    swap.hidden = !inLobbyOrOver || !ctrl.connected || !me || ctrl.players.length < 2 || ctrl.roomRules?.teamMode === 'coop';
    swap.disabled = !me || ctrl.players.filter(p => p.team !== me.team).length >= roomCapacity('coop');
    swap.title = swap.disabled ? '对方已满五人' : '换到另一队。同职自动换兽，所有人重新准备';
  }

  const rules = roomRules(ctrl.roomRules);
  const assignment = ctrl.lobby.$('duel-assignment');
  if (assignment && inLobbyOrOver && !ctrl.connected) {
    assignment.textContent = rules.teamMode === 'coop' ? '同队 · 同职限一位' : '自动分队 · 同职限一位';
  }
  for (const [id, key] of [['duel-rule-teams', 'teamMode'], ['duel-rule-level', 'difficulty']]) {
    const field = ctrl.lobby.$(id);
    if (!field) continue;
    field.value = rules[key];
    field.disabled = !ctrl.host || inMatch;
    const coop = field.querySelector?.('option[value="coop"]');
    if (coop) coop.disabled = ctrl.players.length > roomCapacity('coop');
  }
  if (aiChk) {
    aiChk.checked = rules.allowAI !== false;
    aiChk.disabled = !ctrl.host || inMatch;
  }
  const emoteBar = ctrl.lobby.$('duel-emotes');
  if (emoteBar) emoteBar.hidden = !inLobbyOrOver || ctrl.match?.phase !== 'over';
}

export function syncControllerLocalProfile(ctrl) {
  // Use the live selection. Storage can be unavailable or one change behind.
  if (ctrl.match && ctrl.match.phase !== 'over') return;
  const id = ctrl.localId || 0;
  const fallback = `玩家 ${id + 1}`;
  const defaultHero = id === 0 ? DEFAULT_HERO_IDX : (id % HERO_ROSTER.length);
  const occupant = ctrl.players.find((p) => p.id === id);
  const curTeam = occupant?.team ?? ctrl.profiles[id]?.team ?? TEAM_BLUE;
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

export function openRoomOverlay(ctrl) {
  if (ctrl.active) return;
  ctrl.active = true;
  ctrl.localProfile = loadLocalProfile();
  if (ctrl.getCoreMod) ctrl.localProfile.coreMod = normalizeCoreMod(ctrl.getCoreMod());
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
  ctrl.roomRules = roomRules();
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
      team: TEAM_BLUE,
    },
    { name: '玩家 2', color: 1, coreMod: 0, team: TEAM_RED },
  ];
  ctrl.players = [{ id: 0, ...ctrl.profiles[0], ready: false, isHost: true }];
  ctrl.refreshSwatches();
  ctrl.resetLobby();
  ctrl._syncRoomRulesUI();
  ($('duel-room') || $('duel-create'))?.focus?.({ preventScroll: true });
}

export function leaveRoomOverlay(ctrl) {
  ctrl.cleanup(true);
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
  ctrl.roomRules = roomRules();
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
  if (pill) pill.textContent = '已暂停 · 斩断敌方木禾获胜 · 阵亡泉水计时复活';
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

export function handleIncomingClientSlot(ctrl, slotId, profile) {
  if (ctrl.players.some(p => p.id === slotId) || ctrl.players.length >= roomCapacity(ctrl.roomRules?.teamMode)) return;
  const defTeam = assignedTeam(ctrl.players, Math.random, ctrl.roomRules?.teamMode);
  // A new client includes its pick in hello. Old clients still send a
  // separate profile after they learn which seat they received.
  const pick = profile?.color;
  const preferred = Number.isInteger(pick) && pick >= 0 && pick < HERO_ROSTER.length ? pick : slotId % HERO_ROSTER.length;
  const { heroIdx } = findFreeHeroForTeam(defTeam, ctrl.players, slotId, preferred);
  ctrl.players.push({
    id: slotId,
    name: cleanName(typeof profile?.name === 'string' ? profile.name : '', `玩家 ${slotId + 1}`),
    color: heroIdx,
    coreMod: normalizeCoreMod(profile?.coreMod),
    team: defTeam,
    ready: false,
    isHost: false,
  });
  syncRoomProfiles(ctrl);
}

export function handleClientDroppedSlot(ctrl, slotId, reasonMsg) {
  if (ctrl.recovery.hold(slotId)) {
    if (!ctrl.match || ctrl.match.phase === 'over') {
      ctrl._hostBroadcastLobby();
      ctrl.showReady();
    }
    return;
  }
  const leftPlayer = ctrl.players.find((p) => p.id === slotId);
  ctrl.players = ctrl.players.filter((p) => p.id !== slotId);
  if (ctrl.transport.clients.size === 0) {
    ctrl.overAcked = true;
    if (!ctrl.match && ctrl.players.length === 1) ctrl.connected = false;
  }
  ctrl._hostBroadcastLobby();
  ctrl.showReady();
  ctrl.status(`${leftPlayer?.name || `玩家 ${slotId + 1}`} 已离开房间（剩余 ${ctrl.players.length} 人）。`);
}
