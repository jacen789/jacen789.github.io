import test from 'node:test';
import { createMulberry32 } from '../../../shared/rng.js';
import assert from 'node:assert/strict';
import { ARENA_OBSTACLES, HEAD_R, HERO_ROSTER, WORLD_W, WORLD_H, getHeroKit, isInRiver, riverPoint, riverWidth } from '../js/core/constants.js';
import {
  GROUND_SCALE, VALLEY_MARGIN, frameValley, isOnWater, pickGround, projectGround,
  screenAngle, traceDisplacement,
} from '../js/core/valley.js';
import { SimulationWorld } from '../js/engine/world.js';
import { advancePulseKnockback, queuePulseKnockback } from '../js/engine/unit.js';
import { impactPreview } from '../js/render/aim-guides.js';
import { getSkillAimSpec } from '../js/core/skill-targeting.js';
import { performBasicAttack } from '../js/engine/basic-attack.js';
import { stepBarrageArrows } from '../js/engine/projectiles.js';
import { healMech, syncMechMaxHp } from '../js/engine/progression.js';
import { activateRecover } from '../js/engine/skills.js';
import { markMechDeadForRespawn, respawnHumanMech } from '../js/engine/death-respawn.js';
import { assistPilot } from '../js/engine/solo-assist.js';
import { computeMouseWorldAngle } from '../js/ui/input-desktop.js';

function near(a, b, message) {
  assert.ok(Math.abs(a - b) < 1e-6, message || [a, b].join(' ≠ '));
}

function spar(skill = 'pulse') {
  const w = new SimulationWorld({ random: createMulberry32(77) });
  const p = w.startSolo({ heroIdx: HERO_ROSTER.findIndex(h => h.skill === skill), team: 0, assist: true });
  const enemy = w.mechs.find(m => m.team !== p.team);
  w.mechs = [p, enemy];
  w._worldMaintainCd = Infinity;
  for (const [i, m] of w.mechs.entries()) {
    Object.assign(m, {
      x: 1230 + i * 331, y: 1380, spawnProtectTimer: 0, shieldTimer: 0, ghostTimer: 0,
      moveThrottle: 0, body: [], abilityCooldown: 15, skillCooldowns: [0, 0, 0],
    });
  }
  w.ai.decideForMech = () => ({ angle: 0, throttle: 0 });
  return { w, p, enemy };
}

test('the footprint under a mouse or a stick lines up at every aspect, zoom and scroll offset', () => {
  for (const [w, h] of [[1600, 900], [720, 1280], [900, 900]]) {
    for (const camZoom of [.8, 1, 1.27]) {
      const camera = { camX: 1600, camY: 1460, camZoom };
      const local = { x: 1560, y: 1380 };
      const ctrl = {
        canvas: { getBoundingClientRect: () => ({ left: 71, top: 38, width: w / 2, height: h / 2 }) },
        getCamera: () => camera, getLocalMech: () => local, getLogicalSize: () => ({ w, h }), isRotated: () => false,
      };
      const p = projectGround(1770, 1215, 0, camera, w, h);
      const ground = pickGround(p.x, p.y, camera, w, h);
      near(ground.x, 1770);
      near(ground.y, 1215);
      const angle = Math.atan2(-165, 210);
      near(computeMouseWorldAngle(ctrl, 71 + p.x / 2, 38 + p.y / 2), angle);
      near(screenAngle(210, -165 * GROUND_SCALE), angle);
      assert.ok(projectGround(1770, 1215, 42, camera, w, h).y < p.y);
    }
  }
});

test('the river has two readable banks, and remains symmetric on the two approaches', () => {
  for (let u = -1700; u < 1700; u += 31) {
    for (const side of [-1, 1]) {
      for (const delta of [-1, 1]) {
        const { x, y } = riverPoint(u, side * (riverWidth(u) + delta));
        assert.equal(isInRiver(x, y), delta < 0);
        assert.equal(isInRiver(WORLD_W - x, WORLD_H - y), delta < 0);
      }
    }
  }
});

