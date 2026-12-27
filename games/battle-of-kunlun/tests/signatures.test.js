import test from 'node:test';
import assert from 'node:assert/strict';
import { BEAST_SPACING, HERO_ROSTER, LENGTH_TIERS, WORLD_H, WORLD_W } from '../js/core/constants.js';
import { getSkillAimSpec, huntingPoint, huntingTarget, songRelay } from '../js/core/skill-targeting.js';
import { isOnWater, predictKnockback } from '../js/core/valley.js';
import { markMechDeadForRespawn } from '../js/engine/death-respawn.js';
import { stepGroundSkills } from '../js/engine/ground-skills.js';
import { stepBlazeZones } from '../js/engine/hazards.js';
import { createPracticeWorld } from '../js/engine/practice.js';
import { damageStructure } from '../js/engine/objectives.js';
import { emitPulseWave } from '../js/engine/skill-executors.js';
import { fireBarrageSalvo, stepBarrageArrows } from '../js/engine/projectiles.js';
import { activateHeroSkill, stepMechSkillTimers } from '../js/engine/skills.js';
import { queuePulseKnockback } from '../js/engine/unit.js';
import { impactPreview } from '../js/render/aim-guides.js';

function trial(skill, side = 0) {
  const heroIdx = HERO_ROSTER.findIndex(h => h.skill === skill);
  const w = createPracticeWorld({ heroIdx, team: side, coreMod: 0 });
  const [p, rival, archer, ally] = w.mechs;
  w.obstacles = [];
  w.structures = [];
  w.neutrals = [];
  w.barrageArrows = [];
  const dx = side ? -1 : 1;
  function place(m, x, y = 0) {
    Object.assign(m, { x: side ? WORLD_W - 430 - x : 430 + x, y: side ? WORLD_H - 1710 - y : 1710 + y,
      combatDelay: 10, body: [] });
  }
  place(p, 0);
  place(rival, 130);
  place(archer, 450);
  place(ally, 0, 145);
  const angle = side ? Math.PI : 0;
  const cast = (slot, aim = angle) => assert.ok(activateHeroSkill(w, p, slot, aim));
  return { w, p, rival, archer, ally, place, dx, cast };
}

test('a piercing feather refunds its own cooldown once, on the first unshielded beast', () => {
  for (const side of [0, 1]) for (const blocked of [0, 1, 2]) {
    const { w, p, rival, archer, cast } = trial('sniper', side);
    const targets = [rival, archer];
    targets.slice(0, blocked).forEach(m => { m.shieldTimer = 2; });
    const hp = targets.map(m => m.hp);
    p.skillCooldowns = [0, 11, 20];
    cast(0);
    const cooldown = p.skillCooldowns[0];
    for (let frame = 0; frame < 60; frame++) {
      stepBarrageArrows(w, 1 / 60);
      if (frame === 13) {
        assert.deepEqual(p.skillCooldowns, [cooldown - (blocked ? 0 : 1.5), 11, 20]);
      }
    }
    assert.deepEqual(p.skillCooldowns, [cooldown - (blocked === 2 ? 0 : 1.5), 11, 20]);
    assert.deepEqual(targets.map((m, i) => m.hp < hp[i]), [blocked === 0, blocked < 2]);
  }
});

test('the advancing current hits once, leaves usable water for either team and stops at stone', () => {
  for (const rate of [20, 60, 120]) for (const side of [0, 1]) {
    const { w, p, rival, archer, dx, cast } = trial('frost', side);
    const { hp } = rival;
    const dry = predictKnockback(w, rival, p, 86, 238);
    assert.equal(dry.wet, false);
    w.obstacles = [{ x: p.x + dx * 300, y: p.y, r: 42 }];
    cast(0);
    assert.equal(isOnWater(w, rival), false);
    for (let i = 0; i < rate / 2; i++) stepGroundSkills(w, 1 / rate);
    assert.ok(hp > rival.hp && rival.voltStunTimer > 0);
    assert.equal(isOnWater(w, archer), false);
    assert.equal(archer.hp, archer.maxHp);
    assert.equal(isOnWater(w, rival), true);
    assert.equal(isOnWater(w, p), true);
    const wet = predictKnockback(w, rival, p, 86, 238);
    assert.ok(wet.wet && Math.abs(wet.x - rival.x) > Math.abs(dry.x - rival.x));
    const hit = rival.hp;
    for (let i = 0; i < 3 * rate; i++) stepGroundSkills(w, 1 / rate);
    assert.equal(w.streams.length, 0);
    assert.equal(rival.hp, hit);
    assert.equal(isOnWater(w, rival), false);
  }
});

