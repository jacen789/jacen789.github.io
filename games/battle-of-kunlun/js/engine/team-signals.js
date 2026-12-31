import { AI_READY_HP_RATIO, ARENA_FOUNTAINS, HERO_ROSTER, WORLD_H, WORLD_W } from '../core/constants.js';
import { hasSiegeWave } from '../core/siege.js';
import { clamp } from '../core/math.js';

export const SIGNALS = Object.freeze({
  rally: { key: '5', label: '集合', color: '#83f2e3' },
  attack: { key: '6', label: '进攻', color: '#ffce6e' },
  retreat: { key: '7', label: '撤退', color: '#ff9480' },
});
const gap = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
export const onMark = (signal, actor) => signal?.kind === 'attack' && actor && gap(signal, actor) <= 165;

export function validSignal({ kind, x, y }) {
  return typeof kind === 'string' && Object.hasOwn(SIGNALS, kind) &&
    Number.isSafeInteger(x) && x >= 0 && x <= WORLD_W &&
    Number.isSafeInteger(y) && y >= 0 && y <= WORLD_H;
}

export function canSignal(world, sender) {
  if (!sender || world.state !== 'playing' || world.practice || sender.kind === 'bot') return false;
  const previous = world.teamSignals?.[sender.team];
  return world.simTime >= (sender.signalReadyAt ?? 0) && (!previous || world.simTime - previous.at >= .65);
}

function responders(world, sender, signal) {
  const retreat = signal.kind === 'retreat';
  const allies = world.mechs.filter(m => m !== sender && m.team === sender.team && !m.dead &&
    (m.kind === 'bot' || m.aiAuto || m.linkPilot) && !m.returningToSpring && !m.recallTimer &&
    (retreat || m.hp >= AI_READY_HP_RATIO * m.maxHp) && gap(m, signal) <= (retreat ? 620 : 1180));
  // Reserve the other lanes. The same seats respond until expiry, so
  // running across the edge of the radius never pulls in a third ally.
  allies.sort((a, b) => gap(a, signal) - gap(b, signal));
  return allies.slice(0, retreat ? allies.length : 2).map(m => m.id);
}

// Solo and host accept orders. Guests display only the host's team-scoped echo.
export function acceptSignal(world, sender, command, echo = false) {
  if (!validSignal(command) || !sender || !(sender.team === 0 || sender.team === 1)) return false;
  if (!echo && !canSignal(world, sender)) return false;
  const local = world.getLocalMech();
  const { kind, x, y } = command;
  const { team } = sender;
  const { label, color } = SIGNALS[kind];
  const at = world.simTime;
  sender.signalReadyAt = at + 2.5;
  const signal = { kind, x, y, team, at, expires: at + (kind === 'retreat' ? 3.2 : 6),
    caller: sender === local ? '我' : HERO_ROSTER[sender.heroIdx].name };
  signal.units = echo ? [] : responders(world, sender, signal);
  world.teamSignals[team] = signal;
  if (team === local?.team) {
    const ripple = world.addMinimapPing(x, y, color, 25, 2.8);
    ripple.team = team;
    ripple.signal = label[0];
    world.pushSound('signal_' + kind);
    world.uiDirty = true;
  }
  if (!world.duelMode) world.awaitingPilot = false;
  return true;
}

export function signalFor(world, unit) {
  const order = world.teamSignals?.[unit.team];
  if (!order || order.expires <= world.simTime || !order.units.includes(unit.id) ||
      unit.recallTimer > 0 || unit.returningToSpring || unit.dead) return null;
  if (order.kind !== 'retreat' && unit.hp < .42 * unit.maxHp) return null;
  return order;
}

export function respondToSignal(world, unit, order, consider) {
  if (order.kind === 'retreat') {
    if (gap(unit, order) > 685) return;
    const home = ARENA_FOUNTAINS[unit.team];
    const dist = gap(unit, home);
    if (dist > home.r) consider({ x: home.x, y: home.y, dist, kind: 'withdraw', rejoining: true, label: '听令撤退' }, 1890);
    return;
  }
  // The marker is a place, never proof a foe is there. Even a signal
  // directly on an unguarded enemy gate stops outside the firing line.
  let x = clamp(order.x, 72, WORLD_W - 72);
  let y = clamp(order.y, 72, WORLD_H - 72);
  for (const gun of world.structures || []) {
    if (gun.team === unit.team || gun.destroyed || !(gun.attackRange > 0)) continue;
    const stop = gun.attackRange + 76;
    if (Math.hypot(x - gun.x, y - gun.y) >= stop || hasSiegeWave(world, gun)) continue;
    const a = Math.atan2(unit.y - gun.y, unit.x - gun.x);
    x = gun.x + Math.cos(a) * stop;
    y = gun.y + Math.sin(a) * stop;
  }
  const dist = Math.hypot(x - unit.x, y - unit.y);
  consider({ x, y, dist, rejoining: true, inPosition: dist < 108,
    kind: 'rally', label: order.kind === 'attack' ? '前往进攻' : '响应集合' }, 1780 - dist * .07);
}
