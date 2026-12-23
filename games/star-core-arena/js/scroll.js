import { createMulberry32 } from '../../../shared/rng.js';
import { contour, polygon, oval, dragon, engineer, turtle } from './guardians.js';

export function wash(c,y0,y1,colors) {
  const band=c.createLinearGradient(0,y0,0,y1);
  colors.forEach((tone,i)=>band.addColorStop(i/(colors.length-1),tone));
  return band;
}

export function pine(c,x,y,h,shade=false) {
  c.save();c.translate(x,y);c.scale(h/80,h/80);
  const trunk=shade?'#1a443e':'#392f23';
  const ink=shade?'#327159':'#164138';
  contour(c,trunk,5,0,0,-6,-16,2,-46,-3,-65);
  contour(c,'#ae8242',2,1,0,-4,-16,3,-46);
  for(let j=0;j<5;j++){
    const dx=(j%2?1:-1)*(19-j*3),dy=-26-j*10;
    contour(c,trunk,2.8,0,dy+12,dx,dy+9,dx*1.56,dy+1);
    oval(c,dx,dy,27-j*2.2,9.4,ink,-.048);
    oval(c,dx*.83,dy-5,20-j,8,ink);
    oval(c,dx-6,dy-8,10,6,ink);
    oval(c,dx-4,dy-11,11.7,2,'#95ac65');
    oval(c,dx+13,dy-3,8,1.1,'#8cac6e');
  }
  c.restore();
}

function crags(c,x,y,w,h,inks,seed) {
  c.save();c.translate(x,y);
  const r=createMulberry32(seed);
  const points=[];
  for(let j=0;j<=124;j++){
    const f=j/124;
    const a=Math.sin(f*Math.PI);
    const m=(.69+Math.sin(f*19+seed)*.14+Math.sin(f*32+1)*.055+Math.cos(f*51)*.03+r()*.031);
    points.push({x:w*(f-.5),y:-h*Math.pow(Math.max(0,a),.63)*m});
  }
  c.beginPath();
  for(const p of points)c.lineTo(p.x,p.y);
  c.closePath();c.fillStyle=wash(c,-h*.86,0,inks);c.fill();
  c.save();c.clip();
  for(let j=0;j<120;j++){
    const p=points[j];
    const k=r()*.13*h;
    polygon(c,j%3?'#0c41454a':'#e1bb804c',p.x,p.y,p.x-k,p.y+.3*h,p.x-k*.72,p.y+.43*h,p.x-k*1.6,0,p.x+k*.46,0,p.x-k*.31,p.y+.3*h);
    if(j%4===0)contour(c,'#bedea65e',.85,p.x,p.y,p.x-k,p.y+.3*h,p.x-k*.66,p.y+.39*h);
  }
  c.restore();
  for(let i=1;i<=124;i++) {
    const a=points[i-1],b=points[i];
    contour(c,'#e4d0989b',1.5,a.x,a.y,b.x,b.y);
    if(i%7===1 && b.y<-h*.2)oval(c,b.x,b.y,h*.012,h*.026,inks[0]);
  }
  c.restore();
}

