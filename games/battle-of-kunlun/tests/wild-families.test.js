import test from 'node:test';
import assert from 'node:assert/strict';
import { ARENA_NEUTRAL_CAMPS, ARENA_WILDLIFE, HEAD_R, HERO_ROSTER, WORLD_H, WORLD_W } from '../js/core/constants.js';
import { alertRadius, inWildStrike } from '../js/core/wild-strike.js';
import { lineBlockedByWalls } from '../js/core/math.js';
import { leaveCampToAlly } from '../js/core/battle-guide.js';
import { combatantName, localBattleLog, validBattleEntry } from '../js/core/battle-log.js';
import { damageNeutral, pushNeutral, stepNeutrals } from '../js/engine/neutrals.js';
import { castPracticeSkill, createPracticeWorld } from '../js/engine/practice.js';
import { getBasicAttackConfig, selectBasicAim } from '../js/engine/basic-attack.js';
import { TrainingGround } from '../js/ui/practice.js';
import { SimulationWorld } from '../js/engine/world.js';
import { observedField } from '../js/render/scouting.js';
import { sceneForTeam } from '../js/render/team-view.js';
import { selectFieldNotes } from '../js/ui/field-notes.js';

const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const offset = c => Math.hypot(c.x - c.homeX, c.y - c.homeY);
const earned = hero => (hero.powerLen - 5) * 100 + hero.xpRemainder;
const families = ['blue_buff', 'red_buff'];

function drill(campKind, team = 0, heroIdx = 6) {
  const world = createPracticeWorld({ heroIdx, team, coreMod: 0, scene: 'jungle', campKind });
  const pilot = world.getLocalMech(), keeper = world.practice.camp;
  const young = world.neutrals.filter(n => n.parentId === keeper.id);
  return { world, pilot, keeper, young, members: [keeper, ...young] };
}

function assertFooting({ world, pilot, members }) {
  for (const c of members) {
    if (!c.alive) continue;
    assert.ok(distance(c, pilot) >= c.r + HEAD_R - .01, c.id);
    assert.ok(!lineBlockedByWalls(c.x, c.y, c.x, c.y, world.obstacles, c.r - .02), c.id);
    for (const n of members) {
      if (n !== c && n.alive) assert.ok(distance(c, n) >= c.r + n.r - .01, c.id + ' / ' + n.id);
    }
  }
}

test('fourteen landmarks hold four families, four bank animals, four river fish and two sleeping bosses', () => {
  const { world } = drill('blue_buff');
  assert.equal(ARENA_NEUTRAL_CAMPS.length, 14);
  assert.deepEqual(ARENA_WILDLIFE.filter(n => !n.parentId), ARENA_NEUTRAL_CAMPS);
  assert.equal(new Set(world.neutrals.map(n => n.id)).size, 22);
  assert.equal(world.neutrals.filter(n => n.alive).length, 20);
  for (const keeper of ARENA_NEUTRAL_CAMPS) {
    const children = world.neutrals.filter(n => n.parentId === keeper.id);
    assert.equal(children.length, families.includes(keeper.kind) ? 2 : 0);
    for (const c of children) {
      assert.equal(world.neutrals[c.parentIndex].id, keeper.id);
      assert.ok(c.r < keeper.r && c.hp < keeper.maxHp && c.name === '小' + keeper.name);
      const mirror = world.neutrals.find(n => n.x === WORLD_W - c.x && n.y === WORLD_H - c.y);
      assert.equal(mirror.kind, c.kind);
      assert.equal(mirror.firstDelay, c.firstDelay);
      assert.ok(distance(c, keeper) > keeper.r + c.r + 2 * HEAD_R);
      assert.ok(world.bushes.every(b => distance(c, b) > c.r + b.r));
    }
  }
});