test('only the footprint at impact counts, rain helps either team and offers no lingering buff', () => {
  const { w, p, enemy } = spar('frost');
  // This probe crosses the new boar den. Measure water without a body blocking the shove.
  w.neutrals = [];
  const push = (y, target = enemy) => {
    Object.assign(target, { x: 1400, y, trail: [] });
    queuePulseKnockback(target, { x: 1330, y }, 100, 150, p.id, w);
    advancePulseKnockback(target, .24, w.mechs, w.structures);
    return target.x - 1400;
  };
  const dry = push(1100);
  const wet = push(1400);
  assert.ok(wet > dry && dry === 100);
  Object.assign(p, { x: 1330, y: 1100, frostTimer: 1 });
  near(push(1100), wet);
  assert.ok(isOnWater(w, p));
  p.frostTimer = 0;
  near(push(1100), dry);
});

test('a water-boosted knockback cannot cross a ridge even at a low simulation rate', () => {
  const { w, p } = spar('frost');
  const ridge = ARENA_OBSTACLES[0];
  const target = { x: ridge.x, y: ridge.y - 100, body: [] };
  Object.assign(p, { x: ridge.x, y: target.y - 50, frostTimer: 2 });
  queuePulseKnockback(target, p, 200, 150, p.id, w);
  advancePulseKnockback(target, .24, w.mechs, w.structures);
  const dx = ridge.x2 - ridge.x1, dy = ridge.y2 - ridge.y1;
  const normal = ((ridge.y - target.y) * dx + (target.x - ridge.x) * dy) / Math.hypot(dx, dy);
  near(normal, ridge.r + HEAD_R);
});

test('a leap hits on landing exactly once, after a visible window to escape', () => {
  for (const dodge of [false, true]) {
    const { w, p, enemy } = spar();
    const hp = enemy.hp;
    const end = traceDisplacement(w, p, 0, p.skin.skills[1].dashDist, true);
    assert.equal(w.requestSkill(p, 1, 0), true);
    near(p.landing.x, end.x);
    for (let n = 0; n < 10; n++) w.simulate(.025);
    assert.ok(p.dashTimer > 0 && p.landing);
    assert.equal(enemy.hp, hp);
    if (dodge) enemy.x += 160;
    for (let n = 0; n < 10; n++) w.simulate(.025);
    near(p.x, end.x);
    assert.equal(p.landing, null);
    assert.equal(enemy.hp < hp, !dodge);
    assert.equal(w.shockwaves.filter(x => x.style === 'thunder').length, 1);
  }
});

test('an interrupted leap cannot strike after death or respawn', () => {
  const { w, p } = spar();
  w.requestSkill(p, 1, 0);
  assert.ok(p.landing);
  markMechDeadForRespawn(w, p);
  assert.equal(p.landing, null);
});

test('following leaves every combat skill to the human even with an eager AI plan', () => {
  for (const hero of HERO_ROSTER) {
    const { w, p, enemy } = spar(hero.skill);
    enemy.x = p.x + 85;
    w.ai.decideForMech = () => ({ skill1: true, skill2: true, phase: true });
    w.toggleFollow();
    assistPilot(w, p, .05);
    assert.deepEqual(p.skillCooldowns, [0, 0, 0]);
  }
});

test('a lethal deflection of the third strike awards no healing and does not resurrect the attacker', () => {
  const { w, p, enemy } = spar();
  Object.assign(p, { hp: 1, attackCombo: 2, attackCd: 0, x: 1400, y: 1400 });
  Object.assign(enemy, { ownSkill: 'shield', shieldTimer: 3, shieldCharges: 1, x: 1460, y: 1400 });
  performBasicAttack(w, p, 0);
  assert.equal(p.dead, true);
  assert.equal(p.hp, 0);
  assert.equal(p.healingDone || 0, 0);
  assert.equal(healMech(w, p, 18), 0);
  assert.equal(activateRecover(w, p), false);
  p.powerLen = 90;
  syncMechMaxHp(p);
  assert.equal(p.hp, 0);
  respawnHumanMech(w, p);
  assert.equal(p.hp, p.maxHp);
});

