import test from 'node:test';
import assert from 'node:assert/strict';

import { birdsByDay, ValleyRecordings } from '../js/audio/valley-recordings.js';
import { MIGU_TREES } from '../js/core/landmarks.js';
import { HERO_ROSTER } from '../js/core/constants.js';
import { createPracticeWorld } from '../js/engine/practice.js';
import { activateHeroSkill } from '../js/engine/skills.js';
import { processNetEvents } from '../js/net/events.js';
import { validEvent } from '../js/net/snapshot-decode.js';

function studio(loader = async () => ({ ok: true, arrayBuffer: async () => new ArrayBuffer(32) })) {
  const voices = [];
  const ctx = {
    currentTime: 1,
    decodeAudioData: async data => ({ duration: data.byteLength * 2 }),
    createGain: () => ({
      gain: {
        value: 1,
        cancelScheduledValues() {},
        setTargetAtTime(level) { this.value = level; },
      },
      connect(bus) { this.bus = bus; },
      disconnect() { this.bus = null; },
    }),
    createBufferSource: () => ({
      playbackRate: { value: 1 },
      connect(node) { this.destination = node; },
      disconnect() { this.destination = null; },
      start(time, offset, duration) {
        assert.ok(time >= ctx.currentTime && offset >= 0);
        if (duration != null) assert.ok(offset + duration <= this.buffer.duration);
        voices.push(this);
        this.offset = offset;
      },
      stop(time) { this.finish = time; },
    }),
  };
  return { ctx, voices, sound: new ValleyRecordings(ctx, 'effects', 'score', loader) };
}

test('weather decodes once, fails closed on a partial file and leaves local casts available', async () => {
  const requests = [];
  const { sound } = studio(async url => {
    requests.push(url.pathname);
    return { ok: true, arrayBuffer: async () => new ArrayBuffer(6) };
  });
  await Promise.all([sound.acquire('weather'), sound.acquire('weather')]);
  await sound.acquire('weather');
  assert.equal(requests.length, 1);
  assert.ok(requests[0].endsWith('/audio/weather.mp3'));
  assert.ok(sound.failed.has('weather') && !sound.buffers.has('weather'));
  await sound.acquire('cuts');
  assert.ok(sound.buffers.has('cuts'));
});

test('the day and night tracks share twilight without restarting every frame or playing during a pause', async () => {
  const { sound, voices, ctx } = studio();
  await Promise.all(['night', 'ridge'].map(k => sound.acquire(k)));
  sound.score(0, false, false);
  const [day] = voices;
  const gain = day.destination.gain;
  assert.equal(day.destination.bus, 'score');
  const open = gain.value;
  sound.score(0, true, false);
  assert.ok(gain.value < open / 2);
  ctx.currentTime += 9;
  sound.score(.5, false, false);
  assert.equal(voices.length, 2);
  const moon = voices[1];
  const dim = moon.destination.gain.value;
  assert.ok(gain.value > 0 && dim > 0 && dim < open);
  sound.score(1, false, false);
  assert.ok(day.finish >= ctx.currentTime && moon.destination.gain.value > dim);
  ctx.currentTime += 15;
  sound.score(1, false, true);
  assert.ok(moon.finish >= ctx.currentTime);
  day.onended();
  moon.onended();
  assert.equal(day.destination, null);
  ctx.currentTime += 11;
  sound.score(1, false, false);
  assert.equal(voices[2].offset, 15);
  assert.equal(voices.length, 3);
  sound.dispose();
  assert.ok(voices[2].finish >= ctx.currentTime);
});

test('a tower warning makes room even if a wave and a drum have already started', async () => {
  const { sound, voices, ctx } = studio();
  await Promise.all(['cuts', 'ridge'].map(k => sound.acquire(k)));
  sound.score(0, false, false);
  sound.cast('frost', 2);
  sound.cast('pulse', 0);
  const before = voices.map(v => v.destination.gain.value);
  assert.equal(voices.length, 3);
  assert.equal(voices[1].destination.bus, 'effects');
  sound.warn();
  sound.score(0, true, false);
  voices.forEach((v, i) => assert.ok(v.destination.gain.value < before[i] / 4));
  ctx.currentTime += .1;
  sound.cast('frost', 2);
  assert.ok(voices[3].destination.gain.value < before[1] / 4);
  ctx.currentTime += 1;
  sound.cast('frost', 2);
  assert.equal(voices[4].destination.gain.value, before[1]);
  sound.stopEffects();
  assert.equal(voices[0].finish, undefined);
  for (const cue of voices.slice(1)) assert.ok(cue.finish >= ctx.currentTime);
});

test('a burst of identical effects does not stack, and no more than five short recordings play at once', async () => {
  const { sound, voices } = studio();
  await sound.acquire('cuts');
  for (let i = 0; i < 20; ++i) sound.cast('frost', 0);
  assert.equal(voices.length, 1);
  for (const h of HERO_ROSTER) for (const slot of [0, 1, 2]) sound.cast(h.skill, slot);
  assert.equal(voices.length, 5);
  for (const voice of voices) voice.onended();
  assert.ok(voices.every(v => !v.destination));
});