test('fish glide distance depends on the water under the starting foot. Preview matches the actual jump', () => {
  for (const side of [0, 1]) for (const terrain of ['rain', 'stream', 'river', 'land']) {
    const { w, p, rival, dx, cast } = trial('barrage', side);
    if (terrain === 'river') p.x = p.y = WORLD_W / 2;
    if (terrain === 'rain') rival.frostTimer = 1;
    if (terrain === 'stream') w.streams.push({ x1: rival.x, x2: p.x, y1: p.y, y2: p.y, radius: 58, life: .03 });
    const spec = getSkillAimSpec(p, 1, w);
    assert.equal(spec.range, terrain === 'land' ? 195 : 320);
    cast(1);
    assert.equal(p.landing.x, p.x + dx * spec.range);
  }
});

test('a single footfall carries the second beat. A sidestep or death can deny the entire combo', () => {
  for (const outcome of ['jump', 'charged', 'miss', 'death']) {
    const { w, p, rival, place, cast } = trial('pulse');
    const initial = rival.x;
    cast(1);
    for (let i = 0; i < 9; i++) w.simulate(1 / 60);
    if (outcome !== 'jump') cast(0);
    const { x, y } = p.landing;
    if (outcome === 'miss') place(rival, 130, 310);
    if (outcome === 'death') markMechDeadForRespawn(w, p);
    for (let i = 0; i < 12; i++) w.simulate(1 / 60);
    assert.equal(rival.hp, rival.maxHp);
    for (let i = 0; i < 25; i++) w.simulate(1 / 60);
    const beats = w.shockwaves.filter(wave => wave.style === 'thunder');
    assert.equal(beats.length, outcome === 'death' ? 0 : 1);
    if (beats.length) assert.ok(Math.hypot(x - beats[0].x, y - beats[0].y) < .001);
    if (outcome === 'jump') assert.ok(rival.hp < rival.maxHp && Math.abs(initial - rival.x - 85) < .001);
    else if (outcome === 'charged') assert.ok(rival.hp < rival.maxHp && Math.abs(initial - rival.x - 178) < .001);
    else assert.equal(rival.hp, rival.maxHp);
  }
});

test('only a charged footfall takes experience, even at the last thunder milestone', () => {
  for (const move of ['leap', 'wave', 'ground', 'charged']) {
    const { w, p, rival, cast } = trial('pulse');
    p.powerLen = 160;
    rival.powerLen = 31;
    if (move === 'wave') {
      cast(2);
      stepMechSkillTimers(w, p, .05);
    } else {
      if (move !== 'ground') cast(1);
      if (move !== 'leap') cast(0);
      for (let i = 0; i < 44; i++) w.simulate(1 / 60);
    }
    assert.ok(rival.hp < rival.maxHp, move);
    assert.equal(rival.powerLen, move === 'charged' ? 30 : 31, move);
  }
});

test('scutes prevent displacement while guarded and turn one bolt. The return can miss or be blocked without a loop', () => {
  for (const outcome of ['hit', 'sidestep', 'guard']) {
    const { w, p, rival, place, cast } = trial('shield');
    place(rival, 380);
    cast(1);
    assert.equal(queuePulseKnockback(p, rival, 80, 400, rival.id, w), false);
    w.barrageArrows.push({
      x: p.x + 70, y: p.y, dirX: -1, dirY: 0, angle: Math.PI,
      dist: 0, maxRange: 400, speed: 700, radius: 9, dmg: 14, owner: rival.id, ownerTeam: rival.team,
    });
    stepBarrageArrows(w, .08);
    assert.equal(p.hp, p.maxHp);
    assert.equal(p.shieldTimer, 0);
    assert.equal(w.barrageArrows.length, 1);
    const [shot] = w.barrageArrows;
    assert.equal(shot.owner, p.id);
    assert.equal(shot.dist, 0);
    assert.ok(shot.dirX > 0);
    assert.equal(queuePulseKnockback(p, rival, 80, 400, rival.id, w), true);
    if (outcome === 'sidestep') rival.y += 60;
    if (outcome === 'guard') Object.assign(rival, { ownSkill: 'shield', shieldTimer: 1 });
    for (let i = 0; i < 50; i++) stepBarrageArrows(w, 1 / 60);
    assert.equal(w.barrageArrows.length, 0);
    assert.equal(rival.hp < rival.maxHp, outcome === 'hit');
  }
});

