import { roundedRect } from '../../../shared/canvas-path.js';
import { clamp, lerp } from '../../../shared/app-kit.js';
import { RADIUS } from './reef.js';
import { hashCoords } from '../../../shared/rng.js';
import { ALTITUDE, positionAt } from './tide.js';
import { seabird, pebble, branch } from './seabird.js';
import { coast, ellipse, line, polygon } from './coast.js';

function boat(c,x,y,k,lit) {
  c.save();
  c.translate(x,y);
  c.scale(k,k);
  ellipse(c,'#143c4a55',0,4,59,3);
  polygon(c,'#79452c',-43,-9,39,-8,55,-14,40,1,-26,3);
  line(c,'#f9c378',2,-42,-10,39,-10,55,-15);
  line(c,'#744a30',2,10,-8,10,-62);
  polygon(c,'#963c28',12,-54,35,-32,37,-15,12,-12);
  polygon(c,'#d95c31',7,-59,4,-34,-17,-12,8,-14);
  line(c,'#f9c378',1.7,13,-36,30,-35);
  line(c,'#f9c378',1.7,13,-26,35,-26);
  polygon(c,'#4e3021',-34,-12,-29,-20,-9,-21,-3,-11);
  c.fillStyle='#76482c';c.fillRect(-29,-13,22,5);
  ellipse(c,'#ffcb73',-20,-11,6,3);
  if (lit) {
    const l=c.createRadialGradient(-20,-11,0,-20,-11,37);
    l.addColorStop(0,'#fff9b3');l.addColorStop(.24,'#ffae55a6');l.addColorStop(1,'#ff9a4200');
    ellipse(c,l,-20,-11,37,37);
  }
  c.restore();
}

function wave(c,x,y,w,h,time,s,barrier) {
  c.save();
  c.translate(x,y);
  const { crest, joined } = s;
  const front = 1.18 - s.phaseTime*.48;
  const wall = joined ? barrier : -0.5;
  for (let j=0;j<3;j++){
    c.beginPath();
    for(let i=0;i<=100;i++) {
      const u=i/100;
      const power=Math.sin(u*37+time*1.8+j*0.6)*.5+Math.cos(u*79+time*3-j)*.18;
      const z=power*h*0.011 + j*h*0.005;
      const protect=joined ? clamp((u-wall)*29,0,1) : 1;
      const speed=Math.max(wall+.01,front);
      const head=Math.exp(-((u-speed)**2)*84);
      const swell=crest*(.22+.91*head+.13*Math.sin(time*1.85+u*14))*protect;
      c.lineTo(u*w,z-h*swell*.117);
    }
    c.strokeStyle=j===0?'#ffefc9':j===1?'#bcefdc':'#6ed7cb';
    c.lineWidth=j===0?2.5:1.5;
    c.stroke();
    c.lineTo(w,h*.10);
    c.lineTo(0,h*.10);
    const fill=c.createLinearGradient(0,-h*.1,0,h*.1);
    fill.addColorStop(0,j===0?'#43c5b9fa':'#78e2df82');
    fill.addColorStop(.5,j===0?'#0faeb98c':'#29b5b642');
    fill.addColorStop(1,'#29b5b600');
    c.fillStyle=fill;
    c.fill();
  }
  if(crest>0 && joined && front < wall+.13) {
    for(let i=0;i<18;i++) {
      const f=(s.phaseTime*1.9+i*.29)%1;
      const offset=(.035+.018*Math.cos(i*5.4))*(1+f);
      const lift=(.5+.5*Math.sin(i*1.35))*.12*4*f*(1-f);
      ellipse(c,'#fffad7bf',w*(wall+offset),-h*(.1+lift)*crest,1.8,3.4,-.64);
    }
  }
  c.restore();
}

function tag(c,x,y,text,color,s) {
  c.font=`bold ${s}px system-ui,sans-serif`;
  c.textAlign='center';
  c.textBaseline='middle';
  const width=c.measureText(text).width+s*.78;
  c.fillStyle='#072c38ef';
  c.beginPath();
  roundedRect(c, x-width/2,y-s*.95,width,s*1.9,5);
  c.fill();
  c.fillStyle=color;
  c.fillText(text,x,y+0.2);
}

