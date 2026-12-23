import { clamp, lerp } from '../../../shared/app-kit.js';
import { createRngToolkit } from '../../../shared/rng.js';

// One continuous coastline. Heights and stone positions are in world units,
// with zero at the waterline. Resting centres sit above the *whole* contact
// patch, so a stone can bridge a notch or roll off its shoulder.
export const RADIUS = 28;
export const SPAN = 153;
export const SHELF = [351, 951];
const EDGE = 280;
const FLOOR = -253;
const BEAM = 158;
const D = RADIUS * 2;
const STEP = 1/120;
const exposed = stone => stone.y + RADIUS > 0;

function sample(profile,x) {
  const u = clamp(x-EDGE,0,profile.length-1);
  const i = Math.floor(u);
  return lerp(profile[i],profile[Math.min(i+1,profile.length-1)],u-i);
}

export function seabed(seed) {
  const r = createRngToolkit(seed);
  const depth = r.range(67,89);
  const waves = [[r.range(32,49),r.range(29,48)],[r.range(12,27),r.range(16,28)],[6,r.range(7,13)]]
    .map(([a,w])=>[a,w,r.range(0,Math.PI*2)]);
  // The sea floor falls away into a channel. Its shoulders can catch a
  // rolling stone but the centre may lead straight to deep water.
  const channel = createRngToolkit('shoals:' + seed);
  const cut = channel.range(SHELF[0], SHELF[1]);
  const width = channel.range(85, 149);
  const sink = channel.range(83, 195);
  const shape = new Float32Array(1020-EDGE+1);
  const base = new Float32Array(shape.length);
  for(let i=0;i<shape.length;i++) {
    const x=i+EDGE;
    let y=-depth;
    for (const [a,w,phase] of waves) y+=a*Math.sin(x/w+phase);
    const edge = clamp((width - Math.abs(x - cut)) / 100, 0, 1);
    y -= sink * edge * edge * (3 - 2 * edge);
    const fall=Math.max(SHELF[0]+36-x,x-SHELF[1]+36,0);
    shape[i]=Math.max(FLOOR,Math.min(-28,y)-.031*fall*fall);
  }
  for(let i=0;i<base.length;i++) {
    let level=FLOOR;
    for(let j=-RADIUS;j<=RADIUS;j++) {
      if(i+j<0 || i+j>=shape.length)continue;
      level=Math.max(level,shape[i+j]+Math.sqrt(RADIUS**2-j*j));
    }
    base[i]=level;
  }
  return {
    height: x=>sample(shape,x),
    support: x=>sample(base,x),
    theme:r.int(0,2), current:r.range(-24,24),
    breeze:r.range(-17,17), gust:r.range(8,34), phase:r.range(.1,6),
  };
}

// Only connected, emergent rock tops and the branches lodging between them
// count. Neither the contour generation nor the win condition tests a recipe.
function longest(stones,branches) {
  const intervals=[];
  for (const s of stones) if(exposed(s))intervals.push([s.x-RADIUS,s.x+RADIUS]);
  for (const {a,b} of branches) if(exposed(a)&&exposed(b))intervals.push([a.x,b.x]);
  intervals.sort((a,b)=>a[0]-b[0]);
  let left=0, right=0, width=0, end=0;
  for(const [a,b] of intervals) {
    if(a>right+4)left=a;
    right=Math.max(b,right);
    if(right-left>width){width=right-left;end=right;}
  }
  return {width,end};
}

// Position constraints use the same displacements for opposing contact forces.
// Tangential friction acts only during contact, preserving free motion in water.
function contact(a,b,distance,rigid=false) {
  const x=b.x-a.x, y=b.y-a.y;
  const d2=x*x+y*y;
  if(!rigid && d2>=distance*distance)return;
  const d=Math.sqrt(d2);
  const nx=d?x/d:0, ny=d?y/d:1;
  const push=(distance-d)*.5;
  const slide=((b.x-b.px-a.x+a.px)*ny-(b.y-b.py-a.y+a.py)*nx)*.5;
  const grip=rigid?0:clamp(slide,-push*.48,push*.48);
  const dx=nx*push-ny*grip, dy=ny*push+nx*grip;
  a.x-=dx;a.y-=dy;
  b.x+=dx;b.y+=dy;
}