test('five tails must clear the same footprint or pass through another opponent before striking again', () => {
  for (const team of [0, 1]) for (const hz of [24, 60]) {
    const { w, p, rival, archer, place, cast } = trial('ghost', team);
    const step = (x, seconds) => {
      place(p, x);
      for (let n = 0; n < seconds * hz; n++) stepMechSkillTimers(w, p, 1 / hz);
    };
    p.powerLen = 125;
    rival.powerLen = 127;
    place(rival, 170);
    place(archer, 170 + BEAST_SPACING);
    cast(2);
    step(170, 1);
    const hp = rival.hp;
    assert.equal(p.featHits, 1);
    assert.equal(rival.powerLen, 125);
    step(170 - BEAST_SPACING + 1, .05);
    step(170, .5);
    assert.equal(rival.hp, hp);
    assert.equal(rival.powerLen, 125);
    assert.equal(p.featHits, 1, 'a long overlap or a short shuffle is still the first contact');
    step(170 - BEAST_SPACING, .05);
    step(170, .05);
    assert.equal(p.featHits, 2);
    step(170 + BEAST_SPACING - 10, .6);
    assert.equal(p.featHits, 3, 'a new opponent can be struck after the common cooldown');
    step(170 + BEAST_SPACING * 2, .06);
    step(170 + BEAST_SPACING, .06);
    assert.equal(p.featHits, 3, 'a fast exit cannot bypass the cooldown');
    step(170 + BEAST_SPACING, .5);
    assert.equal(p.featHits, 4);
    assert.equal(p._ghostSiphonRefunds, 2);
    step(170 + BEAST_SPACING, 2);
    assert.equal(p.featHits, 4);
    assert.equal(p.ghostContactId, null);
  }
});

test('five tails concentrate at their crossing, lose hits up close and cannot launch behind a ridge', () => {
  function damageAt(distance, blocked = false) {
    const { w, p, rival, place, cast } = trial('ghost');
    if (blocked) w.obstacles = [{ x1: p.x + 94, y1: p.y - 210, x2: p.x + 94, y2: p.y + 210, r: 32 }];
    place(rival, distance);
    cast(1);
    assert.equal(w.barrageArrows.length, 5);
    const { hp } = rival;
    for (let i = 0; i < 36; i++) stepBarrageArrows(w, 1 / 60);
    return hp - rival.hp;
  }
  assert.ok(damageAt(188) > damageAt(72) * 2);
  assert.equal(damageAt(188, true), 0);
});

test('the fox pushes in person and draws in a distant target with an echo, exactly as previewed', () => {
  for (const near of [false, true]) for (const side of [0, 1]) {
    const { w, p, rival, place, dx, cast } = trial('decoy', side);
    place(rival, near ? 130 : 350);
    w.decoys = [180, 208].map(x => ({ x: p.x + dx * x, y: p.y, owner: p.id, team: p.team }));
    const preview = impactPreview(w, p, p.skin.skills[1], getSkillAimSpec(p, 1), p);
    const push = preview.pushes.find(v => v.target === rival);
    cast(1);
    assert.equal(w.decoys.length, 0);
    assert.equal(Math.sign(rival.pulsePushX) * dx, near ? 1 : -1);
    assert.ok(Math.abs(rival.x + rival.pulsePushX - push.dest.x) < .001);
  }
});