test('the three attackers take turns with a single committed aim and leave an escape behind the pilot', () => {
  for (const team of [0, 1]) for (const kind of families) {
    const trial = drill(kind, team);
    const { world, pilot, keeper, members, young } = trial;
    const marks = new Set(), heard = [];
    let hp = pilot.hp, hits = 0;
    for (let tick = 0; tick < 170; tick++) {
      world.simulate(1 / 60);
      assertFooting(trial);
      const aiming = members.filter(n => n.strike?.remaining > 0);
      assert.ok(aiming.length <= 1);
      for (const c of aiming) {
        assert.equal(c.aggroTargetId, pilot.id);
        assert.ok(inWildStrike(c, pilot));
        if (c.parentId) assert.ok(distance(c, pilot) <= c.atkRange + .01);
        if (!marks.has(c.strike)) {
          marks.add(c.strike);
          heard.push(c);
        }
      }
      if (hp > pilot.hp) assert.equal(hp - pilot.hp, heard[hits++].atkDmg);
      hp = pilot.hp;
    }
    assert.equal(hits, 4);
    assert.deepEqual(heard.slice(0, 4), [keeper, young[0], keeper, young[1]]);
    assert.equal(pilot.maxHp - hp, 2 * keeper.atkDmg + young[0].atkDmg + young[1].atkDmg);
    // Walk out through the unguarded rear instead of phasing through the pack.
    const back = pilot.angle + Math.PI;
    pilot.input.angle = pilot.targetAngle = back;
    pilot.input.moveThrottle = pilot.moveThrottle = 1;
    for (let i = 0; i < 92; i++) {
      world.simulate(1 / 60);
      assertFooting(trial);
    }
    assert.ok(Math.hypot(pilot.x - keeper.homeX, pilot.y - keeper.homeY) > keeper.leashDist);
    assert.ok(members.every(n => !n.aggroTargetId));
  }
});

test('walking past a side perch never pulls a pack, shooting the young wakes the family and cover breaks pursuit', () => {
  for (const kind of families) for (const team of [0, 1]) {
    const { world, pilot, keeper, members, young } = drill(kind, team);
    const cub = young[1];
    const angle = kind === 'blue_buff' ? team * Math.PI - Math.PI / 3 : Math.atan2(cub.y - keeper.y, cub.x - keeper.x);
    const radius = alertRadius(keeper) + 14;
    Object.assign(pilot, { x: keeper.x + Math.cos(angle) * radius, y: keeper.y + Math.sin(angle) * radius });
    for (let i = 0; i < 65; i++) stepNeutrals(world, 1 / 60);
    assert.ok(distance(cub, pilot) < 115);
    assert.ok(members.every(n => !n.aggroTargetId && !n.strike && !offset(n)));
    damageNeutral(world, cub, 3, pilot.id);
    stepNeutrals(world, .02);
    assert.ok(members.every(n => n.aggroTargetId === pilot.id));
    assert.ok(keeper.hp === keeper.maxHp && !keeper.hunters?.size);
    assert.ok(world.neutrals.every(n => members.includes(n) || !n.aggroTargetId));
    world.bushes = [{ x: pilot.x, y: pilot.y, r: 60 }];
    pilot.brushExposed = false;
    for (let i = 0; i < 200; i++) stepNeutrals(world, 1 / 60);
    assert.ok(members.every(n => !n.aggroTargetId && !n.strike && offset(n) < .3));
    world.bushes = [];
    pilot.x = keeper.x + 390;
    pilot.y = keeper.y;
    world.obstacles = [];
    damageNeutral(world, keeper, 2, pilot.id);
    let answer = false;
    for (let i = 0; i < 160; i++) {
      stepNeutrals(world, 1 / 60);
      if (keeper.strike) answer = true;
      assert.ok(young.every(n => !n.strike), 'the little ones cannot snipe down the lane');
    }
    assert.ok(answer);
  }
});

test('the first young attacker can miss or be interrupted, and cannot deal damage after the warning disappears', () => {
  for (const kind of families) for (const action of ['sidestep', 'push', 'finish']) {
    const { world, pilot, young: [cub] } = drill(kind);
    for (let k = 0; k < 130 && !cub.strike; k++) world.simulate(1 / 60);
    const mark = cub.strike;
    assert.ok(mark?.remaining >= .4);
    const before = pilot.hp;
    if (action === 'sidestep') {
      const bearing = Math.atan2(pilot.y - cub.y, pilot.x - cub.x);
      pilot.targetAngle = pilot.input.angle = kind === 'blue_buff' ? bearing + Math.PI / 2 : pilot.angle + Math.PI;
      pilot.moveThrottle = pilot.input.moveThrottle = 1;
    } else {
      if (action === 'push') assert.ok(pushNeutral(world, cub, pilot, 95));
      else damageNeutral(world, cub, 999, pilot.id);
      assert.equal(cub.strike, null);
    }
    for (let k = 0; k < 32; k++) world.simulate(1 / 60);
    assert.equal(pilot.hp, before);
    if (action === 'sidestep') {
      assert.equal(cub.strike, mark);
      assert.ok(!inWildStrike(cub, pilot));
    }
  }
});

