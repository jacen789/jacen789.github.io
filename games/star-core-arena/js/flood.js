import { clamp, lerp } from '../../../shared/app-kit.js';
import { createRngToolkit } from '../../../shared/rng.js';

export const WIDTH=86;
export const HEIGHT=50;
export const SEA=80;
export const SIZE=WIDTH*HEIGHT;
export const ROLES=[
  { id:'dragon', name:'应龙', act:'开河', radius:3.05, capacity:666 },
  { id:'turtle', name:'玄龟', act:'筑堤', radius:1.9, capacity:138 },
  { id:'yu', name:'大禹', act:'凿山', radius:3.25, capacity:121 },
];
export const EARTH=0, STONE=1, CHANNEL=2, WALL=3, SHORE=4, TOWN=5, POOL=6;
export const RATE=84;
export const POUR=8;
export const DURATION=17;
export const GOAL=.75;

export function index(x,y) { return y*WIDTH+x; }
export function slope(x) { return (SEA-x)*.032; }
const hill=(x,y,rx,ry)=>Math.exp(-((x/rx)**2+(y/ry)**2));

// The undisturbed valley and every subsequent intervention share this one
// height field. No invisible pipe, target path, or sequence of jobs is checked.
export function basin(seed=0) {
  const random=createRngToolkit(seed);
  const start=seed===0?25:random.int(14,36);
  const outlet=seed===0?23:random.int(13,37);
  const bend=seed===0?3.2:random.range(2,6.5)*random.pick([-1,1]);
  const phase=random.range(0,6.28);
  const axis=x=>lerp(start,outlet,clamp((x-8)/72,0,1))+bend*Math.sin((x-8)*.087);
  const source={x:7,y:start};
  const villages=[seed===0?28:random.int(22,31),seed===0?61:random.int(56,67)].map((x,i)=>({
    x, y:Math.round(axis(x)+(seed===0?(i?1:-1):random.int(-2,2))),
    name:i===0?'桑村':'稻村', cells:[], damage:0, depth:0,
  }));
  const ridgeX=seed===0?44:random.int(38,48);
  const shoulder=seed===0?-1:random.pick([-1,1]);
  const ranges=[
    [ridgeX,axis(ridgeX)+shoulder*4,3.6,12,2.6],
    [ridgeX+shoulder*5,axis(ridgeX)-shoulder*17,4.2,8,2.2],
    [17,start+shoulder*15,5.2,7.4,2.2],
    [69,outlet-shoulder*16,5.1,7.8,2.45],
  ];
  const terrain=new Float32Array(SIZE);
  const kind=new Uint8Array(SIZE);
  const mouths=[];
  for(let y=0;y<HEIGHT;y++) for(let x=0;x<WIDTH;x++) {
    const i=index(x,y);
    if(x>=SEA) {kind[i]=SHORE; terrain[i]=-2.8;continue;}
    const dy=y-axis(x);
    const edge=Math.max(0,6-Math.min(y,HEIGHT-1-y))**2*.038;
    const bank=Math.min(1.24,(dy/22)**2)*.67;
    const bump=.096*Math.sin(y*.72+x*.23+phase)+.078*Math.cos(y*.41-x*.66);
    let height=slope(x)+bank+edge+bump-.54*hill(0,dy,1,4.4);
    let rock=0;
    for(const [cx,cy,rx,ry,a] of ranges) {
      rock=Math.max(rock,a*hill(x-cx+Math.sin(y*.53+phase)*.88,y-cy,rx,ry));
    }
    if(rock>.84) {kind[i]=STONE;height+=rock;}
    else height+=rock*.37;
    for(const village of villages) {
      const d=Math.hypot(x-village.x,y-village.y);
      if(d>2.2) continue;
      kind[i]=TOWN;
      height=slope(x)-.36;
      village.cells.push(i);
    }
    const dist=Math.hypot(x-source.x,y-source.y);
    if(dist<4.1) {
      kind[i]=POOL;
      height=slope(x)-1.15;
      if(dist<2.5) mouths.push(i);
    }
    terrain[i]=height;
  }
  return {
    seed,source,villages,terrain,kind,mouths,axis,ranges,
    inflow:seed===0?460:random.int(410,534),
  };
}

