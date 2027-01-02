import test from 'node:test';
import assert from 'node:assert/strict';
import { isWingfish, WINGED_FILE } from '../js/core/lanes.js';
import { leaveCue } from '../js/core/field-events.js';
import { SimulationWorld } from '../js/engine/world.js';
import { observedField } from '../js/render/scouting.js';
import { MatchReel, memoryScene, projectMemory } from '../js/render/match-reel.js';
import { sceneForTeam } from '../js/render/team-view.js';
import { STONE_SOURCE, WORLD_W } from '../js/core/constants.js';
import { Director } from '../js/core/director.js';

function pair(team = 0) {
  const w = new SimulationWorld();
  const pilot = w.startSolo({ heroIdx: 1, team, rosterSeed: 91 });
  const rival = w.mechs.find(m => m.team !== team);
  const tape = new MatchReel(team);
  w.mechs = [pilot, rival];
  Object.assign(pilot, { x: 2050, y: 2070, spawnProtectTimer: 0 });
  Object.assign(rival, { x: 2180, y: 2130, spawnProtectTimer: 0 });
  const save = t => { w.simTime = t; tape.sample(observedField(w, team)); };
  return { w, pilot, rival, tape, save };
}

test('one hotter moment replaces the first including a wrapped lead and a bounded tail', () => {
  const { w, pilot, rival, tape, save } = pair();
  for (let i = 0; i <= 260; i++) {
    if (i === 21) rival.hp -= 15;
    if (i === 136) {
      pilot.kills += 2;
      w.openPasses = 8;
      w.dryBanks = 2;
      w.structures[0].hp = 995;
      w.shockwaves.push({ x: 2110, y: 2110, style: 'blaze', color: '#ffa541', radius: 90, maxRadius: 105, alpha: .76 });
    }
    save(i / 10);
    save(i / 10 + .012);
    w.shockwaves.length = 0;
  }
  assert.equal(tape.recorded, 261);
  assert.equal(tape.length, 101);
  assert.equal(tape.peak, 50);
  assert.ok(tape.ready);
  for (let i = 0; i < tape.length; i++) assert.ok(Math.abs(tape.times[i] - (86 + i) / 10) < .001);
  const size = Object.values(tape).reduce((n, entry) => n + (entry.byteLength || 0), 0);
  assert.ok(size > 0 && size < 190000, 'fixed storage including the rolling lead: ' + size);
  const scene = memoryScene(tape);
  w.mechs.length = 0;
  w.openPasses = w.dryBanks = 0;
  w.structures[0].hp = 0;
  scene.simTime = tape.times[50];
  projectMemory(scene, 0, false);
  assert.equal(scene.slow, true);
  assert.equal(scene.shockwaves[0].color, '#ffa541');
  assert.equal(scene.shockwaves[0].style, 'blaze');
  assert.equal(scene.openPasses, 8);
  assert.equal(scene.dryBanks, 2);
  assert.equal(scene.structures[0].hp, 995);
  assert.equal(scene.mechs.length, 2);
  const before = scene.simTime;
  projectMemory(scene, .1, false);
  assert.ok(scene.simTime - before < .04);
  const quiet = memoryScene(tape);
  quiet.simTime = before;
  projectMemory(quiet, .1, true);
  assert.equal(quiet.simTime, before + .1);
  assert.equal(quiet.slow, false);
  assert.equal(quiet.camZoom, .95);
  assert.equal(projectMemory(quiet, 6, true), false);
});

test('memory keeps both sides oriented, never interpolates through concealment, a gate or a death', () => {
  for (const team of [0, 1]) {
    const { w, pilot, rival, tape, save } = pair(team);
    save(0);
    pilot.x += 24;
    save(.1);
    pilot.x += 600;
    rival.ghostTimer = 5;
    rival.x = 3999;
    save(.2);
    save(.3);
    pilot.dead = true;
    save(.4);
    assert.equal(tape.data.includes(3999), false);
    const scene = memoryScene(tape);
    projectMemory(scene, .05, true);
    const first = sceneForTeam(scene, team).mechs.find(m => m.team === team);
    assert.ok(Math.abs(first.x - (team ? WORLD_W - 2062 : 2062)) < .1);
    projectMemory(scene, .1, true);
    assert.equal(scene.mechs.find(m => m.team === team).x, 2074);
    projectMemory(scene, .11, true);
    assert.deepEqual(scene.mechs.map(m => m.team), [team]);
    projectMemory(scene, .16, true);
    assert.equal(scene.mechs.length, 0);
    assert.equal(w.simTime, .4);
  }
});

