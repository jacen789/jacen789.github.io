// Keep aim ownership exclusive, including when the OS interrupts a touch gesture.
export function bindCombatControls(canvas, world, renderer, unlock) {
  const controller = new AbortController();
  let owner = null;
  let locked = null;
  const listen = (el, type, fn) => el.addEventListener(type, fn, { signal: controller.signal });

  function point(e) {
    const rect = canvas.getBoundingClientRect();
    return renderer.screenToWorld(e.clientX - rect.left, e.clientY - rect.top);
  }

  function cancel() {
    owner = null;
    locked = null;
    world.cancelAim();
  }

  function release() {
    owner = null;
    locked = null;
    world.releaseSlash();
  }

  listen(canvas, 'pointerdown', e => {
    if (e.button !== 0 || world.state !== 'playing' || owner !== null) return;
    e.preventDefault();
    unlock();
    canvas.focus({ preventScroll: true });
    owner = e.pointerId;
    canvas.setPointerCapture(owner);
    const { x, y } = point(e);
    const isTouch = e.pointerType === 'touch';
    const snapRadius = Math.min(62, (isTouch ? 27 : 17) / renderer.scale);
    if (!world.beginAim(x, y, { isTouch, snapRadius })) cancel();
  });

  function move(e) {
    if (owner !== e.pointerId) return;
    const { x, y } = point(e);
    world.updateAim(x, y);
  }
  listen(canvas, 'pointermove', move);
  listen(canvas, 'pointerup', e => {
    if (owner !== e.pointerId) return;
    move(e);
    release();
  });
  for (const type of ['lostpointercapture', 'pointercancel']) {
    listen(canvas, type, e => {
      if (owner === e.pointerId) cancel();
    });
  }
  listen(canvas, 'contextmenu', e => e.preventDefault());

  function selectTarget(step) {
    const { x, y } = world.player;
    const distance = e => Math.hypot(e.x - x, e.y - y);
    const targets = world.enemies.filter(e => !e.dead).sort((a, b) => distance(a) - distance(b));
    if (!targets.length) return;
    const i = Math.max(0, targets.indexOf(locked));
    locked = targets[(i + step + targets.length) % targets.length];
  }

  function track() {
    if (owner !== 'keyboard') return;
    if (!locked || locked.dead) selectTarget(0);
    if (locked) world.updateAim(locked.x, locked.y);
  }

  listen(window, 'keydown', e => {
    if (world.state !== 'playing' || e.ctrlKey || e.altKey || e.metaKey) return;
    if (e.code === 'Space' && !e.target.closest('button,a')) {
      e.preventDefault();
      if (owner !== null || e.repeat) return;
      unlock();
      owner = 'keyboard';
      if (!world.beginAim(world.player.x, world.player.y)) return cancel();
      track();
    } else if (owner === 'keyboard' && ['ArrowLeft', 'ArrowRight'].includes(e.key)) {
      e.preventDefault();
      selectTarget(e.key === 'ArrowLeft' ? -1 : 1);
      track();
    }
  });
  listen(window, 'keyup', e => {
    if (e.code === 'Space' && owner === 'keyboard') release();
  });

  return { track, cancel, destroy: () => controller.abort() };
}
