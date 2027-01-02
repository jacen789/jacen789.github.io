import test from 'node:test';
import assert from 'node:assert/strict';
import { isMainThread, parentPort, Worker, workerData } from 'node:worker_threads';
import { LOW_WATER } from '../js/core/riverbed.js';
import { createMulberry32 } from '../../../shared/rng.js';
import { lineBlockedByWalls, pointToSegmentDistSq } from '../js/core/math.js';
import { HERO_ROSTER, LANES, RIDGE_TRAILS } from '../js/core/constants.js';
import { getMechTier } from '../js/core/roster.js';
import { FISH_WAKE, onLane } from '../js/core/lanes.js';
import { MOUNTAIN_PASSES, passSide, PASS_WIDTH } from '../js/core/mountain-passes.js';
import { rainfall } from '../js/core/river-weather.js';
import { currentStride, isOnWater, soilSlip, terrainStride, waterHaste, zoneContains } from '../js/core/water-surface.js';
import { WILD_GROUND_BONUS_SECONDS, WILD_STRIKES } from '../js/core/wild-strike.js';
import { inBranch, flowStrength } from '../js/core/river-current.js';
import { litGround } from '../js/core/world-reactions.js';
import { observedField } from '../js/render/scouting.js';
import { MatchReel, memoryScene, projectMemory } from '../js/render/match-reel.js';
import { CUE_LIMIT, isFieldCue } from '../js/core/field-cues.js';
import { Director, inShot } from '../js/core/director.js';
import { SimulationWorld } from '../js/engine/world.js';
import { inHomeSpring } from '../js/engine/recall.js';
import { projectShot } from '../js/engine/world-camera.js';

// Count continuous movement, not stationary feet, two neighbouring
// samples on opposite banks or a leap into the middle of a bypass.
function trackTerrain(w, m, trail, routes) {
  const live = !m.dead && !m.dashTimer && m.lastSpeed > 50;
  // Count a passage once, never a frame or a stationary body.
  const slip = live && soilSlip(w, m);
  const patch = slip > .35 ? 'mud' : slip < -.35 ? 'sand' : null;
  if (patch && patch !== trail.patch) routes[patch]++;
  trail.patch = patch;
  const lee = live && w.weather.rain > .5 && rainfall(w.weather, m.x, m.y) < .25;
  if (lee && !trail.lee) routes.lee++;
  trail.lee = lee;
  const root = live && w.isMechInBush(m);
  if (root && w.isMechStealthedFrom(m, 1 - m.team)) {
    if (root.wood && !trail.root?.wood) routes.canopy++;
    if (trail.root && root !== trail.root && !trail.crossed) {
      routes.reeds++;
      trail.crossed = true;
      if (inShot(w, m)) routes.screened++;
    }
    trail.root = root;
  } else {
    trail.root = null;
    trail.crossed = false;
  }
  let path = -1;
  if (live) {
    for (let i = 0; i < RIDGE_TRAILS.length; i++) {
      const way = RIDGE_TRAILS[i];
      // Cliff narrows and the central dogleg through the grove.
      for (let j = 2; j <= 2 + (i % 2); j++) {
        const a = way[j], b = way[j + 1];
        if (pointToSegmentDistSq(m.x, m.y, a.x, a.y, b.x, b.y) < 66 ** 2) path = i;
      }
    }
  }
  if (path !== trail.path || Math.hypot(m.x - trail.x, m.y - trail.y) > 60) {
    trail.fromX = m.x;
    trail.fromY = m.y;
    trail.traversed = false;
  } else if (path >= 0 && !trail.traversed && Math.hypot(m.x - trail.fromX, m.y - trail.fromY) > 185) {
    routes[path % 2 ? 'grove' : 'cliff']++;
    trail.traversed = true;
  }
  trail.path = path;
  trail.x = m.x;
  trail.y = m.y;
}

// A skip in a naturally wet lane does not count as a fish-assisted skip.
function isOnWaterOutsideWakes(world, stone) {
  const surface = { weather: world.weather, openPasses: world.openPasses, dryBanks: world.dryBanks, streams: world.streams, mechs: world.mechs,
    zones: world.zones.filter(z => z.artId !== FISH_WAKE.id) };
  return isOnWater(surface, stone);
}

