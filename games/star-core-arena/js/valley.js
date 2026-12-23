import { roundedRect } from '../../../shared/canvas-path.js';
import { clamp } from '../../../shared/app-kit.js';
import { createMulberry32, hashCoords } from '../../../shared/rng.js';
import { CHANNEL, HEIGHT, POOL, SEA, SIZE, STONE, WALL, WIDTH, index, slope, traceChannels } from './flood.js';
import { contour, oval, polygon } from './guardians.js';
import { pine } from './scroll.js';

export function mapFrame({width:w,height:h,mode}) {
  const portrait=w<h*.91;
  const finished=mode==='ending',card=mode==='postcard';
  const left=card?0:portrait?5:Math.max(10,w*.026);
  const top=card?0:finished?48:55;
  const right=w-left;
  const bottom=h-(card?0:finished?(portrait?198:115):(w<560?72:Math.max(68,h*.07+18)));
  const dx=(portrait?bottom-top:right-left)/WIDTH;
  const dy=(portrait?right-left:bottom-top)/HEIGHT;
  const toPage=(x,y)=>portrait
    ? {x:right-(y+.5)*dy,y:top+(x+.5)*dx}
    : {x:left+(x+.5)*dx,y:top+(y+.5)*dy};
  const toLand=(x,y)=>portrait
    ? {x:(y-top)/dx-.5,y:(right-x)/dy-.5}
    : {x:(x-left)/dx-.5,y:(y-top)/dy-.5};
  return {w,h,left,top,bottom,right,dx,dy,portrait,toPage,toLand,
    cell:Math.sqrt(dx*dy),card,finished};
}

function raster(width=WIDTH,height=HEIGHT) {
  const canvas=document.createElement('canvas');
  canvas.width=width;
  canvas.height=height;
  const ctx=canvas.getContext('2d');
  const pixels=ctx.createImageData(width,height);
  return {canvas,ctx,pixels,rgba:pixels.data};
}

function project(c,frame) {
  const {left,top,right,dx,dy,portrait}=frame;
  if(portrait)c.transform(0,dx,-dy,0,right,top);
  else c.transform(dx,0,0,dy,left,top);
}

// Warm contours and cool rock faces encode local elevation. The actual
// simulation array supplies the shading and the shores, including every cut.
function groundMap(land,r,damp) {
  const {kind,terrain:z}=land;
  const bytes=r.rgba;
  for(let y=0,i=0;y<HEIGHT;y++) for(let x=0;x<WIDTH;x++,i++) {
    const height=z[i]-slope(x);
    const diffuse=(x?z[i-1]-z[i]:0)+(y?z[i-WIDTH]-z[i]:0);
    const light=clamp(-diffuse*46,-56,38);
    const d=i*4;
    let a,b,c;
    if(x>=SEA) {
      const sea=x-SEA;
      a=28-2*sea;b=144-8*sea;c=150-6*sea;
    } else if(kind[i]===CHANNEL) {
      if(damp?.[i]) {a=32+light*.29;b=106+light*.6;c=103+light*.56;}
      else {a=98+light*.5;b=81+light*.44;c=49+light*.4;}
    } else if(kind[i]===POOL) {
      a=27;b=148;c=156;
    } else if(kind[i]===WALL) {
      a=211+light;b=145+light;c=67+light*.62;
    } else if(kind[i]===STONE) {
      const high=clamp(height,0,2.6);
      a=54+light+high*16;b=88+light+high*17;c=81+light+high*19;
    } else {
      const ridge=clamp(height*.9,-.4,1);
      a=160+light-ridge*104;b=168+light-ridge*57;c=99+light*.75-ridge*12;
    }
    bytes[d]=a;bytes[d+1]=b;bytes[d+2]=c;bytes[d+3]=255;
  }
  r.ctx.putImageData(r.pixels,0,0);
}

