import test from 'node:test';
import assert from 'node:assert/strict';
import { recordNote } from '../js/core/battle-log.js';
import { HERO_ROSTER } from '../js/core/constants.js';
import { Director, inShot } from '../js/core/director.js';
import { projectShot } from '../js/engine/world-camera.js';
import { FIELD_FEATS, fieldFeat, personalFeats } from '../js/core/field-feats.js';
import { updateMatchWeather } from '../js/core/river-weather.js';
import { grantKillRewards } from '../js/engine/death-respawn.js';
import { SimulationWorld } from '../js/engine/world.js';
import { CareerStore } from '../js/platform/career.js';
import { FieldCalls } from '../js/ui/field-calls.js';

function scene(watch = false) {
  const el = {
    dataset: {}, textContent: '',
    toggleAttribute(attr, on) { if (attr === 'data-line') this.shown = on; },
    removeAttribute(attr) { if (attr === 'data-call') delete this.dataset.call; },
  };
  let sounds = 0;
  const calls = new FieldCalls(el, { playTone() { sounds++; } });
  const w = new SimulationWorld();
  const pilot = w.startSolo({ team: 0, heroIdx: HERO_ROSTER.find(h => h.skill === 'pulse').idx,
    rosterSeed: 9, aiEnabled: watch });
  const rival = w.mechs.find(m => m.team === 1);
  const film = w.cinema = watch ? new Director(pilot, true) : null;
  Object.assign(w, { camX: pilot.x, camY: pilot.y, camZoom: 1, simTime: 1 });
  film?.rememberFrame(w);
  calls.update(w, 0);
  return { calls, el, w, pilot, rival, film, sounds: () => sounds };
}

test('the shared line gives an action on changing weather, without sound spam or displacing an alarm', () => {
  for (const watching of [false, true]) {
    const { calls, el, w, sounds, film } = scene(watching);
    updateMatchWeather(w.weather, 38.4);
    if (film) film.title = '破山开道';
    else w.banner = { siegeId: 'gate' };
    calls.update(w, .1);
    assert.equal(el.textContent, '');
    w.banner = null;
    if (film) film.title = '';
    calls.update(w, .5);
    assert.equal(el.dataset.call, 'sky');
    assert.match(el.textContent, /雷雨.*上岸/);
    for (let i = 0; i < 60; i++) calls.update(w, .07);
    assert.equal(el.shown, false);
    assert.equal(sounds(), 1);
    updateMatchWeather(w.weather, 68.5);
    calls.update(w, .1);
    assert.match(el.textContent, /河雾.*停手/);
  }
});

test('a brief camera pass is quiet, lingering in water gets one reminder, private ground stays private', () => {
  const { calls, el, w, pilot, sounds } = scene();
  const zone = { kind: 'flood', x: pilot.x, y: pilot.y, radius: 120, life: 5, delay: 0, team: 1 };
  w.zones.push(zone);
  w.hasSight = () => false;
  zone.artId = 'pulse_e';
  for (let i = 0; i < 5; i++) calls.update(w, .26);
  assert.equal(el.textContent, '');
  w.hasSight = () => true;
  calls.update(w, .26);
  assert.equal(el.textContent, '');
  calls.update(w, .55);
  assert.match(el.textContent, /弱水.*击退/);
  w.zones.pop();
  calls.update(w, 8);
  w.zones.push(zone);
  calls.update(w, .3);
  calls.update(w, .8);
  assert.equal(sounds(), 1);
  assert.equal(el.textContent, '');
});