let cache,key;
function scenery(c,w,h,portrait,scale) {
  const id=[w,h,portrait].join('/');
  if(cache&&key===id){c.drawImage(cache,0,0,w,h);return;}
  key=id;
  const paper=document.createElement('canvas');
  const dpr=Math.min(2,c.getTransform().a,2390/w,1780/h);
  paper.width=Math.ceil(w*dpr);paper.height=Math.ceil(h*dpr);
  const g=paper.getContext('2d',{alpha:false,willReadFrequently:true});
  g.scale(dpr,dpr);
  const rng=createMulberry32(0x8e12b);
  const floor=h*(portrait?.47:.836);
  g.fillStyle=wash(g,0,floor,['#46776f','#8ba89a','#e0c890','#fed991','#537356']);
  g.fillRect(0,0,w,h);
  const x=w*(portrait?.61:.778),y=floor*(portrait?.394:.415);
  const radius=scale*.21;
  const tint=g.createRadialGradient(x,y,radius*.46,x,y,radius*2.15);
  tint.addColorStop(0,'#ffd795eb');tint.addColorStop(1,'#ffbd6700');
  g.fillStyle=tint;g.fillRect(0,0,w,floor);
  oval(g,x,y,radius,radius,'#ffe8a5');
  for(let i=0;i<30;i++) {
    const px=w*rng(),py=floor*rng()*.82;
    contour(g,'#ffecc17a',1.3,px,py,px+w*rng()*.16,py);
    for(let j=0;j<7;j++)oval(g,px+j*w*.007,py-rng()*scale*.012,rng()*w*.061,rng()*scale*.014,'#f1d8a227');
  }
  crags(g,w*.68,floor*.88,w*.98,floor*.59,['#507d76','#dcd29e'],747);
  crags(g,w*.43,floor*.91,w*.67,floor*.66,['#346763','#95aa76','#ebde98'],124);
  crags(g,w*.96,floor*.87,w*.46,floor*.58,['#2a736d','#4f8b79','#ebd087'],112);
  g.fillStyle=wash(g,.48*floor,.91*floor,['#fbe7ab00','#fbe7abb0']);
  g.fillRect(0,.48*floor,w,.43*floor);
  const shore=floor*.81;
  g.fillStyle=wash(g,shore,floor*1.135,['#679d8a','#359489','#135967']);
  g.fillRect(0,shore,w,h-shore);
  for(let j=0;j<237;j++){
    const py=shore+rng()*(floor*.39);
    const px=w*rng();
    oval(g,px,py,w*rng()*.07,rng()*1.6+.21,Math.abs(px-x)<radius*.48?'#ffd9948f':'#c5d5ae51');
  }
  crags(g,.1*w,floor*1.06,w*.94,floor*.88,['#114d4e','#357768','#577957'],736);
  crags(g,w*.97,floor*.956,w*.25,floor*.452,['#165653','#376a56','#bcb071'],217);
  for (const sign of [-1,1]) {
    const px=w*(sign<0?.44:.912);
    const span=portrait?w*.18:w*.16;
    const py=floor*(sign>0?.957:1.023);
    const dx=sign*span;
    polygon(g,'#143c3b',px-dx*.45,py,px+dx*1.37,py-.148*scale,px+dx*1.23,h+1,px+dx*.016,h+1);
    polygon(g,'#39674e',px-dx*.45,py,px+dx*1.37,py-.148*scale,px+dx*.63,py-.012*scale,px+dx*.4,h);
    polygon(g,'#99a762',px-dx*.51,py,px+dx*1.37,py-.148*scale,px+dx*.9,py-.082*scale,px+dx*.22,py-.013*scale);
    for(let j=0;j<4;j++)pine(g,px+dx*(.4+j*.31),py-scale*j*.033,scale*(.146+rng()*.12));
  }
  const sheet=g.getImageData(0,0,paper.width,paper.height);
  for(let j=0;j<sheet.data.length;j+=4) {
    const tone=(rng()-.5)*15;
    sheet.data[j]+=tone;sheet.data[j+1]+=tone;sheet.data[j+2]+=tone;
  }
  g.putImageData(sheet,0,0);
  cache=paper;
  c.drawImage(cache,0,0,w,h);
}

export function painting(c,view) {
  const {width:w,height:h}=view;
  const time=view.reduced?.9:view.clock;
  const portrait=w<h*.91;
  const scale=Math.min(w*(portrait?.98:.55),h*(portrait?.51:1.05));
  scenery(c,w,h,portrait,scale);
  const midX=w*(portrait?.49:.727);
  const midY=h*(portrait?.3:.492);
  const path=[];
  for(let j=0;j<=59;j++) {
    const f=j/59;
    const curl=Math.sin(f*6.3-.1);
    const x=midX+scale*(.214-.375*f-.25*Math.sin(f*Math.PI*2));
    const y=midY+scale*(-.123-.157*curl+.303*f+.015*Math.sin(f*11-time*2));
    path.push({x,y});
  }
  dragon(c,path,scale/507,time,true);
  const x=midX-scale*.123,y=midY+scale*.344;
  polygon(c,blackRock,x-scale*.32,y+.016*scale,x-scale*.09,y-.046*scale,x+scale*.28,y+.022*scale,x+scale*.17,y+.092*scale,x+scale*.13,h,x-.22*scale,h);
  polygon(c,'#36644a',x-.25*scale,y+.024*scale,x+.2*scale,y+.05*scale,x+.065*scale,y+.239*scale,x+.048*scale,y+.14*scale,x-.174*scale,y+.096*scale);
  polygon(c,'#b5a65c',x-scale*.32,y+.016*scale,x-scale*.09,y-.046*scale,x+scale*.28,y+.022*scale,x+scale*.12,y+.06*scale,x-.087*scale,y+.029*scale);
  engineer(c,x+scale*.065,y+.004*scale,scale*.303,time);
  turtle(c,x-scale*.115,y+.005*scale,scale*.20,time);
}
const blackRock='#133f39';
