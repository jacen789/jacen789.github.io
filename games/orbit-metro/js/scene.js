import { clamp, lerp } from '../../../shared/app-kit.js';
import { ellipse, magpie, traveller } from './travellers.js';
import { glow, sky, star } from './sky.js';

export function frameFor({width:w,height:h,mode},night) {
  // A short split screen cannot fit two same-lane stars vertically once
  // the meeting point sits below a traveller. Use the wider horizontal gap.
  const portrait = w<h*.92 && (mode!=='playing' || h>=480);
  const front=mode==='opening';
  const focus=mode!=='playing';
  const short=h<420;
  const moonX = front ? w*(portrait?.5:.72) : w*.5;
  const moonY = front ? h*(portrait?.264:.403) : focus ? h*(portrait?.29:short?.307:.38) : h*(portrait?.47:.31);
  const radius = focus ? Math.min(w*(portrait?.335:.208), h*(portrait?.193:!front&&short?.258:.308))
    : Math.min(w*.21,h*.165);
  const spare = portrait ? (h-332)/5 : h-220;
  const height = focus ? radius*(front?1.12:1.22) : clamp(Math.min(h*.152,w*.149,spare),36,132);
  const feet = moonY + radius*.78;
  const margin = clamp(w*.104,42,174);
  const min= Math.max(60,height*.12+50)+height;
  const max= Math.max(min+22,h-(portrait?143:short?148:174));
  // Endpoints shift inwards when the first step would sit on someone's
  // head in portrait. The fare always uses the same river-space distance.
  const lower=night.stars[1]<0?.49:.21;
  const upper=night.stars[night.stars.length - 2] > 0 ? .51 : .79;
  const at=night.stars.map((lane,index)=>{
    const u=index/(night.stars.length-1);
    const bank=u===0 || u===1;
    if (portrait) return {
      x: w*(bank?(u===0?lower:upper):.5+lane*.276),
      y: lerp(max,min,u),
    };
    const mid=(min+max)/2;
    return { x: lerp(margin,w-margin,u), y:mid+(max-min)*lane*.46 };
  });
  return { width:w, height, moonX,moonY,radius,feet,portrait,focus,front,at };
}

// Both the button and a dragged bridge end at this point. The last star
// sits just below the feet of the waiting traveller.
export function crossingPoint(frame,move) {
  const {x,y}=frame.at[move.to];
  return {x,y:move.meet ? y+Math.min(16,frame.height*.29) : y};
}

export function crossingAt(frame,choices,point) {
  let nearest;
  let radius=Math.max(29,frame.height*.39);
  for(const move of choices) {
    const {x,y}=crossingPoint(frame,move);
    const d=Math.hypot(point.x-x,point.y-y);
    if(d<radius){nearest=move;radius=d;}
  }
  return nearest;
}

function lanterns(c,view) {
  if (view.reduced) return;
  const {width:w,height:h,clock}=view;
  for(let i=0;i<18;i++) {
    const x=w*((i*.618+.181)%1)+Math.sin(clock*.55+i)*14;
    const t=(i*.315+clock*.022)%1;
    const y=h*(.92-.74*t);
    c.save();
    c.globalAlpha=Math.max(0,Math.sin(t*Math.PI))*.85;
    glow(c,x,y,11,'#ffca74a8','#da7e5600');
    ellipse(c,x,y,1.4,2,'#ffebb2');
    c.restore();
  }
}

function portraitScene(c,frame,view) {
  const {width:w,height:h,feet,moonX,moonY,radius,front,portrait}=frame;
  const time=view.reduced?2.3:view.clock;
  const sep=front?h*.71:h*42/106;
  const reach=front?.58+Math.sin(time*.88)*.07:1;
  const sway=front?Math.sin(time*.76)*h*.019:0;
  for(let i=0;i<4;i++) {
    const t=(i*.277+time*.035)%1;
    const x=moonX+Math.cos(t*6.28)*radius*1.33;
    const y=moonY+Math.sin(t*6.28)*radius*.60;
    magpie(c,x,y,radius*(.066+.061*(1+Math.cos(t*6.28))),t>.5?1:-1,time*8+i);
  }
  const scale=Math.min(w*.16,radius*.81);
  const dy=scale*(front?.1:.04);
  for(let side=0;side<2;side++) {
    const dir=side?1:-1;
    const x=moonX+dir*(sep+sway);
    for(let i=7;i>=0;i--) {
      const t=i/7;
      const px=x+dir*(t*scale*2.72-scale*.13);
      const py=feet+dy+scale*(.13+t*t*.95)+Math.sin(time*2+i)*1.2;
      const size=scale*(1.04-t*.47);
      magpie(c,px,py,size,-dir,time*3.45+i*.92,i<2);
    }
    traveller(c,x,feet+dy,h,side,{ time, reach });
  }
  if(front) {
    magpie(c,moonX+Math.sin(time*.6)*scale*.18,feet+scale*.61,scale*.64,1,time*5.2);
    if(!portrait) {
      magpie(c,moonX-radius*1.37,moonY+radius*.14,scale*.46,1,time*4.8);
      magpie(c,moonX+radius*1.32,moonY-radius*.47,scale*.54,-1,time*4.6);
    }
  } else {
    const y=feet+dy-h*64/106;
    glow(c,moonX,y,h*.10,'#ffffd8c2','#ffe39900');
    star(c,moonX,y,h*.03,'#ffffe4');
  }
}

