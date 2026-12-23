import { clamp, lerp } from '../../../shared/app-kit.js';
import { Reef, SPAN } from './reef.js';

// Horizontal distance from the western cliff; height is positive above water.
// Only the projection depends on the viewport. Material, wind and release velocity
// all affect the trajectory before the sea takes over.
const START = 127;
export const ALTITUDE = 155;
const TARGET_WATER = 4;
const FALL = { stone: 380, wood: 176 };

export function landing(load, wind, bird) {
  const gravity = FALL[load];
  const vy = bird.vy * 0.46;
  const vx = bird.vx * (load === 'stone' ? 0.68 : 0.53);
  const y = Math.max(TARGET_WATER, bird.y - 11);
  const x = bird.x + 16;
  const drift = wind * (load === 'wood' ? 1.65 : 0.29);
  const seconds = (vy + Math.sqrt(vy * vy + 2 * gravity * (y - TARGET_WATER))) / gravity;
  return {
    x, y, vx, vy, gravity, drift, seconds,
    end: x + vx * seconds + 0.5 * drift * seconds ** 2,
  };
}

export function positionAt(path, elapsed) {
  const t = Math.min(path.seconds, elapsed);
  return {
    x: path.x + path.vx * t + 0.5 * path.drift * t ** 2,
    y: path.y + path.vy * t - 0.5 * path.gravity * t ** 2,
  };
}

const REST = { x: START, y: ALTITUDE, vx: 0, vy: 0, facing: 1 };
const RETURN = 1.17;
const SURGE = 2.2;
const INTERVAL = 3;

export class EasternSea {
  constructor(seed=0) {
    this.reef = new Reef(seed);
    this.trips = 0;
    this.tides = 0;
    this.phase = 'perch';
    this.clock = 0;
    this.phaseTime = 0;
    this.load = null;
    this.bird = { ...REST };
    this.events = [];
    this.notice = '';
    this.brake = 0;
  }

  get wind() {
    const { breeze, gust, phase } = this.reef.bed;
    const trip = this.trips - Number(Boolean(this.load));
    return breeze + gust*Math.sin(this.clock*1.52+phase+trip*2.4)
      + 6*Math.sin(this.clock*2.31+phase);
  }
  get flying() { return this.phase === 'out'; }
  get path() {
    if(!this.flying)return null;
    const path=landing(this.load,this.wind,this.bird);
    if(this.load!=='stone' || !this.reef.stones.length)return path;
    // A high pile can intercept a stone before the sea. Refine the first
    // crossing on the same parabola that the player sees and releases.
    const hit=t=>{
      const p=positionAt(path,t);
      return p.y<=this.reef.contactHeight(p.x);
    };
    const step=path.seconds/18;
    for(let i=1;i<=18;i++) {
      if(!hit(i*step))continue;
      let a=(i-1)*step,b=i*step;
      for(let j=0;j<9;j++) {
        const mid=(a+b)/2;
        if(hit(mid))b=mid;
        else a=mid;
      }
      path.seconds=b;
      path.end=positionAt(path,b).x;
      break;
    }
    return path;
  }
  get crest() { return this.phase === 'tide' ? Math.sin(Math.PI*Math.min(1,this.phaseTime/SURGE)) : 0; }
  get untilTide() { return INTERVAL-(this.trips-Number(Boolean(this.load)))%INTERVAL; }
  get shelter() { return Math.min(100,Math.floor(this.reef.barrier.width/SPAN*100)); }
  get joined() { return this.reef.joined; }

  change(next) {
    this.phase = next;
    this.phaseTime = 0;
  }

  launch(material) {
    if (this.phase !== 'perch' || !['stone','wood'].includes(material)) return false;
    if (material==='wood' && !this.reef.canBridge) return false;
    this.trips++;
    this.brake = 0;
    this.notice = '';
    this.splash = null;
    this.load = material;
    this.bird = { ...REST,vx:194,vy:38 };
    this.change('out');
    this.events.push('cry');
    return true;
  }

  release() {
    if (!this.flying) return false;
    this.brake = 0;
    this.drop = this.path;
    this.turn = { ...this.bird };
    this.change('fall');
    this.events.push('drop');
    return true;
  }

  impact() {
    const { end:x, vx, drift, seconds } = this.drop;
    const anchor = this.reef.put(x,this.load,vx+drift*seconds);
    const wood = this.load==='wood';
    this.splash = { x, age:0, wood, anchor };
    this.events.push(!anchor?'miss':wood?'lock':'stone');
    this.change('back');
  }

  home() {
    const { anchor,wood } = this.splash;
    this.load = null;
    this.bird = { ...REST };
    const { reef } = this;
    if (!anchor || (!wood && !reef.stones.includes(anchor))) {
      this.notice = wood?'枝条随水漂走了，试着对准两石之间':'石子沉进了深水，往浅处投';
    } else if (wood) {
      this.notice = '树枝搭住两头，再垫长一点';
    } else if (reef.canBridge) {
      this.notice = '两块石头露出来了，试试衔枝搭在中间';
    } else if (this.trips<=3 || this.shelter===0) {
      this.notice = this.shelter?'相邻的石头能成堤，隔开一点还可架枝':'石子沉到了海底，往上再垫一颗';
    }
    if (reef.joined || this.trips%INTERVAL===0) {
      this.oldSpan=reef.barrier.width;
      this.notice = '';
      this.change('tide');
      this.events.push('tide');
    } else this.change('perch');
  }

  // No wall clock countdown. Waiting on the cliff changes the breeze alone.
  // The same settling interval follows every throw and every tide.
  tick(dt) {
    if(this.phase==='safe')return;
    if(this.flying)dt*=1-.64*this.brake;
    this.clock+=dt;
    this.phaseTime+=dt;
    if(this.splash)this.splash.age+=dt;
    if (this.flying) {
      const b=this.bird;
      const wood=this.load==='wood';
      const wind=this.wind;
      const y=(wood?161:140)+this.brake*35+wind*.31;
      b.vy+=((y-b.y)*5-b.vy*3.2)*dt;
      b.y+=b.vy*dt;
      b.vx+=((wood?218:194)+wind-b.vx)*dt*3;
      b.x+=b.vx*dt;
      if(b.x>=956)this.release();
    } else if (this.phase==='fall') {
      this.bird.x=Math.min(965,this.turn.x+Math.sin(this.phaseTime*3)*44);
      this.bird.y=Math.min(235,this.turn.y+86*this.phaseTime);
      if (this.phaseTime>=this.drop.seconds) {
        this.bird.facing=-1;
        this.turn={...this.bird};
        this.impact();
      }
    } else if (this.phase==='back') {
      this.reef.step(dt);
      const t=clamp(this.phaseTime/RETURN,0,1);
      const f=t*t*(3-2*t);
      this.bird.x=lerp(this.turn.x,START,f);
      this.bird.y=lerp(this.turn.y,ALTITUDE,f)+Math.sin(Math.PI*t)*36;
      if(t>=1)this.home();
    } else if (this.phase==='tide') {
      const t=clamp((this.phaseTime-.53)/.67,0,1);
      this.reef.step(dt,Math.sin(t*Math.PI));
      if(this.phaseTime>=SURGE) {
        this.tides++;
        this.events.push(this.joined?'shelter':'wash');
        this.notice=this.shelter===0?'潮退了，浅处还能继续垫石'
          :this.reef.barrier.width+5<this.oldSpan?'浪推开了石堆，试着把缺口连起来'
          :this.reef.canBridge?'两石之间可以架枝了':'潮水退了，向石堤两头接着垫';
        this.change(this.joined?'safe':'perch');
      }
    }
  }
}
