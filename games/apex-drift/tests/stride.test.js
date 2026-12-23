import test from 'node:test';
import assert from 'node:assert/strict';
import { SunJourney, groveAt, stepCost, MARSH } from '../js/stride.js';

function run(step, drink, wait = 0.45, hz = 60) {
  const game = new SunJourney();
  const dt = 1 / hz;
  while (game.phase !== 'last') {
    assert.ok(game.time < 130);
    if (game.river && drink) game.drink();
    else game.move(step);
    while (!game.canAim) game.tick(dt);
    for (let i = 0; i < wait * hz; i++) game.tick(dt);
  }
  return game;
}

test('a rushing sun, shaded steps, two finite rivers and the final thirst matter to the route', () => {
  assert.ok(stepCost(1, 7, true) < stepCost(4, 7, true));
  assert.ok(run(7, true).enteredSun);
  assert.ok(run(7, true, 3).missedSun);
  const dry = run(7, false);
  const wet = run(7, true);
  assert.equal(dry.drinks, 0);
  assert.equal(wet.drinks, 2);
  assert.equal(wet.water, 0);
  assert.ok(wet.rivers.every(r => r.left === 0));
  assert.ok(wet.x > dry.x + 50 && wet.x < MARSH);
  assert.ok(wet.x > run(12, true).x);
});

test('the last throw changes the forest and who benefits from it, without rewriting the ending', () => {
  const game = run(7, true);
  const best = groveAt(game.x, 176, game.drinks, game.enteredSun);
  const desert = groveAt(game.x, 184, game.drinks, game.enteredSun);
  assert.ok(best.saved > desert.saved && best.trees > desert.trees);
  game.move(176 - game.x);
  assert.equal(game.move(11), false);
  for (let i = 0; i < 300; i++) game.tick(1 / 60);
  assert.equal(game.phase, 'end');
  assert.deepEqual(game.grove, best);
  assert.equal(game.move(7), false);
});

test('releasing on the river stops the draw, cancelling an aim never moves the giant', () => {
  const game = new SunJourney();
  game.beginAim();
  game.tick(0.64);
  game.cancel();
  game.release();
  assert.equal(game.phase, 'stand');
  assert.equal(game.drink(), false);
  for (let i = 0; i < 9; i++) {
    game.move(7);
    while (!game.canAim) game.tick(1 / 60);
  }
  const before = game.water;
  game.drink();
  game.release();
  for (let i = 0; i < 64; i++) game.tick(1 / 60);
  assert.ok(game.water > before && game.river.left > 0 && game.river.left < 38);
  assert.equal(game.phase, 'stand');
});

test('drinking and stride outcomes are stable from 30 to 120 Hz', () => {
  for (const length of [3.6, 5, 7, 8, 9, 10, 12]) {
    const paths = [30, 60, 120].map(hz => run(length, true, 0.4, hz));
    assert.equal(new Set(paths.map(game => game.x)).size, 1);
    assert.ok(paths.every(game => game.x < MARSH));
  }
});

test('an empty step into the river permits drinking or casting, never a free extra stride', () => {
  for(const drink of [false,true]) {
    const game=new SunJourney();
    while(!game.stranded) {
      game.move(7);
      while(!game.canAim)game.tick(1/60);
      assert.ok(game.paces.length<=15);
    }
    assert.equal(game.river.name,'渭');
    assert.equal(game.water,0);
    const at=game.x;
    if(drink) {
      assert.ok(game.drink());
      while(!game.canAim)game.tick(1/60);
      assert.ok(game.water>0);
      assert.equal(game.phase,'stand');
    } else {
      assert.ok(game.beginAim());
      game.tick(.55);
      game.release();
      assert.equal(game.phase,'last');
    }
    assert.equal(game.x,at);
  }
});

test('the actual landing uses the predicted sunset shade and water cost, even as the shadow lengthens', () => {
  const game=new SunJourney();
  assert.equal(game.shadeAt(10.45),'');
  assert.equal(game.shadeAt(10.45,11),'山阴');
  const d=10.02;
  const { cost,shade }=game.estimate(d);
  assert.equal(shade,'山阴');
  game.move(d);
  while(!game.canAim)game.tick(1/60);
  assert.equal(game.water,100-cost);
  assert.ok(game.paces[0].shaded);
});

test('a prior throw can buy a whole later stride with no stackable bonus or change to the riverbeds', () => {
  const previous=run(7,true);
  previous.move(176-previous.x);
  while(previous.phase!=='end')previous.tick(1/60);
  function next(grove) {
    const game=new SunJourney({day:1,grove});
    while(!game.casting) {
      if(game.river)game.drink();
      else game.move(8);
      while(!game.canAim)game.tick(1/60);
      game.tick(.16);
    }
    return game;
  }
  const plain=next(null);
  const shaded=next(previous.grove);
  assert.equal(plain.shadeAt(168),'');
  assert.equal(shaded.shadeAt(168),'邓林');
  assert.deepEqual(plain.rivers,shaded.rivers);
  assert.equal(shaded.paces.length,plain.paces.length+1);
  assert.equal(shaded.x,plain.x+8);
  assert.ok(shaded.x<MARSH);
  assert.notDeepEqual(previous.road,shaded.road);
  assert.deepEqual(shaded.road,new SunJourney(shaded.route).road);
  const retry=next(previous.grove);
  const nearest=shaded.plant(178);
  assert.equal(nearest.landing,shaded.x+shaded.min);
  assert.deepEqual(nearest,retry.plant(nearest.landing));
  assert.equal(nearest.saved,shaded.road.travellers.filter(x=>Math.abs(x-nearest.landing)<=nearest.radius).length);
});