// Draw the very same curve the contact solver samples. The fine striations
// and seagrass stay fixed as the tide and loose stones move above them.
function shore(c,reef,m) {
  const {xy,depthAt,w,surface,h}=m;
  const bed=reef.bed;
  const fill=c.createLinearGradient(0,surface,0,h);
  fill.addColorStop(0,'#71b899');
  fill.addColorStop(.18,'#286e63');
  fill.addColorStop(.55,'#164754');
  fill.addColorStop(1,'#0c2d3d');
  c.beginPath();
  c.moveTo(xy(280),h+1);
  for(let x=280;x<=1000;x+=2)c.lineTo(xy(x),depthAt(bed.height(x))+Math.max(0,315-x)**2*.19);
  c.lineTo(w+1,h+1);c.closePath();
  c.fillStyle=fill;c.fill();
  c.save();c.clip();
  const unit=w/1000;
  for(let j=0;j<11;j++) {
    c.beginPath();
    for(let x=280;x<=1000;x+=4){
      const shift=10+j*12+Math.sin(x*.033+j*1.2)*7;
      c.lineTo(xy(x),depthAt(bed.height(x)-shift));
    }
    c.lineWidth=Math.max(1,unit*2);
    c.strokeStyle=j%3===0?'#113d4360':'#7eb69a40';c.stroke();
  }
  for(let j=0;j<165;j++) {
    const x=340+hashCoords(j,18)*642;
    const y=bed.height(x)-hashCoords(j,17)*145;
    const k=hashCoords(j,14)*10+4;
    const a=xy(x),b=depthAt(y);
    polygon(c,'#12344861',a,b,a-unit*k,b+4,a-unit*k*.1,b+6,a+unit*k*.3,b+k*unit);
    line(c,'#cadd9330',1,a-unit*k,b+4,a,b,a+unit*k*.5,b+1);
  }
  c.restore();
  for(const [width,color] of [[6,'#21524c'],[3,'#fdce82'],[1.4,'#fff5c0']]) {
    c.beginPath();
    for(let x=280;x<=1000;x+=2)c.lineTo(xy(x),depthAt(bed.height(x))+Math.max(0,315-x)**2*.19);
    c.lineWidth=width*clamp(unit,.62,1.5);
    c.strokeStyle=color;c.stroke();
  }
  for(let j=0;j<19;j++) {
    const x=353+hashCoords(j,2)*603;
    const y=bed.height(x);
    if(y>-35 || y<-154)continue;
    const k=clamp(unit,.5,1.8)*(5+7*hashCoords(j,11));
    for(let i=-2;i<3;i++) {
      const a=xy(x)+k*i*.36,b=depthAt(y)-k*.25;
      ellipse(c,i%2?'#9cc76e':'#bad68b',a,b,.26*k,.65*k,.41*i);
    }
  }
}

function stone(c,x,y,rx,ry,turn,lit) {
  c.save();
  c.translate(x,y);c.scale(rx,ry);c.rotate(turn);
  c.scale(1,1.46);
  pebble(c,0,0,2.17,lit?'#af6133':'#675043',lit?'#ffcd7a':'#dfad72');
  c.restore();
}

