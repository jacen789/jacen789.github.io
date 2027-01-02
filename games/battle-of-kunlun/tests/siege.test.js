import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ARENA_BASES, ARENA_NEUTRAL_CAMPS, ARENA_OBSTACLES, ARENA_TURRETS, BEAST_SPACING, COMBAT_DEPTH_CONFIG, HEAD_R,
  HERO_ROSTER, MECH_BASE_SPEED, WORLD_W, WORLD_H, laneHalfWidth,
} from '../js/core/constants.js';
import { canSiegeFrom, lanePoint, laneProjection, onTowerRoad } from '../js/core/lanes.js';
import { shotEnd, shotOrigin } from '../js/core/skill-targeting.js';
import { lineBlockedByWalls, pointToSegmentDistSq } from '../js/core/math.js';
import { SimulationWorld } from '../js/engine/world.js';
import { damageMinion, deployFormation } from '../js/engine/minions.js';
import { battleGoal } from '../js/core/battle-guide.js';
import { isTankingTower, towerCover, siegeHint } from '../js/core/siege.js';
import { damageStructure, getTeamBase, getTeamTurret, stepStructuresAndNeutrals } from '../js/engine/objectives.js';
import { performBasicAttack, getBasicAttackConfig, selectBasicAim } from '../js/engine/basic-attack.js';
import { stepBarrageArrows, stepSwoops, queueSwoop } from '../js/engine/projectiles.js';
import { dropBlazeMine, detonateBlazeMine } from '../js/engine/hazards.js';
import { stepBeastSkills } from '../js/engine/beast-skills.js';
import { stepGroundSkills } from '../js/engine/ground-skills.js';
import { activateHeroSkill } from '../js/engine/skills.js';
import { assistPilot } from '../js/engine/solo-assist.js';
import { sceneForTeam } from '../js/render/team-view.js';

const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

test('the stone verge belongs only to its own lane, including both widened central approaches', () => {
  for (const tower of ARENA_TURRETS) {
    const { lane, team } = tower;
    const { along } = laneProjection(tower, lane, team);
    for (const ahead of [-160, -120, 0, 120, 170]) {
      const centre = lanePoint(lane, team, along + ahead);
      const verge = laneHalfWidth(lane, centre) + HEAD_R;
      for (const side of [-1, 1]) {
        const lastStep = lanePoint(lane, team, along + ahead, side * verge);
        const wild = lanePoint(lane, team, along + ahead, side * (verge + 1));
        assert.ok(onTowerRoad(tower, lastStep), tower.id);
        assert.ok(!onTowerRoad(tower, wild), tower.id);
        assert.equal(canSiegeFrom(tower, lastStep), distance(tower, lastStep) <= tower.attackRange, tower.id);
        assert.equal(canSiegeFrom(tower, wild), false, tower.id);
        assert.equal(canSiegeFrom(tower, wild, 'sniper_e'), false);
      }
    }
    for (const camp of ARENA_NEUTRAL_CAMPS) assert.equal(canSiegeFrom(tower, camp), false);
  }
});

test('both openings on each flank fit two beasts side by side, with a recessed screen and a choice of exits', () => {
  // The cliff road has two staggered gaps. Across the river the
  // second exit bends behind the grove, between the hook and the pass.
  const openings = [
    { path: [[324, 1360], [628, 1360]], back: 840, flanks: [1080, 1680] },
    { path: [[360, 2150], [537, 2150]], back: 787, flanks: [1750, 2510] },
    { path: [[1354, 230], [1354, 622]], back: 880, flanks: [1110, 1650], vertical: true },
    { path: [[2096, 310], [2096, 440], [2030, 554], [2030, 797]], back: 1110, flanks: [1775, 2530], vertical: true },
  ];
  const branches = [
    [[628, 1360], [606, 1134], [678, 1051], [830, 1027]],
    [[628, 1360], [740, 1501], [850, 1535], [877, 1767], [861, 1889]],
    [[537, 2150], [697, 1987], [861, 1889], [950, 1942], [1017, 2143], [1157, 2221], [1340, 2251]],
    [[537, 2150], [587, 2260], [670, 2450], [646, 2632], [758, 2690], [878, 2660]],
    [[1354, 622], [1115, 607], [1051, 698], [1027, 830]],
    [[1354, 622], [1528, 709], [1650, 790], [1772, 845], [2030, 797]],
    [[2030, 797], [1970, 871], [1854, 909], [1771, 1035], [1744, 1204], [1755, 1407], [1880, 1546]],
    [[2030, 797], [1965, 725], [2041, 553], [2146, 455], [2330, 492], [2350, 656], [2468, 793], [2641, 755]],
  ];
  for (const team of [0, 1]) {
    const view = ([x, y]) => team ? [WORLD_W - x, WORLD_H - y] : [x, y];
    const blocked = (a, b, pad = BEAST_SPACING / 2) =>
      lineBlockedByWalls(...view(a), ...view(b), ARENA_OBSTACLES, pad);
    const walk = path => {
      for (let i = 1; i < path.length; i++) assert.ok(!blocked(path[i - 1], path[i]), path[i].join('/'));
    };
    for (const { path, back, flanks, vertical } of openings) {
      const [x, y] = view(path[0]), [u, v] = view(path.at(-1));
      assert.ok(ARENA_TURRETS.every(s => distance(s, { x, y }) > s.attackRange + BEAST_SPACING / 2));
      assert.ok(ARENA_NEUTRAL_CAMPS.every(c => distance(c, { x: u, y: v }) > c.r + BEAST_SPACING));
      for (const shift of [-BEAST_SPACING / 2, BEAST_SPACING / 2]) {
        walk(path.map(([x, y]) => vertical ? [x + shift, y] : [x, y + shift]));
      }
      const across = (a, b) => vertical ? [b, a] : [a, b];
      assert.ok(blocked(path.at(-1), across(back, path.at(-1)[vertical ? 0 : 1])));
      for (const flank of flanks) assert.ok(blocked(across(path[0][vertical ? 1 : 0], flank), across(back, flank), 0));
    }
    for (const path of branches) walk(path);
  }
});

test('no legal foot position behind a ridge sits inside a firing circle', () => {
  const w = new SimulationWorld();
  w.startSolo();
  w.minions = [];
  deployFormation(w, 0, 150);
  const feet = Math.min(HEAD_R, ...w.minions.map(m => m.r));
  for (const s of [...ARENA_TURRETS, ...ARENA_BASES]) {
    for (const wall of ARENA_OBSTACLES) {
      const { x1, y1, x2, y2, r } = wall;
      // A ray crossing any disk of the capsule misses that disk's centre
      // by at most r. A tangent minimises both the distance to the
      // projection and the extra travel needed to clear the far side.
      const d2 = pointToSegmentDistSq(s.x, s.y, x1, y1, x2, y2);
      const rim = Math.sqrt(d2 - r * r) + Math.sqrt((r + feet) ** 2 - r * r);
      assert.ok(rim > s.attackRange, `${s.id} behind wall ${wall.id} at ${rim}`);
    }
  }
});