test('an explicit follow toggle survives a respawn but a released attack never does', () => {
  for (const toggle of [false, true]) {
    const { w, p } = spar();
    // A held press in the ape's territory intentionally hunts instead of following.
    w.neutrals = [];
    if (toggle) w.toggleFollow();
    else w.setBasicAttackHold(true);
    assistPilot(w, p, .4);
    assert.ok(p.following);
    markMechDeadForRespawn(w, p);
    if (!toggle) w.setBasicAttackHold(false);
    assert.equal(p.following, false);
    respawnHumanMech(w, p);
    assistPilot(w, p, .45);
    assert.equal(p.following, toggle);
    w.setBasicAttackHold(false);
    assert.equal(p.autoFollow, false);
  }
});

test('Lushu shares one recovery with the most injured nearby ally and keeps all three skills', () => {
  const w = new SimulationWorld({ random: createMulberry32(77) });
  const p = w.startSolo({ team: 0, heroIdx: 9, assist: true });
  const allies = w.mechs.filter(m => m.team === p.team && m !== p);
  allies.forEach((ally, i) => Object.assign(ally, { x: p.x + (i === 3 ? 410 : 105), y: p.y,
    dead: i === 2, hp: [55, 32, 0, 1][i] }));
  w.toggleFollow();
  assistPilot(w, p, .2);
  assert.deepEqual(p.skillCooldowns, [0, 0, 0]);
  assert.ok(p.recoverCd > 0 && allies[1].hp > 32);
  assert.equal(allies[0].hp, 55);
  assert.equal(allies[2].hp, 0);
  assert.equal(allies[3].hp, 1);
  assert.equal(activateRecover(w, p), false);
});

test('aim separates the takeoff of a fox from the landing of a bull, and excludes concealed targets', () => {
  for (const [id, slot, offset] of [['decoy', 0, 0], ['pulse', 1, 185], ['shield', 0, 215]]) {
    const { w, p, enemy } = spar(id);
    const sk = p.skin.skills[slot];
    const spec = getSkillAimSpec(p, slot);
    const end = traceDisplacement(w, p, 0, spec.range, spec.wallPass);
    enemy.x = p.x + offset + 32;
    const build = () => impactPreview(w, p, sk, spec, end);
    const preview = build();
    near(preview.points[0].x, p.x + offset);
    assert.equal(preview.pushes.length, 1);
    const pick = preview.pushes[0].dest;
    queuePulseKnockback(enemy, preview.points[0], sk.push || 65, spec.blastRadius, p.id, w);
    near(enemy.x + enemy.pulsePushX, pick.x);
    near(enemy.y + enemy.pulsePushY, pick.y);
    w.isMechStealthedFrom = () => true;
    assert.deepEqual(build().pushes, []);
  }
});

test('the landing warning uses the end of the jump and the enemy range on either side', () => {
  for (const team of [0, 1]) {
    const w = new SimulationWorld();
    const p = w.startSolo({ heroIdx: 6, team });
    const sk = p.skin.skills[1], spec = getSkillAimSpec(p, 1);
    const warning = point => impactPreview(w, p, sk, spec, point).danger;
    for (const s of [...w.structures, ...w.fountains]) {
      const dir = s.team === 0 ? 1 : -1;
      const inside = { x: s.x + dir * (s.attackRange ?? s.r), y: s.y };
      assert.equal(warning(inside), s.team !== team);
      assert.equal(warning({ ...inside, x: inside.x + dir }), false);
      if (s.kind && s.team !== team) {
        s.destroyed = true;
        assert.equal(warning(inside), false);
      }
    }
  }
});

test('only an active five-tail ultimate follows through a victim already inside the tail sweep', () => {
  const { w, p, enemy } = spar('ghost');
  enemy.x = p.x + 138;
  p.attackCd = 12;
  w.toggleFollow();
  assert.equal(assistPilot(w, p, .02).throttle, 0);
  p.ghostTimer = .9; // the ordinary Q cloak should not chase
  assert.equal(assistPilot(w, p, .02).throttle, 0);
  assert.ok(w.requestSkill(p, 2));
  p.moveThrottle = 1;
  assert.equal(assistPilot(w, p, .02), null);
  p.moveThrottle = 0;
  assert.equal(assistPilot(w, p, .02).throttle, 1);
  const { blastRadius } = getSkillAimSpec(p, 2);
  let passed = false, reached = false;
  for (let i = 0; i < 75; i++) {
    const dx = enemy.x - p.x;
    w.simulate(1 / 60);
    if (!reached && p.ghostSiphonCd > 0) {
      assert.ok(Math.abs(dx) <= blastRadius + 5, 'the claw reaches only the footprint');
      reached = true;
    }
    if (p.x > enemy.x + blastRadius) passed = true;
  }
  assert.ok(reached && passed && enemy.woundTimer > 0);
  w.toggleFollow();
  assert.equal(assistPilot(w, p, .02), null);
});