test('no capture in a room, a drill or a frozen report, full cast only in an explicit cinema', () => {
  const { w, pilot, rival, tape, save } = pair();
  w.duelMode = true;
  save(1);
  w.duelMode = false;
  w.practice = {};
  save(2);
  w.practice = null;
  w.state = 'gameover';
  save(3);
  assert.equal(tape.recorded, 0);
  assert.ok(!tape.ready);
  w.state = 'playing';
  w.aiEnabled = true;
  w.cinema = new Director(pilot, false);
  rival.ghostTimer = 4;
  save(4);
  save(4.1);
  assert.ok(tape.ready);
  const scene = memoryScene(tape);
  projectMemory(scene, 0, false);
  assert.equal(scene.mechs.length, 2);
});

test('the reel keeps the visible crop phase at the shot, never the live undergrowth or an unseen gap', () => {
  const { w, tape, save } = pair();
  const plots = w.bushes.filter(b => b.wood);
  const [open, leaf, flower, fruit, hidden] = plots;
  w.hasSight = (_, at) => at !== hidden;
  for (const [i, amount] of [24, 128, 198, 255, 24].entries()) w.foliage[plots[i].id] = amount;
  save(0);
  w.foliage.fill(255);
  save(.1);
  save(.2);
  const scene = memoryScene(tape);
  const phases = () => [open, leaf, flower, fruit, hidden].map(p => scene.foliage[p.id]);
  assert.ok(tape.ready);
  projectMemory(scene, 0, true);
  assert.deepEqual(phases(), [28, 128, 192, 255, 255]);
  projectMemory(scene, .11, true);
  assert.deepEqual(phases(), [255, 255, 255, 255, 255]);
});

test('a witnessed turn keeps its stroke, setup and aftermath over a later skirmish without retaining world references', () => {
  for (const team of [0, 1]) {
    const { w, pilot, rival, tape, save } = pair(team);
    const mark = { style: 'transfer', turn: 'ram', x1: pilot.x, y1: pilot.y, x2: rival.x, y2: rival.y,
      maxLife: .82, life: .8, witnesses: 1 << team };
    for (let i = 0; i <= 140; i++) {
      if (i === 60) w.vfxArcs.push(mark, ...Array.from({ length: 4 }, () => ({
        style: 'pebble', x1: pilot.x, y1: pilot.y, x2: rival.x, y2: rival.y, life: .4, maxLife: .4,
      })));
      if (i === 61) w.vfxArcs.length = 0;
      if (i === 68) {
        pilot.x = rival.x = 800;
        w.neutrals.push({ x: 2120, y: 2110, hp: 100, alive: true, obscured: true });
        w.zones = [{ x: 2150, y: 2140, radius: 96, kind: 'steam', team: -1, life: 2 }];
        w.hasSight = () => true;
      }
      if (i === 110) pilot.kills++;
      save(i / 10);
    }
    assert.equal(tape.best.turn, 'ram');
    assert.equal(tape.length, 101);
    assert.ok(Math.abs(tape.times[tape.peak] - 6) < .02);
    mark.x1 = 0;
    w.vfxArcs.length = w.zones.length = w.mechs.length = 0;
    for (const reduced of [true, false]) {
      const scene = memoryScene(tape);
      scene.simTime = 4.2;
      projectMemory(scene, 0, reduced);
      assert.ok(scene.caption);
      const startX = scene.camX;
      scene.simTime = 6;
      projectMemory(scene, 0, reduced);
      assert.equal(scene.caption, '');
      assert.equal(scene.vfxArcs.length, 3);
      assert.equal(scene.vfxArcs[0].style, 'transfer');
      assert.equal(scene.vfxArcs[0].x1, 2050);
      assert.equal(scene.slow, !reduced);
      scene.simTime = 7.1;
      projectMemory(scene, 0, reduced);
      assert.ok(scene.caption);
      assert.ok(scene.zones.some(z => z.kind === 'steam'));
      assert.ok(!scene.neutrals.some(n => n.obscured));
      if (reduced) assert.equal(scene.camX, startX);
      else assert.ok(scene.camX > startX);
      scene.simTime = 9;
      projectMemory(scene, 0, reduced);
      assert.equal(scene.caption, '');
    }
  }
});

