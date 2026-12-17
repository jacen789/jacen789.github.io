import { IssenRenderer } from '../games/issen/js/render.js';

// A small, repeatable practice lane with the same hit detection and feedback as a run.
export function initIssenHero(world, { drawGlintStar }) {
  const canvas = document.getElementById('hero-slash-canvas');
  const renderer = new IssenRenderer(canvas);
  const listeners = new AbortController();
  const feedback = document.getElementById('hero-record-badge');
  let pointer = null;
  let frame;
  let last = performance.now();
  let resetAt = 0;

  function reset() {
    world.startRun();
    world.enemies.length = 0;
    world.player.x = -148;
    world.player.y = 46;
    world.player.invulnTimer = 0;
    for (const x of [-20, 65, 150]) world._addEnemy('ronin', x, -x * .31, { practice: true });
    resetAt = 0;
  }

  const resize = new ResizeObserver(() => {
    renderer.resize(world);
    world.setArenaSize(250, 240);
    renderer.scale = Math.min(renderer.width / 500, renderer.height / 290);
    renderer.camY = renderer.height / 2;
  });
  resize.observe(canvas);
  function point(e) {
    const rect = canvas.getBoundingClientRect();
    return renderer.screenToWorld(e.clientX - rect.left, e.clientY - rect.top);
  }
  function listen(name, fn) {
    canvas.addEventListener(name, fn, { signal: listeners.signal });
  }
  listen('pointerdown', e => {
    if (pointer !== null || e.button !== 0 || resetAt) return;
    e.preventDefault();
    canvas.focus({ preventScroll: true });
    pointer = e.pointerId;
    canvas.setPointerCapture(pointer);
    const { x, y } = point(e);
    world.beginAim(x, y, { isTouch: e.pointerType === 'touch', snapRadius: Math.min(55, 26 / renderer.scale) });
  });
  function aim(e) {
    if (pointer !== e.pointerId) return;
    const { x, y } = point(e);
    world.updateAim(x, y);
  }
  listen('pointermove', aim);
  listen('pointerup', e => {
    if (pointer !== e.pointerId) return;
    aim(e);
    slash();
  });
  function slash() {
    pointer = null;
    const perfect = world.aim.perfectIai;
    world.releaseSlash();
    if (world.kills === 3) {
      feedback.textContent = perfect ? '完美居合！一刀斩中三个目标。' : '一刀斩中三个！再试试按住，等金光亮起时松手。';
    } else {
      feedback.textContent = (world.kills ? '斩中 ' + world.kills + ' 个。' : '再试一次。') + '点最右边的目标，就能一刀穿过三个。';
    }
    resetAt = performance.now() + 820;
  }
  function cancel() {
    if (pointer === null) return;
    pointer = null;
    world.cancelAim();
  }
  for (const name of ['pointercancel', 'lostpointercapture']) {
    listen(name, e => { if (pointer === e.pointerId) cancel(); });
  }
  listen('blur', cancel);
  listen('keydown', e => {
    if (e.code !== 'Space') return;
    e.preventDefault();
    if (pointer !== null || e.repeat || resetAt) return;
    pointer = 'keyboard';
    world.beginAim(150, -46.5);
  });
  listen('keyup', e => {
    if (e.code === 'Space' && pointer === 'keyboard') slash();
  });
  function draw(now) {
    if (resetAt && now >= resetAt) reset();
    world.step(Math.min(.05, (now - last) / 1000));
    last = now;
    world.drainEvents();
    renderer.render(world);
    if (!world.aim.active && !resetAt) {
      const ctx = renderer.ctx;
      ctx.save();
      ctx.scale(renderer.dpr, renderer.dpr);
      drawGlintStar(ctx, renderer.camX + 150 * renderer.scale, renderer.camY - 80 * renderer.scale, 8, '#fac878');
      ctx.restore();
    }
    frame = requestAnimationFrame(draw);
  }
  reset();
  frame = requestAnimationFrame(draw);
  return {
    destroy() {
      cancelAnimationFrame(frame);
      listeners.abort();
      resize.disconnect();
    },
  };
}
