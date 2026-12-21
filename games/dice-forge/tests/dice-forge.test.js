import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  ENEMIES,
  FLOOR_PLAN,
  HEROES,
  RELIC_LIST,
  RELICS,
  SKILL_LIST,
  SKILLS,
  getSkillSpec,
} from '../js/data.js';
import { DiceForgeRun, getDailyKey } from '../js/engine.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const GAME_ROOT = path.resolve(__dirname, '..');

function makeControlledRun(heroId = 'ironclad', seed = 424242) {
  const run = new DiceForgeRun();
  run.start({ heroId, mode: 'classic', seed });
  return run;
}

function setDice(run, values) {
  run.dice = values.map((entry, i) => {
    if (typeof entry === 'object') {
      return {
        id: 100 + i,
        value: entry.value,
        golden: Boolean(entry.golden),
        locked: Boolean(entry.locked),
        transformedFromOne: false,
        fresh: false,
      };
    }
    return {
      id: 100 + i,
      value: entry,
      golden: false,
      locked: false,
      transformedFromOne: false,
      fresh: false,
    };
  });
  return [...run.dice];
}

test('data integrity: 3 heroes, 18+ forgeable skills, 12 relics, 9-floor plan with final boss', () => {
  assert.equal(HEROES.length, 3);
  assert.deepEqual(
    HEROES.map((h) => [h.id, h.name, h.maxHp, h.baseDice, h.maxDice]),
    [
      ['ironclad', '铁壁剑士', 48, 3, 5],
      ['starflame', '星焰魔导', 40, 4, 6],
      ['shadowstep', '影袭猎手', 42, 4, 6],
    ]
  );

  assert.ok(SKILL_LIST.length >= 18, `expected >=18 skills, got ${SKILL_LIST.length}`);
  for (const sk of SKILL_LIST) {
    assert.ok(sk.base && sk.upgraded, `skill ${sk.id} must define base and upgraded tiers`);
    const up = getSkillSpec(sk.id, true);
    assert.equal(up.name, `${sk.name}+`);
  }

  assert.equal(RELIC_LIST.length, 12);
  assert.equal(FLOOR_PLAN.length, 9);
  assert.equal(FLOOR_PLAN[8].type, 'boss');
  assert.equal(ENEMIES.obsidian_forge_lord.name, '黑曜熔炉领主');
  assert.ok(Array.isArray(ENEMIES.obsidian_forge_lord.phase2Intents));
});

test('all 3 heroes start cleanly with unique decks and trigger their Limit Breaks', () => {
  // 1. Ironclad: 不屈圣盾 (+14 armor + two 6-pip dice)
  const r1 = makeControlledRun('ironclad', 101);
  assert.equal(r1.player.hp, 48);
  assert.equal(r1.dice.length, 3);
  assert.equal(r1.triggerLimitBreak().ok, false);
  r1.player.limitCharge = 100;
  const lb1 = r1.triggerLimitBreak();
  assert.equal(lb1.ok, true);
  assert.equal(r1.player.armor, 14);
  assert.equal(r1.dice.length, 5);
  assert.deepEqual(
    r1.dice.slice(-2).map((d) => d.value),
    [6, 6]
  );

  // 2. Starflame: 奥术新星 (18 dmg + 3 burn)
  const r2 = makeControlledRun('starflame', 102);
  assert.equal(r2.player.hp, 40);
  assert.equal(r2.dice.length, 4);
  r2.enemy.hp = 50;
  r2.enemy.maxHp = 50;
  r2.player.limitCharge = 100;
  const lb2 = r2.triggerLimitBreak();
  assert.equal(lb2.ok, true);
  assert.equal(r2.enemy.hp, 32);
  assert.equal(r2.enemy.burn, 3);

  // 3. Shadowstep: 影刃千袭 (three 3-pip dice + 4 armor)
  const r3 = makeControlledRun('shadowstep', 103);
  assert.equal(r3.player.hp, 42);
  assert.equal(r3.dice.length, 4);
  r3.player.limitCharge = 100;
  const lb3 = r3.triggerLimitBreak();
  assert.equal(lb3.ok, true);
  assert.equal(r3.player.armor, 4);
  assert.deepEqual(
    r3.dice.slice(-3).map((d) => d.value),
    [3, 3, 3]
  );
});