test('the editor ignores unseen evidence even when its two ends later enter the frame', () => {
  const { w, tape, save } = pair(0);
  w.hasSight = () => true;
  w.vfxArcs.push({ style: 'lostLock', witnesses: 2, life: .81, maxLife: .82,
    x1: 2050, y1: 2070, x2: 2180, y2: 2130 });
  for (let i = 0; i < 50; i++) save(i / 10);
  assert.ok(tape.ready);
  assert.ok(!tape.best.turn);
  const scene = memoryScene(tape);
  projectMemory(scene, 0, false);
  assert.equal(scene.vfxArcs.length, 0);
  assert.ok(!scene.caption);
});

test('the setup follows the recorded plume, never a missing one or a later cloud at the kill', () => {
  for (const visible of [false, true]) {
    const { w, pilot, rival, tape, save } = pair();
    w.hasSight = () => true;
    for (let i = 0; i < 115; i++) {
      w.zones = (visible && i >= 27 && i <= 34 || i >= 40) ? [{
        kind: 'steam', team: -1, x: i >= 40 ? rival.x : pilot.x, y: pilot.y,
        life: 1.3, delay: 0, radius: 85,
      }] : [];
      if (i === 60) leaveCue(w, 'reversal', pilot, rival);
      if (i === 61) w.vfxArcs.length = 0;
      save(i / 10);
    }
    assert.equal(tape.best.turn, 'reversal');
    const s = memoryScene(tape);
    s.simTime = 2.5;
    projectMemory(s, 0, false);
    assert.equal(s.caption, '');
    s.simTime = 3;
    projectMemory(s, 0, false);
    assert.equal(!!s.caption, visible);
    s.simTime = 5;
    projectMemory(s, 0, false);
    assert.equal(s.caption, '');
    s.simTime = 6.6;
    projectMemory(s, 0, false);
    assert.equal(s.caption, '出雾破敌');
  }
});

test('slow motion advances sampled strikes, retaining the sweep, wall rule and point-blank shot without looking ahead', () => {
  const { w, pilot, rival, tape, save } = pair();
  const { x, y } = pilot;
  for (let i = 0; i <= 120; i++) {
    if (i === 60) {
      pilot.kills++;
      pilot.castAnimTimer = .22;
      rival.attackAnimTimer = .16;
      rival.hitFlashTimer = .06;
      const arc = w.addSlashArc(x, y, .6, 110, 1.8, '#8765ed', true, .18);
      Object.assign(arc, { style: 'pulse', wallPierce: true });
      w.addVfxArc(x, y, rival.x, rival.y, '#ffeeaa', 'fork', .24, pilot.team);
      w.addVfxArc(x, y, rival.x, rival.y, '#cc6655', 'pebble', .02, pilot.team);
      const spark = w.addCastFlare(x, y, '#c08056', .4, 'contact', .14);
      Object.assign(spark, { ownerTeam: pilot.team, aaHeroIdx: pilot.heroIdx, empowered: true, distance: 44 });
    }
    if (i === 61) {
      w.slashArcs.length = w.vfxArcs.length = w.castFlares.length = 0;
      w.addSlashArc(x, y, .3, 63);
    }
    save(i / 10);
  }
  const scene = memoryScene(tape);
  scene.simTime = 5.98;
  projectMemory(scene, 0, false);
  assert.equal(scene.vfxArcs.length, 0);
  scene.simTime = 6.04;
  projectMemory(scene, 0, false);
  assert.deepEqual(scene.vfxArcs.map(a => a.style), ['fork'], 'the landed pebble must leave between samples');
  const caster = scene.mechs.find(m => m.team === pilot.team);
  const opponent = scene.mechs.find(m => m.team === rival.team);
  assert.ok(Math.abs(caster.castAnimTimer - .18) < .001);
  assert.ok(Math.abs(opponent.attackAnimTimer - .12) < .001);
  assert.ok(Math.abs(opponent.hitFlashTimer - .02) < .001);
  const [swing] = scene.slashArcs, [hit] = scene.castFlares;
  assert.equal(swing.style, 'pulse');
  assert.equal(swing.wallPierce, true);
  assert.equal(swing.empowered, true);
  assert.equal(hit.aaHero, pilot.ownSkill);
  assert.equal(hit.ownerTeam, pilot.team);
  assert.equal(hit.empowered, true);
  assert.ok(Math.abs(hit.life - .10) < .001);
  assert.ok(Math.abs(swing.life - .14) < .001);
  assert.ok(Math.abs(scene.vfxArcs[0].life - .20) < .001);
  projectMemory(scene, .04, false);
  assert.ok(scene.vfxArcs[0].life < .2 && scene.vfxArcs[0].life > .16);
  scene.simTime = 6.12;
  projectMemory(scene, 0, false);
  assert.equal(scene.vfxArcs.length, 0);
  assert.equal(scene.slashArcs[0].style, undefined);
  assert.equal(scene.slashArcs[0].wallPierce, false);
});

