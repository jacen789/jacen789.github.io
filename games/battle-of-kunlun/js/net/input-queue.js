import { CONTROL_TUNING, SKILL_CONFIG } from '../core/constants.js';
import { clamp, normalizeAngle } from '../core/math.js';
import { num } from './codec.js';
import {
  computeNetTier,
  encodeWorldSnapshot,
  prepareBroadcastContext,
} from './sync.js';

export function setControllerAttackHold(ctrl, held, aimAngle = null) {
  const on = Boolean(held);
  // Mouse movement updates the next regular packet, not the send rate.
  ctrl._heldAttackAim = on && Number.isFinite(aimAngle) ? aimAngle : null;
  if (ctrl._attackHeld === on) return;
  ctrl._attackHeld = on;
  if (!ctrl.host && ctrl.match && ctrl.match.phase === 'playing' && !ctrl.match.paused) {
    ctrl.sendInput(true);
  }
}

export function triggerControllerBasicAttack(ctrl, aimAngle = null) {
  if (!ctrl.match || ctrl.match.phase !== 'playing' || ctrl.match.paused || ctrl.host) return;
  // A physical press already sent the rising edge in setControllerAttackHold.
  if (ctrl._attackHeld) return;
  ctrl._pendingAttackAim = Number.isFinite(aimAngle) ? aimAngle : null;
  ctrl._attackPulse = true;
  ctrl.sendInput(true);
}

export function triggerControllerSkill(ctrl, slot = 2, aimAngle = null, distance = null) {
  if (!ctrl.match || ctrl.match.phase !== 'playing' || ctrl.match.paused || ctrl.host) return;
  const local = ctrl.world?.getLocalMech?.();
  const s = slot === 0 || slot === 1 || slot === 2 ? slot : 2;
  ctrl._pendingAim = Number.isFinite(aimAngle) ? aimAngle : null;
  ctrl._pendingDistance = Number.isFinite(distance) ? distance : null;
  if (s === 0) {
    ctrl.s1Seq++;
    ctrl.sendInput(true);
    if (local && (local.skillCooldowns[0] || 0) > CONTROL_TUNING.phaseBuffer) {
      local.skillDeniedTimers[0] = 0.25;
    }
  } else if (s === 1) {
    ctrl.s2Seq++;
    ctrl.sendInput(true);
    if (local && (local.skillCooldowns[1] || 0) > CONTROL_TUNING.phaseBuffer) {
      local.skillDeniedTimers[1] = 0.25;
    }
  } else {
    ctrl.phase(ctrl._pendingAim);
  }
}

export function triggerControllerPhase(ctrl, aimAngle = null) {
  if (!ctrl.match || ctrl.match.phase !== 'playing' || ctrl.match.paused || ctrl.host) return;
  if (Number.isFinite(aimAngle)) ctrl._pendingAim = aimAngle;
  ctrl.phaseSequence++;
  ctrl.sendInput(true);
  const local = ctrl.world?.getLocalMech?.();
  if (local && (local.skillCooldowns[2] || 0) > CONTROL_TUNING.phaseBuffer) {
    local.skillDeniedTimers[2] = 0.25;
  }
}

export function triggerControllerRecover(ctrl) {
  if (!ctrl.match || ctrl.match.phase !== 'playing' || ctrl.match.paused || ctrl.host) return;
  const local = ctrl.world?.getLocalMech?.();
  if (local && (local.recoverCd || 0) > 0.05) {
    local.recoverDeniedTimer = 0.25;
    return;
  }
  ctrl.recSeq = (ctrl.recSeq % 250) + 1;
  if (local) {
    local._recPendingUntil = Date.now() + 250;
    local.recoverCd = SKILL_CONFIG.recoverCd || 18.0;
  }
  ctrl.sendInput(true);
}

