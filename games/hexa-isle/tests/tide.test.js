import test from 'node:test';
import assert from 'node:assert/strict';
import { EasternSea, landing, positionAt } from '../js/tide.js';
import { Reef, RADIUS, SPAN, seabed } from '../js/reef.js';

const FIRST = 118;

function journey(sea, target, material='stone', hz=60) {
  assert.ok(sea.launch(material));
  assert.equal(sea.launch(material),false);
  let t=0;
  while(sea.flying && sea.path.end<target) {
    sea.tick(1/hz);
    assert.ok(++t<hz*15);
  }
  const forecast=sea.path;
  assert.equal(sea.release(),true);
  assert.equal(sea.release(),false);
  assert.equal(forecast.end,sea.drop.end);
  while(!['perch','safe'].includes(sea.phase)) {
    sea.tick(1/hz);
    assert.ok(++t<hz*24);
  }
  assert.equal(sea.splash.x,forecast.end);
  return sea.drop;
}

test('wind, load and height affect the exact point where the beakful strikes water', () => {
  const bird = { x:500, y:110, vy:6, vx:168 };
  const stone = landing('stone',32,bird);
  const wood = landing('wood',32,bird);
  const lower = landing('stone',32,{...bird,y:80});
  assert.ok(wood.seconds>stone.seconds && lower.end<stone.end);
  assert.ok(landing('wood',-32,bird).end<wood.end);
  assert.ok(Math.abs(positionAt(wood,wood.seconds).y-4)<1e-8);
  assert.equal(positionAt(stone,stone.seconds+3).x,stone.end);
});

test('one continuous hold reaches the far shore, with a slower glide and an exact release point', () => {
  const fast = new EasternSea(FIRST);
  const fine = new EasternSea(FIRST);
  assert.equal(fine.launch('wood'),false);
  assert.equal(fine.trips,0);
  for (const s of [fast,fine])assert.ok(s.launch('stone'));
  fine.brake=1;
  for(let i=0;i<60;i++) {
    fine.tick(1/60);
    fast.tick(1/60);
  }
  assert.ok(fine.path.end+75<fast.path.end);
  fine.brake=0;
  while(fine.flying && fine.path.end<835)fine.tick(1/60);
  const x=fine.path.end;
  fine.release();
  while(fine.phase!=='perch')fine.tick(1/60);
  assert.equal(fine.splash.x,x);
  assert.ok(fine.reef.stones[0].x>775);
  for(let i=0;i<540;i++)fast.tick(1/60);
  assert.equal(fast.phase,'perch');
  assert.equal(fast.reef.lost,1);
  assert.equal(fast.reef.stones.length,0);
});

test('two stones support a branch through the surge at different refresh rates and breezes', () => {
  for(const hz of [30,60,120]) {
    const sea=new EasternSea(FIRST);
    for(const x of [665,795]) {
      for(let i=0;i<hz*2;i++)sea.tick(1/hz);
      journey(sea,x,'stone',hz);
    }
    assert.ok(sea.reef.canBridge && !sea.joined);
    const mid=sea.reef.anchor().center;
    journey(sea,mid,'wood',hz);
    assert.equal(sea.phase,'safe');
    assert.equal(sea.trips,3);
    assert.equal(sea.tides,1);
    assert.equal(sea.shelter,100);
    assert.ok(sea.reef.barrier.width>=SPAN);
    assert.equal(sea.reef.branches.length,1);
    const {a,b,length}=sea.reef.branches[0];
    assert.ok(Math.abs(Math.hypot(a.x-b.x,a.y-b.y)-length)<.4);
    assert.equal(sea.launch('stone'),false);
    sea.tick(1/60);
    assert.equal(sea.tides,1);
  }
});

test('driftwood misses if dropped outside the gap, leaving the original stones at the mercy of the tide', () => {
  const sea=new EasternSea(FIRST);
  journey(sea,667);
  journey(sea,796);
  const before=sea.reef.stones.map(s=>s.x);
  journey(sea,401,'wood');
  assert.equal(sea.phase,'perch');
  assert.equal(sea.reef.lost,1);
  assert.equal(sea.reef.branches.length,0);
  assert.ok(sea.reef.stones.some((p,i)=>Math.abs(before[i]-p.x)>30));
  assert.equal(sea.tides,1);
  assert.equal(sea.trips,3);
});

test('the same opening can also be completed without a branch by filling and widening the cut', () => {
  const sea=new EasternSea(FIRST);
  journey(sea,667);
  journey(sea,796);
  journey(sea,733);
  assert.ok(!sea.joined);
  assert.equal(sea.phase,'perch');
  while(sea.trips<16 && !sea.joined)journey(sea,733);
  assert.equal(sea.phase,'safe');
  assert.equal(sea.reef.branches.length,0);
  assert.ok(sea.trips>3 && sea.tides>1);
});

test('a rising pile intercepts the falling stone before water, and waiting on the cliff spends no trips', () => {
  const sea=new EasternSea(FIRST);
  journey(sea,465);
  const position=sea.reef.stones[0].x;
  for(let i=0;i<180;i++)sea.tick(1/60);
  assert.equal(sea.reef.stones[0].x,position);
  assert.equal(sea.trips,1);
  const impact=journey(sea,position);
  assert.ok(positionAt(impact,impact.seconds).y>RADIUS);
  assert.ok(sea.reef.stones[1].y>sea.reef.stones[0].y);
});

test('continuous ground, mass and contact do not depend on display steps', () => {
  const a=new Reef(26), b=new Reef(26);
  const c=seabed(27);
  assert.notEqual(a.bed.height(660),c.height(660));
  for(const x of [330,511,756,759,695,701,800]) {
    for(const reef of [a,b]) {
      reef.put(x,'stone',130);
      const rate=reef===a?30:120;
      for(let i=0;i<rate;i++)reef.step(1/rate);
    }
    assert.deepEqual(a.stones,b.stones);
  }
  assert.equal(a.stones.length+a.lost,7);
  for(const s of a.stones) {
    assert.ok(Number.isFinite(s.x+s.y) && s.y>=a.bed.support(s.x)-.5);
    for(const p of a.stones)if(s!==p)assert.ok(Math.hypot(s.x-p.x,s.y-p.y)>RADIUS*2-1);
  }
  assert.equal(a.put(NaN,'stone'),null);
  assert.equal(a.put(718,'boat'),null);
});

test('new coastlines remain playable after a missed shot, including deep cuts and fast currents', () => {
  for(const seed of [0,7,14,15,55,76,82]) {
    const sea=new EasternSea(seed);
    journey(sea,293);
    assert.ok(sea.reef.lost);
    const throws=[612,686,771,714,647,821];
    while(!sea.joined && sea.trips<25)journey(sea,throws[(sea.trips-1)%throws.length]);
    assert.equal(sea.phase,'safe',String(seed));
    assert.equal(sea.reef.stones.length+sea.reef.lost,sea.trips);
  }
});

test('a familiar cast sinks in a different bay while aiming at two new shoulders saves the boat', () => {
  const sameBay = new EasternSea(135);
  const readBay = new EasternSea(135);
  assert.ok(new Reef(FIRST).inShallows(795));
  assert.equal(sameBay.reef.inShallows(795),false);
  for(const x of [665,795,727,665,795,727,665])journey(sameBay,x);
  assert.ok(sameBay.reef.lost>0);
  assert.equal(sameBay.joined,false);
  for(const x of [526,654]) {
    assert.ok(readBay.reef.inShallows(x));
    journey(readBay,x);
  }
  journey(readBay,readBay.reef.anchor().center,'wood');
  assert.equal(readBay.phase,'safe');
});