test('a full family is worth five solo or six shared with last hits, and only the adult awards a blessing', () => {
  for (const kind of families) for (const team of [0, 1]) for (let count = 1; count <= 5; count++) {
    const w = new SimulationWorld();
    const pilot = w.startSolo({ team, heroIdx: 3 });
    const allies = [pilot, ...w.mechs.filter(m => m.team === team && m !== pilot)];
    const keeper = w.neutrals.find(n => n.kind === kind);
    const young = w.neutrals.filter(n => n.parentId === keeper.id);
    const buff = kind === 'blue_buff' ? 'blueBuffTimer' : 'redBuffTimer';
    for (const [i, ally] of allies.entries()) Object.assign(ally, { x: keeper.x + 50 * i, y: keeper.y + 90 });
    for (const target of [young[0], keeper, young[1]]) {
      for (const ally of allies.slice(1, count)) damageNeutral(w, target, 1, ally.id);
      assert.ok(damageNeutral(w, target, 5000, pilot.id).killed);
      assert.ok(!damageNeutral(w, target, 5000, pilot.id).killed);
      assert.ok(allies.slice(1).every(m => !m[buff]));
      if (target === young[0]) {
        assert.ok(!pilot[buff]);
        assert.equal(earned(pilot), [0, 50, 40, 30, 24, 20][count]);
        assert.ok(leaveCampToAlly(keeper, allies[1]));
      } else if (target === keeper) {
        assert.ok(pilot[buff] > 20);
        pilot[buff] = 8;
      }
    }
    assert.equal(pilot[buff], 8);
    assert.equal(earned(pilot), [0, 500, 400, 300, 240, 200][count]);
    assert.ok(allies.slice(1, count).every(m => earned(m) === earned(pilot) / 2));
    assert.ok(allies.slice(count).every(m => earned(m) === 0));
    assert.equal(allies.reduce((sum, a) => sum + earned(a), 0), count === 1 ? 500 : 600);
  }
});

test('shared aggro does not share experience across targets, repeat a blessing or leak a hidden hunt', () => {
  for (const kind of families) {
    const w = new SimulationWorld();
    const pilot = w.startSolo({ team: 0, heroIdx: 3 });
    const ally = w.mechs.find(m => !m.team && m !== pilot);
    const rival = w.mechs.find(m => m.team);
    const keeper = w.neutrals.find(n => n.kind === kind);
    const [first, second] = w.neutrals.filter(n => n.parentId === keeper.id);
    w.hasSight = team => team === 0;
    for (const m of [pilot, ally, rival]) Object.assign(m, { x: keeper.x - 85, y: keeper.y, spawnProtectTimer: 0 });
    damageNeutral(w, second, 2, ally.id);
    damageNeutral(w, first, 999, pilot.id);
    const log = localBattleLog(w);
    const note = selectFieldNotes(log, pilot)[0];
    assert.equal(note.species, keeper.kind);
    assert.equal(note.event, '你击败了' + first.name);
    assert.equal(combatantName(log[0].target), first.name);
    assert.equal(w.battleLogs[1].length, 0);
    damageNeutral(w, keeper, 999, pilot.id);
    assert.equal(earned(pilot), 450);
    assert.equal(earned(ally), 0);
    assert.equal(w.battleLogs[1].length, 0);
    damageNeutral(w, second, 999, rival.id);
    assert.equal(earned(rival), 50);
    assert.ok(!rival.redBuffTimer && !rival.blueBuffTimer);
    assert.equal(earned(ally), 0);
    assert.equal(log.length, 3);
    assert.ok(log.every(r => validBattleEntry(r, 0)));
    assert.equal(selectFieldNotes(log, pilot).length, 1);
    const unknown = sceneForTeam(observedField(w, 1), 1).neutrals.find(n => n.id === first.id);
    assert.equal(unknown.parentId, keeper.id);
    assert.ok(unknown.obscured && !unknown.strike && !unknown.hp && !unknown.aggroTargetId);
  }
});