function setup(heroIdx, team = 1, wave = true) {
  const w = new SimulationWorld();
  const me = w.startSolo({ heroIdx, team, assist: true, aiEnabled: false });
  const tower = getTeamTurret(w, 1 - team, team ? 'top' : 'bottom');
  const ally = w.mechs.find(m => m !== me && m.team === team);
  w.mechs = [me];
  w.structures = [tower];
  w.minions = [];
  w.nextWave = Infinity;
  if (wave) deployFormation(w, team, laneProjection(tower, tower.lane, team).along - 120, tower.lane);
  w.neutrals = [];
  const sign = team ? 1 : -1;
  const wild = { x: tower.x + 185 * sign, y: tower.y };
  const stone = { x: tower.x, y: tower.y + 185 * sign };
  Object.assign(me, wild, { spawnProtectTimer: 0, targetAngle: .71 });
  return { w, me, tower, sign, wild, stone, ally };
}

test('a scout can see behind rock without lending a tower a shot or its attackers cover', () => {
  for (const team of [0, 1]) {
    const { w, tower, me, ally, stone, sign } = setup(1, team, false);
    const y = tower.y + sign * 90;
    Object.assign(me, stone);
    w.obstacles = [{ x1: tower.x - 115, y1: y, x2: tower.x + 115, y2: y, r: 24 }];
    tower.tankId = me.id;
    assert.equal(isTankingTower(w, tower), false);
    w.minions = [{ ...stone, alive: true, team }];
    assert.equal(towerCover(w, tower), null);
    w.minions = [];
    assert.equal(w.hasSight(tower.team, me), false);
    w.mechs.push(Object.assign(ally, { x: me.x + 170, y: me.y, team: tower.team }));
    assert.equal(w.hasSight(tower.team, me), true);
    const hp = me.hp;
    for (let i = 0; i < 60; i++) stepStructuresAndNeutrals(w, 1 / 60);
    assert.equal(tower.lockedTargetId, null);
    assert.equal(me.hp, hp);
    w.obstacles = [];
    stepStructuresAndNeutrals(w, 1 / 60);
    assert.equal(tower.lockedTargetId, me.id);
    assert.equal(me.hp, hp);
    for (let i = 0; i < 60; i++) stepStructuresAndNeutrals(w, 1 / 60);
    assert.ok(me.hp < hp);
  }
});

function advance(w, seconds = 1) {
  for (let i = 0; i < seconds * 60; i++) {
    stepBarrageArrows(w, 1 / 60);
    stepSwoops(w, 1 / 60);
    stepGroundSkills(w, 1 / 60);
    stepBeastSkills(w, 1 / 60);
  }
}

test('every beast needs the lane for basic attacks, including manual melee, assisted fire and wall-piercing arrows', () => {
  for (const hero of HERO_ROSTER) for (const side of [0, 1]) {
    const { w, me, tower, sign, stone } = setup(hero.idx, side);
    const { range, speed, wallPierce } = getBasicAttackConfig(me);
    const pick = () => selectBasicAim(w, me, range, speed, wallPierce).angle;
    assert.equal(pick(), .71);
    assistPilot(w, me, .02);
    assert.equal(me.attackCd, 0, hero.name);
    me.attackCombo = 2;
    assert.ok(performBasicAttack(w, me, sign > 0 ? Math.PI : 0));
    // Crossing the verge after release must not smuggle an arrow onto the lane.
    Object.assign(me, stone);
    advance(w);
    assert.equal(tower.hp, tower.maxHp, hero.name);
    assert.equal(me.siegeDamage || 0, 0);
    assert.equal(me.starCharge || 0, 0);
    assert.equal(tower.underAttackCd || 0, 0);
    assert.equal(pick(), -sign * Math.PI / 2);
    me.attackCd = 0;
    assert.ok(performBasicAttack(w, me));
    advance(w);
    assert.ok(tower.hp < tower.maxHp, hero.name);
  }
});

test('tower checks follow the original shot, rock, stream, blast, quills and trap through a sidestep', () => {
  for (const [heroIdx, slot] of [[8, -1], [10, 0], [4, 0], [5, 0], [11, 2], [5, -2]]) {
    for (const fromRoad of [true, false]) {
      const { w, me, tower, wild, stone } = setup(heroIdx);
      const start = fromRoad ? stone : wild;
      const end = fromRoad ? wild : stone;
      if (heroIdx === 10 && !fromRoad) {
        // The manually aimed rock lands at full range through a wall.
        start.x = tower.x + 450;
      }
      Object.assign(me, start);
      const aim = Math.atan2(tower.y - me.y, tower.x - me.x);
      if (slot === -2) dropBlazeMine(w, tower, me.id);
      else if (slot === -1) assert.ok(performBasicAttack(w, me, aim));
      else assert.ok(activateHeroSkill(w, me, slot, aim));
      Object.assign(me, end);
      if (slot === -2) detonateBlazeMine(w, w.blazeZones.pop());
      advance(w);
      assert.equal(tower.hp < tower.maxHp, fromRoad, [heroIdx, slot, fromRoad].join('/'));
    }
  }
});

test('only the eagle’s ultimate can siege beyond a ridge with a wave present', () => {
  for (const team of [0, 1]) for (const slot of [0, 2]) {
    const { w, me, tower, sign } = setup(1, team);
    me.x = tower.x + sign * 452;
    assert.ok(lineBlockedByWalls(me.x, me.y, tower.x, tower.y, w.obstacles));
    assert.equal(damageStructure(w, tower, 90, me.id, { wallPierce: true }).dmg, 0);
    const angle = sign > 0 ? Math.PI : 0;
    assert.ok(performBasicAttack(w, me, angle));
    advance(w);
    assert.equal(tower.hp, tower.maxHp);
    assert.ok(activateHeroSkill(w, me, slot, angle));
    if (slot === 2) queueSwoop(w, me);
    advance(w);
    assert.equal(tower.hp < tower.maxHp, slot === 2, 'skill ' + slot);
  }
});