test('dice slot constraints: even, odd, max3, min4, countdown across turns, reusable, and locked dice', () => {
  // Starflame has amp_rune (even, idx 1) and mana_split (min4, idx 3)
  const sf = makeControlledRun('starflame', 201);
  const sfDice = setDice(sf, [1, 2, 3, 4, 5, 6]);
  assert.equal(sf.canSlotDie(sfDice[0].id, 1).ok, false); // 1 is odd -> rejected by even
  assert.equal(sf.canSlotDie(sfDice[1].id, 1).ok, true); // 2 is even
  assert.equal(sf.canSlotDie(sfDice[2].id, 3).ok, false); // 3 < 4 -> rejected by min4
  assert.equal(sf.canSlotDie(sfDice[3].id, 3).ok, true); // 4 >= 4

  // Shadowstep has chain_dagger (max3, reusable, idx 0) and venom_coat (odd, idx 1)
  const ss = makeControlledRun('shadowstep', 202);
  ss.enemy.hp = 60;
  ss.enemy.maxHp = 60;
  const ssDice = setDice(ss, [2, 3, 4, 5]);
  assert.equal(ss.canSlotDie(ssDice[2].id, 0).ok, false); // 4 > 3 -> rejected by max3
  assert.equal(ss.canSlotDie(ssDice[0].id, 1).ok, false); // 2 is even -> rejected by odd
  assert.equal(ss.canSlotDie(ssDice[3].id, 1).ok, true); // 5 is odd -> accepted

  // Reusable skill can be used multiple times in the same turn
  assert.equal(ss.useDieOnSkill(ssDice[0].id, 0).ok, true); // 2 + 2 = 4 dmg
  assert.equal(ss.useDieOnSkill(ssDice[1].id, 0).ok, true); // 3 + 2 = 5 dmg
  assert.equal(ss.enemy.hp, 51);

  // Non-reusable skill rejects second use in the same turn
  assert.equal(ss.useDieOnSkill(ssDice[3].id, 1).ok, true);
  const extraOdd = ss._spawnDie(1);
  assert.equal(ss.canSlotDie(extraOdd.id, 1).ok, false);

  // Countdown skill (Ironclad charge_cleave idx 3: countdown 10 -> burst 18 dmg) persists across turns
  const ic = makeControlledRun('ironclad', 203);
  ic.enemy.hp = 50;
  ic.enemy.maxHp = 50;
  let d = setDice(ic, [6]);
  assert.equal(ic.useDieOnSkill(d[0].id, 3).ok, true);
  assert.equal(ic.player.skills[3].countdownLeft, 4);
  assert.equal(ic.enemy.hp, 50); // not yet burst

  ic.endPlayerTurn();
  assert.equal(ic.player.skills[3].countdownLeft, 4); // persisted across turns!
  d = setDice(ic, [5]);
  const burstRes = ic.useDieOnSkill(d[0].id, 3);
  assert.equal(burstRes.ok, true);
  assert.equal(ic.enemy.hp, 32); // 50 - 18 burst
  assert.equal(ic.player.skills[3].countdownLeft, 10); // reset for next charge

  // Locked die cannot be slotted until unlocked by sacrifice or HP
  const lockedDice = setDice(ic, [{ value: 6, locked: true }, { value: 1, locked: false }]);
  assert.equal(ic.canSlotDie(lockedDice[0].id, 0).ok, false);
  const unlockViaSac = ic.unlockDie(lockedDice[0].id, lockedDice[1].id);
  assert.equal(unlockViaSac.ok, true);
  assert.equal(ic.canSlotDie(lockedDice[0].id, 0).ok, true);

  // Unlock via 3 HP
  const hpBefore = ic.player.hp;
  const locked2 = setDice(ic, [{ value: 5, locked: true }]);
  const unlockViaHp = ic.unlockDie(locked2[0].id, null);
  assert.equal(unlockViaHp.ok, true);
  assert.equal(ic.player.hp, hpBefore - 3);
  assert.equal(locked2[0].locked, false);
});

