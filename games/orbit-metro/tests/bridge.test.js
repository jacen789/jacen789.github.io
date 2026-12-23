import test from 'node:test';
import assert from 'node:assert/strict';
import { Meeting, nightSky, shortest, possibleMoves, birdsFor } from '../js/bridge.js';
import { crossingAt, crossingPoint, frameFor } from '../js/scene.js';

test('the bridge takes one step per bird, only birds that carried a person change banks', () => {
  const game=new Meeting(nightSky(0));
  assert.deepEqual(game.state.flock,[4,3]);
  assert.ok(game.moves.some(m=>m.who===1));
  assert.equal(game.active,0);
  assert.equal(game.cross(3),null);
  game.choose(1);
  const first=game.cross(6);
  assert.equal(first.move.cost,3);
  assert.deepEqual(game.state.flock,[7,0]);
  assert.equal(game.state.left,10);
  game.cross(2);
  assert.deepEqual(game.state.flock,[3,4]);
  assert.equal(game.state.left,6);
  assert.equal(game.undo(),true);
  assert.deepEqual(game.state.flock,[7,0]);
  assert.deepEqual(game.state.at,[0,6]);
  assert.equal(game.state.left,10);
  assert.equal(game.active,0);
});

test('nobody can walk to a bank, cross the other person, turn back or spend the other flock', () => {
  const game = new Meeting(nightSky(0));
  assert.equal(game.cross(0),null);
  assert.equal(game.cross(7),null);
  assert.equal(game.cross(-1),null);
  assert.equal(game.cross(1.5),null);
  assert.equal(game.cross(4),null);
  assert.equal(game.choose('0'),false);
  assert.ok(game.cross(2));
  assert.equal(game.cross(1),null);
  assert.ok(game.cross(4));
  assert.equal(game.cross(1),null);
  assert.equal(game.cross(5),null);
  assert.equal(game.met,false);
  assert.ok(game.cross(4));
  assert.equal(game.met,true);
  assert.equal(game.ended,true);
  assert.deepEqual(game.state.at,[4,4]);
  assert.equal(game.cross(4),null);
  assert.equal(game.hint(),null);
});

test('dawn ends the crossing while an undo restores the full previous night', () => {
  const night = nightSky(0);
  const game = new Meeting(night);
  const seen = new Set();
  let dawn=0, stuck=0, wins=0;
  function visit() {
    const state=game.state;
    if (game.ended) {
      if (game.met) wins++;
      else if (game.tooLate) dawn++;
      else stuck++;
      assert.deepEqual(game.moves,[]);
      return;
    }
    for (const {who,to} of game.moves) {
      game.choose(who);
      const path = game.hint();
      assert.deepEqual(path,shortest(night,state)?.[0] ?? null);
      game.choose(who);
      assert.ok(game.cross(to));
      if (!game.met) assert.ok(game.state.at[0] < game.state.at[1]);
      seen.add(game.state.at.join());
      visit();
      assert.ok(game.undo());
      assert.deepEqual(game.state,state);
    }
  }
  visit();
  assert.ok(seen.size>=8 && dawn>0 && stuck>0 && wins>0);
  assert.equal(game.undo(),false);
});

test('both banks must move in every generated sky, hints are legal and keep the total flock constant', () => {
  const arrangements = new Set();
  for (let seed=1;seed<=512;seed++) {
    const night = nightSky(seed);
    arrangements.add(night.stars.join());
    const game = new Meeting(night);
    assert.deepEqual(nightSky(seed),night);
    const total = night.birds[0]+night.birds[1];
    const first=shortest(night);
    const steps=first.reduce((sum,m)=>sum+m.cost,0);
    assert.ok(steps<night.steps);
    assert.equal(shortest({...night, steps: steps-1}),null);
    for (let i=0;i<first.length;i++) {
      const before=game.state;
      const hint=game.hint();
      assert.ok(hint);
      assert.equal(before,game.state);
      assert.equal(birdsFor(night,before.at[hint.who],hint.to),hint.cost);
      assert.ok(game.cross(hint.to));
      assert.ok(game.state.flock.every(n=>n>=0 && n<=total));
      assert.equal(game.state.flock[0]+game.state.flock[1],total);
    }
    assert.ok(game.met);
    assert.ok(game.state.at[0]>0 && game.state.at[1]<night.stars.length-1);
    assert.equal(game.state.left,night.steps-steps);
    assert.deepEqual(possibleMoves(night,game.state),[]);
  }
  assert.ok(arrangements.size>450);
});

test('a sky permits several lines, different meeting places and real missed connections', () => {
  for (let seed=0;seed<512;seed++) {
    const game=new Meeting(nightSky(seed));
    assert.ok([0,1].some(who=>game.moves.filter(m=>m.who===who).length>1),
      'at least one traveller should have a choice of opening stars');
    const starts=new Set(), ends=new Set(), times=new Set();
    let misses=0;
    function count() {
      if (game.met) {
        const {who,to}=game.history[0].move;
        starts.add(who+'/'+to);
        ends.add(game.state.at[0]);
        times.add(game.state.left);
      } else if (game.ended) {
        misses++;
      } else {
        for (const {who,to} of game.moves) {
          game.choose(who);
          assert.ok(game.cross(to));
          count();
          game.undo();
        }
      }
    }
    count();
    assert.ok(starts.size>1 && ends.size>1 && times.size>1 && misses>0,'sky '+seed);
  }
});

test('both people can lead, and sending every possible bird is not an automatic win', () => {
  const first=new Meeting(nightSky(0));
  const starters=new Set();
  for (const move of first.moves) {
    first.choose(move.who);
    first.cross(move.to);
    if(first.hint()) starters.add(move.who);
    first.undo();
  }
  assert.deepEqual([...starters],[0,1]);
  let won=false, lost=false;
  for (let seed=0;seed<60;seed++) {
    const game=new Meeting(nightSky(seed));
    while(!game.ended) {
      const target=game.moves.filter(m=>m.who===game.active).at(-1);
      game.cross(target.to);
    }
    if (game.met) won=true; else lost=true;
  }
  assert.ok(won && lost);
});

test('the last bridge reaches the waiting traveller in a short split screen', () => {
  const night={ stars:[0,-.75,.5,-.75,.125,-.75,.75,-1,0],birds:[5,2],steps:14 };
  const game=new Meeting(night);
  assert.ok(game.cross(1));
  assert.ok(game.cross(5));
  const options=game.options();
  const last=options.find(m=>m.meet);
  assert.equal(last.cost,game.state.left);
  for(const [width,height] of [[280,402],[320,400],[360,400],[320,416],[360,640],[640,360]]) {
    const frame=frameFor({width,height,mode:'playing'},night);
    const target=crossingPoint(frame,last);
    const nearby=crossingPoint(frame,options.find(m=>m.to===3));
    assert.ok(Math.hypot(target.x-nearby.x,target.y-nearby.y)>=44);
    assert.equal(crossingAt(frame,options,target),last);
  }
  assert.ok(game.cross(last.to));
  assert.ok(game.met && game.state.left===0);
});