test('all twenty basic attacks respect the lock circle even with an escort, on both sides', () => {
  for (const { idx, name } of HERO_ROSTER) for (const side of [0, 1]) {
    const { w, me, tower, sign } = setup(idx, side);
    const y = tower.y + sign * (tower.attackRange + 1);
    Object.assign(me, { x: tower.x, y, attackCombo: 2, spellbladeTimer: 2 });
    assert.equal(towerCover(w, tower), 'wave');
    assert.equal(canSiegeFrom(tower, me), false);
    assert.equal(selectBasicAim(w, me, 1000).angle, .71);
    assistPilot(w, me, .01);
    assert.equal(me.attackCd, 0, name);
    assert.ok(performBasicAttack(w, me, -sign * Math.PI / 2));
    me.y -= 2 * sign;
    advance(w);
    assert.equal(tower.hp, tower.maxHp, name);
    assert.equal(tower.underAttackCd, 0);
    assert.equal(me.starCharge || 0, 0);
    me.y += sign;
    assert.equal(canSiegeFrom(tower, me), true);
    assert.equal(selectBasicAim(w, me, 1000).angle, -sign * Math.PI / 2);
  }
});

test('[slow] across all sixty skills only Long Rainbow can hurt a tower without ever entering its circle', () => {
  for (const { idx, name } of HERO_ROSTER) for (const slot of [0, 1, 2]) {
    const { w, me, tower, sign } = setup(idx, slot % 2);
    w.practice = { scene: 'siege' };
    w.soloAssist = false;
    const aim = -sign * Math.PI / 2;
    Object.assign(me, { x: tower.x, y: tower.y + sign * (tower.attackRange + 42),
      angle: aim, targetAngle: aim, moveThrottle: 0 });
    for (const guard of w.minions) guard.cooldown = Infinity;
    assert.equal(towerCover(w, tower), 'wave');
    assert.ok(activateHeroSkill(w, me, slot, aim), name);
    // Charges and leaps must be allowed to move the caster into real danger.
    let entered = false;
    for (let frame = 0; frame < 24 * 7 && !tower.destroyed; frame++) {
      w.simulate(1 / 24);
      entered ||= distance(me, tower) <= tower.attackRange;
      if (!entered && me.siegeDamage) break;
    }
    const exception = idx === 1 && slot === 2;
    assert.equal(!entered && me.siegeDamage > 0, exception, name + ' slot ' + slot);
  }
});

test('clearing a wave interrupts active beams, mines, salvos and heat until the tower actually hits back', () => {
  for (const idx of [1, 5, 8, 13]) for (const team of [0, 1]) {
    const { w, me, tower, sign } = setup(idx, team);
    w.practice = { scene: 'siege' };
    w.soloAssist = false;
    const aim = -sign * Math.PI / 2;
    Object.assign(me, { x: tower.x, y: tower.y + sign * (idx === 1 ? 350 : 145),
      angle: aim, targetAngle: aim, moveThrottle: 0 });
    assert.ok(activateHeroSkill(w, me, 2, aim));
    for (let frame = 0; frame < 90; frame++) w.simulate(1 / 60);
    const dealt = me.siegeDamage;
    assert.ok(dealt > 0);
    for (const soldier of w.minions) damageMinion(w, soldier, 1000, tower.team);
    assert.equal(towerCover(w, tower), null);
    let tookHit = false;
    for (let frame = 0; frame < 270 && !me.dead; frame++) {
      w.simulate(1 / 60);
      tookHit ||= tower.tankId === me.id;
      if (!tookHit) assert.equal(me.siegeDamage, dealt);
    }
    assert.equal(tookHit, idx !== 1);
    assert.equal(me.siegeDamage > dealt, idx !== 1);
  }
});

test('the first warning can be dodged, but the last beast taking fire must stay targetable', () => {
  for (const team of [0, 1]) {
    const { w, me, ally, tower, sign, stone } = setup(8, team, false);
    Object.assign(me, stone);
    assert.equal(towerCover(w, tower), null);
    assert.match(siegeHint(w, tower, me), /等兵/);
    const hit = () => damageStructure(w, tower, 100, me.id).dmg;
    for (let attempt = 0; attempt < 4; attempt++) {
      Object.assign(me, stone);
      stepStructuresAndNeutrals(w, .03);
      assert.equal(tower.lockedTargetId, me.id);
      assert.equal(hit(), 0);
      assert.equal(selectBasicAim(w, me, 450).angle, .71);
      me.y = tower.y + sign * (tower.attackRange + 1);
      stepStructuresAndNeutrals(w, .08);
    }
    assert.equal(me.hp, me.maxHp);
    assert.equal(tower.hp, tower.maxHp);
    assert.equal(tower.underAttackCd, 0);
    Object.assign(ally, { x: tower.x + sign * 85, y: tower.y + sign * 75, shieldTimer: 2,
      spawnProtectTimer: 0, shieldCharges: 1 });
    w.mechs.push(ally);
    stepStructuresAndNeutrals(w, .02);
    assert.equal(tower.lockedTargetId, ally.id);
    assert.equal(towerCover(w, tower), null);
    stepStructuresAndNeutrals(w, tower.atkCd);
    assert.equal(ally.shieldCharges, 0);
    assert.equal(ally.hp, ally.maxHp);
    assert.ok(isTankingTower(w, tower));
    assert.equal(towerCover(w, tower), 'hero');
    assert.equal(hit(), 0, 'a tank is not a range extension');
    Object.assign(me, stone);
    assert.ok(hit() > 0);
    const hp = tower.hp;
    assert.ok(performBasicAttack(w, me, -sign * Math.PI / 2));
    const hold = ally.y;
    ally.y = tower.y + sign * (tower.attackRange + 10);
    advance(w);
    assert.equal(tower.hp, hp, 'the tank left while the shot was travelling');
    assert.equal(hit(), 0);
    stepStructuresAndNeutrals(w, .05);
    ally.y = hold;
    assert.equal(hit(), 0, 'the same tank cannot return on the last hit');
    stepStructuresAndNeutrals(w, tower.atkCd);
    assert.equal(tower.tankId, ally.id);
    for (const changes of [{ ghostTimer: 1 }, { spawnProtectTimer: 1 }, { dead: true }, { hp: 0 }]) {
      const start = { ...ally };
      Object.assign(ally, changes);
      assert.equal(hit(), 0);
      Object.assign(ally, start);
    }
  }
});

test('the eagle cannot chip an empty tower, and even a cross-map beam needs cover at impact', () => {
  for (const team of [0, 1]) for (const slot of [0, 2]) {
    for (const state of ['empty', 'lost', 'held']) {
      const { w, me, tower, sign } = setup(1, team, state !== 'empty');
      me.x = tower.x + sign * 451;
      assert.ok(activateHeroSkill(w, me, slot, sign > 0 ? Math.PI : 0));
      if (slot === 2) queueSwoop(w, me);
      if (state === 'lost') for (const soldier of w.minions) soldier.alive = false;
      advance(w);
      assert.equal(tower.hp < tower.maxHp, slot === 2 && state === 'held', [team, slot, state].join('/'));
      if (tower.hp === tower.maxHp) {
        assert.equal(tower.underAttackCd, 0);
        assert.equal(me.siegeDamage || 0, 0);
      }
    }
  }
});