// Fine shading, terraces and rocks are baked into an offscreen layer. Water,
// flood warnings, buildings and active tools are drawn over it independently.
function rock(c,x,y,size,t) {
  const w=size*.78;
  const gray=t%2?'#345460':'#284c50';
  polygon(c,gray,x-w,y,x-w*.78,y-size*.78,x-w*.28,y-size,x+w*.59,y-size*.68,x+w,y,x+.22*w,y+.22*size);
  polygon(c,'#5d7c75',x-w,y,x-w*.78,y-size*.78,x-w*.28,y-size,x-w*.43,y-size*.36,x+.04*w,y+.18*size);
  polygon(c,'#89a593',x-w*.74,y-size*.76,x-w*.27,y-size,x+w*.64,y-size*.7,x,y-size*.58);
  contour(c,'#b3c296',Math.max(.76,size*.076),x-w*.78,y-size*.75,x-w*.28,y-size,x+w*.59,y-size*.68);
  contour(c,'#153a3c',Math.max(.76,size*.079),x+.1*w,y-.33*size,x+.43*w,y-.19*size,x+.26*w,y);
}

function drawRelief(c,land,f,cellRaster,damp,patch) {
  const {w,h,dx,dy,portrait,toPage,cell}=f;
  const r=createMulberry32(7621);
  c.fillStyle='#29574f';
  c.fillRect(0,0,w,h);
  groundMap(land,cellRaster,damp);
  c.save();
  project(c,f);
  // Continue the edge pixels under the HUD, keeping all playable cells in view.
  c.drawImage(cellRaster.canvas,0,0,WIDTH,HEIGHT);
  const m=Math.max(40,w/dx,h/dy);
  for(const x of [0,WIDTH-1]) for(const y of [0,HEIGHT-1]) {
    c.drawImage(cellRaster.canvas,x,y,1,1,x?WIDTH-.1:-m,y?HEIGHT-.1:-m,m+.2,m+.2);
  }
  c.drawImage(cellRaster.canvas,0,0,1,HEIGHT,-m,0,m+.2,HEIGHT);
  c.drawImage(cellRaster.canvas,WIDTH-1,0,1,HEIGHT,WIDTH-.1,0,m,HEIGHT);
  c.drawImage(cellRaster.canvas,0,0,WIDTH,1,0,-m,WIDTH,m+.1);
  c.drawImage(cellRaster.canvas,0,HEIGHT-1,WIDTH,1,0,HEIGHT-.1,WIDTH,m);
  c.restore();
  const hatching=[new Path2D(),new Path2D()];
  for(let i=0;i<Math.min(2200,w*h/145);i++) {
    const x=r()*w, y=r()*h;
    const length=(.1+r()*.6)*cell;
    const path=hatching[i%3?0:1];
    path.moveTo(x,y);
    path.lineTo(x+length,y-r()*length*.4);
  }
  c.lineCap='round';
  c.lineWidth=Math.max(.6,cell*.095);
  c.strokeStyle='#213e3127';
  c.stroke(hatching[0]);
  c.strokeStyle='#f7e4974d';
  c.stroke(hatching[1]);
  // Contour hatching follows each curve of the floodplain.
  for(let stripe=-12;stripe<=12;stripe++) {
    c.beginPath();
    for(let x=0;x<SEA;x++){
      const y=land.axis(x)+stripe*2.1+Math.sin(x*.3+stripe)*.53;
      const k=land.kind[index(x,Math.round(y))];
      const p=toPage(x,y);
      if(y<.5||y>HEIGHT-.5 || k!==0)c.moveTo(p.x,p.y);
      else c.lineTo(p.x,p.y);
    }
    c.strokeStyle=stripe%3?'#163f373d':'#fff5af47';
    c.lineWidth=1;
    c.stroke();
  }
  const sorted=[];
  for(let i=0;i<SIZE;i++) {
    const x=i%WIDTH,y=Math.floor(i/WIDTH);
    const k=land.kind[i];
    const p=toPage(x,y);
    if(patch && (p.x<patch.x-cell*3 || p.x>patch.endX+cell*3 ||
       p.y<patch.y-cell*3 || p.y>patch.endY+cell*3))continue;
    const noise=hashCoords(x,y);
    if(k===STONE) {
      sorted.push([p.y+cell*.7,p.x,cell*(1.05+noise*.88),k,hashCoords(x,y,1)]);
    } else if(k===WALL) {
      const cx=p.x,cy=p.y,b=cell*.52;
      polygon(c,'#8e5325',cx-b,cy+b,cx-b,cy-b,cx+b,cy-b,cx+b,cy+b);
      polygon(c,'#d3913c',cx-b,cy+b*.1,cx-b,cy-b,cx+b,cy-b,cx+b*.8,cy+b*.5);
      contour(c,'#fddf87',cell*.1,cx-b,cy-b,cx+b,cy-b);
    } else if(k===CHANNEL) {
      if(damp?.[i]) {
        if(noise<.14) {
          const u=(x>0 && damp[i-1]===damp[i]-1)?1:damp[i+1]===damp[i]-1?-1:0;
          const v=u?0:damp[i-WIDTH]===damp[i]-1?1:-1;
          const a=toPage(x-.41*u,y-.41*v), b=toPage(x+.41*u,y+.41*v);
          contour(c,'#94f6ddbb',Math.max(1,cell*.1),a.x,a.y,b.x,b.y);
        }
      } else if(noise<.46) {
        oval(c,p.x,p.y,cell*.33,cell*.11,noise<.22?'#332e2483':'#e4ad6056',noise);
      }
    } else if(!k && noise<.047 && x<SEA-2 && land.terrain[i]-slope(x)>.16){
      sorted.push([p.y,p.x,cell*(.91+hashCoords(x,y,1)*1.09),k,hashCoords(x,y,2)]);
    }
  }
  for(const [y,x,size,k,shade] of sorted.sort((a,b)=>a[0]-b[0])) {
    if(k===STONE)rock(c,x,y,size,shade>.4?1:0);
    else {
      oval(c,x,y,size*.41,size*.14,'#1439275e');
      pine(c,x,y,size,shade>.5);
    }
  }
  for(const town of land.villages) {
    const spot=toPage(town.x,town.y);
    c.save();
    c.translate(spot.x,spot.y);
    c.rotate(portrait?.16:-.15);
    for(let i=0;i<12;i++) {
      const x=(i%4-2)*cell,y=(Math.floor(i/4)-1.5)*cell;
      c.fillStyle=i%2?'#f2c26568':'#88672767';
      c.fillRect(x,y,cell*.95,cell*.87);
    }
    c.restore();
  }
  // An irregular luminous coast leads the eye to the open sea.
  c.save();project(c,f);
  for(let line=0;line<3;line++) {
    c.beginPath();
    for(let i=-10;i<=HEIGHT+10;i++) c.lineTo(SEA+line*.7+Math.sin(i*.96)*.16,i);
    c.lineWidth=1.24/Math.min(dx,dy);c.strokeStyle=line?'#98deddbf':'#fff2af';c.stroke();
  }
  c.restore();
}