export function sendControllerInput(ctrl, urgent = false, recall) {
  if (!ctrl.match || ctrl.recovery?.pending) return;
  const local = ctrl.world?.getLocalMech?.();
  const angle = local?.targetAngle ?? 0;
  const move = clamp(Number.isFinite(local?.moveThrottle) ? local.moveThrottle : 0, 0, 1);
  const now = performance.now();
  const tap = Boolean(ctrl._attackPulse);
  const attack = Boolean(ctrl._attackHeld || tap);
  ctrl._attackPulse = false;
  ctrl.lastSentInput = { angle, move, boost: false, attack, time: now };
  ctrl.inputSeq = (ctrl.inputSeq || 0) + 1;
  const payload = {
    type: 'input',
    round: ctrl.round,
    epoch: ctrl.match.inputEpoch,
    inputSeq: ctrl.inputSeq,
    angle,
    move,
    boost: false,
    attack,
    aiAuto: Boolean(ctrl.isAIEnabled()),
  };
  if (urgent) {
    Object.assign(payload, { phase: ctrl.phaseSequence, s1: ctrl.s1Seq, s2: ctrl.s2Seq, rec: ctrl.recSeq });
    if (typeof recall === 'boolean') payload.recall = recall;
    if (tap) payload.tap = true;
    if (Number.isFinite(ctrl._pendingAim)) {
      payload.aim = normalizeAngle(ctrl._pendingAim);
      if (Number.isFinite(ctrl._pendingDistance)) payload.distance = ctrl._pendingDistance;
      ctrl._pendingAim = null;
    }
    ctrl._pendingDistance = null;
  } else {
    payload.steerOnly = true;
  }
  const attackAim = ctrl._attackHeld ? ctrl._heldAttackAim : ctrl._pendingAttackAim;
  if (Number.isFinite(attackAim)) payload.attackAim = Math.round(normalizeAngle(attackAim) * 1000) / 1000;
  ctrl._pendingAttackAim = null;
  ctrl.transport.send(payload, urgent);
}

export function stepGuestAutoAI(ctrl, world, match) {
  const me = world.getLocalMech();
  if (ctrl.roomRules?.allowAI !== false && ctrl.isAIEnabled() && match.phase === 'playing' && !match.paused && me && !me.dead) {
    const plan = world.ai.decideForMech(world, me, { recomputeSteer: true });
    world.aiPlan = plan;
    if (num(plan.angle)) me.targetAngle = plan.angle;
    me.moveThrottle = plan.throttle ?? 1;
    if (plan.recall && !(me.recallRequestedAt > match.simTime - 600)) {
      me.recallRequestedAt = match.simTime;
      ctrl.sendInput(true, true);
    }
    if (plan.skill1 && (me.skillCooldowns[0] || 0) <= 0) ctrl.triggerSkill(0, plan.skillAim1 ?? null, plan.skillDistance1 ?? null);
    if (plan.skill2 && (me.skillCooldowns[1] || 0) <= 0) ctrl.triggerSkill(1, plan.skillAim2 ?? null, plan.skillDistance2 ?? null);
    if (plan.phase && (me.skillCooldowns[2] || 0) <= 0) ctrl.triggerSkill(2, plan.ultAim ?? null, plan.ultDistance ?? null);
    if (plan.attack && (me.attackCd || 0) <= 0) ctrl.triggerBasicAttack(plan.attackAim ?? null);
    if (!plan.holdRecovery && (me.hp || 0) > 0 && me.hp <= (me.maxHp || 170) * 0.55 && (me.recoverCd || 0) <= 0 && (me.recoverTimer || 0) <= 0) {
      ctrl.triggerRecover();
    }
  }
  return me;
}