test('a stream, mine, heat, quills and returning bolts cannot be planted outside to bypass the ring', () => {
  for (const team of [0, 1]) {
    for (const [idx, slot] of [[4, 0], [5, 0], [5, -2], [10, 0], [11, 0], [11, 2], [12, 0], [13, 0], [13, 2], [15, 2]]) {
      const { w, me, tower, sign, stone } = setup(idx, team);
      Object.assign(me, { x: tower.x, y: tower.y + sign * (tower.attackRange + 5) });
      if (slot === -2) dropBlazeMine(w, tower, me.id);
      else assert.ok(activateHeroSkill(w, me, slot, -sign * Math.PI / 2));
      Object.assign(me, stone);
      if (slot === -2) detonateBlazeMine(w, w.blazeZones.pop());
      advance(w, 4);
      assert.equal(tower.hp, tower.maxHp, [team, idx, slot].join('/'));
    }
  }
});


test('[slow] follow and bots wait for a real wave on all three roads, advance, then withdraw when it disappears', () => {
  for (const aiEnabled of [false, true]) for (const team of [0, 1]) {
    for (const [lane, heroIdx] of [['mid', 1], ['top', 2], ['bottom', 19]]) {
      const w = new SimulationWorld();
      const me = w.startSolo({ heroIdx, team, assist: true, aiEnabled });
      if (!aiEnabled) w.toggleFollow();
      const tower = getTeamTurret(w, 1 - team, lane);
      const rim = laneProjection(tower, lane, team).along - tower.attackRange;
      // Use a single drill seat so another unit cannot volunteer to tank.
      w.practice = { scene: 'siege' };
      w.mechs = [me];
      w.neutrals = [];
      w.minions = [];
      w.nextWave = Infinity;
      Object.assign(me, lanePoint(lane, team, rim - 190), { lane, spawnProtectTimer: 0 });
      me.angle = me.targetAngle = Math.atan2(tower.y - me.y, tower.x - me.x);
      const outside = () => distance(me, tower) > tower.attackRange;
      const label = [lane, team, aiEnabled].join('/');
      let wave = false;
      for (let frame = 0; frame < 180; frame++) {
        if (frame === 60) deployFormation(w, team, rim - 145, lane);
        w.simulate(1 / 30);
        wave ||= towerCover(w, tower) === 'wave';
        if (!wave) {
          assert.ok(outside(), label);
          assert.equal(tower.hp, tower.maxHp);
        }
      }
      assert.equal(outside(), false, label);
      assert.ok(me.siegeDamage > 0, label);
      assert.equal(me.hp, me.maxHp, label);
      const before = tower.hp;
      w.minions.length = 0;
      for (let frame = 0; frame < 60; frame++) w.simulate(1 / 30);
      assert.ok(outside(), label);
      assert.equal(tower.hp, before, label);
      assert.equal(tower.lockedTargetId, null, label);
      if (!aiEnabled) {
        me.moveThrottle = 1;
        assert.equal(assistPilot(w, me, 1 / 30), null, 'the stick takes priority over waiting');
      }
    }
  }
});

test('the approach cue teaches even the eagle to enter with the wave and reserves its exception for the wild', () => {
  const { w, me, tower, sign, wild } = setup(1, 0);
  Object.assign(me, { x: tower.x, y: tower.y + sign * (tower.attackRange + 48) });
  assert.match(siegeHint(w, tower, me), /跟兵进圈/);
  Object.assign(me, wild);
  assert.match(siegeHint(w, tower, me), /猎影/);
  me.skillCooldowns[2] = 4;
  assert.match(siegeHint(w, tower, me), /石路/);
});

test('the eagle’s basic preview stops at the tower, but its piercing feather can hit a defender behind it', () => {
  for (const team of [0, 1]) {
    const { w, me, ally: defender, tower, sign } = setup(1, team, false);
    const angle = -sign * Math.PI / 2;
    Object.assign(me, { x: tower.x, y: tower.y + sign * (tower.attackRange + 3) });
    Object.assign(defender, { x: tower.x, y: tower.y - sign * 125, team: tower.team,
      lastSpeed: 0, spawnProtectTimer: 0, shieldTimer: 0, shieldCharges: 0 });
    w.mechs.push(defender);
    const hp = defender.hp;
    const cfg = getBasicAttackConfig(me);
    const start = shotOrigin(me, angle, true);
    const end = shotEnd(w, start, angle, cfg.range, cfg.radius, true, 12, team);
    assert.equal(end.obstacle, tower);
    assert.ok(Math.abs(distance(tower, end) - tower.r - cfg.radius) < .001);
    assert.ok(performBasicAttack(w, me, angle));
    advance(w);
    assert.equal(defender.hp, hp);
    assert.ok(activateHeroSkill(w, me, 0, angle));
    advance(w);
    assert.ok(defender.hp < hp);
    assert.equal(tower.hp, tower.maxHp);
    tower.destroyed = true;
    assert.equal(shotEnd(w, start, angle, cfg.range, cfg.radius, true, 12, team).hit, false);
  }
});

test('the live score gives a four-character cue and stops pointing into an empty tower', () => {
  for (const team of [0, 1]) {
    const { w, me, tower, sign } = setup(1, team);
    const { along } = laneProjection(tower, tower.lane, team);
    const approach = offset => Object.assign(me, lanePoint(tower.lane, team, along - tower.attackRange - offset));
    approach(120);
    const check = () => battleGoal(w.structures, me, w);
    const wave = w.minions;
    w.minions = [];
    assert.equal(check().label, '等兵进圈');
    assert.equal(check().wait, true);
    approach(-12);
    assert.equal(check().label, '退圈等兵');
    assert.equal(check().wait, true);
    approach(120);
    w.minions = wave;
    assert.equal(check().wait, false);
    assert.equal(check().label, '跟兵进圈');
    for (const soldiers of [wave, []]) for (const offset of [0, 170]) {
      w.minions = soldiers;
      me.x = tower.x + sign * offset;
      for (const locked of [null, me.id]) for (const heat of [0, 2]) {
        Object.assign(tower, { lockedTargetId: locked, targetHeatStacks: heat });
        assert.ok(siegeHint(w, tower, me).length <= 4);
      }
    }
  }
});