// Cutting one cell can connect an entire tributary. Compare the wet trace
// as well as the ground, and include the overhang of nearby rocks and pines.
function changedArea(kind,damp,f,scale) {
  let left=WIDTH,top=HEIGHT,right=-1,bottom=-1;
  for(let i=0;i<SIZE;i++) {
    if(kind[i]===lastKind[i] && damp?.[i]===lastTrace?.[i])continue;
    const x=i%WIDTH,y=Math.floor(i/WIDTH);
    left=Math.min(left,x);right=Math.max(right,x);
    top=Math.min(top,y);bottom=Math.max(bottom,y);
  }
  // Border pixels continue under the HUD. Repaint them through to the edge.
  if(left<2 || top<2 || bottom>=HEIGHT-2 || right<left)return null;
  const a=f.toPage(left,top),b=f.toPage(right,bottom);
  const margin=Math.max(f.dx,f.dy)*3+2;
  return {
    x:Math.floor((Math.min(a.x,b.x)-margin)*scale)/scale,
    y:Math.floor((Math.min(a.y,b.y)-margin)*scale)/scale,
    endX:Math.ceil((Math.max(a.x,b.x)+margin)*scale)/scale,
    endY:Math.ceil((Math.max(a.y,b.y)+margin)*scale)/scale,
  };
}