function support(s,bed) {
  const foot=bed.support(s.x);
  if(s.y>=foot)return;
  const slope=(bed.support(s.x+1)-bed.support(s.x-1))*.5;
  const push=(foot-s.y)/(1+slope*slope);
  const slip=((s.x-s.px)+(s.y-s.py)*slope)/(1+slope*slope);
  const friction=clamp(slip,-push*.69,push*.69);
  s.x-=slope*push+friction;
  s.y+=push-slope*friction;
}

export class Reef {
  constructor(seed=0) {
    this.seed=seed;
    this.bed=seabed(seed);
    this.stones=[];
    this.branches=[];
    this.barrier=longest([],[]);
    this.lost=0;
    this.lag=0;
  }

  get joined() { return this.barrier.width>=SPAN; }
  get canBridge() { return Boolean(this.anchor()); }

  anchor(x) {
    let closest=Infinity, pair=null;
    for(let i=0;i<this.stones.length;i++) {
      const first=this.stones[i];
      if(!exposed(first))continue;
      for(let j=0;j<i;j++) {
        const other=this.stones[j];
        if(!exposed(other))continue;
        const a=first.x<other.x?first:other, b=a===first?other:first;
        const dx=b.x-a.x;
        if(dx<=D+4 || dx>BEAM || Math.abs(b.y-a.y)>D)continue;
        const center=(a.x+b.x)*.5;
        const gap=x===undefined?0:Math.abs(center-x);
        if(gap>Math.max(28,BEAM*.5-dx*.28)||gap>=closest)continue;
        if(this.branches.some(link=>link.a===a&&link.b===b))continue;
        closest=gap;
        pair={a,b,center,length:Math.hypot(dx,b.y-a.y)};
      }
    }
    return pair;
  }

  // Mark shallow ground or a pile already at the waterline, never a promise
  // that the next stone will stay put after the current shifts.
  inShallows(x) {
    return x>=SHELF[0] && x<=SHELF[1] &&
      (this.bed.support(x)>=-RADIUS*4.5 || this.contactHeight(x)>0);
  }

  contactHeight(x) {
    let y=0;
    for(const a of this.stones) {
      const dx=a.x-x;
      if(Math.abs(dx)<D)y=Math.max(y,a.y+Math.sqrt(D*D-dx*dx));
    }
    return y;
  }

  put(x,material='stone',speed=0) {
    if(!Number.isFinite(x+speed))return null;
    if(material==='wood') {
      const link=this.anchor(x);
      if(link)this.branches.push(link);
      else this.lost++;
      this.barrier=longest(this.stones,this.branches);
      return link;
    }
    if(material!=='stone')return null;
    if(x<SHELF[0]-RADIUS || x>SHELF[1]+RADIUS) {
      this.lost++;
      return null;
    }
    const y=this.contactHeight(x);
    const s={x,y,px:x-speed*.31*STEP,py:y+185*STEP,turn:0};
    this.stones.push(s);
    return s;
  }

  step(dt,wave=0) {
    this.lag+=dt;
    while(this.lag+1e-10>=STEP) {
      this.lag-=STEP;
      this.solve(wave);
    }
    this.barrier=longest(this.stones,this.branches);
  }

  solve(wave) {
    const {stones,branches,bed}=this;
    if(!stones.length)return;
    for(const s of stones) {
      const sheltered=branches.some(b=>b.a===s||b.b===s);
      const pressure=wave*clamp((s.y+55)/55,0,1)*(sheltered?.23:1);
      const vx=(s.x-s.px)*.954+(bed.current*5.5-pressure*1860)*STEP*STEP;
      const vy=(s.y-s.py)*.968-1120*STEP*STEP;
      s.px=s.x;s.py=s.y;
      s.x+=vx;s.y+=vy;
    }
    for(let pass=0;pass<5;pass++) {
      for(const {a,b,length} of branches)contact(a,b,length,true);
      for(let i=0;i<stones.length;i++) {
        for(let j=0;j<i;j++)contact(stones[i],stones[j],D);
        support(stones[i],bed);
      }
    }
    for(let i=stones.length-1;i>=0;i--) {
      const s=stones[i];
      s.turn+=(s.x-s.px)/RADIUS;
      if(s.y>FLOOR+RADIUS+1 && s.x>=EDGE && s.x<=1020)continue;
      this.lost++;
      stones.splice(i,1);
      this.branches=this.branches.filter(b=>b.a!==s&&b.b!==s);
    }
  }
}