test('uncontested siege holds a steady shot until a warning, defender, lock or wave loss calls for movement', () => {
  for (const team of [0, 1]) for (const kind of ['local', 'bot']) {
    const w = new SimulationWorld();
    const me = w.startSolo({ heroIdx: 1, team, aiEnabled: true });
    const defender = w.mechs.find(m => m.team !== team);
    const tower = getTeamTurret(w, 1 - team, team ? 'top' : 'bottom');
    const sign = team ? 1 : -1;
    w.mechs = [me];
    w.neutrals = [];
    w.minions = [];
    deployFormation(w, team, laneProjection(tower, tower.lane, team).along - 120, tower.lane);
    Object.assign(me, { kind, lane: tower.lane, x: tower.x, y: tower.y + sign * 232, spawnProtectTimer: 0 });
    const aim = Math.atan2(tower.y - me.y, tower.x - me.x);
    const plan = () => w.ai.decideForMech(w, me);
    for (const facing of [aim, aim + Math.PI, aim - 1]) {
      me.angle = facing;
      const hold = plan();
      assert.equal(hold.attack, true);
      assert.equal(hold.throttle, 0);
      assert.ok(Math.cos(hold.angle - aim) > .9999);
    }
    w.groundMarks = [{ x: me.x, y: me.y, team: tower.team, radius: 90 }];
    assert.equal(plan().throttle, 1);
    w.groundMarks.length = 0;
    Object.assign(defender, { x: me.x, y: me.y - sign * 130, spawnProtectTimer: 0 });
    w.mechs.push(defender);
    assert.equal(plan().throttle, 1);
    w.mechs.pop();
    tower.lockedTargetId = me.id;
    assert.equal(plan().throttle, 1);
    tower.lockedTargetId = null;
    assert.equal(plan().throttle, 0);
    w.minions.length = 0;
    assert.equal(plan().attack, false);
    assert.equal(plan().throttle, 1);
  }
});

test('[slow] automatic retreats escape all three tower rings and even a simultaneous jade lock', () => {
  // Start at either side of the outer tower or behind a later line.
  const origins = [
    [2239, 1539, 0], [2137, 1463, 0], [2135, 1351, 0],
    [2403, 975, 1], [2776, 602, 2], [2776, 602, 2, true],
  ];
  for (const [x, y, fallen, overlap] of origins) {
    for (const team of [0, 1]) for (const mode of ['follow', 'ai', 'bot']) {
      const w = new SimulationWorld();
      const me = w.startSolo({ heroIdx: 2, team, assist: true, aiEnabled: mode === 'ai' });
      w.practice = { scene: 'siege' };
      w.mechs = [me];
      w.minions = [];
      w.neutrals = [];
      w.nextWave = Infinity;
      if (mode === 'follow') w.toggleFollow();
      if (mode === 'bot') me.kind = 'bot';
      for (let i = 0; i < fallen; i++) Object.assign(getTeamTurret(w, 1 - team), { hp: 0, destroyed: true });
      if (overlap) {
        // The new defence lines are separate. Also reproduce the old
        // double lock explicitly to keep testing the harder escape.
        const jade = w.structures.find(s => s.team !== team && s.kind === 'base');
        Object.assign(jade, team ? { x: 530, y: 3080 } : { x: 3070, y: 520 });
      }
      const tower = getTeamTurret(w, 1 - team);
      Object.assign(me, { x: team ? WORLD_W - x : x, y: team ? WORLD_H - y : y, lane: 'mid',
        spawnProtectTimer: 0, skillCooldowns: [99, 99, 99] });
      me.angle = me.targetAngle = Math.atan2(tower.y - me.y, tower.x - me.x);
      const enemy = w.structures.filter(s => !s.destroyed && s.team !== team);
      const threats = () => enemy.filter(s => distance(s, me) <= s.attackRange);
      const initial = threats();
      const label = [x, y, team, mode, overlap ? 'overlap' : 'normal'].join('/');
      assert.equal(initial.length, overlap ? 2 : 1, label);
      let clear = false;
      for (let n = 0; n < 24 * 4; n++) {
        const { x: px, y: py } = me;
        w.simulate(1 / 24);
        assert.equal(lineBlockedByWalls(px, py, me.x, me.y, w.obstacles, HEAD_R - .5), false, label);
        const live = threats();
        assert.ok(live.every(s => initial.includes(s)), label);
        if (!live.length) clear = true;
        if (clear) assert.equal(live.length, 0, label);
        assert.equal(me.dead, false, label);
      }
      assert.equal(clear, true, label);
    }
  }
});

test('each fireball hits its direct target once and still splashes its neighbours', () => {
  for (const team of [0, 1]) for (const kind of ['tower', 'minion', 'camp', 'protected']) {
    const { w, me, tower, sign } = setup(5, team, kind !== 'protected');
    Object.assign(me, { x: tower.x, y: tower.y + sign * 168, coreMod: 1, spawnProtectTimer: 0 });
    deployFormation(w, 1 - team, 620, tower.lane);
    // Both 27-damage impacts must be measurable. A back-line thrower
    // cannot survive them, so place the two guards at the test points.
    const [soldier, near, far] = w.minions.slice(-5);
    const camp = { ...ARENA_NEUTRAL_CAMPS[0], alive: true };
    const target = kind === 'minion' ? soldier : kind === 'camp' ? camp : tower;
    Object.assign(near, { x: tower.x + sign * 76, y: tower.y + sign * 32 });
    if (target !== tower) w.structures = [];
    if (target === camp) w.neutrals = [camp];
    Object.assign(target, { x: tower.x, y: tower.y, hp: 300, maxHp: 300 });
    const adjacent = near.hp, distant = far.hp;
    assert.ok(activateHeroSkill(w, me, 0, -sign * Math.PI / 2));
    assert.deepEqual(w.barrageArrows.map(a => a.dmg), [27, 27]);
    for (let n = 0; n < 24 && w.barrageArrows.length; n++) stepBarrageArrows(w, 1 / 24);
    assert.equal(300 - target.hp, kind === 'protected' ? 0 : 54, kind);
    assert.equal(adjacent - near.hp, 54, kind);
    assert.equal(far.hp, distant);
  }
});

