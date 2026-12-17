import test from 'node:test';
import assert from 'node:assert/strict';
import { COURTS, LanternJourney, SEASON_COURTS, dailyCourt, describeMove, minimumSteps } from '../js/lanterns.js';
import { adjacentLamp } from '../js/lantern-input.js';
import { getDailyDateKey } from '../js/constants.js';

function finish(game) {
  const remaining = game.plan.solve(game.source, game.mask).steps;
  for (let i = 0; i < remaining; i++) {
    const before = game.lit;
    const id = game.hint();
    const gain = game.preview(id);
    assert.ok(gain.length > 0);
    assert.equal(game.light(id), true);
    assert.equal(game.lit, before + gain.length);
  }
  assert.equal(game.solved, true);
  assert.equal(game.hint(), null);
}

test('all nine courts have playable shortest paths, including after undo and reload', () => {
  let game = new LanternJourney();
  assert.equal(game.open(1), false);
  assert.equal(game.undo(), false);
  for (const [i, court] of COURTS.entries()) {
    assert.ok(game.open(i), court.name);
    const par = game.plan.par;
    finish(game);
    assert.equal(game.path.length, par);
    assert.equal(game.best[i], par);
    const saved = game.snapshot();
    game.undo();
    assert.equal(game.solved, false);
    assert.equal(saved.path.length, par);
    game = new LanternJourney(game.snapshot());
    assert.equal(game.index, i);
    assert.equal(game.best[i], par);
    assert.equal(game.path.length, par - 1);
    finish(game);
    assert.deepEqual(game.snapshot(), saved);
  }
  assert.deepEqual(game.best, [1, 2, 4, 2, 4, 4, 3, 3, 5]);
  assert.deepEqual(new LanternJourney(game.snapshot()).routes, game.routes);
});

test('hints recover after every off-route first move and never overwrite a better result', () => {
  const game = new LanternJourney();
  for (const [i, court] of COURTS.entries()) {
    game.open(i);
    finish(game);
    for (let id = 1; id < court.points.length; id++) {
      game.open(i);
      assert.equal(game.light(id), true);
      assert.equal(game.light(id), false);
      finish(game);
      assert.equal(game.best[i], game.plan.par);
    }
  }
});

test('linked lamps and flower lamps can also be triggered in passing', () => {
  const game = new LanternJourney();
  for (let i = 0; i < 6; i++) {
    game.open(i);
    if (i === 3) assert.deepEqual(game.preview(3), [1, 2, 3, 4]);
    finish(game);
  }
  game.open(6);
  assert.deepEqual(game.preview(6), [1, 2, 3, 4, 5, 6]);
  game.light(6);
  game.undo();
  assert.equal(game.lit, 0);
});

test('daily arrangements are repeatable, solvable and independent from the nine-court journey', () => {
  const story = new LanternJourney();
  story.light(2);
  const progress = story.snapshot();
  const layouts = new Set();
  for (let day = 1; day <= 31; day++) {
    const date = getDailyDateKey(new Date(Date.UTC(2027, 0, day)));
    const court = dailyCourt(date);
    assert.deepEqual(court, dailyCourt(date));
    assert.ok(minimumSteps(court) >= 3 && minimumSteps(court) <= 5);
    assert.equal(new Set(court.points.map(String)).size, court.points.length);
    layouts.add(JSON.stringify(court.points));
    const game = new LanternJourney(null, [court]);
    game.light(game.hint());
    const resumed = new LanternJourney(game.snapshot(), [court]);
    assert.equal(resumed.lit, game.lit);
    assert.ok(game.lit >= 2);
    finish(resumed);
    assert.equal(resumed.best[0], minimumSteps(court));
    assert.equal(resumed.open(1), false);
  }
  assert.ok(layouts.size >= 30);
  assert.deepEqual(story.snapshot(), progress);
});

test('arrow navigation uses display coordinates and skips already lit lamps', () => {
  const lamp = (left, top, disabled = false) => ({ disabled, getBoundingClientRect: () => ({ left, top }) });
  const start = lamp(50, 50), up = lamp(60, 0), right = lamp(100, 55);
  const lamps = [start, lamp(50, 40, true), up, right, lamp(110, 15)];
  assert.equal(adjacentLamp(lamps, start, 'ArrowUp'), up);
  assert.equal(adjacentLamp(lamps, start, 'ArrowRight'), right);
  assert.equal(adjacentLamp(lamps, start, 'ArrowLeft'), undefined);
});

test('invalid or partial local data cannot create an impossible court, route or reward', () => {
  for (const data of [null, { index: 7, routes: [[2, 2, 3]] }, { index: 1, routes: [[99], [1, 4]] }]) {
    const game = new LanternJourney(data);
    assert.equal(game.index, 0);
    assert.equal(game.best[0], 0);
    assert.equal(game.light(0), false);
    assert.equal(game.light('3'), false);
    assert.equal(game.light(4), false);
    finish(game);
  }
  const restored = new LanternJourney({ index: 1, routes: [[3]], path: [1, 0, 5] });
  assert.deepEqual(restored.path, [1]);
  finish(restored);
});

test('all twelve seasonal courts have valid unique coordinates, verses, and balanced shortest paths', () => {
  assert.equal(SEASON_COURTS.length, 12);
  const game = new LanternJourney(null, SEASON_COURTS);
  for (const [i, court] of SEASON_COURTS.entries()) {
    assert.ok(court.season && court.mood && court.verse && court.clearVerse, court.name);
    assert.equal(new Set(court.points.map(String)).size, court.points.length, court.name);
    assert.ok(court.points.every(([x, y]) => x >= 0 && x <= 6 && y >= 0 && y <= 4), court.name);
    assert.ok(game.open(i), court.name);
    const par = minimumSteps(court);
    assert.ok(par >= 2 && par <= 5, `${court.name} par=${par}`);
    finish(game);
  }
  assert.ok(game.best.every(Boolean));
});

test('describeMove orders direct, bloom, and twin-pair ignitions monotonically matching preview', () => {
  // Court 7 (落梅) has bloom: 6 and pair: [2, 5]
  const court = COURTS[7];
  const game = new LanternJourney();
  for (let i = 0; i < 8; i++) { game.open(i); if (i < 7) finish(game); }
  const plan = describeMove(court, 0, 0, 4);
  const prev = game.preview(4).sort((a, b) => a - b);
  assert.deepEqual(plan.ordered.map(e => e.id).sort((a, b) => a - b), prev);
  for (let i = 1; i < plan.ordered.length; i++) {
    assert.ok(plan.ordered[i].delayMs >= plan.ordered[i - 1].delayMs);
  }
  assert.ok(plan.pairArc && plan.pairArc.to === 5);

  // Court 6 (花开) triggers bloom
  const bloomPlan = describeMove(COURTS[6], 0, 0, 6);
  assert.ok(bloomPlan.bloom && bloomPlan.bloomed.length >= 2);
});