test('the cry picks the weakest visible rival and commits to a place, never tracking a dodge', () => {
  for (const dodge of [false, true]) {
    const { w, p, archer, rival, cast } = trial('sniper');
    archer.hp = 60;
    w.isMechStealthedFrom = unit => unit === archer;
    assert.equal(huntingTarget(w, p, 650), rival);
    w.isMechStealthedFrom = () => false;
    cast(1);
    assert.equal(w.blazeZones.length, 0);
    assert.equal(w.groundMarks[0].x, archer.x);
    stepGroundSkills(w, .6);
    assert.equal(archer.hp, 60);
    if (dodge) archer.y += 120;
    stepGroundSkills(w, .2);
    assert.equal(w.groundMarks.length, 0);
    assert.equal(archer.hp < 60, !dodge);
  }
});

test('the eagle leads a running rival. A change of course after the warning escapes on either side', () => {
  for (const side of [0, 1]) for (const turns of [false, true]) {
    const { w, p, archer, dx, cast } = trial('sniper', side);
    Object.assign(archer, { hp: 60, dirX: dx, dirY: 0, lastSpeed: 175 });
    const attack = p.skin.skills[1];
    const lock = huntingPoint(w, p, getSkillAimSpec(p, 1, w).range, attack);
    assert.ok(dx * (lock.x - archer.x) > 45);
    cast(1);
    const [dive] = w.groundMarks;
    assert.equal(dive.x, lock.x);
    assert.equal(dive.y, lock.y);
    // Run on for another quarter of a second before changing course.
    archer.x += dx * 175 * .25;
    stepGroundSkills(w, .25);
    archer.x += dx * 175 * (attack.windup - .25) * (turns ? -1 : 1);
    stepGroundSkills(w, attack.windup - .24);
    assert.equal(archer.hp < 60, !turns);
  }
});

test('the crane lays fire across the exit. Its own crossing fireball shortens the fuse, a rival cannot', () => {
  for (const own of [true, false]) {
    const { w, p, rival, place, cast } = trial('blaze');
    place(rival, 300);
    cast(1);
    const [middle, left, right] = w.blazeZones;
    assert.equal(left.x, right.x);
    assert.ok(Math.abs(left.y - right.y) > middle.r * 2);
    cast(0);
    if (!own) for (const shot of w.barrageArrows) shot.owner = rival.id;
    stepBarrageArrows(w, .1);
    stepBlazeZones(w, .13);
    assert.equal(w.blazeZones.includes(middle), !own);
    assert.ok(w.blazeZones.includes(left) && w.blazeZones.includes(right));
    assert.equal(middle.owner, p.id);
  }
});

test('plumage turns intercepted arrows into bounded healing, ignoring allies and distant shots', () => {
  for (const count of [0, 1, 5]) {
    const { w, ally, rival, p, cast } = trial('frenzy');
    const { hp } = ally;
    const enemy = { x: p.x + 110, y: p.y, ownerTeam: rival.team };
    w.barrageArrows.push({ ...enemy, ownerTeam: p.team }, { ...enemy, x: p.x + 400 });
    for (let i = 0; i < count; i++) w.barrageArrows.push({ ...enemy });
    const start = p.powerLen;
    cast(1);
    assert.equal(p.powerLen, start + (count ? 1 : 0));
    assert.equal(ally.hp - hp, 10 + 6 * Math.min(3, count));
    assert.equal(w.barrageArrows.length, 2);
  }
});

test('a chorus reaches only one wounded ally outside the ring and needs a living link', () => {
  const { w, p, ally, archer, rival, place, cast } = trial('greed');
  place(ally, 310);
  place(archer, 570);
  place(rival, 550);
  for (const m of [rival, archer]) Object.assign(m, { team: p.team, hp: 74 });
  // The warrior has a lower health fraction despite identical current HP.
  rival.woundTimer = 1.5;
  const radius = p.skin.skills[1].teamRadius;
  assert.equal(songRelay(w, p, radius).ally, rival);
  ally.dead = true;
  assert.equal(songRelay(w, p, radius), null);
  ally.dead = false;
  cast(1);
  assert.equal(archer.hp, 74);
  assert.equal(rival.hp, 96);
  assert.equal(rival.woundTimer, 0);
});

