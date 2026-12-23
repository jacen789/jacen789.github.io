import test from 'node:test';
import assert from 'node:assert/strict';
import {
  Flood, WIDTH, HEIGHT, SEA, STONE, TOWN, POOL, CHANNEL, WALL, RATE, ROLES, GOAL, traceChannels, index,
} from '../js/flood.js';

function mark(game,role,path) {
  assert.ok(game.select(role));
  game.begin(...path[0]);
  for (const p of path.slice(1)) game.line(...p);
  game.stop();
}

function channel(offset,withWall=false,seed=0) {
  const game=new Flood(seed);
  const { source, villages }=game.land;
  const {x,y}=villages[0];
  const lane=source.y+offset;
  const path=[[source.x,source.y],[18,lane],[SEA+1,lane]];
  mark(game,0,path);
  mark(game,2,path);
  if (withWall) mark(game,1,[[x-3,y+4],[x-4,y],[x-3,y-4],[x+3,y-4],[x+4,y],[x+3,y+4],[x-3,y+4]]);
  return game;
}

function run(game,hz=60) {
  assert.ok(game.release());
  assert.equal(game.release(),false);
  while(game.flowing) game.tick(1/hz);
  return game;
}

test('each brush changes the shared terrain only where that material allows', () => {
  const game=new Flood();
  const before=game.land.kind.slice();
  const path=[[4,25],[SEA,25]];
  mark(game,0,path);
  assert.ok(game.land.kind.includes(CHANNEL));
  mark(game,1,path);
  assert.ok(game.land.kind.includes(WALL));
  const stone=[];
  before.forEach((k,i)=>{
    if(k===STONE || k===TOWN || k===POOL) assert.equal(game.land.kind[i],k);
    if(k===STONE) stone.push(i);
  });
  mark(game,2,path);
  assert.ok(stone.some(i=>game.land.kind[i]===CHANNEL));
  assert.ok(game.budget.every((v,i)=>v<ROLES[i].capacity && v>=0));
  assert.equal(game.select(3),false);
  assert.equal(game.begin(NaN,8),false);
  for(let i=0;i<3;i++) assert.ok(game.undo());
  assert.equal(game.undo(),false);
  assert.deepEqual(game.land.kind,before);
  assert.deepEqual(game.budget,ROLES.map(r=>r.capacity));
});

test('a long drag spends the same area as many small collinear pointer moves', () => {
  const a=new Flood(45), b=new Flood(45);
  mark(a,0,[[2,11],[79,35]]);
  mark(b,0,Array.from({length:121},(_,i)=>[2+77*i/120,11+24*i/120]));
  assert.deepEqual(a.budget,b.budget);
  assert.deepEqual(a.land.kind,b.land.kind);
  const cost=a.budget[0];
  mark(a,0,[[79,35],[2,11]]);
  assert.equal(a.budget[0],cost);
  assert.equal(a.history.length,1);
  for(let y=0;y<HEIGHT;y++) mark(a,0,[[0,y],[WIDTH-1,y]]);
  assert.equal(a.budget[0],0);
});

test('water is conserved with no negative depth, including during live construction and role changes', () => {
  const game=channel(8);
  game.release();
  for(let i=0;i<1000 && game.flowing;i++) {
    game.tick(1/RATE);
    if (i===310) {
      const before=game.storage;
      mark(game,1,[[22,33],[25,33]]);
      assert.equal(game.storage,before);
      assert.equal(game.undo(),false);
    }
    if (i%19===0) {
      assert.ok(game.water.every(x=>Number.isFinite(x)&&x>=0));
      assert.ok(Math.abs(game.added-game.out-game.storage)<1e-7);
    }
  }
  assert.ok(game.out>0);
});

test('an embankment can save a village, but the same embankment can cut off an alternative outlet', () => {
  const north=run(channel(-8));
  const protectedNorth=run(channel(-8,true));
  const south=run(channel(8));
  const blockedSouth=run(channel(8,true));
  assert.equal(north.safe,false);
  assert.equal(protectedNorth.phase,'saved');
  assert.equal(south.phase,'saved');
  assert.equal(blockedSouth.safe,true);
  assert.ok(blockedSouth.fraction<GOAL);
  assert.equal(blockedSouth.phase,'lost');
  assert.ok(south.fraction>blockedSouth.fraction+.12);
});

test('rewinding empties the river and restores the village while retaining the earthworks and their cost', () => {
  const game=run(channel(-8));
  const budget=game.budget.slice(),terrain=game.land.terrain.slice();
  const out=game.out;
  game.rewind();
  assert.equal(game.storage,0);
  assert.equal(game.added,0);
  assert.equal(game.wettest.damage,0);
  assert.deepEqual(game.budget,budget);
  assert.deepEqual(game.land.terrain,terrain);
  run(game,30);
  assert.equal(game.out,out);
  game.rewind();
  assert.ok(game.undo());
  assert.ok(game.budget[2]>budget[2]);
});

test('neglect, just a ditch through solid rock and a working diversion have different outcomes', () => {
  const idle=run(new Flood());
  const trial=channel(8);
  assert.ok(trial.undo());
  run(trial);
  const real=run(channel(8),120);
  assert.equal(idle.phase,'lost');
  assert.equal(trial.phase,'lost');
  assert.equal(real.phase,'saved');
  assert.equal(real.added,real.land.inflow);
  assert.ok(real.fraction>=GOAL && real.fraction<=1);
  assert.ok(real.out>trial.out);
});

test('widening a real bottleneck helps when a narrow cut leaves too much water upstream', () => {
  const game=new Flood(84);
  const bed=[[7,24],[18,22],[36,22],[48,27],[80,27]];
  const widening=bed.slice(0,4).map(([x,y])=>[x,y-3]);
  mark(game,0,bed);
  mark(game,2,bed);
  mark(game,1,[[18,33],[18,26],[26,26],[26,33],[18,33]]);
  run(game);
  assert.equal(game.safe,true);
  assert.ok(game.fraction<GOAL);
  game.rewind();
  mark(game,0,widening);
  mark(game,2,widening);
  run(game);
  assert.ok(game.fraction>.85 && game.succeeded);
});

test('only channels that reach the spring are damp and the indication follows a cut, a dam and undo', () => {
  const game=new Flood();
  const lane=[[7,25],[18,17],[81,17]];
  const connected=()=>traceChannels(game.land)[index(79,17)]>0;
  mark(game,0,lane);
  assert.equal(connected(),false);
  mark(game,2,lane);
  assert.ok(connected());
  mark(game,1,[[63,10],[63,24]]);
  assert.equal(connected(),false);
  game.undo();
  assert.ok(connected());
  assert.equal(game.added,0);
});