test('multiplier buff (倍增符文 ×2) doubles next skill preview and execution then resets', () => {
  const run = makeControlledRun('starflame', 301);
  run.enemy.hp = 60;
  run.enemy.maxHp = 60;
  const dice = setDice(run, [4, 5, 3]);

  // Slot even 4 into amp_rune (idx 1)
  assert.equal(run.useDieOnSkill(dice[0].id, 1).ok, true);
  assert.equal(run.player.nextMultiplier, 2);

  // Preview starflame_burn (idx 0) with 5 -> 10 dmg + 4 burn
  const preview = run.previewDieOnSkill(dice[1].id, 0);
  assert.equal(preview.ok, true);
  assert.equal(preview.damage, 10);
  assert.equal(preview.burn, 4);

  const res = run.useDieOnSkill(dice[1].id, 0);
  assert.equal(res.ok, true);
  assert.equal(run.enemy.hp, 50);
  assert.equal(run.enemy.burn, 4);
  assert.equal(run.player.nextMultiplier, 1); // reset after consumption

  // Next skill is NOT doubled
  assert.equal(run.useDieOnSkill(dice[2].id, 2).ok, true); // frost_barrier: 3 + 1 = 4 armor
  assert.equal(run.player.armor, 4);
});

test('enemy intent execution with armor blocking, frost -30%, burn decay, and persistent poison DoT', () => {
  const run = makeControlledRun('ironclad', 401);
  run.enemy.hp = 40;
  run.enemy.maxHp = 40;
  run.enemy.intent = { type: 'attack', dmg: 10 };
  run.enemy.burn = 3;
  run.enemy.poison = 4;
  run.enemy.frost = 1; // 10 * 0.7 = 7 dmg
  run.player.hp = 48;
  run.player.armor = 5;

  const res = run.endPlayerTurn();
  assert.equal(res.ok, true);
  // Enemy took 3 burn + 4 poison = 7 piercing damage -> 33 HP
  assert.equal(run.enemy.hp, 33);
  assert.equal(run.enemy.burn, 2); // burn decayed 3 -> 2
  assert.equal(run.enemy.poison, 4); // poison persists without decay!
  assert.equal(run.enemy.frost, 0); // frost ticked down after enemy acted

  // Player blocked 5 of 7 frosted attack damage -> lost 2 HP
  assert.equal(run.player.hp, 46);
  assert.equal(run.player.armor, 0);
});

test('relic effects: brass_luck (1->6), anvil_crest, twin_mold, ember_seed, echo_ring, greed_pouch, venom_vial, chrono_gear', () => {
  const run = makeControlledRun('ironclad', 501);
  run.addRelic('brass_luck');
  run.addRelic('anvil_crest');
  run.addRelic('twin_mold');
  run.addRelic('ember_seed');
  run.addRelic('echo_ring');
  run.addRelic('greed_pouch');
  run.addRelic('venom_vial');
  run.addRelic('chrono_gear');

  // Verify brass_luck converts all rolled 1s to 6s across 200 rolls
  for (let i = 0; i < 200; i++) {
    const rolled = run.rollDieValue();
    assert.notEqual(rolled.value, 1, 'brass_luck must flip every rolled 1 into a 6');
  }

  // Restart a battle to verify start-of-combat relics
  run._startCombat('rust_sentinel');
  assert.equal(run.player.armor, 8); // anvil_crest
  assert.equal(run.enemy.poison, 3); // venom_vial
  assert.equal(run.dice.length, run.player.diceCount + 1); // greed_pouch extra golden die

  // Twin mold adds +4 on first offensive skill only
  run.enemy.hp = 60;
  run.enemy.maxHp = 60;
  const d = setDice(run, [4, 4]);
  // heavy_slash: (4 + 2) + 4 twin_mold = 10
  run.useDieOnSkill(d[0].id, 0);
  assert.equal(run.enemy.hp, 50);

  // Chrono gear reduces countdown by extra 2 (4 + 2 = 6 off 10 -> 4 left)
  run.useDieOnSkill(d[1].id, 3);
  assert.equal(run.player.skills[3].countdownLeft, 4);

  // Ember seed doubles burn applied
  run.player.skills.push(run._createSkillInstance('starflame_burn', false));
  const burnDie = run._spawnDie(3);
  run.useDieOnSkill(burnDie.id, run.player.skills.length - 1);
  assert.equal(run.enemy.burn, 4); // base 2 * 2 = 4

  // Echo ring retains 50% of remaining armor into next turn
  run.player.armor = 12;
  run.enemy.intent = { type: 'attack', dmg: 4 }; // leaves 8 armor -> echo_ring retains 4
  run.endPlayerTurn();
  assert.equal(run.player.armor, 4);
});