// A turn order is not an outcome. Only count a manoeuvre once the
// actor has covered ground and reached the relevant surface or cover.
function observeRoutes(world, uses) {
  const moves = new Map(), decide = world.ai.decideForMech.bind(world.ai);
  const kind = new Map([['沿草接近', 'cover'], ['借水赶路', 'ride'], ['顺风赶路', 'ride'],
    ['越岭脱身', 'vault'], ['越岭抄近', 'vault'], ['借山断追', 'screen'], ['隔岩还击', 'screen'],
    ['离水避击', 'dry'], ['入水避火', 'wet'], ['借水起飞', 'launch'], ['借水越墙', 'launch']]);
  world.ai.decideForMech = (w, m, opts) => {
    const order = decide(w, m, opts);
    const task = order.portal != null ? 'gate' : kind.get(order.reason);
    if (task && (!moves.has(m) || task === 'gate' || task === 'vault')) {
      const foe = w.ai._threatScratch.ground.foe;
      moves.set(m, { task, x: m.x, y: m.y, angle: order.angle, wet: isOnWater(w, m),
        until: w.simTime + 1.4, foe: task === 'screen' && w.getMechById(foe?.id) });
    }
    return order;
  };
  return m => {
    const step = moves.get(m);
    if (!step) return;
    if (m.dead || world.simTime > step.until) return moves.delete(m);
    const { task, x, y, angle, wet, foe } = step;
    if (!task || m.dashTimer > 0 || (m.x - x) ** 2 + (m.y - y) ** 2 < 60 ** 2) return;
    if (task !== 'gate' && Math.cos(angle - Math.atan2(m.y - y, m.x - x)) < .87) return;
    const arrived = task === 'gate' ? Math.hypot(m.x - x, m.y - y) > 1000 :
      task === 'cover' ? world.isMechInBush(m) && world.isMechStealthedFrom(m, 1 - m.team) :
      task === 'ride' ? terrainStride(world, m, m.angle) > 1.03 || waterHaste(world, m) :
      task === 'vault' ? lineBlockedByWalls(x, y, m.x, m.y, world.obstacles) :
      task === 'screen' ? foe && !foe.dead && lineBlockedByWalls(foe.x, foe.y, m.x, m.y, world.obstacles) :
      task === 'dry' ? wet && !isOnWater(world, m) : !wet && isOnWater(world, m);
    if (arrived) {
      uses[task] = (uses[task] || 0) + 1;
      step.task = null;
    }
  };
}

function watchGround(world, ground) {
  // Count the second site only on arrival, and only while both footprints
  // work. Revisiting the same spring for 30 consecutive frames is one fork.
  const seen = new WeakSet();
  const marks = new Map();
  let dry = 0;
  function sample(z, kind, owner, x, y, radius) {
    const key = owner + '/' + kind;
    const first = marks.get(key);
    if (!first) {
      marks.set(key, { x, y });
    } else if (!seen.has(z) && (x - first.x) ** 2 + (y - first.y) ** 2 > radius ** 2) {
      ground[kind] = (ground[kind] || 0) + 1;
      seen.add(z);
    }
  }
  return () => {
    marks.clear();
    for (const z of world.zones) {
      if (!(z.life > 0) || z.delay > 0) continue;
      if (z.artId === 'causeway' && z.span && !seen.has(z.span)) {
        ground.spans = (ground.spans || 0) + 1;
        seen.add(z.span);
      } else if (z.artId === 'sandbar' || z.artId === 'parched' || z.artId === 'backwater' ||
          z.artId === 'pulse_e' || z.artId === 'flood_e') {
        const wet = z.kind === 'flood';
        if (isOnWater(world, z) === wet) sample(z, z.artId, z.maker ?? z.caster?.id, z.x, z.y, z.radius);
      }
    }
    for (const s of world.streams) {
      const tip = { x: s.x2, y: s.y2 };
      if (isOnWater(world, tip)) sample(s, 'fork', s.owner, s.x2, s.y2, s.radius);
    }
    const exposed = world.dryBanks || 0;
    if (exposed) ground.exposed = (ground.exposed || 0) | exposed;
    // Distinguish two separate reaches over the match from a real
    // simultaneous closure. A rising tide is not a successful breach.
    if (exposed === 3 && dry !== 3) ground.closed = (ground.closed || 0) + 1;
    if ((dry & ~exposed) && world.weather.level <= LOW_WATER &&
        world.zones.some(z => z.artId === 'breach' && z.life > 0)) {
      ground.reopened = (ground.reopened || 0) + 1;
    }
    dry = exposed;
  };
}

