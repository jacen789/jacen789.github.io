import assert from 'node:assert/strict';
import test from 'node:test';
import { HERO_ROSTER } from '../js/core/constants.js';
import { LANDMARKS } from '../js/core/landmarks.js';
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