test('a first distant feat gets the next frame, then a quiet camera stays there without chasing repeats', () => {
  const { calls, el, w, rival, film } = scene(true);
  Object.assign(rival, { x: 2650, y: 1200 });
  const gate = { x: 2530, y: 875 };
  recordNote(w, rival, 'lostLock', gate);
  gate.y = 2800;
  film.tick(w, .016, false);
  projectShot(w, .016);
  calls.update(w, .016);
  assert.equal(film.fly, 0);
  assert.ok(!film.insert);
  assert.ok(inShot(w, rival) && inShot(w, { x: 2530, y: 875 }));
  assert.equal(film.current.lead, rival.id);
  assert.match(el.textContent, /雾隐门前/);
  Object.assign(rival, { x: 100, y: 3100 });
  recordNote(w, rival, 'lostLock');
  assert.ok(!film.pendingFeat);
});

test('an insert preserves the interrupted frame, flight, chapter and viewing clock even at 2×', () => {
  for (const reduced of [true, false]) {
    const { w, rival, film, el, calls, sounds } = scene(true);
    Object.assign(w, { camX: 1210, camY: 1310, camZoom: 1.11 });
    film.rememberFrame(w);
    film.rate = 2;
    film.exchangeUntil = 2;
    film.caption = '这一击还未落下';
    film.ends = 3;
    Object.assign(rival, { x: 2900, y: 2650 });
    recordNote(w, rival, 'lostLock');
    const show = dt => {
      film.tick(w, dt, reduced);
      projectShot(w, dt);
      calls.update(w, dt);
    };
    show(.016);
    assert.ok(film.insert && inShot(w, rival));
    assert.match(el.textContent, /雾隐门前/);
    const zoom = w.camZoom;
    show(.8);
    assert.equal(w.camZoom === zoom, reduced);
    show(1.02);
    assert.ok(!film.insert);
    assert.deepEqual([w.camX, w.camY, w.camZoom, film.clock], [1210, 1310, 1.11, 0]);
    assert.equal(el.textContent, film.caption);
    assert.equal(sounds(), 1);
    recordNote(w, rival, 'reversal');
    show(.016);
    assert.ok(film.insert);
    film.cut();
    assert.equal(film.insert, null);
  }
});

test('a first distant triple and fifth kill get a cut even on a shutdown, repeats do not', () => {
  const { w, pilot, rival, film, calls, el } = scene(true);
  const victim = w.mechs.find(m => m !== pilot && m.team === pilot.team);
  Object.assign(rival, { x: 2350, y: 1780 });
  Object.assign(victim, { x: 2490, y: 1820 });
  const show = dt => {
    film.tick(w, dt, true);
    projectShot(w, dt);
    calls.update(w, dt);
  };
  for (const n of [1, 2, 3, 4, 5, 6, 3, 5]) {
    const first = n > (rival.maxStreak || 0);
    rival.streak = n - 1;
    grantKillRewards(w, rival, victim, 'cut', 4);
    show(.016);
    if (first && [3, 5].includes(n)) {
      assert.ok(inShot(w, rival) && inShot(w, victim));
      assert.equal(el.textContent, rival.skin.name + (n === 3 ? '「三连决胜」' : '「五连绝世」'));
      show(1.81);
    }
    assert.ok(!film.insert && !film.fly);
    assert.ok(!el.textContent);
  }
});

test('a repeat stays local to the camera, follow never inherits a director call', () => {
  const { calls, el, w, pilot, rival, film } = scene(true);
  recordNote(w, pilot, 'echo', pilot);
  film.tick(w, .016, true);
  recordNote(w, pilot, 'echo', rival);
  film.tick(w, .016, true);
  calls.update(w, .1);
  assert.equal(el.textContent, '');
  recordNote(w, pilot, 'echo', pilot);
  film.tick(w, .016, true);
  calls.update(w, .1);
  assert.match(el.textContent, /夔.*余雷/);
  assert.equal(w.battleLogs[0].length, 1);
  assert.equal(film.slow, 0);
  film.fly = .5;
  calls.update(w, .1);
  assert.equal(el.textContent, '');
  film.cut();
  film.automatic = false;
  w._camAlly = rival.heroIdx;
  calls.update(w, .1);
  assert.equal(el.textContent, '');
});

