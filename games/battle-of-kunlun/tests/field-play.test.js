import test from 'node:test';
import assert from 'node:assert/strict';
import { isMainThread, parentPort, Worker, workerData } from 'node:worker_threads';
import { createMulberry32 } from '../../../shared/rng.js';
import { HERO_ROSTER } from '../js/core/constants.js';
import { litGround } from '../js/core/world-reactions.js';
import { Director, inShot } from '../js/core/director.js';
import { SimulationWorld } from '../js/engine/world.js';
import { projectShot } from '../js/engine/world-camera.js';

// Four ordinary spectator starts. The seed chooses the leading beast and
// roster, never the weather, lanes, tactics, locations, targets or spells.
// Keep this outside the fast suite. The listener only counts settled effects.
function watchMatch(seed) {
  const random = createMulberry32(seed);
  const world = new SimulationWorld({ random });
  const heroIdx = Math.floor(random() * HERO_ROSTER.length);
  const pilot = world.startSolo({ heroIdx, team: seed & 1, aiEnabled: true });
  const film = world.cinema = new Director(pilot, false);
  const counts = {};
  const lit = new Set();
  let lastTurn = 0, captions = 0, frames = 0, clouds = 0;
  const framed = {}, firstInFrame = {}, chapters = [];
  world.onFieldEvent = event => {
    counts[event.kind] = (counts[event.kind] || 0) + 1;
    if (!film.intro && inShot(world, event)) {
      framed[event.kind] = (framed[event.kind] || 0) + 1;
      firstInFrame[event.kind] ??= Math.round(world.simTime * 10) / 10;
    }
  };
  while (world.state === 'playing' && world.simTime < 1200) {
    world.advanceFrame(1 / 30);
    const dt = 1 / (30 * (film.slow > 0 ? .35 : 1));
    film.tick(world, dt, false);
    projectShot(world, dt);
    if (film.nextTurn > lastTurn) {
      captions++;
      chapters.push([Math.round(world.simTime * 10) / 10, film.caption]);
      lastTurn = film.nextTurn;
    }
    if (++frames % 3 === 0) {
      let live = 0;
      for (const z of world.zones) if (z.kind === 'steam') live++;
      clouds = Math.max(clouds, live);
      // Count entry into an illuminated footprint once. No light is
      // injected and the observer never modifies an actor or its sight.
      for (const m of world.mechs) {
        if (m.dead || !litGround(world, m)) lit.delete(m);
        else if (!lit.has(m)) {
          lit.add(m);
          counts.illuminated = (counts.illuminated || 0) + 1;
        }
      }
    }
  }
  return { seed, seconds: Math.round(world.simTime), won: world.winnerTeam, kills: world.teamKills,
    roster: world.mechs.map(m => m.heroIdx), clouds, captions, counts, framed, firstInFrame, chapters };
}

function run(seed) {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL(import.meta.url), { workerData: seed });
    worker.once('message', resolve);
    worker.once('error', reject);
    worker.once('exit', code => { if (code) reject(new Error('match worker exited ' + code)); });
  });
}

if (isMainThread) {
  test('[slow] unscripted standard 5v5 produces bounded reactions and ends by a fallen tree', async t => {
    const games = await Promise.all([1, 2, 3, 4].map(run));
    for (const row of games) t.diagnostic('Valley ' + JSON.stringify(row));
    for (const row of games) {
      assert.ok(row.won === 0 || row.won === 1, 'finish a real match, seed ' + row.seed);
      assert.equal(row.roster.length, 10);
      assert.ok(row.clouds <= 6);
      assert.ok((row.counts.steam || 0) < row.seconds * .68, 'leave room for open-ground fights');
      assert.ok(row.captions <= 1 + row.seconds / 9);
      assert.ok((row.counts.startle || 0) < row.seconds / 6);
      assert.ok((row.counts.tend || 0) < row.seconds / 6);
    }
    assert.ok(games.some(g => g.framed.transfer || g.framed.reversal || g.framed.retaliation),
      'at least one impact or turn should be inside the actual lens');
    assert.ok(games.some(g => g.counts.startle || g.counts.tend),
      'at least one family or keeper should react to the changing ground');
    for (const key of ['steam', 'conceal', 'drift', 'illuminated', 'transfer', 'wall']) {
      assert.ok(games.some(g => g.counts[key]), 'expected natural ' + key);
    }
  });
} else {
  parentPort.postMessage(watchMatch(workerData));
}