test('every fish volley keeps a center arrow on the crosshair at all 25 levels', () => {
  for (const side of [0, 1]) for (const tier of LENGTH_TIERS) for (const slot of [0, 2]) {
    const { w, p, rival, archer, place, dx, cast } = trial('barrage', side);
    place(rival, 80, 540);
    p.powerLen = tier.minLen;
    const before = archer.hp;
    cast(slot);
    if (slot === 2) fireBarrageSalvo(w, p);
    const arrows = w.barrageArrows;
    assert.equal(arrows.length, tier.level >= 16 ? 7 : tier.level >= 6 ? 5 : 3);
    const center = arrows[(arrows.length - 1) / 2];
    assert.ok(Math.abs(center.dirY) < 1e-6 && center.dirX * dx > .9999);
    const rate = side ? 20 : 60;
    for (let frame = 0; frame < rate; frame++) stepBarrageArrows(w, 1 / rate);
    assert.ok(archer.hp < before, 'level ' + tier.level + ', slot ' + slot);
  }
});

test('dance does not speed up its own ultimate and repeated drum waves leave each ultimate alone', () => {
  for (const kind of ['local', 'bot']) {
    const { w, p } = trial('frenzy');
    p.kind = kind;
    p.frenzyTimer = 4;
    p.skillCooldowns.fill(9);
    w.mechs = [p];
    w.simulate(.04);
    assert.equal(p.skillCooldowns[2], 9 - .04);
    assert.ok(p.skillCooldowns[0] < p.skillCooldowns[2] && p.skillCooldowns[1] < p.skillCooldowns[2]);
  }
  for (const tier of [LENGTH_TIERS[0], LENGTH_TIERS[20]]) {
    const { w, p, rival, ally } = trial('pulse');
    p.powerLen = tier.minLen;
    const dx = WORLD_W - p.x - p.y;
    for (const m of w.mechs) m.x += dx; // Move this encounter onto the central causeway.
    const tower = { x: rival.x, y: rival.y, kind: 'turret', lane: 'mid', attackRange: 265,
      r: 42, hp: 300, maxHp: 300, team: rival.team };
    w.structures = [tower];
    w.minions = [{ x: p.x, y: p.y, team: p.team, alive: true }];
    const full = 18 + tier.evoStage * 3;
    const expected = damageStructure(w, { ...tower }, full / 2, p.id, { ownerTeam: p.team }).dmg;
    p.skillCooldowns.fill(9);
    ally.skillCooldowns.fill(9);
    w.barrageArrows.push({ x: p.x, y: p.y, owner: rival.id, ownerTeam: rival.team });
    emitPulseWave(w, p);
    assert.ok(expected > 0, 'a retracted attack cannot pass by comparing two zero values');
    assert.equal(300 - tower.hp, expected);
    assert.ok(ally.skillCooldowns[0] < 9 && ally.skillCooldowns[1] < 9);
    if (tier.evoStage) assert.ok(p.skillCooldowns[0] < 9 && p.skillCooldowns[1] < 9);
    assert.equal(ally.skillCooldowns[2], 9);
    assert.equal(p.skillCooldowns[2], 9);
  }
});

test('the bird cannot shorten any ultimate on takeoff and arrows can pass between beats of the dance', () => {
  for (const side of [0, 1]) {
    const { p, w, ally, rival, cast } = trial('frenzy', side);
    p.skillCooldowns[2] = ally.skillCooldowns[2] = 8;
    cast(0);
    assert.ok(ally.hasteTimer > 0);
    assert.equal(p.skillCooldowns[2], 8);
    assert.equal(ally.skillCooldowns[2], 8);
    p.powerLen = LENGTH_TIERS[10].minLen;
    p.frenzyTimer = 4;
    p.frenzyZapCd = .15;
    const missile = { x: p.x, y: p.y, owner: rival.id, ownerTeam: rival.team };
    w.barrageArrows.push(missile, { ...missile, owner: ally.id, ownerTeam: ally.team });
    stepMechSkillTimers(w, p, .1);
    assert.equal(w.barrageArrows.length, 2);
    stepMechSkillTimers(w, p, .06);
    assert.equal(w.barrageArrows.length, 1);
    assert.equal(w.barrageArrows[0].owner, ally.id);
    w.barrageArrows.push(missile);
    stepMechSkillTimers(w, p, .04);
    assert.equal(w.barrageArrows.length, 2);
  }
});