let landCache,cacheKey,owner,small,flow,lastTrace,painted;
const lastKind=new Uint8Array(SIZE);
function surface(c,game,f) {
  const {w,h,top,left,bottom}=f;
  const scale=Math.min(c.getTransform().a,1.6,1900/w,1480/h);
  const id=[w,h,top,left,bottom,scale,game.planning].join('/');
  if(!landCache) {
    landCache=document.createElement('canvas');
    small=raster();
    flow=raster();
  }
  const rebuild=cacheKey!==id || owner!==game;
  if(rebuild || painted!==game.version) {
    const width=Math.ceil(w*scale),height=Math.ceil(h*scale);
    if(landCache.width!==width||landCache.height!==height) {
      landCache.width=width;
      landCache.height=height;
    }
    const g=landCache.getContext('2d',{alpha:false});
    const damp=game.planning?traceChannels(game.land):null;
    // Outside a drag (notably undo), repaint without a clip so all contour
    // edges return to the same subpixel coverage as the original view.
    const patch=!rebuild && game.stroke ? changedArea(game.land.kind,damp,f,scale) : null;
    g.save();
    g.setTransform(scale,0,0,scale,0,0);
    if(patch) {
      g.beginPath();
      g.rect(patch.x,patch.y,patch.endX-patch.x,patch.endY-patch.y);
      g.clip();
    }
    drawRelief(g,game.land,f,small,damp,patch);
    g.restore();
    lastKind.set(game.land.kind);
    lastTrace=damp;
    cacheKey=id;
    painted=game.version;
    owner=game;
  }
  c.drawImage(landCache,0,0,w,h);
}

function cottage(c,x,y,d,pale) {
  c.save();c.translate(x,y);c.scale(d/38,d/38);
  polygon(c,'#4e3929',-16,2,-16,-16,18,-18,16,2);
  polygon(c,pale?'#ffdda1':'#efd4a4',-15,0,-15,-15,15,-15,15,0);
  c.fillStyle='#9d4927';c.fillRect(-3,-11,7,11);
  c.fillStyle='#5f4026';c.fillRect(-12,-11,5,5);c.fillRect(7,-11,5,5);
  polygon(c,'#6d3326',-23,-13,-15,-16,-9,-26,8,-26,16,-17,24,-14,17,-11,-17,-11);
  polygon(c,pale?'#ad3820':'#384b4b',-23,-16,-13,-20,-8,-28,9,-28,17,-19,23,-16,14,-14,-14,-14);
  contour(c,'#f7b65d',1.6,-24,-19,-13,-15,12,-15,23,-19);
  contour(c,'#ffdc93',2.5,-13,-29,0,-27,13,-29);
  c.restore();
}

export function banner(c,x,y,text,ink,size,box='#112d2be6') {
  c.save();c.translate(x,y);
  c.font='bold '+size+'px system-ui,sans-serif';
  c.textAlign='center';c.textBaseline='middle';
  const w=c.measureText(text).width+size*1.14;
  c.fillStyle=box;
  c.beginPath();roundedRect(c, -w/2,-size*.94,w,size*1.88,5);c.fill();
  c.fillStyle=ink;
  c.fillText(text,0,0);
  c.restore();
}