test('campfire rest heals 35% HP, forge upgrade upgrades skill to + Golden Forged, and Act crossing adds +1 die', () => {
  const run = makeControlledRun('ironclad', 601);
  run._enterFloor(3); // Floor 3 is Act 1 Campfire (grantDiceOnExit: true)
  assert.equal(run.phase, 'campfire');
  run.player.hp = 20;
  const baseDice = run.player.diceCount;

  const restRes = run.campfireRest();
  assert.equal(restRes.ok, true);
  assert.equal(restRes.healed, Math.round(48 * 0.35)); // +17 HP
  assert.equal(run.player.hp, 37);
  assert.equal(run.floor, 4);
  assert.equal(run.player.diceCount, baseDice + 1); // 3 -> 4 dice upon entering Act 2!

  // Now test forgeUpgradeSkill at Floor 6 Campfire
  run._enterFloor(6);
  assert.equal(run.phase, 'campfire');
  assert.equal(run.player.skills[0].upgraded, false);
  const upRes = run.forgeUpgradeSkill(0);
  assert.equal(upRes.ok, true);
  assert.equal(run.player.skills[0].upgraded, true);
  assert.equal(run.getSkillSpecAt(0).name, '重斩+');
  assert.equal(run.getSkillSpecAt(0).bonusDmg, 5);
  assert.equal(run.floor, 7);
  assert.equal(run.player.diceCount, 5); // 4 -> 5 maxDice upon entering Act 3!
});