test('the tower actually firing takes precedence over the route and two locks give one exit cue', () => {
  for (const team of [0, 1]) {
    const w = new SimulationWorld();
    const me = w.startSolo({ heroIdx: 1, team });
    const [outer, inner] = w.structures.filter(s => s.team !== team && s.lane === 'mid');
    const check = () => {
      const field = sceneForTeam(w, team);
      return battleGoal(field.structures, field.mechs.find(m => m.id === me.id), field);
    };
    Object.assign(me, { x: (inner.x + outer.x) / 2, y: (inner.y + outer.y) / 2 });
    assert.equal(check().target.id, outer.id);
    inner.lockedTargetId = me.id;
    assert.equal(check().target.id, inner.id);
    assert.equal(check().label, '红线锁定');
    assert.equal(check().wait, true);
    outer.lockedTargetId = me.id;
    assert.equal(check().label, '退出夹击');
    outer.destroyed = true;
    inner.targetHeatStacks = 1;
    assert.equal(check().label, '立刻退圈');
    inner.lockedTargetId = null;
    assert.equal(check().label, '等兵进圈');
  }
});

test('a flank behind intact towers does not cross the outer ring or turn back into the inner ring', () => {
  for (const team of [0, 1]) for (const mode of ['follow', 'ai', 'bot']) {
    const w = new SimulationWorld();
    const me = w.startSolo({ heroIdx: 2, team, assist: true, aiEnabled: mode === 'ai' });
    w.practice = { scene: 'siege' };
    w.mechs = [me];
    w.minions = [];
    w.neutrals = [];
    w.nextWave = Infinity;
    if (mode === 'follow') w.toggleFollow();
    if (mode === 'bot') me.kind = 'bot';
    const [outer, inner] = w.structures.filter(s => s.team !== team && s.lane === 'mid');
    const sign = team ? 1 : -1;
    Object.assign(me, { lane: 'mid', x: inner.x + 82 * sign, y: inner.y,
      spawnProtectTimer: 0, skillCooldowns: [99, 99, 99] });
    me.angle = me.targetAngle = team ? Math.PI : 0;
    let last = null, safe = false;
    for (let n = 0; n < 24 * 5; n++) {
      const { x, y } = me;
      w.simulate(1 / 24);
      assert.ok(distance(me, outer) > outer.attackRange);
      if (safe) assert.ok(distance(me, inner) > inner.attackRange);
      safe ||= distance(me, inner) > inner.attackRange;
      if (Math.hypot(me.x - x, me.y - y) <= 1) continue;
      const angle = Math.atan2(me.y - y, me.x - x);
      if (last != null) assert.ok(Math.cos(angle - last) >= -.88, 'reversed on the rim');
      last = angle;
    }
    assert.ok(safe && !me.dead);
    assert.equal(outer.hp, outer.maxHp);
    // When the lane finally opens the wait must not persist.
    Object.assign(outer, { hp: 0, destroyed: true });
    deployFormation(w, team, laneProjection(inner, 'mid', team).along - 140, 'mid');
    // Waiting on the wave's side now leaves a longer walk between
    // defences. Check the departure as well as time to the first hit.
    const start = distance(me, inner);
    const travel = Math.max(0, start - inner.attackRange) / MECH_BASE_SPEED;
    for (let n = 0; n < 24 * (travel + .85) && !me.siegeDamage; n++) {
      w.simulate(1 / 24);
      if (n === 11 && !me.siegeDamage) assert.ok(distance(me, inner) < start - 36);
    }
    assert.ok(me.siegeDamage > 0, [mode, team].join('/'));
  }
});

function startLaneApproach(team, mode, heroIdx, lane, x, y) {
  const w = new SimulationWorld();
  const me = w.startSolo({ heroIdx, team, assist: true, aiEnabled: mode === 'ai' });
  if (mode === 'follow') w.toggleFollow();
  if (mode === 'bot') me.kind = 'bot';
  const teammate = w.mechs.find(m => m !== me && m.team === team);
  // Isolate normal movement, without a portal, rush, enemy or extra wave.
  w.practice = { scene: 'siege' };
  w.mechs = [me];
  w.minions = [];
  w.neutrals = [];
  w.portals = [];
  w.nextWave = Infinity;
  Object.assign(me, { lane, x: team ? x : WORLD_W - x, y: team ? y : WORLD_H - y,
    skillCooldowns: [99, 99, 99], spawnProtectTimer: 0 });
  me.targetAngle = me.angle = team ? 2.5 : 2.5 - Math.PI;
  const tower = getTeamTurret(w, 1 - team, lane);
  const guns = w.structures.filter(s => s.team !== team && !s.destroyed);
  return { w, me, tower, guns, teammate };
}

test('returning from the other jungle reaches the chosen wave without waiting beneath an unrelated tower', () => {
  for (const team of [0, 1]) for (const mode of ['bot', 'ai']) {
    const lane = team ? 'top' : 'bottom';
    const { w, me, tower, guns } = startLaneApproach(team, mode, 18, lane, 1739, 2765);
    for (let i = 0; i < 24 * 21; i++) {
      const { x, y } = me;
      w.simulate(1 / 24);
      assert.ok(guns.every(s => distance(me, s) > s.attackRange));
      assert.ok(!lineBlockedByWalls(x, y, me.x, me.y, w.obstacles, HEAD_R - .5));
    }
    assert.ok(distance(me, tower) < tower.attackRange + 70);
    assert.ok(!me.siegeDamage);
    deployFormation(w, team, laneProjection(tower, lane, team).along - 140, lane);
    for (let i = 0; i < 24 * 4 && !me.siegeDamage; i++) w.simulate(1 / 24);
    assert.ok(me.siegeDamage > 0);
  }
});

test('the approach around a ridge and the retreat to firing distance both respect the next gun', () => {
  for (const team of [0, 1]) for (const mode of ['follow', 'ai', 'bot']) {
    for (const [hero, x, y] of [[2, 1110, 2050], [10, 1055, 1785]]) {
      const { w, me, tower, guns } = startLaneApproach(team, mode, hero, 'mid', x, y);
      me.angle = me.targetAngle = Math.atan2(tower.y - me.y, tower.x - me.x);
      deployFormation(w, team, laneProjection(tower, tower.lane, team).along - 140, tower.lane);
      for (let i = 0; i < 24 * 5; i++) {
        w.simulate(1 / 24);
        assert.ok(guns.every(s => s === tower || distance(me, s) > s.attackRange));
      }
      assert.ok(me.siegeDamage > 0 && tower.hp < tower.maxHp);
    }
  }
});