test('the bird’s support ring can cover an ally beyond the reach of its first arc', () => {
  for (const offset of [-1, 1]) {
    const { w, p, enemy } = spar('frenzy');
    p.attackCd = 12;
    const { blastRadius, teamRadius } = getSkillAimSpec(p, 2);
    assert.ok(teamRadius > blastRadius);
    enemy.x = p.x + blastRadius + offset;
    const hp = enemy.hp;
    w.requestSkill(p, 2);
    w.simulate(1 / 60);
    assert.equal(enemy.hp < hp, offset < 0);
  }
});

test('the inner knockback ring appears on the healer only once that effect is learned', () => {
  for (const power of [119, 120]) {
    const { w, p, enemy } = spar('greed');
    p.powerLen = power;
    enemy.x = p.x + 219;
    const spec = getSkillAimSpec(p, 2);
    const view = impactPreview(w, p, getHeroKit(p.heroIdx)[2], spec, p);
    assert.ok(spec.teamRadius > spec.blastRadius);
    assert.equal(view.pushes.length, power === 120 ? 1 : 0);
    w.requestSkill(p, 2);
    for (let i = 0; i < 5; i++) w.simulate(1 / 60);
    assert.equal(enemy.pulsePushTime > 0, power === 120);
  }
});

test('the last sliver of a shot counts, but overshoot past a wall or maximum range does not', () => {
  for (const wall of [false, true]) for (const rate of [15, 30, 60, 120]) {
    for (const offset of [-1, 1]) {
      const { w, p, enemy } = spar('barrage');
      performBasicAttack(w, p, 0);
      const arrow = w.barrageArrows[0];
      const reach = 137;
      const stop = arrow.x + reach;
      arrow.speed = 900;
      if (wall) {
        const x = stop + 24 + arrow.radius * .45;
        w.obstacles = [{ x1: x, x2: x, y1: p.y - 100, y2: p.y + 100, r: 24 }];
      } else arrow.maxRange = reach;
      enemy.x = stop + HEAD_R + arrow.radius + 3 + offset;
      const hp = enemy.hp;
      for (let i = 0; i < rate && w.barrageArrows.length; i++) stepBarrageArrows(w, 1 / rate);
      assert.equal(w.barrageArrows.length, 0);
      near(arrow.x, stop);
      assert.equal(enemy.hp < hp, offset < 0);
    }
  }
});

test('fox resonance consumes only the owner’s echoes and previews a single push per target', () => {
  const { w, p, enemy } = spar('decoy');
  const sk = p.skin.skills[1];
  const echo = { x: enemy.x - 25, y: enemy.y, owner: p.id };
  w.decoys.push({ ...echo, owner: enemy.id }, { ...echo }, echo);
  const preview = impactPreview(w, p, sk, getSkillAimSpec(p, 1), p);
  assert.equal(preview.points.length, 3);
  assert.equal(preview.points[1], echo);
  assert.equal(preview.pushes.length, 1);
});


test('the view remains inside the gorge at all four map corners in practice and battle', () => {
  for (const [w, h] of [[720, 1830], [3090, 900], [3920, 900], [720, 2800]]) {
    for (const x of [24, WORLD_W - 24]) for (const y of [24, WORLD_H - 24]) {
      const { camX, camY, zoom } = frameValley(x, y, .8, w, h);
      const camera = { camX, camY, camZoom: zoom };
      for (const [a, b] of [[0, 0], [w, h]]) {
        const ground = pickGround(a, b, camera, w, h);
        assert.ok(ground.x > -VALLEY_MARGIN && ground.x < WORLD_W + VALLEY_MARGIN);
        assert.ok(ground.y > -VALLEY_MARGIN && ground.y < WORLD_H + VALLEY_MARGIN);
      }
      const foot = projectGround(x, y, 0, camera, w, h);
      assert.ok(foot.x > 0 && foot.x < w && foot.y > 0 && foot.y < h);
    }
  }
});