function barrier(c,s,m) {
  const {xy,depthAt,dx,dy,surface,ending}=m;
  const {reef}=s;
  const rx=RADIUS*dx,ry=RADIUS*dy;
  for (const p of reef.stones) {
    const x=xy(p.x),y=depthAt(p.y);
    const above=p.y+RADIUS>0;
    ellipse(c,'#072a3e66',x,y+ry*.86,rx*1.16,ry*.24);
    stone(c,x,y,rx,ry,p.turn,above);
    if(above&&!ending) {
      line(c,'#0a3d43',4,x-rx*.84,surface+1,x+rx*.84,surface+1);
      line(c,'#ffe281',2.5,x-rx*.84,surface,x+rx*.84,surface);
    }
    if(above&&ending) {
      for(let i=-2;i<=2;i++)
        ellipse(c,i%2?'#487649':'#b6c960',x+i*rx*.26,y-ry,rx*.16,ry*.38,i*.52);
    }
  }
  for(const {a,b} of reef.branches) {
    const xa=xy(a.x),xb=xy(b.x),ya=depthAt(a.y+RADIUS),yb=depthAt(b.y+RADIUS);
    branch(c,(xa+xb)*.5,(ya+yb)*.5,Math.hypot(xb-xa,yb-ya)+rx*.65,Math.atan2(yb-ya,xb-xa));
  }
  if(!s.flying || s.load!=='wood')return;
  const link=reef.anchor(s.path.end) || reef.anchor();
  if(!link)return;
  c.save();
  c.setLineDash([5,4]);
  const {a,b}=link;
  line(c,'#ffeb98',2,xy(a.x),depthAt(a.y+RADIUS),xy(b.x),depthAt(b.y+RADIUS));
  c.restore();
}

function loadOnWing(c,s,map) {
  const {xy,heightAt,depthAt,surface,w,clock}=map;
  const path=s.path;
  const rock=s.load==='stone';
  const good=rock ? s.reef.inShallows(path.end) : Boolean(s.reef.anchor(path.end));
  const color=good?'#ffc343':'#fff3d4';
  const rad=clamp(w*.022,9,24);
  const end=positionAt(path,path.seconds);
  const x=xy(path.end),y=end.y>4.1?depthAt(end.y):surface;
  const correction=heightAt(end.y)-y;
  for(let i=1;i<=16;i++){
    const p=positionAt(path,path.seconds*i/16);
    const a=xy(p.x),b=heightAt(p.y)-correction*(i/16)**3;
    ellipse(c,'#074547',a,b,2.5,2.5);
    ellipse(c,color,a,b,1.6,1.6);
  }
  if(rock && good && end.y<=4.1){
    c.save();
    c.setLineDash([3,4]);
    line(c,'#fff2bcad',1.5,x,y,x,depthAt(s.reef.bed.height(path.end)));
    c.restore();
  }
  for (const lineWidth of [5,2.5]){
    c.beginPath();
    c.ellipse(x,y,rad,rad*.46,0,0,Math.PI*2);
    c.strokeStyle=lineWidth>3?'#093749':color;
    c.lineWidth=lineWidth;c.stroke();
  }
  if (good) {
    const peak=y-25-Math.sin(clock*5)*2;
    polygon(c,'#663414',x-9,peak,x+9,peak,x,peak+13);
    polygon(c,color,x-7,peak,x+7,peak,x,peak+10);
  }
}

function breeze(c,s,frame) {
  const {w,scale,clock,surface}=frame;
  const toward=s.wind>0?1:-1;
  const grain=Math.abs(s.wind);
  if(grain<7)return;
  const end=scale*.055*clamp(grain/27,.64,1.4);
  const start=(.38+.22*Math.sin(s.clock*.66))*w;
  const y=surface*.57;
  for(let j=0;j<4;j++){
    const t=(clock*.9+.21*j)%1;
    const x=start+t*end*toward*2.4;
    const a=y+j*scale*.015;
    const b=x+toward*end*(1.1+.36*Math.sin(j*4.62));
    line(c,'#fff2c4d4',3,x,a,b,a);
    line(c,'#266568bc',1.35,x,a,b,a);
    if(j===1)line(c,'#266568',1.35,b-toward*5,a-3,b,a,b-toward*5,a+3);
  }
}

