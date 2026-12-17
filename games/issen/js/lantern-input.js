const DIRECTIONS = {
  ArrowUp: [0, -1], ArrowRight: [1, 0], ArrowDown: [0, 1], ArrowLeft: [-1, 0],
};

// Use the actual screen positions. Portrait play rotates the board a quarter turn.
export function adjacentLamp(buttons, from, key) {
  const direction = DIRECTIONS[key];
  if (!direction) return;
  const origin = from.getBoundingClientRect();
  let nearest = Infinity;
  let best;
  for (const lamp of buttons) {
    if (lamp === from || lamp.disabled) continue;
    const rect = lamp.getBoundingClientRect();
    const dx = rect.left - origin.left;
    const dy = rect.top - origin.top;
    const forward = dx * direction[0] + dy * direction[1];
    if (forward < 1) continue;
    const across = Math.abs(dx * direction[1] - dy * direction[0]);
    const cost = Math.hypot(dx, dy) + across * 1.2;
    if (cost < nearest) { nearest = cost; best = lamp; }
  }
  return best;
}

export function bindLampInput(targets, listen, { preview, select, missed }) {
  let pointer = null;
  let current = 0;
  const idFor = target => target?.matches?.('button:enabled') ? Number(target.value) : 0;
  function lampAt({ clientX, clientY }) {
    const lamp = document.elementFromPoint(clientX, clientY);
    return targets.contains(lamp) ? idFor(lamp) : 0;
  }
  const clear = () => {
    if (pointer === null) return;
    pointer = null;
    current = 0;
    preview(0, true);
  };
  // Capture on the board itself so a slide onto another lamp is committed
  // only once. Releasing in empty space cancels the move.
  listen(targets, 'pointerdown', event => {
    const id = idFor(event.target);
    if (!id || event.button !== 0 || pointer !== null) return;
    event.preventDefault();
    targets.setPointerCapture(event.pointerId);
    pointer = event.pointerId;
    current = id;
    preview(id, true);
  });
  listen(targets, 'pointermove', event => {
    if (pointer !== event.pointerId) return;
    const id = lampAt(event);
    if (id !== current) {
      current = id;
      preview(id, true);
    }
  });
  // On some touch browsers a fast slide starts a scroll fling, swallowing
  // the next tap on Undo or Reset. Only consume single-lamp drags.
  listen(targets, 'touchmove', event => {
    if (pointer !== null && event.touches.length === 1 && event.cancelable) event.preventDefault();
  }, { passive: false });
  listen(targets, 'pointerup', event => {
    if (pointer !== event.pointerId) return;
    const id = lampAt(event);
    clear();
    if (id) select(id, false);
  });
  for (const name of ['pointercancel', 'lostpointercapture']) {
    listen(targets, name, e => { if (pointer === e.pointerId) clear(); });
  }
  listen(window, 'blur', clear);
  for (const name of ['pointerover', 'focusin']) {
    listen(targets, name, e => { if (pointer === null) preview(idFor(e.target)); });
  }
  for (const name of ['pointerout', 'focusout']) {
    listen(targets, name, () => { if (pointer === null) preview(0); });
  }
  listen(targets, 'keydown', e => {
    if (!Object.hasOwn(DIRECTIONS, e.key)) return;
    e.preventDefault();
    adjacentLamp(targets.children, e.target, e.key)?.focus({ preventScroll: true });
  });
  // Keyboard, switch access and screen readers use activation without a pointer.
  listen(targets, 'click', event => {
    if (event.detail || pointer !== null) return;
    const id = idFor(event.target);
    if (id) select(id, true);
  });
  listen(targets, 'pointerdown', e => {
    if (e.target === targets && pointer === null) missed();
  });
  return clear;
}
