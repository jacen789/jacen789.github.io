import assert from 'node:assert/strict';
import test from 'node:test';
import { HERO_ROSTER } from '../js/core/constants.js';
import { LANDMARKS } from '../js/core/landmarks.js';
import { createPracticeWorld } from '../js/engine/practice.js';
import { travelValley } from '../js/engine/roaming.js';
import { TRAILS } from '../js/ui/atlas.js';
import { beastPassage } from '../js/ui/field-notes.js';

test('each traveller gets an attributed passage, one concrete experiment and a real observation site or a battle note', () => {
  const prompts = new Set();
  for (const hero of HERO_ROSTER) {
    const [trial, site, cue] = TRAILS[hero.skill];
    const { chapter, quote } = beastPassage(hero.skill);
    assert.ok(chapter && quote, hero.name);
    assert.doesNotMatch(quote, /[QEF]/);
    assert.match(trial, /[QEF]/);
    if (site) {
      assert.ok(Object.hasOwn(LANDMARKS, site));
      assert.match(cue, /[QEF]/);
    } else assert.match(trial, /^对战/);
    prompts.add(trial);
  }
  assert.equal(prompts.size, HERO_ROSTER.length);
});

test('an unattended valley crosses every sky, keeps its bearings and loops without a pilot', () => {
  const w = createPracticeWorld({ heroIdx: 2, team: 0, scene: 'roam' });
  const pilot = w.getLocalMech();
  w.mechs.length = 0;
  w.getLocalMech = () => pilot;
  travelValley(w, 0);
  const opening = [w.camX, w.camY, w.camZoom];
  const skies = new Set(), sites = new Set();
  for (let i = 0; i < 144; i++) {
    skies.add(w.weather.condition);
    sites.add(w.practice.roam.site);
    travelValley(w, 1);
  }
  assert.deepEqual([...sites], ['mulberry', 'jade', 'grove', 'crag', 'ford']);
  assert.ok(['storm', 'wind', 'mist', 'snow'].every(s => skies.has(s)));
  assert.deepEqual([w.camX, w.camY, w.camZoom], opening);
  travelValley(w, 24, true);
  assert.deepEqual([w.camX, w.camY, w.camZoom], opening);
  assert.equal(w.mechs.length, 0);
});