test('full run progression: battle -> reward draft -> elite relic chest -> multi-phase Boss victory & gameover', () => {
  const run = makeControlledRun('ironclad', 701);
  // Floor 1 battle victory
  run.enemy.hp = 5;
  const d1 = setDice(run, [6]);
  const win1 = run.useDieOnSkill(d1[0].id, 0);
  assert.equal(win1.victory, true);
  assert.equal(run.phase, 'reward');
  assert.equal(run.pendingSkillChoices.length, 3);
  assert.equal(run.pendingRelicChoices.length, 0);

  // Pick a reward skill -> automatically advances to Floor 2 (Elite)
  const pick1 = run.pickRewardSkill(run.pendingSkillChoices[0]);
  assert.equal(pick1.ok, true);
  assert.equal(pick1.advanced, true);
  assert.equal(run.floor, 2);
  assert.equal(run.player.skills.length, 5);

  // Defeat Floor 2 Elite -> Skill Draft + Relic Chest!
  run.enemy.hp = 5;
  const d2 = setDice(run, [6]);
  run.useDieOnSkill(d2[0].id, 0);
  assert.equal(run.phase, 'reward');
  assert.equal(run.pendingSkillChoices.length, 3);
  assert.equal(run.pendingRelicChoices.length, 3);

  const pickSkill2 = run.pickRewardSkill(run.pendingSkillChoices[0]);
  assert.equal(pickSkill2.ok, true);
  assert.equal(pickSkill2.advanced, false); // still waiting for relic chest!
  const pickRelic = run.pickRewardRelic(run.pendingRelicChoices[0]);
  assert.equal(pickRelic.ok, true);
  assert.equal(pickRelic.advanced, true);
  assert.equal(run.player.relics.length, 1);
  assert.equal(run.floor, 3);
  assert.equal(run.phase, 'campfire');

  // Jump to Floor 9 Final Boss: 黑曜熔炉领主
  run._enterFloor(9);
  assert.equal(run.enemy.id, 'obsidian_forge_lord');
  assert.equal(run.enemy.phase, 1);

  // Drop boss below 50% HP -> triggers Phase 2 enrage!
  run.enemy.hp = 50;
  const bossDie = setDice(run, [6]);
  const p2Res = run.useDieOnSkill(bossDie[0].id, 0);
  assert.equal(p2Res.ok, true);
  assert.equal(run.enemy.phase, 2);
  assert.ok(p2Res.events.some((e) => e.type === 'boss_phase2'));

  // Finish off Final Boss -> phase === 'victory'!
  run.enemy.armor = 0;
  run.enemy.hp = 4;
  const finishDie = run._spawnDie(6);
  run.player.skills[0].usedCount = 0;
  const finalRes = run.useDieOnSkill(finishDie.id, 0);
  assert.equal(finalRes.victory, true);
  assert.equal(run.phase, 'victory');

  // Test Gameover when enemy deals lethal damage
  const loseRun = makeControlledRun('starflame', 702);
  loseRun.player.hp = 4;
  loseRun.player.armor = 0;
  loseRun.enemy.intent = { type: 'heavy', dmg: 18 };
  const loseRes = loseRun.endPlayerTurn();
  assert.equal(loseRes.playerDefeated, true);
  assert.equal(loseRun.phase, 'gameover');
});

test('daily seed determinism and smart recommendation helper', () => {
  const fixedDate = new Date('2026-12-18T12:00:00Z');
  assert.equal(getDailyKey(fixedDate), '2026-12-18');

  const a = new DiceForgeRun();
  const b = new DiceForgeRun();
  const c = new DiceForgeRun();
  a.start({ heroId: 'starflame', mode: 'daily', date: fixedDate });
  b.start({ heroId: 'starflame', mode: 'daily', date: fixedDate });
  c.start({ heroId: 'starflame', mode: 'daily', date: new Date('2026-12-19T12:00:00Z') });

  assert.equal(a.seed, b.seed);
  assert.equal(a.enemy.id, b.enemy.id);
  assert.deepEqual(
    a.dice.map((d) => d.value),
    b.dice.map((d) => d.value)
  );
  assert.notEqual(a.seed, c.seed);

  // Smart recommendation finds a valid slot or limit break
  const rec = a.getRecommendedMove();
  assert.ok(rec && (rec.type === 'slot' || rec.type === 'end_turn'));
  if (rec.type === 'slot') {
    assert.equal(a.canSlotDie(rec.dieId, rec.skillIndex).ok, true);
  }
});