test('actors earn their own callout in frame, but a bot or borrowed seat cannot earn my medal', () => {
  const { w, el, pilot, calls } = scene();
  const bot = w.mechs.find(m => m !== pilot && m.team === pilot.team);
  Object.assign(bot, { x: pilot.x + 10, y: pilot.y });
  recordNote(w, bot, 'lostLock');
  calls.update(w, .1);
  assert.equal(el.textContent, bot.skin.name + '「雾隐门前」热雾截断追光');
  assert.deepEqual([...personalFeats(w, bot)], []);
  assert.deepEqual([...personalFeats(w, pilot)], []);
  bot.kind = 'remote';
  assert.deepEqual([...personalFeats(w, bot)], []);
  w.aiEnabled = w.usedAIThisRun = true;
  recordNote(w, pilot, 'echo');
  calls.update(w, .1);
  assert.match(el.textContent, /夔「隔岸闻雷」/);
  w.aiEnabled = false;
  assert.deepEqual([...personalFeats(w, pilot)], []);
  w.usedAIThisRun = false;
  w.soloBlessing = true;
  assert.deepEqual([...personalFeats(w, pilot)], []);
});

test('a new in-frame result succeeds an environmental feat without replaying either line', () => {
  const { w, el, calls, pilot, film, rival } = scene(true);
  Object.assign(rival, { x: pilot.x + 80, y: pilot.y });
  recordNote(w, pilot, 'echo');
  film.tick(w, .016, true);
  calls.update(w, .1);
  assert.equal(el.dataset.call, 'feat');
  assert.deepEqual([...personalFeats(w, pilot)], []);
  film.defeat(rival, pilot, 'quad');
  calls.update(w, .9);
  assert.match(el.textContent, /一战破四敌/);
  assert.equal(el.dataset.call, undefined);
  film.caption = '';
  calls.update(w, .1);
  assert.equal(el.textContent, '');
});

test('a personal feat needs a confirmed outcome on the right side and a hands-on result', () => {
  const { calls, el, w, pilot, rival } = scene();
  recordNote(w, pilot, 'ultimate');
  recordNote(w, rival, 'lostLock');
  recordNote(w, pilot, 'feather');
  assert.deepEqual([...personalFeats(w, pilot)], []);
  recordNote(w, pilot, 'echo');
  calls.update(w, .1);
  assert.match(el.textContent, /夔.*余雷/);
  const fieldFeats = personalFeats(w, pilot);
  assert.deepEqual([...fieldFeats], ['echo']);
  const store = new CareerStore(null);
  const entry = { heroIdx: pilot.heroIdx, fieldFeats };
  const unlocked = opts => store.recordMatch(opts).newlyUnlocked.map(a => a.id).filter(id => id.startsWith('field_'));
  assert.deepEqual(unlocked({ ...entry, usedAI: true }), []);
  assert.deepEqual(unlocked({ ...entry, isMultiplayer: true }), ['field_echo']);
  assert.deepEqual(unlocked(entry), []);
  assert.equal(store.getSummary().achievements.find(a => a.name === FIELD_FEATS.echo.name).done, true);
  assert.equal(fieldFeat('wetted', { hp: 40, damage: 44, normal: 39 }), 'ground');
  assert.equal(fieldFeat('dried', { hp: 40, damage: 38, normal: 41 }), null);
  assert.equal(fieldFeat('wetted', { hp: 40, damage: 44, normal: 40 }), null);
  assert.equal(fieldFeat('ground'), null);
});

test('later sight or reconnecting cannot replay an old note as a fresh announcement', () => {
  const { calls, el, w, pilot } = scene();
  recordNote(w, pilot, 'echo');
  calls.update(w, .1, 15);
  assert.equal(el.textContent, '');
  w.battleLogs[0] = [...w.battleLogs[0]];
  calls.update(w, .1);
  assert.equal(el.textContent, '');
});