test('the bull must repel a beast or clear a threat to help allies, with time to step out between strikes', () => {
  const { w, p, ally, rival, place } = trial('pulse');
  place(rival, 670);
  ally.hp = 39;
  ally.voltStunTimer = 1;
  ally.skillCooldowns.fill(9);
  emitPulseWave(w, p);
  assert.equal(ally.hp, 39);
  assert.equal(ally.voltStunTimer, 1);
  assert.deepEqual(ally.skillCooldowns, [9, 9, 9]);
  w.barrageArrows.push({ x: p.x, y: p.y, owner: rival.id, ownerTeam: rival.team });
  emitPulseWave(w, p);
  assert.equal(ally.hp, 47);
  assert.equal(ally.voltStunTimer, 0);
  assert.ok(ally.skillCooldowns[0] < 9 && ally.skillCooldowns[1] < 9);
  assert.equal(ally.skillCooldowns[2], 9);
  place(rival, 126);
  emitPulseWave(w, p);
  assert.equal(ally.hp, 55);

  for (const tier of [LENGTH_TIERS[0], LENGTH_TIERS[10], LENGTH_TIERS[24]]) {
    for (const hz of [20, 60]) {
      const match = trial('pulse');
      match.p.powerLen = tier.minLen;
      const beats = [];
      let frame = 0;
      // A level 25 strike can now kill the level 1 target. The scorch
      // left by a death is not a fifth drumbeat.
      match.w.addGroundDecal = (x, y, radius, style) => { if (style === 'crack') beats.push(frame); };
      match.cast(2);
      for (; frame < 6 * hz; frame++) stepMechSkillTimers(match.w, match.p, 1 / hz);
      assert.equal(beats.length, tier.level < 11 ? 3 : 4);
      for (let i = 1; i < beats.length; i++) {
        const interval = (beats[i] - beats[i - 1]) / hz;
        assert.ok(Math.abs(interval - tier.pulseCd) <= 1 / hz + 1e-6);
      }
    }
  }
});

test('sustained shots keep the full number of volleys and never drift by more than one step', () => {
  for (const tier of [LENGTH_TIERS[0], LENGTH_TIERS.at(-1)]) {
    for (const [skill, projectiles, interval, size] of [
      ['barrage', 'barrageArrows', tier.barrageCd, tier.barrageCount],
      ['sniper', 'swoops', tier.sniperCd, 1],
      ['blaze', 'blazeZones', tier.blazeDropCd, tier.blazePair ? 2 : 1],
    ]) for (const rates of [[24], [60], [20, 72, 30, 59, 120]]) {
      const { w, p, cast } = trial(skill);
      w.mechs = [p];
      p.powerLen = tier.minLen;
      cast(2);
      const duration = p[skill + 'Timer'];
      let elapsed = 0, count = 0;
      for (let frame = 0; elapsed < duration + .1; frame++) {
        const dt = 1 / rates[frame % rates.length];
        stepMechSkillTimers(w, p, dt);
        elapsed += dt;
        if (!w[projectiles].length) continue;
        assert.equal(w[projectiles].length, size);
        const delay = elapsed - interval * count++;
        assert.ok(delay >= -1e-8 && delay <= dt + 1e-8, skill + ' ' + delay);
        w[projectiles].length = 0;
      }
      assert.equal(count, Math.ceil(duration / interval), skill);
    }
  }
});

test('the last step pays a due volley, not one due exactly at expiry or during a leap', () => {
  const { w, p, cast } = trial('barrage');
  for (const [due, count] of [[.013, 3], [.02, 0], [.03, 0]]) {
    p.skillCooldowns[2] = 0;
    cast(2);
    Object.assign(p, { barrageTimer: .02, barrageCd: due });
    stepMechSkillTimers(w, p, .04);
    assert.equal(w.barrageArrows.length, count);
    assert.equal(p.barrageTimer, 0);
    w.barrageArrows.length = 0;
  }
  const { w: arena, p: bull, cast: drum } = trial('pulse');
  arena.mechs = [bull];
  drum(1);
  drum(2);
  assert.ok(bull.landing);
  for (let i = 0; i < 10; i++) arena.simulate(.04);
  assert.equal(bull.pulseCd, 0);
  for (let i = 0; bull.landing && i < 5; i++) arena.simulate(.04);
  assert.equal(bull.landing, null);
  assert.equal(bull.pulseCd, LENGTH_TIERS[0].pulseCd);
});
