import { lineBlockedByWalls } from './math.js';

// Sound belongs to the impact. The receiver only learns whether its
// own patch of ground was disturbed, not the origin or the caster.
const AUDIBLE_RANGE = Object.freeze({
  shock: 368, fracture: 432, burn: 263, spread: 263, flame: 248,
});

// Short-lived physical outcomes, separate from the match report. Only the
// authority owns this memory. A projected field, replay, or network copy
// cannot inherit it via object spread. A reader must not retain a slot.
const records = new WeakMap();

export function resetFieldEvents(world) {
  records.set(world, { cursor: 0, entries: Array.from({ length: 24 }, () => ({
    kind: '', time: -Infinity, x: 0, y: 0, strength: 0, subject: null,
  })) });
}

export function publishField(world, kind, at, strength = 1, subject = null) {
  const log = records.get(world);
  if (!log) return;
  const event = log.entries[log.cursor++ % log.entries.length];
  event.kind = kind;
  event.time = world.simTime;
  event.x = at.x;
  event.y = at.y;
  event.strength = strength;
  event.subject = subject?.id ?? null;
  if (world.cinema && world.aiEnabled && !world.duelMode && !world.practice) world.cinema.observe?.(event, world);
  world.onFieldEvent?.(event);
}

export function recentField(world, kind, at, radius, seconds, subject = null) {
  const log = records.get(world);
  if (!log) return null;
  const end = Math.max(0, log.cursor - log.entries.length);
  for (let i = log.cursor - 1; i >= end; i--) {
    const e = log.entries[i % log.entries.length];
    if (world.simTime - e.time > seconds) break;
    if (e.kind === kind && (!subject || subject.id === e.subject) &&
        (at.x - e.x) ** 2 + (at.y - e.y) ** 2 <= radius * radius) return e;
  }
  return null;
}

export function disturbed(world, listener) {
  const log = records.get(world);
  if (!log) return false;
  const end = Math.max(0, log.cursor - log.entries.length);
  for (let i = log.cursor - 1; i >= end; i--) {
    const e = log.entries[i % log.entries.length];
    if (world.simTime - e.time > .48) break;
    const r = AUDIBLE_RANGE[e.kind];
    if (r && (listener.x - e.x) ** 2 + (listener.y - e.y) ** 2 < r * r &&
        !lineBlockedByWalls(listener.x, listener.y, e.x, e.y, world.obstacles)) return true;
  }
  return false;
}