test('two forks per side keep independent fronts and the observed ground tells in a fixed-size reel', () => {
  const { w, pilot, tape, save } = pair();
  const { x: x1, y: y1 } = pilot;
  for (const team of [0, 1]) for (const dir of [0, 1]) {
    w.streams.push({ x1, y1, x2: x1 + 58 * dir, y2: y1 + 58 * (1 - dir), team,
      radius: 58, life: dir ? .72 : 3, remaining: 320 });
  }
  w.zones.push({ x: x1, y: y1, radius: 86, life: 122, maxLife: 128, delay: 0,
    kind: 'bank', artId: 'causeway', team: -1 },
  { x: x1 + 5, y: y1, radius: 176, life: 4, maxLife: 4, delay: .16,
    kind: 'flood', artId: 'flood_e', team: 0 });
  save(0);
  w.streams.reverse();
  for (const s of w.streams) {
    if (s.x2 === x1) s.y2 += 70;
    else s.x2 += 40;
    s.life -= .04;
  }
  save(.1);
  save(.2);
  const scene = memoryScene(tape);
  projectMemory(scene, .05, true);
  assert.equal(scene.streams.length, 4);
  for (const side of [0, 1]) {
    const channels = scene.streams.filter(s => s.team === side);
    assert.equal(channels.length, 2);
    assert.ok(channels.every(s => s.radius === 58));
    assert.ok(channels.some(s => s.x2 === x1 && Math.abs(s.y2 - y1 - 93) < .01));
    assert.ok(channels.some(s => s.y2 === y1 && Math.abs(s.x2 - x1 - 78) < .01));
  }
  const [pool, bank] = scene.zones;
  assert.deepEqual([pool.kind, pool.team, pool.radius, pool.delay], ['flood', 0, 176, .16]);
  assert.deepEqual([bank.kind, bank.team, bank.radius, bank.maxLife], ['bank', -1, 86, 128]);
});

