import test from 'node:test';
import assert from 'node:assert/strict';
import { createMulberry32 } from '../../../shared/rng.js';
import { SimulationWorld } from '../js/engine/world.js';
import { GameRenderer } from '../js/render/renderer.js';
import { hiddenFrom } from '../js/core/team-sight.js';

function replay(width, height) {
  const view = {
    canvas: { clientWidth: width, clientHeight: height },
    ctx: { setTransform() {} },
    qualityScale: width > 1800 ? .8 : 1,
  };
  GameRenderer.prototype.syncDpr.call(view, true);
  assert.equal(view.logicalH, 900);
  assert.equal(view.logicalW, Math.round(900 * width / height));
  const w = new SimulationWorld({ random: createMulberry32(91) });
  w._viewLogicalW = view.logicalW;
  w._viewLogicalH = view.logicalH;
  const pilot = w.startSolo({ heroIdx: 17, rosterSeed: 2301, team: 1, assist: true });
  w.toggleFollow();
  const trace = [];
  let zoom;
  for (let tick = 0; tick < 30 * 26; tick++) {
    if (tick === 3) w._camSkillAim = { angle: 0, range: 760 };
    if (tick === 18) {
      zoom = w.camZoom;
      w._camSkillAim = null;
      assert.ok(w.requestSkill(pilot, 0, Math.PI * .75, 123));
    }
    if (tick === 120) w.setCameraPeek({ active: true, x: 1510, y: 520 });
    if (tick === 177) w.setCameraPeek(null);
    w.simulate(1 / 30);
    if (tick % 6 !== 5) continue;
    trace.push([
      w.simTime, w.wave,
      w.mechs.map(m => [m.heroIdx, m.x, m.y, m.hp, m.maxHp, m.dead, m.powerLen, ...m.skillCooldowns,
        m.attackCd, hiddenFrom(w, m, 1 - m.team)]),
      w.structures.map(s => [s.hp, s.targetHeatStacks, s.destroyed]),
      w.minions.map(m => [m.x, m.y, m.hp]),
      w.neutrals.map(m => [m.x, m.y, m.hp, m.alive]),
    ]);
  }
  assert.ok(trace.some(t => t[2].some(m => m[3] < m[4])));
  assert.equal(w.wave, 2);
  return { trace, zoom, visibleWidth: view.logicalW / w.camZoom };
}

test('[slow] only presentation changes with screen ratios, long aim framing and camera peeking', () => {
  const reference = replay(1280, 720);
  const compact = replay(1024, 768);
  const wide = replay(2520, 1080);
  assert.ok(compact.visibleWidth < reference.visibleWidth && wide.visibleWidth > reference.visibleWidth);
  assert.ok(compact.zoom < wide.zoom);
  for (const other of [compact, wide]) {
    for (const [i, snapshot] of other.trace.entries()) assert.deepEqual(snapshot, reference.trace[i], 'sample ' + i);
  }
});

test('resizing beyond the framebuffer limit still updates projection and hit targets', () => {
  const view = { canvas: { clientWidth: 4320, clientHeight: 1440 }, ctx: { setTransform() {} } };
  GameRenderer.prototype.syncDpr.call(view);
  assert.equal(view.logicalW, 2700);
  view.targets.push({});
  view.canvas.clientWidth = 5120;
  GameRenderer.prototype.syncDpr.call(view);
  assert.equal(view.physW, 4096);
  assert.equal(view.logicalW, 3200);
  assert.equal(view.cssWidth, 5120);
  assert.equal(view.scaleX, 4096 / 3200);
  assert.deepEqual(view.targets, []);
});
