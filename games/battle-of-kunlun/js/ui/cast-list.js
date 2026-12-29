import { keyLabel } from './key-layout.js';
import { LESSON_KEYS, buttonName } from '../engine/lesson-steps.js';
import { observedCasts } from '../engine/cast-history.js';

// Give a short maneuver time to be read. Urgent decisions, a new
// target or a handover take precedence over the preceding action.
export function watchIntent(cache, world, actor) {
  const plan = world.aiPlan;
  const now = world.simTime;
  const reason = plan?.reason || '选择目标';
  const enemy = plan?.target?.foe?.id;
  if (plan?.coverReason && !actor?.dead) {
    cache.cover = { actor, enemy, reason: plan.coverReason, at: now };
    return plan.coverReason;
  }
  const last = cache.cover;
  if (last && last.actor === actor && last.enemy === enemy && !actor?.dead &&
      now >= last.at && now - last.at < .95 && plan?.target?.kind === 'intercept' &&
      ['边走边射', '游走施法', '保持射程', '拉开距离'].includes(reason)) return last.reason;
  cache.cover = null;
  return reason;
}

export function syncCastList(list, cache, world, actor) {
  if (!list) return;
  const chain = observedCasts(world, actor);
  // Each successful cast replaces the array, including a repeated J.
  if (cache.chain === chain) return;
  cache.chain = chain;
  list.hidden = !chain;
  if (!chain) {
    if (list.firstChild) list.replaceChildren();
    return;
  }
  const doc = list.ownerDocument;
  list.replaceChildren(...chain.map(({ slot, count }) => {
    const row = doc.createElement('li');
    const key = doc.createElement('kbd');
    key.textContent = keyLabel(LESSON_KEYS[slot + 1]);
    row.append(key, buttonName(actor.heroIdx, slot));
    if (count > 1) {
      const repeats = doc.createElement('small');
      repeats.textContent = '×' + count;
      row.append(repeats);
    }
    return row;
  }));
}