test('decoding is shared, a miss never replays later, and a bad response allows the synth to take over', async () => {
  let finish;
  const { sound, voices } = studio(() => new Promise(resolve => { finish = resolve; }));
  const pending = sound.acquire('cuts');
  assert.equal(sound.acquire('cuts'), pending);
  assert.equal(sound.cast('stone', 0), false);
  finish({ ok: true, arrayBuffer: async () => new ArrayBuffer(16) });
  await pending;
  assert.equal(voices.length, 0);
  assert.ok(sound.cast('stone', 0));
  assert.equal(voices.length, 2);
  let count = 0;
  const failed = studio(async () => { ++count; return { ok: false }; }).sound;
  await failed.acquire('ridge');
  for (let i = 0; i < 5; ++i) assert.equal(failed.score(0, false, false), false);
  assert.equal(count, 1);
  const pendingNight = sound.acquire('night');
  sound.dispose();
  finish({ ok: true, arrayBuffer: async () => new ArrayBuffer(32) });
  await pendingNight;
  assert.equal(sound.buffers.size, 0);
});

test('local canopy calls follow the trees and grass and fall quiet in combat, after dark or in heavy rain', () => {
  const me = { ...MIGU_TREES[0], hp: 100, maxHp: 100 };
  const bushes = [{ x: 40, y: 20, r: 28 }];
  const valley = { weather: { night: 0, rain: 0 }, bushes };
  assert.ok(birdsByDay(valley, me) > 0);
  const far = { ...me, x: 10, y: 20 };
  assert.equal(birdsByDay({ ...valley, bushes: [] }, far), 0);
  assert.ok(birdsByDay(valley, far) > 0);
  for (const changes of [{ hp: 25 }, { combatDelay: .2 }, { dead: true }]) {
    assert.equal(birdsByDay(valley, { ...me, ...changes }), 0);
  }
  for (const change of [{ night: 1 }, { rain: 1 }]) {
    assert.equal(birdsByDay({ ...valley, weather: { ...valley.weather, ...change } }, me), 0);
  }
});

test('each of the 60 casts sounds once for its owner, including guests, with no echo on a retry or duplicate packet', async () => {
  const { sound } = studio();
  await sound.acquire('cuts');
  for (const { idx: heroIdx, name, skill } of HERO_ROSTER) for (const slot of [0, 1, 2]) {
    const world = createPracticeWorld({ heroIdx, team: 0, coreMod: 0 });
    const me = world.getLocalMech();
    const expected = [{ type: 'spellblade', arg: { skill, slot } }];
    assert.ok(sound.cast(skill, slot), name);
    assert.ok(activateHeroSkill(world, me, slot, 0), name);
    assert.equal(activateHeroSkill(world, me, slot, 0), false, name);
    assert.deepEqual(world.soundEvents.filter(e => e.type === 'spellblade'), expected, name);

    const host = createPracticeWorld({ heroIdx, team: 1, coreMod: 0 });
    const remote = host.getLocalMech();
    Object.assign(remote, { kind: 'remote', playerId: 1 });
    Object.assign(host, { practice: null, duelMode: true, localMechId: -90 });
    assert.ok(activateHeroSkill(host, remote, slot, 0), name);
    assert.equal(host.soundEvents.filter(e => e.type === 'spellblade').length, 0, name);
    const events = host.netEvents.filter(e => ['kit', 'skill'].includes(e.fx))
      .map(({ fx, x, y, pid, val }, i) => ({ id: i + 1, k: 'fx', fx, x, y, who: pid, c: val }));
    assert.equal(events.length, 1, name);
    assert.ok(validEvent(events[0]));
    if (slot < 2) assert.equal(validEvent({ ...events[0], c: '1' }), false);
    const heard = [];
    const ctrl = { world, localId: 1, seenEventId: 0, onSound: (type, arg) => heard.push({ type, arg }), onVibrate() {} };
    processNetEvents(ctrl, events);
    processNetEvents(ctrl, events);
    assert.deepEqual(heard, expected, name);
    heard.length = 0;
    processNetEvents({ ...ctrl, seenEventId: 0, localId: 0 }, events);
    assert.deepEqual(heard, []);
  }
});

test('the dry cliff answers a stone call, but the same position under water does not echo', async () => {
  const { sound, voices, ctx } = studio();
  await sound.acquire('cuts');
  const me = { ownSkill: 'ghost', x: 830, y: 2290, hp: 150, maxHp: 150 };
  const w = { weather: { night: 1 }, zones: [] };
  sound.forest(w, me);
  sound.cast('ghost', 0);
  assert.equal(voices.length, 2);
  sound.cast('ghost', 2);
  assert.equal(voices.length, 2, 'a suppressed stone must not leave a separate echo');
  ctx.currentTime += 1;
  w.zones.push({ ...me, life: 3, radius: 130, kind: 'flood', delay: 0 });
  sound.forest(w, me);
  sound.cast('ghost', 0);
  assert.equal(voices.length, 3);
  sound.dispose();
});

test('the three extra beat sounds travel on the existing dance waves only to the performer', () => {
  const world = createPracticeWorld({ heroIdx: 18, team: 0, coreMod: 0, scene: 'roam' });
  const me = world.getLocalMech();
  Object.assign(me, { kind: 'remote', playerId: 2 });
  world.duelMode = true;
  assert.ok(activateHeroSkill(world, me, 2, 0));
  world.localMechId = 'host';
  for (let i = 0; i < 229; i++) world.advanceFrame(1 / 60);
  world.localMechId = me.id;
  const events = world.netEvents.filter(e => e.fx === 'wave')
    .map(({ fx, pid, x, y, val }, i) => ({ k: 'fx', fx, who: pid, x, y, c: val, id: i + 1 }));
  assert.ok(events.every(validEvent));
  const heard = [];
  for (const localId of [0, 2]) {
    const ctrl = { world, localId, seenEventId: 0, onSound: t => heard.push(t) };
    processNetEvents(ctrl, events);
    processNetEvents(ctrl, events);
    assert.equal(heard.filter(e => e === 'danceStep').length, localId === 2 ? 3 : 0);
  }
});