// A damp channel is connected by a shared edge to the source. This visual
// aid has no bearing on the flux calculation, water capacity or scoring.
export function traceChannels({ kind, source }) {
  const reached=new Uint16Array(SIZE);
  const cells=new Uint16Array(SIZE);
  let count=0;
  function add(i,step) {
    if(reached[i] || (kind[i]!==CHANNEL && kind[i]!==POOL))return;
    reached[i]=step;
    cells[count++]=i;
  }
  add(index(source.x,source.y),1);
  for(let j=0;j<count;j++) {
    const i=cells[j],step=reached[i]+1;
    if(i%WIDTH) add(i-1,step);
    if(i%WIDTH<SEA-1) add(i+1,step);
    if(i>=WIDTH) add(i-WIDTH,step);
    if(i<SIZE-WIDTH) add(i+WIDTH,step);
  }
  return reached;
}

// Finite-volume update. Each edge is evaluated exactly once and makes equal
// and opposite changes to its two cells. At most 24% can leave through one
// side in one tick, so four simultaneous outflows never overdraft a cell.
function send(i,j,bed,water,change,velocity) {
  const a=water[i],b=water[j];
  if (a+b<.00001) { velocity[i]=0;return; }
  const h=bed[i]-bed[j];
  const v=clamp(velocity[i]*.83+(a-b+h)*1.08,-.24,.24);
  const available=v>0 ? Math.min(a,a+h) : Math.min(b,b-h);
  if (available<=0) { velocity[i]=0;return; }
  velocity[i]=v;
  const mass=v*available;
  change[i]-=mass;
  change[j]+=mass;
}

export class Flood {
  constructor(seed=0) {
    this.land=basin(seed);
    this.role=0;
    this.budget=ROLES.map(r=>r.capacity);
    this.history=[];
    this.stroke=null;
    this.version=0;
    this.water=new Float64Array(SIZE);
    this.dx=new Float32Array(SIZE);
    this.dy=new Float32Array(SIZE);
    this.delta=new Float64Array(SIZE);
    this.rewind();
  }
  get planning() { return this.phase==='plan'; }
  get flowing() { return this.phase==='flow'; }
  get fraction() { return this.out/this.land.inflow; }
  get elapsed() { return this.ticks/RATE; }
  get wettest() {
    const [a,b]=this.land.villages;
    return a.damage>=b.damage?a:b;
  }
  get safe() { return this.wettest.damage<1; }
  get succeeded() { return this.safe && this.fraction>=GOAL; }
  get tool() { return ROLES[this.role]; }
  get canUndo() { return this.planning&&Boolean(this.history.length); }
  get storage() { return this.water.reduce((a,b)=>a+b,0); }
  rewind() {
    this.stop();
    for(const array of [this.water,this.delta,this.dx,this.dy]) array.fill(0);
    this.phase='plan';
    this.out=0;
    this.added=0;
    this.ticks=0;
    this.lag=0;
    for(const town of this.land.villages) town.depth=town.damage=0;
  }
  release() {
    if(!this.planning) return false;
    this.stop();
    this.phase='flow';
    return true;
  }
  select(role) {
    if(!Number.isInteger(role)||!ROLES[role]||(!this.planning&&!this.flowing)) return false;
    this.stop();
    this.role=role;
    return true;
  }