function settlement(c,town,f,clock,planning) {
  const {cell,toPage}=f;
  const pos=toPage(town.x,town.y);
  const d=clamp(cell*1.74,11.5,42);
  const {x,y}=pos;
  oval(c,x,y+d*.42,d*1.49,d*.56,'#20362570');
  cottage(c,x-d*.56,y-d*.27,d*1.12,true);
  cottage(c,x+d*.52,y-d*.16,d*.95,false);
  cottage(c,x-d*.42,y+d*.38,d*.84,false);
  cottage(c,x+d*.42,y+d*.53,d*1.04,true);
  if(town.depth>.115 || town.damage>.08) {
    const alarm=town.damage>.59;
    c.save();
    c.strokeStyle=alarm?'#ff6c45':'#ffdd68';c.lineWidth=3;
    c.beginPath();c.arc(x,y,d*(1.61+Math.sin(clock*6)*.075),-Math.PI*.5,Math.PI*(2*clamp(town.damage+.09,.18,1)-.5));c.stroke();
    banner(c,x,y-1.92*d,town.damage>=1?'水淹':town.depth>.13?'告急':'水退','#fff5cb',clamp(d*.63,10.5,16.5),alarm?'#983617':'#863c19');
    c.restore();
  } else if(planning) banner(c,x,y+d*1.36,town.name,'#fff2c4',clamp(cell*.99,10.5,16));
}

function waterLayer(c,g,f,time,reduced) {
  const {water,dx,dy,land}=g;
  const {cell,toPage}=f;
  if(g.added>0) {
    const bytes=flow.rgba;
    for(let i=0,j=0;i<SIZE;i++,j+=4) {
      if(water[i]<.006) {bytes[j+3]=0;continue;}
      const depth=Math.min(1,water[i]*1.6);
      const current=Math.min(1,Math.hypot(dx[i],dy[i])*3.4);
      bytes[j]=25+63*(1-depth);
      bytes[j+1]=194-depth*78+current*20;
      bytes[j+2]=188-depth*33+current*23;
      bytes[j+3]=Math.min(247,120+water[i]*1200);
    }
    flow.ctx.putImageData(flow.pixels,0,0);
    c.save();
    project(c,f);
    c.drawImage(flow.canvas,0,0,WIDTH,HEIGHT);
    c.restore();
    for(let i=5;i<SIZE;i+=5) {
      if(water[i]<.07) continue;
      const speed=Math.hypot(dx[i],dy[i]);
      if(speed<.04)continue;
      const offset=(i*.341+(reduced?0:time*2.3))%1;
      const x=i%WIDTH,y=Math.floor(i/WIDTH);
      const a=toPage(x+dx[i]*(offset-.5)*6,y+dy[i]*(offset-.5)*6);
      const b=toPage(x+dx[i]*(offset+.08)*6,y+dy[i]*(offset+.08)*6);
      contour(c,'#cffff29b',Math.max(1,cell*.08),a.x,a.y,b.x,b.y);
    }
  }
  const {x,y}=toPage(land.source.x,land.source.y);
  for(let i=0;i<3;i++) {
    const r=1.68+(i+time*.89)%3;
    c.beginPath();
    c.ellipse(x,y,cell*r,cell*r*.785,-.07,0,Math.PI*2);
    c.strokeStyle=i===1?'#e6f8ce':'#a2f5dfbd';c.lineWidth=1.7;c.stroke();
  }
  if(g.planning) {
    const k=clamp(cell*1.14,11,17);
    const end=toPage(SEA+2.35,f.portrait?3:HEIGHT/2);
    banner(c,x,y,'洪口','#edfff5',k,'#063d4fec');
    banner(c,end.x,end.y,'海','#efffff',k,'#064554f0');
  }
}

export function valley(c,game,view,f) {
  const t=view.reduced?0:view.clock;
  surface(c,game,f);
  waterLayer(c,game,f,t,view.reduced);
  for(const town of game.land.villages)settlement(c,town,f,t,game.planning);
  if(!f.card) {
    const shade=c.createLinearGradient(0,0,0,f.h);
    shade.addColorStop(0,'#082629be');
    shade.addColorStop(Math.min(.4,f.top/f.h+.04),'#102c2100');
    shade.addColorStop(.75,'#1a402b00');
    shade.addColorStop(1,'#0b2b2ddd');
    c.fillStyle=shade;c.fillRect(0,0,f.w,f.h);
  }
}