test('only the adult starts the clock, surviving young keep fighting and a fresh family leaves no blocker inside a hero', () => {
  for (const kind of families) for (const team of [0, 1]) {
    const trial = drill(kind, team);
    const { world, keeper, pilot, young: [first, second], members } = trial;
    damageNeutral(world, first, 999, pilot.id);
    pilot.x = 450;
    pilot.y = 2000;
    for (let i = 0; i < 400; i++) stepNeutrals(world, .1);
    assert.ok(!first.alive && second.alive && keeper.alive);
    Object.assign(pilot, { x: keeper.x + 90, y: keeper.y - 100 });
    damageNeutral(world, keeper, 999, pilot.id);
    assert.equal(keeper.respawnTimer, keeper.respawnCd);
    const hp = pilot.hp;
    for (let i = 0; i < 210; i++) stepNeutrals(world, 1 / 60);
    assert.ok(second.alive && pilot.hp < hp);
    damageNeutral(world, second, 999, pilot.id);
    assert.ok(keeper.respawnTimer < keeper.respawnCd - 3);
    pilot.x = first.homeX;
    pilot.y = first.homeY;
    stepNeutrals(world, keeper.respawnTimer - .01);
    assert.ok(members.every(c => !c.alive));
    stepNeutrals(world, .02);
    assertFooting(trial);
    for (const c of members) {
      assert.ok(c.alive && c.hp === c.maxHp && !offset(c));
      assert.ok(!c.hunters?.size && !c.pushTime && !c.strike && !c.dropTime);
    }
    assert.equal(earned(pilot), 500);
  }
});

test('a shared pull, wall shove and respawn under a survivor leave three separate bodies with clear paths home', () => {
  for (const kind of families) for (const team of [0, 1]) for (const effect of ['tug', 'shove', 'spawn']) {
    const trial = drill(kind, team);
    const { world, keeper, pilot, members, young: [child] } = trial;
    if (effect === 'spawn') {
      damageNeutral(world, keeper, 999, pilot.id);
      keeper.respawnTimer = .01;
      Object.assign(child, { x: keeper.x, y: keeper.y });
      stepNeutrals(world, 1 / 60);
      assert.ok(keeper.alive);
      assertFooting(trial);
    } else {
      const sign = team ? -1 : 1;
      Object.assign(pilot, { x: keeper.x + sign * 152, y: keeper.y });
      for (let tick = 0; tick < 300; tick++) {
        if (tick % 72 === 64) {
          for (const member of members) pushNeutral(world, member, pilot, effect === 'tug' ? -160 : 170, 280);
        }
        stepNeutrals(world, 1 / 60);
        assertFooting(trial);
      }
    }
    Object.assign(pilot, { x: 520, y: 2900 });
    for (let i = 0; i < 230; i++) {
      stepNeutrals(world, 1 / 60);
      assertFooting(trial);
    }
    assert.ok(members.every(n => offset(n) < .3 && !n.strike && !n.aggroTargetId));
  }
});

test('all twenty beasts can sidestep the first slam to either side without bumping a flanking youngster', () => {
  for (const team of [0, 1]) for (const side of [-1, 1]) for (const { idx } of HERO_ROSTER) {
    const { world, pilot, keeper, young } = drill('red_buff', team, idx);
    let armed;
    const { hp, angle } = pilot;
    for (let k = 0; k < 90; k++) {
      world.simulate(1 / 60);
      if (!keeper.strike) continue;
      armed ??= world.simTime;
      assert.ok(young.every(c => distance(c, pilot) > HEAD_R + c.r + 2));
      if (keeper.strike.remaining <= 0) break;
      if (world.simTime - armed >= .3) {
        pilot.input.moveThrottle = pilot.moveThrottle = 1;
        pilot.input.angle = pilot.targetAngle = angle + side * Math.PI / 2;
      }
    }
    assert.ok(keeper.strike?.remaining <= 0);
    assert.equal(pilot.hp, hp);
  }
});