  // One edit is an entire gesture. A finished gesture records only the
  // cells that actually changed, with their previous material and height.
  begin(x,y) {
    if ((!this.planning&&!this.flowing) || this.stroke || !Number.isFinite(x+y)) return false;
    this.stroke={role:this.role,edits:[],x,y};
    return this.dab(x,y);
  }
  line(x,y) {
    const s=this.stroke;
    if (!s || !Number.isFinite(x+y)) return false;
    const d=Math.hypot(x-s.x,y-s.y);
    if (!d) return false;
    const steps=Math.min(120,Math.ceil(d/1.4));
    const before=s.edits.length;
    let px=s.x,py=s.y;
    for(let j=1;j<=steps;j++) {
      const tx=lerp(s.x,x,j/steps),ty=lerp(s.y,y,j/steps);
      this.dab(tx,ty,px,py);
      px=tx;py=ty;
    }
    s.x=x;s.y=y;
    return s.edits.length>before;
  }
  stop() {
    if (this.stroke?.edits.length) {
      this.history.push(this.stroke);
    }
    this.stroke=null;
  }
  undo() {
    if(!this.canUndo || this.stroke) return false;
    const {role,edits}=this.history.pop();
    for(const [i,k,elevation] of edits) {
      this.land.kind[i]=k;
      this.land.terrain[i]=elevation;
    }
    this.budget[role]+=edits.length;
    this.version++;
    return true;
  }
  dab(cx,cy,ax=cx,ay=cy) {
    const {terrain,kind}=this.land;
    const role=this.role;
    if (!this.budget[role]) return false;
    const r=this.tool.radius;
    const count=this.stroke.edits.length;
    // Rasterize the swept circle, including points *between* input samples.
    const dx=cx-ax,dy=cy-ay;
    const length=dx*dx+dy*dy;
    const minX=Math.max(0,Math.ceil(Math.min(cx,ax)-r));
    const minY=Math.max(0,Math.ceil(Math.min(cy,ay)-r));
    const maxX=Math.min(SEA-1,Math.max(cx,ax)+r);
    const maxY=Math.min(HEIGHT-1,Math.max(cy,ay)+r);
    for(let y=minY;y<=maxY;y++) {
      for(let x=minX;x<=maxX;x++) {
        const u=length ? clamp(((x-ax)*dx+(y-ay)*dy)/length,0,1) : 0;
        if(!this.budget[role]||(x-ax-u*dx)**2+(y-ay-u*dy)**2>r*r) continue;
        const i=index(x,y),k=kind[i];
        if (role===0 && k!==EARTH && k!==WALL) continue;
        if (role===1 && k!==EARTH && k!==CHANNEL) continue;
        if (role===2 && k!==STONE) continue;
        this.stroke.edits.push([i,k,terrain[i]]);
        this.budget[role]--;
        if (role===1) {
          kind[i]=WALL;
          terrain[i]=slope(x)+1.46;
        } else {
          kind[i]=CHANNEL;
          terrain[i]=slope(x)-1.18;
        }
      }
    }
    if(count===this.stroke.edits.length) return false;
    this.version++;
    return true;
  }
  tick(dt) {
    if(!this.flowing) return;
    this.lag+=dt*RATE;
    while(this.lag>=1 && this.flowing) {
      this.lag--;
      this.advance();
    }
  }

  advance() {
    if (!this.flowing) return;
    const {terrain,mouths,villages,inflow}=this.land;
    const {water,delta}=this;
    // Smooth hydrograph, exact integral per tick, exact final volume.
    this.ticks++;
    if(this.ticks<=POUR*RATE) {
      const t=this.ticks/(POUR*RATE);
      const next=inflow*(t-.65*Math.sin(t*Math.PI*2)/(Math.PI*2));
      const amount=(next-this.added)/mouths.length;
      for(const i of mouths) water[i]+=amount;
      this.added=next;
    }
    delta.fill(0);
    for(let y=0;y<HEIGHT;y++) {
      for(let x=0,i=index(0,y);x<SEA;x++,i++) {
        send(i,i+1,terrain,water,delta,this.dx);
        if(y<HEIGHT-1) send(i,i+WIDTH,terrain,water,delta,this.dy);
      }
    }
    for(let i=0;i<SIZE;i++) water[i]+=delta[i];
    for(let i=SEA;i<SIZE;i+=WIDTH) {
      this.out+=water[i];
      water[i]=0;
    }
    for (const town of villages) {
      let depth=0;
      for(const i of town.cells) depth+=water[i];
      town.depth=depth/town.cells.length;
      town.damage+=Math.max(0,town.depth-.13)*1.62/RATE;
    }
    if(!this.safe || this.elapsed>=DURATION) {
      this.stop();
      this.phase=this.succeeded?'saved':'lost';
    }
  }
}
