import { acceptSignal, canSignal, validSignal } from '../engine/team-signals.js';

function playing(ctrl) {
  return ctrl.connected && ctrl.match?.phase === 'playing' && !ctrl.match.paused && ctrl.world.state === 'playing';
}

function relay(ctrl, sender, command) {
  if (!acceptSignal(ctrl.world, sender, command)) return false;
  // Build a fresh packet. The remote endpoint cannot choose its seat,
  // name, audience, lifetime, sound or any freeform display text.
  const { kind, x, y } = command;
  const packet = { type: 'signal', round: ctrl.round, epoch: ctrl.match.inputEpoch,
    at: ctrl.match.simTime, from: sender.playerId, kind, x, y };
  for (const client of ctrl.transport.clients.values()) {
    if (ctrl.world.getHumanMech(client.id)?.team === sender.team) {
      ctrl.transport.sendOnChannel(client, packet, true);
    }
  }
  return true;
}

export function requestSignal(ctrl, command) {
  if (!playing(ctrl) || !validSignal(command)) return false;
  const me = ctrl.world.getLocalMech();
  if (!canSignal(ctrl.world, me)) return false;
  if (ctrl.host) return relay(ctrl, me, command);
  if (me.pendingSignalUntil > ctrl.world.simTime) return false;
  me.pendingSignalUntil = ctrl.world.simTime + .5;
  const { kind, x, y } = command;
  ctrl.transport.send({ type: 'signal', round: ctrl.round, epoch: ctrl.match.inputEpoch,
    at: ctrl.match.simTime, kind, x, y }, true);
  return true;
}

export function receiveSignal(ctrl, packet) {
  if (!playing(ctrl) || !validSignal(packet) || packet.round !== ctrl.round ||
      packet.epoch !== ctrl.match.inputEpoch || !Number.isSafeInteger(packet.at) || packet.at < 0) return false;
  const lag = ctrl.match.simTime - packet.at;
  if (lag > 1800 || lag < (ctrl.host ? 0 : -800)) return false;
  if (ctrl.host) {
    if (!Number.isInteger(packet._fromId) || !ctrl.transport.clients.has(packet._fromId)) return false;
    const sender = ctrl.world.getHumanMech(packet._fromId);
    return sender?.kind === 'remote' && relay(ctrl, sender, packet);
  }
  const sender = Number.isInteger(packet.from) && ctrl.world.getHumanMech(packet.from);
  if (!sender || sender.team !== ctrl.world.getLocalMech()?.team || sender.lastSignalTick >= packet.at) return false;
  sender.lastSignalTick = packet.at;
  return acceptSignal(ctrl.world, sender, packet, true);
}