export function drawEastSea(c,s,info) {
  const {width:w,height:h,mode,reduced}=info;
  const opening=mode==='opening';
  const ending=mode==='ending'||mode==='postcard';
  const portrait=w<h*.93;
  const clock=reduced?0:info.clock;
  const scale=Math.min(w,h);
  const surface=opening?h*(portrait?.51:.81):h*(ending?.465:portrait?.607:.526);
  const bay=surface*(opening?.76:.82);
  const space=Math.max(82,surface-(portrait?85:55));
  const dx=w/1000,dy=Math.min(dx*1.36,space/221);
  const xy=x=>w*(x+(portrait?clamp((375-x)/230,0,1)*76:0))/1000;
  const depthAt=y=>surface-dy*y;
  const heightAt=y=>y<58?depthAt(y):depthAt(58)-(space-58*dy)*(y-58)/197;
  const birdW=Math.min(w*.185,Math.max(80,w*.136),scale*.25);
  const onBranchY=heightAt(ALTITUDE-11)+birdW*.173;
  const now={w,h,portrait,surface,bay,xy,dx,dy,heightAt,depthAt,clock,scale,ending,
    theme:opening?0:s.reef.bed.theme,opening,onBranchY};
  now.seed=s.reef.seed;
  coast(c,info,now,g=>shore(g,s.reef,now));
  const relief=ending?1:s.joined?s.crest:0;
  const roll=s.crest*(s.joined?.055:.17+.83*Math.exp(-((s.phaseTime-1.71)**2)*6));
  const pitch=Math.sin(clock*2.1);
  boat(c,w*(opening?.88:.3),bay+(surface-bay)*.63+pitch*1.5-roll*scale*.083,scale*(opening?.0016:.00115),relief>.5);
  wave(c,0,surface,w,h,clock,s,s.reef.barrier.end/1000);
  if (opening) {
    const birdW=Math.min(w*(portrait?.63:.338),h*(portrait?.35:.66));
    const flap=.37+.22*Math.sin(clock*1.74);
    seabird(c,w*(portrait?.5:.71),h*(portrait?.308:.53)+pitch*3,birdW,{phase:flap,load:'stone',tilt:-.07});
    return;
  }
  barrier(c,s,now);
  const perched=s.phase==='perch'||s.phase==='tide'||ending;
  const wing=perched?.43:s.clock*(s.flying?12.2:16.3);
  const tilt=perched?0:-clamp(s.bird.vy*.0025,-.25,.21);
  const bodyX=xy(s.bird.x+16)-birdW*.39*s.bird.facing;
  const bodyY=heightAt(s.bird.y-11)-birdW*.39*Math.sin(tilt);
  if(s.flying || s.phase==='perch')breeze(c,s,now);
  if(s.flying)loadOnWing(c,s,now);
  if(s.phase==='fall') {
    const pt=positionAt(s.drop,s.phaseTime);
    const hit=positionAt(s.drop,s.drop.seconds);
    const correction=heightAt(hit.y)-(hit.y>4.1?depthAt(hit.y):surface);
    const t=clamp(s.phaseTime/s.drop.seconds,0,1);
    const x=xy(pt.x),y=heightAt(pt.y)-correction*t**3;
    const f=t*t;
    if(s.load==='stone'){
      stone(c,x,y,lerp(birdW*.064,RADIUS*dx,f),lerp(birdW*.051,RADIUS*dy,f),f*2.8,true);
    } else branch(c,x,y,lerp(birdW*.38,154*dx,f),-.4+s.phaseTime*.44);
  }
  if (s.splash && s.splash.age<1.3) {
    const {age,x,wood,anchor}=s.splash;
    if (wood&&!anchor)branch(c,xy(x-106*age),surface-3,birdW*.52,Math.sin(clock)*.13);
    if (!wood&&!anchor && age<1.2)pebble(c,xy(x),surface+age*h*.43,Math.max(11,birdW*.13));
    if (!reduced && (!anchor || wood || anchor.y<RADIUS)) {
      for(let j=0;j<10;j++) {
        const y=surface - scale*((.36+.16*Math.cos(j))*age-.7*age*age);
        if(y<surface)ellipse(c,'#f3ffdc',xy(x)+age*scale*(j-5)*.058,y,1.9,2.9);
      }
    }
  }
  seabird(c,bodyX,bodyY,birdW,{
    tilt,phase:wing,resting:perched,heading:s.bird.facing,
    coasting:s.flying&&s.brake>.45,load:s.flying?s.load:null,
  });
  if (s.phase==='perch'&&!s.trips) {
    tag(c,xy(106),heightAt(ALTITUDE-11)-birdW*.41,'西山','#fff0bb',clamp(scale*.032,12,17));
  }
}