test('holding fire and countering the first tower hit produces the same close finish across frame rates', () => {
  for (const team of [0, 1]) {
    const damage = [];
    for (const rate of [20, 24, 30, 60, 120]) {
      const { w, me, tower, sign } = setup(8, team, false);
      w.practice = { scene: 'siege' };
      w.soloAssist = false;
      const aim = -sign * Math.PI / 2;
      Object.assign(me, { x: tower.x, y: tower.y + sign * 225, angle: aim, targetAngle: aim, moveThrottle: 0 });
      w.setBasicAttackHold(true, me, aim);
      let fired = false;
      for (let frame = 0; frame < 7 * rate && !me.dead; frame++) {
        if (!fired && towerCover(w, tower)) {
          assert.equal(towerCover(w, tower), 'hero');
          assert.ok(me.hp < me.maxHp);
          fired = activateHeroSkill(w, me, 2, aim);
        }
        if (!fired) assert.equal(tower.hp, tower.maxHp);
        w.advanceFrame(1 / rate);
      }
      assert.ok(fired && me.dead && !tower.destroyed);
      const dealt = tower.maxHp - tower.hp;
      assert.ok(dealt > 0 && dealt < tower.maxHp / 3);
      assert.equal(towerCover(w, tower), null);
      damage.push(dealt);
    }
    assert.equal(new Set(damage).size, 1, damage.join(', '));
  }
});

test('the turtle charges the tower head on and holds one shield in reserve as the wave breaks', () => {
  for (const team of [0, 1]) for (const bot of [false, true]) {
    const w = new SimulationWorld();
    const me = w.startSolo({ heroIdx: 2, team, assist: true, aiEnabled: !bot });
    const tower = getTeamTurret(w, 1 - team, 'top');
    const rim = laneProjection(tower, 'top', team).along - tower.attackRange;
    w.practice = { scene: 'siege' };
    w.mechs = [me];
    w.nextWave = Infinity;
    w.neutrals = [];
    w.minions = [];
    if (bot) me.kind = 'bot';
    Object.assign(me, lanePoint('top', team, rim - 190), { lane: 'top', spawnProtectTimer: 0 });
    me.angle = me.targetAngle = Math.atan2(tower.y - me.y, tower.x - me.x);
    let charged = false;
    for (let frame = 0; frame < 330; frame++) {
      if (frame === 120) deployFormation(w, team, rim - 145, 'top');
      w.simulate(1 / 60);
      if (me.dashTimer > 0) {
        const toTower = Math.atan2(tower.y - me.y, tower.x - me.x);
        assert.ok(Math.cos(me.castAimAngle - toTower) > .99);
        charged = true;
      }
    }
    assert.ok(charged && me.siegeDamage > 0);
    assert.ok(distance(me, tower) > tower.attackRange / 2);
    w.minions.length = 0;
    let blocked = false;
    for (let frame = 0; frame < 90; frame++) {
      w.simulate(1 / 60);
      blocked ||= tower.tankId === me.id && me.shellGuardTimer > 0;
    }
    assert.ok(blocked);
    assert.equal(me.hp, me.maxHp);
    assert.ok(distance(me, tower) > tower.attackRange);
    assert.ok(me.skillCooldowns[1] > 0);
    assert.equal(me.skillCooldowns[2], 0);
    assert.ok(!(me.abilityWindup > 0));
  }
});

// The same three players on both spawn sides. A difference of a single
// step here lets a fish volley out before the bull can clear it.
function defendFromBridge(team, rate, rosterSeed) {
  const w = new SimulationWorld();
  const players = [2, 8, 6].map((heroIdx, id) => ({ id, heroIdx, team: id === 2 ? 1 - team : team }));
  w.startMultiplayer({ rosterSeed, players: team ? players : players.reverse() });
  const tower = w.structures.find(s => s.team !== team && s.lane === 'mid' && s.role === 'outer');
  const base = laneProjection(tower, 'mid', team).along;
  w.mechs = w.mechs.filter(m => m.kind !== 'bot');
  w.structures = [tower];
  w.neutrals = [];
  w.minions = [];
  w.nextWave = Infinity;
  deployFormation(w, team, base - 130, 'mid');
  const bow = w.minions.find(u => u.ranged);
  const squad = [0, 1, 2].map(id => w.getHumanMech(id));
  const [front, back, guard] = squad;
  const aim = (m, p) => Math.atan2(p.y - m.y, p.x - m.x);
  for (const [i, offset] of [125, 225, -95].entries()) {
    const m = squad[i];
    const p = lanePoint('mid', team, base - offset);
    const angle = aim(p, tower);
    Object.assign(m, { x: p.x, y: p.y, angle, targetAngle: angle, moveThrottle: 0, spawnProtectTimer: 0, attackCd: 0 });
    Object.assign(m.input, { angle, moveThrottle: 0 });
  }
  function attack(m, p, reach) {
    const angle = aim(m, p);
    m.input.attackHeld = true;
    m.input.attackAimAngle = m.input.angle = m.targetAngle = angle;
    m.input.moveThrottle = m.moveThrottle = Number(distance(m, p) > reach);
  }
  assert.ok(activateHeroSkill(w, front, 1, aim(front, tower)));
  assert.ok(activateHeroSkill(w, back, 2, aim(back, tower)));
  const trace = [];
  let slot = 0;
  for (let k = 0; k < rate * 2; k++) {
    attack(front, tower, 155);
    attack(back, tower, 232);
    const target = bow.alive ? bow : w.minions.find(u => u.alive) || back;
    if (k / rate >= .6) {
      attack(guard, target, 116);
      if (k / rate >= [.6, 1.04, 1.44][slot]) {
        assert.ok(activateHeroSkill(w, guard, slot++, aim(guard, target)));
      }
    }
    w.advanceFrame(1 / rate);
    assert.deepEqual(w.mechs.map(m => m.playerId), [0, 1, 2]);
    trace.push([tower.hp, w.barrageArrows.length, ...squad.flatMap(m => [
      m.hp, Math.round(distance(tower, m) * 100), Math.round(m.pulsePushTime * 100),
    ])]);
  }
  assert.ok(trace.some(row => row[0] < tower.maxHp && row[1] > 0));
  assert.equal(slot, 3);
  assert.ok(trace.some(row => row[4] > 0 || row[7] > 0));
  return trace;
}

test('swapping teams preserves tower damage, knockback and the volleys that survive a landing', () => {
  for (const hz of [24, 60]) for (const seed of [0, 333]) {
    const one = defendFromBridge(0, hz, seed);
    const two = defendFromBridge(1, hz, seed);
    for (const [k, step] of one.entries()) assert.deepEqual(step, two[k], [hz, seed, k].join('/'));
  }
});