test('replay preserves the observed dive, current, minion and thrown stone in the fixed-size reel', () => {
  const { w, pilot, tape, save } = pair(1);
  const { x: x1, y: y1 } = pilot;
  const cast = { x1, y1, x2: x1 + 380, y2: y1, ownerTeam: 1, width: 16,
    windup: .003, maxLife: .24, life: .24, fired: false };
  const water = { x1, y1, x2: x1 + 50, y2: y1, team: 1, radius: 72, life: 4, remaining: 200 };
  w.swoops = [cast];
  w.streams = [water];
  w.minions = [{ serial: 233, team: 1, ranged: true, alive: true, x: x1, y: y1, flash: .14 },
    { serial: WINGED_FILE | 231, team: 0, ranged: false, alive: true, x: x1, y: y1 + 50,
      flash: .23, hitX: x1 + 60, hitY: y1 }];
  w.barrageArrows.push({ x: x1, y: y1, angle: 0, ownerTeam: 1, ownerIdx: STONE_SOURCE, empowered: true });
  save(0);
  Object.assign(cast, { windup: 0, fired: true, life: .19 });
  water.x2 += 64;
  w.minions[1].flash = 0;
  save(.1);
  w.swoops.length = w.streams.length = w.barrageArrows.length = 0;
  w.minions.length = 0;
  save(.2);
  save(.3);
  const scene = memoryScene(tape);
  projectMemory(scene, .05, true);
  assert.equal(scene.swoops[0].fired, false);
  assert.ok(scene.swoops[0].windup > 0);
  const [red] = sceneForTeam(scene, 1).streams;
  assert.ok(Math.abs(red.x2 - (WORLD_W - x1 - 82)) < .01);
  assert.equal(red.remaining, 200);
  assert.equal(scene.barrageArrows[0].ownerIdx, STONE_SOURCE);
  assert.equal(scene.barrageArrows[0].empowered, true);
  const minion = scene.minions.find(m => m.ranged);
  assert.deepEqual([minion.serial, minion.team, minion.ranged], [233, 1, true]);
  assert.equal(isWingfish(minion), false);
  const fish = scene.minions.find(isWingfish);
  assert.equal(fish.serial, WINGED_FILE | 231);
  assert.ok(Math.abs(fish.flash - .18) < .001);
  assert.ok(Math.hypot(fish.hitX - x1 - 60, fish.hitY - y1) < 9);
  const turned = sceneForTeam(scene, 1).minions.find(isWingfish);
  assert.equal(turned.team, 0);
  assert.equal(turned.hitX, WORLD_W - fish.hitX);
  assert.equal(minion.hitX, undefined);
  assert.ok(Math.abs(minion.flash - .09) < .001);
  projectMemory(scene, .09, true);
  assert.equal(scene.swoops[0].fired, true);
  assert.equal(scene.minions.find(isWingfish).hitX, undefined);
  assert.ok(Math.abs(scene.swoops[0].life - .15) < .001);
  projectMemory(scene, .07, true);
  assert.equal(scene.swoops.length + scene.streams.length, 0);
});

test('a visible wild strike replays at its locked feet, never across a cancel or through fog', () => {
  for (const team of [0, 1]) {
    const { w, pilot, tape, save } = pair(team);
    const ape = w.neutrals.find(c => c.kind === 'red_buff');
    const boss = w.neutrals.find(c => c.kind === 'tyrant');
    const other = w.neutrals.find(c => c.kind === 'overlord');
    for (const c of [ape, boss, other]) {
      Object.assign(c, { alive: true, hp: c.maxHp, x: pilot.x, y: pilot.y });
    }
    w.hasSight = (_team, unit) => unit !== other;
    Object.assign(pilot, { attackAnimTimer: .16, hitFlashTimer: .24, shieldCharges: 3, shieldTimer: .7 });
    other.strike = { x: 3587, y: 511, remaining: .2 };
    const point = { x: pilot.x + 159, y: pilot.y - 40 };
    ape.strike = { ...point, remaining: .0003 };
    boss.aoeWindup = .02;
    save(0);
    ape.strike.remaining = -.07;
    boss.aoeWindup = 0;
    boss.aoeFlashTimer = .21;
    save(.1);
    ape.strike = { ...point, remaining: .04 };
    boss.aoeFlashTimer = 0;
    save(.2);
    ape.strike = null;
    save(.301);
    pilot.kills++;
    save(.4);

    assert.equal(tape.data.includes(3587), false, 'no coordinates from an unsighted windup');
    const scene = memoryScene(tape);
    const onScreen = t => {
      scene.simTime = t;
      projectMemory(scene, 0, false);
      const camps = sceneForTeam(scene, team).neutrals;
      assert.ok(!camps.some(c => c.id === other.id));
      return [camps.find(c => c.id === ape.id), camps.find(c => c.id === boss.id)];
    };
    let [a, b] = onScreen(.07);
    const actor = scene.mechs.find(m => m.team === team);
    assert.equal(actor.shieldCharges, 3);
    assert.ok(Math.abs(actor.attackAnimTimer - .09) < .001 && Math.abs(actor.hitFlashTimer - .17) < .001);
    assert.equal(a.strike.x, team ? WORLD_W - point.x : point.x);
    assert.ok(a.strike.remaining > 0 && b.aoeWindup > 0 && !b.aoeFlashTimer);
    [a, b] = onScreen(.16);
    assert.ok(Math.abs(a.strike.remaining + .13) < .011);
    assert.ok(Math.abs(b.aoeFlashTimer - .15) < .011 && !b.aoeWindup && !b.strike);
    [a, b] = onScreen(.28);
    assert.ok(a.strike.remaining > 0 && !b.aoeFlashTimer);
    [a] = onScreen(.32);
    assert.equal(a.strike, null);
  }
});