test('static hygiene: zero innerHTML, proper SW & manifest & relative paths', () => {
  const filesToScan = [
    'index.html',
    'manifest.webmanifest',
    'sw.js',
    'css/dice-forge.css',
    'icons/icon.svg',
    'js/data.js',
    'js/engine.js',
    'js/audio.js',
    'js/app.js',
  ];

  for (const rel of filesToScan) {
    const abs = path.join(GAME_ROOT, rel);
    assert.ok(fs.existsSync(abs), `${rel} must exist`);
    const content = fs.readFileSync(abs, 'utf8');
    if (rel.startsWith('js/')) {
      assert.equal(content.includes('.innerHTML'), false, `${rel} must never use .innerHTML`);
    }
  }

  // Service worker checks
  const sw = fs.readFileSync(path.join(GAME_ROOT, 'sw.js'), 'utf8');
  assert.ok(sw.includes("const CACHE_PREFIX = 'dice-forge-';"));
  assert.ok(sw.includes('./cover.webp'));
  assert.equal(sw.includes('caches.match('), false, 'sw.js must not use unscoped caches.match(...)');

  // HTML checks
  const html = fs.readFileSync(path.join(GAME_ROOT, 'index.html'), 'utf8');
  assert.ok(html.includes('href="../../index.html"'));
  assert.equal(html.includes('user-scalable=no'), false);
  assert.equal(html.includes('maximum-scale'), false);
  assert.equal(/(?:src|href)=["']\/(?!\/)/.test(html), false, 'index.html must not contain root-absolute paths');

  // Cover art preserved
  assert.ok(fs.existsSync(path.join(GAME_ROOT, 'cover.webp')));
});

test('all 20 skills execute cleanly in both base and upgraded (+) tiers, and app/audio modules import safely in Node', async () => {
  for (const upgraded of [false, true]) {
    for (const sk of SKILL_LIST) {
      const run = makeControlledRun('ironclad', 900);
      run.enemy.hp = 120;
      run.enemy.maxHp = 120;
      run.enemy.burn = 3;
      run.enemy.poison = 3;
      run.player.armor = 6;
      run.player.hp = 30;
      run.player.skills = [run._createSkillInstance(sk.id, upgraded)];

      const spec = getSkillSpec(sk.id, upgraded);
      const validPip =
        spec.slotRule === 'even'
          ? 4
          : spec.slotRule === 'odd'
            ? 3
            : spec.slotRule === 'max3'
              ? 3
              : spec.slotRule === 'min4'
                ? 5
                : 5;

      const [die] = setDice(run, [validPip]);
      const preview = run.previewDieOnSkill(die.id, 0);
      assert.equal(preview.ok, true, `${spec.name} preview failed`);
      assert.ok(preview.summary.length > 0, `${spec.name} preview must produce non-empty summary`);

      const res = run.useDieOnSkill(die.id, 0);
      assert.equal(res.ok, true, `${spec.name} execution failed: ${res.reason}`);
      assert.ok(res.summary.length > 0, `${spec.name} must produce non-empty combat summary`);
    }
  }

  // Verify app.js and audio.js can be imported cleanly in Node without DOM globals
  const audioMod = await import('../js/audio.js');
  const appMod = await import('../js/app.js');
  assert.equal(typeof audioMod.DiceForgeAudio, 'function');
  assert.equal(typeof appMod.loadCareer, 'function');
});


test('end-turn forecast matches frost, armor, burn, poison and pre-attack kills', () => {
  const run = makeControlledRun();
  Object.assign(run.enemy, { frost: 1, intent: { dmg: 10, burn: 2, poison: 1 } });
  run.player.armor = 3;
  const hp = run.player.hp;
  assert.equal(run.forecastTurn().loss, 7);
  run.endPlayerTurn();
  assert.equal(run.player.hp, hp - 7);
  run.enemy.poison = run.enemy.hp;
  assert.ok(run.forecastTurn().victory);
});

test('unlockDie rejects HP unlock when player hp <= 3 without consuming HP or unlocking die', () => {
  const run = makeControlledRun('ironclad', 1201);
  const [locked] = setDice(run, [{ value: 6, locked: true }]);

  run.player.hp = 3;
  const atThree = run.unlockDie(locked.id, null);
  assert.equal(atThree.ok, false);
  assert.equal(run.player.hp, 3);
  assert.equal(locked.locked, true);

  run.player.hp = 1;
  const atOne = run.unlockDie(locked.id, null);
  assert.equal(atOne.ok, false);
  assert.equal(run.player.hp, 1);
  assert.equal(locked.locked, true);

  run.player.hp = 4;
  const atFour = run.unlockDie(locked.id, null);
  assert.equal(atFour.ok, true);
  assert.equal(run.player.hp, 1);
  assert.equal(locked.locked, false);
});

test('6-skill cap requires replacement index on reward draft and replaces chosen slot cleanly', () => {
  const run = makeControlledRun('ironclad', 1202);
  // Fill active skills to MAX_ACTIVE_SKILLS (6)
  run.player.skills.push(run._createSkillInstance('shield_slam', false));
  run.player.skills.push(run._createSkillInstance('twin_fang', false));
  assert.equal(run.player.skills.length, 6);

  // Trigger victory to enter reward draft
  run.enemy.hp = 4;
  const [die] = setDice(run, [6]);
  run.useDieOnSkill(die.id, 0);
  assert.equal(run.phase, 'reward');

  const candidateId = run.pendingSkillChoices[0];
  // Without replaceIndex -> rejected cleanly
  const noIdx = run.pickRewardSkill(candidateId, null);
  assert.equal(noIdx.ok, false);
  assert.equal(run.player.skills.length, 6);
  assert.equal(run.skillDraftDone, false);

  // Out-of-range replaceIndex -> rejected cleanly
  const badIdx = run.pickRewardSkill(candidateId, 99);
  assert.equal(badIdx.ok, false);
  assert.equal(run.skillDraftDone, false);

  // Valid replaceIndex replaces target slot while keeping exactly 6 skills
  const replaced = run.pickRewardSkill(candidateId, 2);
  assert.equal(replaced.ok, true);
  assert.equal(run.player.skills.length, 6);
  assert.equal(run.player.skills[2].id, candidateId);
});

test('corrupt career storage recovers safely and prunes daily map to 45 recent days', async () => {
  const { STORAGE_KEY } = await import('../js/data.js');
  const { loadCareer, saveCareer, pruneDailyCareer } = await import('../js/app.js');
  const { DiceForgeAudio } = await import('../js/audio.js');

  const store = new Map();
  const prevStorage = globalThis.localStorage;
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      getItem: (k) => (store.has(k) ? store.get(k) : null),
      setItem: (k, v) => { store.set(k, String(v)); },
      removeItem: (k) => { store.delete(k); },
    },
  });

  try {
    // Malformed JSON
    store.set(STORAGE_KEY, '{corrupt json');
    assert.deepEqual(loadCareer(), { bestFloor: 0, wins: 0, bestDamage: 0, daily: {} });

    // Non-object / array payload
    store.set(STORAGE_KEY, '["bad"]');
    assert.deepEqual(loadCareer(), { bestFloor: 0, wins: 0, bestDamage: 0, daily: {} });

    // Invalid field types and 60 daily entries + bogus keys
    const manyDaily = { bad_key: { cleared: true, bestFloor: 9 }, '2026-01-01': 'broken' };
    for (let i = 0; i < 60; i += 1) {
      const dt = new Date(Date.UTC(2026, 0, 1 + i)).toISOString().slice(0, 10);
      manyDaily[dt] = { cleared: i % 2 === 0, bestFloor: i === 59 ? 'NaN' : 5 };
    }
    store.set(STORAGE_KEY, JSON.stringify({ bestFloor: -3, wins: 'oops', bestDamage: 42.9, daily: manyDaily }));
    const loaded = loadCareer();
    assert.equal(loaded.bestFloor, 0);
    assert.equal(loaded.wins, 0);
    assert.equal(loaded.bestDamage, 42);
    assert.equal(Object.keys(loaded.daily).length, 45);
    assert.equal(loaded.daily.bad_key, undefined);
    assert.equal(loaded.daily['2026-03-01'].bestFloor, 0);

    // saveCareer also prunes to 45 days
    const extra = { bestFloor: 9, wins: 1, bestDamage: 50, daily: { ...manyDaily } };
    saveCareer(extra);
    assert.equal(Object.keys(extra.daily).length, 45);
    assert.equal(Object.keys(pruneDailyCareer(manyDaily, 45)).length, 45);

    // Audio exposes heal and bossPhase2 safely in Node
    const audio = new DiceForgeAudio();
    assert.equal(typeof audio.heal, 'function');
    assert.equal(typeof audio.bossPhase2, 'function');
    audio.heal();
    audio.bossPhase2();
  } finally {
    if (prevStorage === undefined) delete globalThis.localStorage;
    else Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: prevStorage });
  }
});