test('a flanker off the verge or behind the flank screen rejoins the stone road before waiting for a wave', () => {
  for (const [fx, fy] of [[558, 911], [560, 1180]]) {
    for (const team of [0, 1]) for (const mode of ['follow', 'ai', 'bot']) {
      const lane = team ? 'top' : 'bottom';
      const { w, me, tower, guns } = startLaneApproach(team, mode, 10, lane, fx, fy);
      const label = [fx, fy, team, mode].join('/');
      assert.equal(onTowerRoad(tower, me), false, label);
      for (let i = 0; i < 24 * 9; i++) {
        const { x, y } = me;
        w.simulate(1 / 24);
        assert.ok(guns.every(s => distance(me, s) > s.attackRange), label);
        assert.ok(!lineBlockedByWalls(x, y, me.x, me.y, w.obstacles, HEAD_R - .5), label);
      }
      assert.equal(onTowerRoad(tower, me), true, label);
      assert.ok(distance(me, tower) <= tower.attackRange + 75, label);
      assert.equal(me.siegeDamage || 0, 0, label);
      deployFormation(w, team, laneProjection(tower, lane, team).along - 140, lane);
      for (let i = 0; i < 24 * 4 && !me.siegeDamage; i++) w.simulate(1 / 24);
      assert.ok(me.siegeDamage > 0, label);
    }
  }
});

test('a teammate holding the high ground pass leaves a second rank a safe way back to the wave', () => {
  // At this angle the ally's footprint closes the short route between
  // the middle tower and a ridge. Neither pilot may shove or dive.
  for (const team of [0, 1]) for (const mode of ['follow', 'ai', 'bot']) {
    const { w, me, teammate } = startLaneApproach(team, mode, 7, 'mid', 786, 2523);
    const place = p => team ? p : WORLD_W - p;
    Object.assign(teammate, { kind: 'remote', lane: 'mid', x: place(875), y: place(2522),
      lastSpeed: 0, moveThrottle: 0, spawnProtectTimer: 0 });
    teammate.input.moveThrottle = 0;
    w.mechs.push(teammate);
    me.angle = me.targetAngle = team ? -Math.PI / 2 : Math.PI / 2;
    for (const s of w.structures) {
      if (s.team !== team && s.lane === 'mid' && s.role !== 'high') Object.assign(s, { hp: 0, destroyed: true });
    }
    const tower = getTeamTurret(w, 1 - team, 'mid');
    let still = 0;
    for (let step = 0; step < 60 * 8; step++) {
      w.simulate(1 / 60);
      assert.ok(distance(me, tower) > tower.attackRange);
      assert.ok(distance(me, teammate) >= BEAST_SPACING - .01);
      still = me.lastSpeed === 0 && onTowerRoad(tower, me) ? still + 1 : 0;
    }
    assert.ok(still >= 60, [team, mode].join('/'));
    assert.deepEqual([teammate.x, teammate.y], [place(875), place(2522)]);
    deployFormation(w, team, laneProjection(tower, 'mid', team).along - 140);
    for (let i = 0; i < 60 * 4 && !me.siegeDamage; i++) w.simulate(1 / 60);
    assert.ok(me.siegeDamage > 0);
  }
});

test('[slow] the route to an open jade goes around surviving guns without stopping to await a wave there', () => {
  for (const team of [0, 1]) for (const mode of ['ai', 'bot', 'follow']) {
    for (const open of ['top', 'bottom', 'mid']) {
      const { w, me, guns } = startLaneApproach(team, mode, 10, 'mid', 1800, 1800);
      const label = [team, mode, open].join('/');
      // A real open lane, with no other enemies or soldiers on the map.
      Object.assign(w, { practice: null, simTime: 270 });
      w._stepPendingSpawns = () => {};
      const jade = guns.find(s => s.kind === 'base');
      for (const t of guns) {
        if (t.lane === open || t.role === 'outer') Object.assign(t, { hp: 0, destroyed: true });
      }
      const live = guns.filter(s => s.kind === 'turret' && !s.destroyed);
      assert.equal(live.length, 4);
      for (let tick = 0; tick < 20 * 30 && jade.hp === jade.maxHp; tick++) {
        w.simulate(1 / 30);
        assert.ok(live.every(t => distance(me, t) > t.attackRange), label);
      }
      assert.ok(jade.hp < jade.maxHp, label);
      assert.ok(live.every(t => t.hp === t.maxHp), label);
    }
  }
});

test('second sunrise rewards live escort at impact, not a tank, a scout behind a wall or an off-road shot', () => {
  for (const team of [0, 1]) {
    const { w, me, tower, wild, stone, sign } = setup(8, team, false);
    Object.assign(me, stone, { coreMod: 1 });
    const escort = { ...stone, team, alive: true };
    w.minions = [escort];
    const hero = () => damageStructure(w, tower, 100, me.id).dmg;
    const soldier = () => damageStructure(w, tower, 100, null, { ownerTeam: team }).dmg;
    const { overdrivePhaseSec, siegeRampSec } = COMBAT_DEPTH_CONFIG;
    w.simTime = overdrivePhaseSec;
    w.overdrivePhaseActive = true;
    assert.deepEqual([hero(), soldier()], [100, 100]);
    w.simTime += siegeRampSec / 2;
    assert.deepEqual([hero(), soldier()], [145, 200]);
    w.simTime += 600;
    assert.deepEqual([hero(), soldier()], [190, 300]);
    assert.equal(damageStructure(w, tower, 100, me.id, { origin: wild }).dmg, 0);
    escort.alive = false;
    assert.equal(hero(), 0);
    tower.tankId = me.id;
    assert.equal(hero(), 35);
    escort.alive = true;
    w.obstacles = [{ x1: tower.x - 115, y1: tower.y + sign * 90, x2: tower.x + 115, y2: tower.y + sign * 90, r: 24 }];
    assert.equal(hero(), 0);
  }
});

test('clearing the last escort at an open tree immediately removes the bonus, and no wave can bypass the shield', () => {
  for (const team of [0, 1]) {
    const w = new SimulationWorld();
    const hero = w.startSolo({ team, coreMod: 1 });
    const base = getTeamBase(w, 1 - team);
    const soldier = { x: base.x, y: base.y + (team ? -90 : 90), alive: true, team };
    w.minions = [soldier];
    w.overdrivePhaseActive = true;
    w.simTime = 480;
    const hit = () => damageStructure(w, base, 100, hero.id).dmg;
    assert.equal(hit(), 16);
    const hp = base.hp;
    assert.equal(damageStructure(w, base, 99999, hero.id).dmg, hp - 1);
    assert.ok(!base.destroyed);
    base.hp = hp;
    for (const gate of w.structures) {
      if (gate.team === base.team && gate.lane === 'mid' && gate.kind === 'turret') gate.destroyed = true;
    }
    assert.equal(hit(), 190);
    soldier.alive = false;
    assert.equal(hit(), 100);
    soldier.alive = true;
    soldier.team = base.team;
    assert.equal(hit(), 100);
    soldier.team = team;
    soldier.x = base.x + base.attackRange + 1;
    assert.equal(hit(), 100);
  }
});