// Four ordinary spectator starts. The seed chooses the leading beast and
// roster, never the weather, lanes, tactics, locations, targets or spells.
// Keep this outside the fast suite. The listener only counts settled effects.
function watchMatch(seed) {
  const random = createMulberry32(seed);
  const world = new SimulationWorld({ random });
  const heroIdx = Math.floor(random() * HERO_ROSTER.length);
  const pilot = world.startSolo({ heroIdx, team: seed & 1, aiEnabled: true });
  const uses = {}, observe = observeRoutes(world, uses);
  const ground = {}, survey = watchGround(world, ground);
  const film = world.cinema = new Director(pilot, false);
  // Reuse the match rather than running a separate balance simulation.
  // The comparison window includes the first respawn and two river visits.
  const opening = { live: 0, road: 0, wild: 0, levels: [] };
  let checkAt = 0;
  const counts = {};
  const stones = { release: 0, skip: 0, contact: 0, wake: 0, pilot: 0, seen: 0, borrowed: 0, closest: null };
  // Track the same projectile through both legs. A dry-land skip alone
  // does not prove that a fish changed the outcome for a beast.
  const wakeShots = new WeakMap();
  world.onLaneStone = (event, stone, unit) => {
    stones[event]++;
    if (event === 'skip') {
      if (inShot(world, stone)) stones.seen++;
      if (world.zones.some(z => z.artId === FISH_WAKE.id && zoneContains(z, stone)) &&
          !isOnWaterOutsideWakes(world, stone)) {
        stones.wake++;
        wakeShots.set(stone, { time: +world.simTime.toFixed(2), x: Math.round(stone.x), y: Math.round(stone.y) });
      }
    }
    if (event === 'contact' && unit.heroIdx != null) {
      stones.pilot++;
      const drop = wakeShots.get(stone);
      if (!drop) return;
      stones.borrowed++;
      if (!stones.closest || unit.hp < stones.closest.hp) {
        stones.closest = { ...drop, contact: +world.simTime.toFixed(2), target: unit.heroIdx, hp: unit.hp };
      }
    }
  };
  const lit = new Set(), strides = new Map();
  const channels = new Set(), away = new Set(), recalls = { started: 0, arrived: 0, saved: 0, walked: 0 };
  const drain = { hero: 0, minion: 0, wild: 0, favored: 0, retreat: 0, saved: 0, field: 0 };
  world.onLifeDrain = (hunter, prey, gain, rate) => {
    drain[prey.kind === 'minion' ? 'minion' : prey.heroIdx != null ? 'hero' : 'wild'] += gain;
    if (rate > hunter.skin.attack.drain) drain.favored++;
    if (prey.heroIdx == null && hunter.hp - gain < hunter.maxHp * .48) {
      drain.field++;
      if (hunter.returningToSpring) drain.retreat++;
      if (hunter.hp >= hunter.maxHp * .48 && hunter.hp - gain < hunter.maxHp * .48) drain.saved++;
    }
  };
  const outlets = MOUNTAIN_PASSES.slice(0, 4), lastLip = new Map();
  const trails = new Map(), meals = new Map();
  const routes = { bend: 0, middle: 0, returning: 0, filmed: 0, breaches: 0, through: 0,
    canopy: 0, forage: 0, sand: 0, mud: 0, lee: 0, ridge: 0, reeds: 0, screened: 0, cliff: 0, grove: 0 };
  let lastTurn = 0, captions = 0, frames = 0, clouds = 0;
  const reel = new MatchReel(pilot.team);
  const strokes = { chains: {}, count: 0, peak: 0, inFrame: 0, watched: {}, onRecord: {} };
  const traced = new WeakSet(), filmed = new WeakSet(), borrowed = new WeakSet();
  const framed = {}, firstInFrame = {}, chapters = [];
  const feats = { seen: 0, inserts: 0, cuts: 0, streaks: 0 };
  world.onFieldEvent = event => {
    counts[event.kind] = (counts[event.kind] || 0) + 1;
    if (event.kind !== event.turn) strokes.chains[event.turn] = (strokes.chains[event.turn] || 0) + 1;
    if (event.kind === 'browse') {
      const plot = event.y * 4096 + event.x;
      if (meals.has(event.subject) && meals.get(event.subject) !== plot) routes.forage++;
      meals.set(event.subject, plot);
    }
    if (event.kind === 'fracture' && outlets.some(p => p.x === event.x && p.y === event.y)) routes.breaches++;
    if (!film.intro && inShot(world, event)) {
      framed[event.kind] = (framed[event.kind] || 0) + 1;
      firstInFrame[event.kind] ??= Math.round(world.simTime * 10) / 10;
    }
  };
  while (world.state === 'playing' && world.simTime < 1200) {
    // Match the local screening clock. A cut-in borrows presentation
    // frames without moving any combatant or consuming the original shot.
    if (film.insert) {
      const { camX, camY, camZoom } = film.lens;
      for (let i = 0; i < 60 && film.insert; i++) {
        film.tick(world, 1 / 30, false);
        projectShot(world, 1 / 30);
      }
      assert.equal(film.insert, null);
      assert.deepEqual([world.camX, world.camY, world.camZoom], [camX, camY, camZoom]);
    }
    world.advanceFrame(1 / 30);
    if (world.simTime >= checkAt && !opening.levels.length) {
      checkAt += .25;
      for (const m of world.mechs) if (m.role === 'assassin' && !m.dead) {
        opening.live++;
        if (LANES.some(lane => onLane(lane, m))) opening.road++;
      }
      if (world.simTime >= 155 - 1e-8) {
        for (const m of world.mechs) {
          opening.levels.push([m.team, m.role, getMechTier(m).level]);
          if (m.role === 'assassin') {
            opening.wild += world.battleLogs[m.team].filter(e =>
              e.kind === 'wild' && e.team === m.team && e.actor === m.heroIdx).length;
          }
        }
      }
    }
    const dt = 1 / (30 * (film.slow > 0 ? .35 : 1));
    film.tick(world, dt, false);
    projectShot(world, dt);
    if (film.feat?.streak) feats.streaks++;
    else if (film.feat) {
      if (inShot(world, film.feat.actor)) feats.seen++;
      if (film.insert) feats.inserts++;
      else if (film.feat.remote) feats.cuts++;
    }
    if (film.nextTurn > lastTurn) {
      captions++;
      chapters.push([Math.round(world.simTime * 10) / 10, film.caption]);
      lastTurn = film.nextTurn;
    }
    if (++frames % 3 === 0) {
      survey();
      reel.sample(observedField(world, pilot.team));
      let active = 0;
      for (const arc of world.vfxArcs) {
        if (!isFieldCue(arc)) continue;
        active++;
        if (!traced.has(arc)) {
          traced.add(arc);
          strokes.count++;
        }
        if (!film.intro && !filmed.has(arc) && inShot(world, { x: arc.x2, y: arc.y2 })) {
          filmed.add(arc);
          strokes.inFrame++;
          const event = arc.turn || arc.style;
          strokes.watched[event] = (strokes.watched[event] || 0) + 1;
        }
      }
      strokes.peak = Math.max(strokes.peak, active);
      let live = 0;
      for (const z of world.zones) {
        if (z.kind === 'steam') live++;
        // Count once, only in the added lifetime and only if removing
        // this exact patch would change the ground under living feet.
        if (z.originCamp && z.life <= WILD_GROUND_BONUS_SECONDS &&
            z.maxLife > WILD_STRIKES[z.artId]?.duration && !borrowed.has(z) &&
            world.mechs.some(m => !m.dead && zoneContains(z, m) && isOnWater(world, m) !== isOnWater(world, m, z))) {
          borrowed.add(z);
          routes[z.kind] = (routes[z.kind] || 0) + 1;
        }
      }
      clouds = Math.max(clouds, live);
      // Count entry into an illuminated footprint once. No light is
      // injected and the observer never modifies an actor or its sight.
      if (!world.openPasses && lastLip.size) lastLip.clear();
      for (const m of world.mechs) {
        // Sample observed channels, including the nine other seats. A respawn
        // or a step towards a friendly gate is not a completed recall.
        if (m.dead) away.delete(m);
        else if (!inHomeSpring(m)) away.add(m);
        else if (away.delete(m) && !channels.has(m)) recalls.walked++;
        if (m.recallTimer > 0 && !m.dead) {
          assert.ok(m.hp < m.maxHp * .48, 'a recovered AI should have stopped channeling');
          if (!channels.has(m)) recalls.started++;
          channels.add(m);
        } else if (channels.delete(m) && !m.dead) {
          if (inHomeSpring(m)) recalls.arrived++;
          else if (m.hp >= m.maxHp * .48) recalls.saved++;
        }
        if (!trails.has(m.id)) trails.set(m.id, {});
        observe(m);
        trackTerrain(world, m, trails.get(m.id), routes);
        // Crossing the centre of an actual cut is distinct from
        // merely being near the ridge when the water reaches it.
        if (world.openPasses) {
          const slot = !m.dead && MOUNTAIN_PASSES.find(p => (world.openPasses & p.bit) && Math.abs(passSide(p, m)) < 68 &&
            Math.abs((m.x - p.x) * p.dx + (m.y - p.y) * p.dy) < PASS_WIDTH / 2);
          const side = slot && Math.sign(passSide(slot, m)) * slot.bit;
          if (side && side === -lastLip.get(m)) routes[slot.slot < 4 ? 'through' : 'ridge']++;
          lastLip.set(m, side);
        }
        // Six consecutive samples span half a second of real movement.
        // Count one run, not every frame with a foot in the water.
        if (!m.dead && m.lastSpeed > 50 && currentStride(world, m, m.dirX, m.dirY) >= 1.12) {
          const n = (strides.get(m) || 0) + 1;
          strides.set(m, n);
          if (n === 6) {
            if (inBranch(world.weather, world.openPasses, m.x, m.y)) routes.bend++;
            else routes.middle++;
            if (flowStrength(world.weather) < 0) routes.returning++;
            if (inShot(world, m)) routes.filmed++;
          }
        } else strides.delete(m);
        if (m.dead || !litGround(world, m)) lit.delete(m);
        else if (!lit.has(m)) {
          lit.add(m);
          counts.illuminated = (counts.illuminated || 0) + 1;
        }
      }
    }
  }
  for (const row of world.battleLogs[pilot.team]) {
    if (row.kind === 'note' && row.team === pilot.team && row.actor === pilot.heroIdx) {
      strokes.onRecord[row.target] = row.at;
    }
  }
  if (reel.best.turn) {
    const scene = memoryScene(reel);
    scene.simTime = reel.times[reel.peak];
    projectMemory(scene, 0, false);
    const { x, y, dx, dy } = reel.best;
    const proof = scene.vfxArcs.some(a => isFieldCue(a) && inShot(scene, { x: a.x2, y: a.y2 }) &&
      Math.hypot(a.x1 - x + dx / 2, a.y1 - y + dy / 2) < 1 &&
      Math.hypot(a.x2 - x - dx / 2, a.y2 - y - dy / 2) < 1);
    assert.ok(proof, 'the winning clip shows its turning point');
  }
  const clip = { turn: reel.best.turn, time: Math.round(reel.times[reel.peak]), score: Math.round(reel.best.score) };
  for (const kind of ['hero', 'minion', 'wild']) drain[kind] = Math.round(drain[kind]);
  return { seed, clip, strokes, opening, feats, stones, uses, ground, seconds: Math.round(world.simTime), won: world.winnerTeam, kills: world.teamKills,
    roster: world.mechs.map(m => m.heroIdx), recalls, drain, clouds, captions, counts, routes, framed, firstInFrame, chapters };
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
    assert.ok(games.some(g => g.stones.borrowed > 0), 'a wingfish opens the actual path of a hero hit');
    for (const task of ['vault', 'cover', 'ride', 'screen', 'gate']) {
      assert.ok(games.some(g => g.uses[task] > 0), 'the terrain decision led to a real ' + task);
    }
    for (const kind of ['hero', 'minion', 'wild', 'favored', 'retreat']) {
      assert.ok(games.some(g => g.drain[kind] > 0), 'natural lifesteal: ' + kind);
    }
    for (const row of games) {
      assert.ok(row.won === 0 || row.won === 1, 'finish a real match, seed ' + row.seed);
      assert.ok(row.opening.wild > 0 && row.opening.road < row.opening.live * .5, 'early hunters work off the roads');
      assert.equal(row.roster.length, 10);
      assert.ok(!row.ground.exposed || row.ground.spans >= (row.ground.exposed === 3 ? 2 : 1));
      const { release, skip, contact, seen, wake, pilot } = row.stones;
      assert.ok(wake > 0 && wake <= skip, 'a wingbeat allows a real dry-land skip');
      assert.ok(pilot > 0 && pilot <= contact, 'a hero meets a skipped stone');
      assert.ok(row.stones.borrowed <= Math.min(pilot, wake), 'single-impact throws');
      assert.ok(!row.stones.closest || row.stones.closest.time <= row.stones.closest.contact);
      assert.ok(contact > 0 && contact <= skip && seen > 0, 'distinct, visible second flights');
      assert.ok(skip > release * .1 && skip < release * .6, 'both direct and banked throws remain common');
      assert.ok(row.clouds <= 6);
      assert.ok(row.strokes.peak <= CUE_LIMIT);
      assert.ok(row.strokes.count < row.seconds / 2, 'leave open space between physical accents');
      assert.ok((row.counts.steam || 0) < row.seconds * .68, 'leave room for open-ground fights');
      assert.ok(row.captions <= 1 + row.seconds / 9);
      assert.ok((row.counts.startle || 0) < row.seconds / 6);
      assert.ok((row.counts.tend || 0) < row.seconds / 6);
      assert.ok(row.routes.forage > 0 && row.counts.regrow > 0, 'families actually change groves and cover returns');
      assert.ok(row.counts.browse < row.seconds / 3, 'leave the families time to feed and rest');
    }
    for (const route of ['middle', 'bend', 'returning', 'filmed', 'reeds', 'screened', 'mud', 'sand', 'lee']) {
      assert.ok(games.some(g => g.routes[route]), 'expected an unaided run: ' + route);
    }
    assert.ok(games.some(g => g.routes.grove || g.routes.cliff), 'ordinary play uses a side trail');
    assert.ok(games.some(g => g.clip.turn), 'at least one unaided match produces a visible environmental highlight');
    assert.ok(games.some(g => g.strokes.inFrame > 0), 'actual visible contacts survive into a shot');
    assert.ok(games.some(g => g.feats.seen > 0), 'an unprompted environmental feat reaches the screen on contact');
    assert.ok(games.some(g => g.framed.transfer || g.framed.reversal || g.framed.retaliation),
      'at least one impact or turn should be inside the actual lens');
    assert.ok(games.some(g => g.counts.startle || g.counts.tend),
      'at least one family or keeper should react to the changing ground');
    assert.ok(games.some(g => g.routes.flood || g.routes.bank), 'extended terrain changes real footing after a hunt');
    for (const key of ['steam', 'conceal', 'drift', 'illuminated', 'transfer', 'wall', 'bury', 'linger']) {
      assert.ok(games.some(g => g.counts[key]), 'expected natural ' + key);
    }
  });
} else {
  parentPort.postMessage(watchMatch(workerData));
}