function roost(c,x,y,diameter,live,bank) {
  const radius=diameter/2;
  c.save();
  c.translate(x,y);
  // The soles and the bridge both rest on the top of this cloud.
  if(live) glow(c,0,0,radius*1.8,'#ffe7a582','#ffd37c00');
  ellipse(c,0,6,radius*1.12,radius*.29,bank?'#20316a':'#4c416d');
  for(let i=0;i<4;i++) {
    const dx=radius*(i*.5-.75),dy=(i%2)*3+4;
    ellipse(c,dx,dy,radius*.46,radius*.23,bank?'#455f8f':'#8172a1');
    ellipse(c,dx,dy,radius*.385,radius*.14,'#ffe5d073');
  }
  ellipse(c,0,0,radius,radius*.116,live?'#ffdf88':'#e8d5de');
  for(let i=0;i<3;i++) {
    const dx=(i-1)*radius*.506;
    const level=radius*(i%2?.74:.53);
    c.strokeStyle='#efcaa991';c.lineWidth=1;
    c.beginPath();c.moveTo(dx,7);c.lineTo(dx,level);c.stroke();
    star(c,dx,level,2.8,'#ffeab3');
  }
  c.restore();
}

// Arrange resting birds around their own traveller. Each of the "cost" birds
// leaves its place, supports a step and flies across the river to the other.
function resting(point,who,index,count,h,clock,w) {
  const gap=clamp(h*.37,16,39);
  const spread=gap*(count-1)*.5;
  const center=clamp(point.x,spread+17,w-spread-17);
  const dx=(index-(count-1)/2)*gap*(who?-1:1);
  return {
    x:center+dx,
    y:point.y+clamp(h*.36,17,34)+Math.cos(index*3)*2+Math.sin(clock*2.1+index)*1.6,
  };
}

// A steep bridge in portrait bends sideways, so that the birds and traveller
// remain distinct. Preview and walking must use the very same arc.
function onBridge(from,to,t,f) {
  const arc=Math.sin(t*Math.PI);
  const vertical=f.portrait && Math.abs(to.x-from.x)<Math.abs(to.y-from.y)*.8;
  const bend=from.x+to.x<f.width?1:-1;
  return {
    x:lerp(from.x,to.x,t)+(vertical?bend*arc*f.height*.63:0),
    y:lerp(from.y,to.y,t)-(vertical?0:arc*f.height*.27),
  };
}

function flight(c,from,to,t,size,time,support=false,dir=1,rise=1) {
  const f=t*t*(3-2*t);
  const arc=Math.sin(t*Math.PI)*Math.min(68,Math.hypot(to.x-from.x,to.y-from.y)*.24);
  magpie(c,lerp(from.x,to.x,f),lerp(from.y,to.y,f)-arc*rise,size,dir,time,support);
}