test('a side perch does not extend assisted aim, but a deliberate shot can open the hunt from outside', () => {
  for (const kind of families) for (const team of [0, 1]) {
    const { world, pilot, keeper, young: [child] } = drill(kind, team, 1);
    world.soloAssist = true;
    const [x, y] = kind === 'blue_buff' ? [549, 1881] : [1719, 3051];
    Object.assign(pilot, { x: team ? WORLD_W - x : x, y: team ? WORLD_H - y : y });
    const { range, speed, wallPierce } = getBasicAttackConfig(pilot);
    const pick = () => selectBasicAim(world, pilot, range, speed, wallPierce).camp;
    assert.ok(distance(keeper, pilot) > keeper.leashDist);
    assert.ok(distance(child, pilot) < keeper.leashDist && world.hasSight(team, child));
    assert.equal(pick(), null);
    assert.ok(world.triggerBasicAttack(pilot, Math.atan2(child.y - pilot.y, child.x - pilot.x)));
    for (let i = 0; i < 37; i++) world.simulate(1 / 60);
    assert.ok(child.hp < child.maxHp && keeper.hp === keeper.maxHp);
    assert.equal(keeper.aggroTargetId, pilot.id);
    assert.equal(pick(), keeper);
  }
});

test('when the adult returns onto an occupied nest, the free side matches in the two team views', () => {
  for (const kind of families) {
    const poses = [0, 1].map(team => {
      const trial = drill(kind, team);
      const { world, keeper, pilot, young: [child] } = trial;
      damageNeutral(world, keeper, 999, pilot.id);
      keeper.respawnTimer = .01;
      Object.assign(child, { x: keeper.x, y: keeper.y });
      stepNeutrals(world, 1 / 60);
      assertFooting(trial);
      const scene = sceneForTeam(world, team);
      return scene.neutrals.find(n => n.id === keeper.id);
    });
    assert.ok(distance(...poses) < .01);
  }
});

test('a practice hint only mentions visible young and the blessing currently held from this species', () => {
  for (const kind of families) for (const team of [0, 1]) {
    const { world, pilot, keeper } = drill(kind, team);
    const hint = () => TrainingGround.prototype.drillHint.call({ world, camp: keeper }, pilot);
    const buff = kind === 'blue_buff' ? '回气加快' : '疾行生效';
    damageNeutral(world, keeper, 999, pilot.id);
    assert.equal(hint(), buff + ' · 留意幼兽');
    const sight = world.hasSight;
    world.hasSight = () => false;
    assert.equal(hint(), buff + ' · 无需拾取');
    world.hasSight = sight;
    pilot.blueBuffTimer = kind === 'red_buff' ? 10 : 0;
    pilot.redBuffTimer = kind === 'blue_buff' ? 10 : 0;
    assert.equal(hint(), '击败幼兽可得经验');
    world.hasSight = () => false;
    assert.equal(hint(), '归位再练');
  }
});

test('waiting for both fledglings before leaping clears their nest sooner with less damage', () => {
  const run = (team, leapAt) => {
    const { world, pilot, members, young } = drill('blue_buff', team, 6);
    let damage = 0;
    world.setBasicAttackHold(true, pilot);
    for (let tick = 0; tick < 600; tick++) {
      if (tick === leapAt) assert.ok(castPracticeSkill(world, 1));
      const before = pilot.hp;
      world.advanceFrame(1 / 60);
      damage += Math.max(0, before - pilot.hp);
      if (leapAt && tick === leapAt + 18) assert.ok(young.every(c => !c.alive));
      if (members.every(c => !c.alive)) {
        assert.equal(earned(pilot), 500);
        return { tick, damage };
      }
    }
    assert.fail('The thunder bull must be able to finish all three animals.');
  };
  for (const team of [0, 1]) {
    const early = run(team, 0);
    const patient = run(team, 60);
    assert.ok(patient.tick < early.tick && patient.damage < early.damage);
  }
});