export function broadcastControllerSnapshot(ctrl, urgent = false, precomputedTier = null) {
  if (!ctrl.match || !ctrl.world) return;
  if (ctrl.host && !ctrl.transport.clients.size && !ctrl.conn) return;
  const { eventSeq: _drop, ...meta } = ctrl.match;
  const baseTier = precomputedTier || computeNetTier(ctrl.world, {
    ping: ctrl.ping ?? 35,
    jitterMs: ctrl.jitterMs,
    bufferedAmount: ctrl._maxFastBufferedAmount(),
  });
  const includeSlow = ctrl._slowCounter === 0 || (ctrl.match.tick || 0) <= 5;
  const sharedCtxByStride = new Map();
  const getFastCtx = (stride) => {
    let ctx = sharedCtxByStride.get(stride);
    if (!ctx) {
      ctx = prepareBroadcastContext(ctrl.world, {
        stride,
        allowStride: true,
        includeSlow,
      });
      sharedCtxByStride.set(stride, ctx);
    }
    return ctx;
  };
  const reliableSharedCtx = (urgent || ctrl.match.phase !== 'playing')
    ? prepareBroadcastContext(ctrl.world, { stride: 1, allowStride: false, includeSlow: true })
    : null;

  const sendToTarget = (client, targetId) => {
    const chFast = client ? client.fastConn : ctrl.fastConn;
    const fastBin = !urgent && ctrl.match.phase === 'playing' && ctrl.transport.supportsBinaryFast(chFast);
    let encodeOpts = null;
    if (fastBin) {
      const clientTier = client
        ? computeNetTier(ctrl.world, {
            ping: client.ping ?? ctrl.ping ?? 35,
            jitterMs: ctrl.jitterMs,
            bufferedAmount: client.fastConn?.dataChannel?.bufferedAmount || 0,
          })
        : baseTier;
      encodeOpts = {
        viewRadius: clientTier.viewRadius,
        stride: clientTier.stride,
        allowStride: true,
        includeSlow,
        cullHostBody: true,
        slowSeq: ctrl._slowSeq,
        sharedCtx: getFastCtx(clientTier.stride),
      };
    }
    const events = fastBin ? [] : meta.events.map((e) => ({ ...e }));
    const msg = {
      type: 'state',
      meta: { ...meta, events },
      world: encodeWorldSnapshot(ctrl.world, encodeOpts || { sharedCtx: reliableSharedCtx }, targetId),
      wins: ctrl.wins,
    };
    if (ctrl.match.phase === 'over' && ctrl.history.length > 0) msg.history = ctrl.history;
    if (!client) return ctrl.transport.send(msg, urgent, encodeOpts);
    ctrl.transport.sendOnChannel(client, msg, urgent, encodeOpts);
    // Private ordered message, once per life and again on a fresh
    // connection. Do not copy any damage history to the other seats.
    if (!msg.world.r?.dead) return;
    const pilot = ctrl.world.getHumanMech(targetId);
    const recap = pilot?.deathBreakdown;
    if (recap && client.sentRecap !== recap) {
      ctrl.transport.sendOnChannel(client, { type: 'recap', round: meta.round, deaths: msg.world.r.d, recap }, true);
      client.sentRecap = recap;
    }
  };

  if (!urgent && ctrl.match.phase === 'playing') {
    ctrl._slowCounter = (ctrl._slowCounter + 1) % baseTier.slowEvery;
    if (ctrl._slowCounter === 0 || (ctrl.match.tick || 0) <= 5) {
      ctrl._slowSeq = ((ctrl._slowSeq + 1) & 0xffff) || 1;
    }
  }

  if (ctrl.transport.clients.size > 0) {
    for (const c of ctrl.transport.clients.values()) {
      sendToTarget(c, c.id);
    }
  } else {
    sendToTarget(null, 1);
  }
}

export function syncMultiplayerHUD(ctrl, fps) {
  const $ = (id) => ctrl.lobby.$(id);
  const hc = ctrl._hudCache;
  const jit = Math.round(ctrl.jitterMs || 0);
  const sPing = ctrl.ping === null
    ? `测速中 · ${fps}fps`
    : jit > 12
      ? `${ctrl.ping}ms(±${jit}) · ${fps}fps`
      : `${ctrl.ping}ms · ${fps}fps`;
  const sTitle = `${ctrl.host ? '主机' : '客机'} | 延迟 ${ctrl.ping ?? '-'}ms | 抖动 ${jit}ms | ${fps}fps | 单包 ${ctrl._lastPacketBytes || '-'}B`;

  const elDecay = $('hud-decay');
  if (elDecay && hc.ping !== sPing) {
    hc.ping = sPing;
    elDecay.textContent = sPing;
  }
  if (elDecay && hc.pingTitle !== sTitle) {
    hc.pingTitle = sTitle;
    elDecay.title = sTitle;
  }
}