function crossing(c,f,game,motion,time,ghost) {
  const {width:w,height:h,at}=f;
  const journey=motion?.journey;
  const state=journey?.before ?? game.state;
  const animation=motion?.t ?? 0;
  const travellerId = journey?.move.who;
  const size=clamp(h*.51,23,58);
  const dir=travellerId===0?1:-1;
  const points=state.at.map(k=>at[k]);
  const walk=clamp((animation-.215)/.465,0,1);
  const target=journey?at[journey.move.to]:null;
  const flying=journey?.move.cost ?? 0;
  const normal = clamp(h*.74,38,101);
  at.forEach(({x,y},k)=>{
    const here=state.at.includes(k);
    if (here || (journey && k===journey.move.to)) roost(c,x,y,normal,here && (k===state.at[game.active]||motion),k===0||k===at.length-1);
    else if(k>state.at[0] && k<state.at[1]) {
      glow(c,x,y,21,'#ffaee38a','#9457ad00');star(c,x,y,10,'#fbe6be');
    }
  });
  if (ghost && !motion) {
    const point=points[game.active];
    const target=ghost.move?at[ghost.move.to]:ghost;
    const n=ghost.move?.cost??game.state.flock[game.active];
    const can=ghost.move?.can??false;
    const tint=can?'#fff1ac':'#ddddec';
    c.save();
    c.globalAlpha=can?.91:.54;
    c.lineWidth=1.7;
    c.strokeStyle=tint;
    c.setLineDash([5,5]);
    c.beginPath();
    for(let i=0;i<=30;i++) {
      const pos=onBridge(point,target,i/30,f);
      c.lineTo(pos.x,pos.y);
    }
    c.stroke();
    c.setLineDash([]);
    for(let j=0;j<n;j++) {
      const t=(j+.5)/n;
      const { x,y }=onBridge(point,target,t,f);
      if (j<game.state.flock[game.active]) {
        glow(c,x,y,size*.65,'#fff1abac','#ffc48b00');
        magpie(c,x,y,size,Math.sign(target.x-point.x)||1,time*4+j,true);
      } else {
        ellipse(c,x,y,8,8,'#452642');
        star(c,x,y,5,'#ffb983');
      }
    }
    c.restore();
  }
  for(let who=0;who<2;who++) {
    const point=points[who];
    const leaving=ghost&&who===game.active?(ghost.move?.cost??state.flock[who]):0;
    const count=state.flock[who]-(who===travellerId?flying:leaving);
    for(let i=0;i<count;i++) {
      const place=resting(point,who,i,count,h,time,w);
      magpie(c,place.x,place.y,size*.8,who?-1:1,time*4+i);
    }
  }
  const start=points[travellerId];
  const span = u => onBridge(start,target,u,f);
  if(motion) {
    const other=1-travellerId;
    const startIndex=state.flock[travellerId]-flying;
    for(let j=0;j<flying;j++) {
      const a=resting(start,travellerId,startIndex+j,state.flock[travellerId],h,time,w);
      const b=span((j+.5)/flying);
      const z=resting(points[other],other,state.flock[other]+j,game.state.flock[other],h,time,w);
      const extent=clamp(Math.hypot(start.x-target.x,start.y-target.y)/flying*1.25,size*.86,size*1.51);
      b.y+=extent*.094;
      const align=clamp((animation-j*.011)/.184,0,1);
      const leave=clamp((animation-.677-j*.017)/.235,0,1);
      const phase=time*8+j;
      if(align<1) flight(c,a,b,align,lerp(size*.8,extent,align),phase,false,Math.sign(b.x-a.x)||dir);
      else if(leave>0) flight(c,b,z,leave,lerp(extent,size*.8,leave),phase,false,Math.sign(z.x-b.x)||dir);
      else magpie(c,b.x,b.y,extent,dir,phase,true);
    }
    if(animation>=.18 && animation<=.68) {
      c.beginPath();
      for(let i=0;i<=32;i++) {
        const p=span(i/32);
        c.lineTo(p.x,p.y);
      }
      c.strokeStyle='#ffe5a899';c.lineWidth=Math.max(1,h*.017);c.stroke();
    }
  }
  for(let who=0;who<2;who++) {
    const moving=who===travellerId;
    const pos = moving ? span(walk) : points[who];
    const reach=journey?.move.meet?clamp((walk-.55)/.45,0,1):0;
    const offset=(who?-1:1)*h*(42/106)*reach;
    traveller(c,pos.x-offset,pos.y,h,who,{
      time,walk:moving?walk:0,steps:flying,reach,
      heading:f.portrait && moving && walk<.93 && walk>.07?Math.sign(target.x-start.x)||dir:who?-1:1,
    });
  }
}

export function drawRiver(c,view,game,motion,ghost) {
  const frame=frameFor(view,game.night);
  const passed=game.night.steps-game.state.left-(motion?motion.journey.move.cost-motion.steps:0);
  const progress=frame.front?0:passed/game.night.steps;
  sky(c,view,frame,progress);
  lanterns(c,view);
  if (frame.focus) portraitScene(c,frame,view);
  else crossing(c,frame,game,motion,view.reduced?(motion?.t??0):view.clock,ghost);
  return frame;
}
