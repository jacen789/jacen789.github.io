import { createMulberry32 } from '../../../shared/rng.js';

export function ellipse(c,color,x,y,rx,ry,tilt=0) {
  c.beginPath();
  c.ellipse(x,y,rx,ry,tilt,0,Math.PI*2);
  c.fillStyle=color;
  c.fill();
}

export function line(c,color,width,...pts) {
  c.beginPath();
  c.moveTo(pts[0],pts[1]);
  for(let i=2;i<pts.length;i+=2) c.lineTo(pts[i],pts[i+1]);
  c.strokeStyle=color;
  c.lineWidth=width;
  c.stroke();
}

export function polygon(c,fill,...pts) {
  c.beginPath();
  c.moveTo(pts[0],pts[1]);
  for(let i=2;i<pts.length;i+=2) c.lineTo(pts[i],pts[i+1]);
  c.closePath();
  c.fillStyle=fill;
  c.fill();
}

function band(c,y0,y1,colors) {
  const gradient=c.createLinearGradient(0,y0,0,y1);
  colors.forEach((color,i)=>gradient.addColorStop(i/(colors.length-1),color));
  return gradient;
}

function islet(c,x,floor,width,rise,inks,seed) {
  c.save();
  c.translate(x,floor);
  const rand=createMulberry32(seed);
  const terrain=[];
  for(let i=0;i<=180;i++) {
    const t=i/180;
    const peak=Math.sin(t*Math.PI)**1.24;
    const crest=0.78+Math.sin(t*20+seed)*0.12+Math.sin(t*42)*0.065+Math.cos(t*77+seed)*0.024;
    terrain.push([width*(t-0.5), -peak*rise*(crest+rand()*0.041)]);
  }
  c.beginPath();
  for(const [u,v] of terrain)c.lineTo(u,v);
  c.lineTo(width/2,1);
  c.lineTo(-width/2,1);
  c.closePath();
  c.fillStyle=band(c,-rise,0,inks);
  c.fill();
  c.save();
  c.clip();
  for(let i=0;i<120;i++) {
    const [u,v]=terrain[Math.floor(rand()*179)];
    const d=(rand()*0.19-0.095)*rise;
    polygon(c,i%3?'#1a666316':'#f8edc435',u,v-3,u+d,v+rise*0.31,u-d*0.24,3,u+d*0.6,v+rise*0.25,u+rand()*8,v+13);
  }
  c.restore();
  for(let i=0;i<180;i++) {
    const [u,v]=terrain[i];
    if(terrain[i+1][1]>v) line(c,'#fff0c395',1.5,u,v,...terrain[i+1]);
    if(i%8===1 && v<-rise*.24)ellipse(c,inks[0],u,v,rise*0.027,rise*0.032);
  }
  c.restore();
}

function blossom(c,x,y,scale,r) {
  c.save();
  c.translate(x,y);
  for(let i=0;i<6;i++) {
    c.rotate(1.047);
    ellipse(c,r()>0.4?'#ffbd96':'#ffead0',scale*0.58,0,scale*0.63,scale*0.44);
  }
  ellipse(c,'#cb5443',0,0,scale*0.43,scale*0.43);
  c.restore();
}

function floweringTree(c,x,y,size) {
  c.save();
  c.translate(x,y);
  c.scale(size/180,size/180);
  c.lineJoin=c.lineCap='round';
  const r=createMulberry32(783);
  function twig(x,y,angle,len,depth) {
    const xx=x+Math.cos(angle)*len, yy=y+Math.sin(angle)*len;
    line(c,'#643f35',depth*depth*0.54+1.1,x,y,xx,yy);
    line(c,'#c58555',depth*0.64,x,y-2,xx,yy-1);
    if(depth>0) {
      twig(xx,yy,angle+0.58-r()*0.3,len*0.72,depth-1);
      twig(xx,yy,angle-0.64+r()*0.24,len*0.75,depth-1);
      return;
    }
    for(let j=0;j<7;j++) {
      const px=xx+r()*52-26, py=yy+r()*36-18;
      ellipse(c,j%2 ? '#306e62':'#588561',px,py,r()*8+3,r()*4+3,angle);
      if(j%2) blossom(c,px+1,py-7,r()*4.5+2,r);
    }
  }
  twig(0,0,-1.25,68,4);
  c.restore();
}

function mountains(c,w,h,y,theme) {
  const r=createMulberry32(0xe76);
  const evening=theme===2;
  const palette=evening?['#7e698c','#e5917b','#ffe3b0']:theme===1?['#6eb2be','#bde1d9','#fff1d3']:['#9cdaca','#ffdda5','#fff1ce'];
  c.fillStyle=band(c,0,y,palette);
  c.fillRect(0,0,w,y);
  const x=w*0.77, cy=y*0.50, rad=Math.min(y*0.265,w*0.154);
  const light=c.createRadialGradient(x,cy,rad,x,cy,rad*2.5);
  light.addColorStop(0,'#ffda78c9');
  light.addColorStop(1,'#ffdb8811');
  c.fillStyle=light;
  c.fillRect(0,0,w,y);
  ellipse(c,'#fff6ca',x,cy,rad,rad);
  for(let i=0;i<70;i++) {
    ellipse(c,'#fff7d750',r()*w,r()*y*0.72,r()*w*0.12,r()*2+1);
  }
  for(let i=0;i<18;i++) {
    const px=r()*w,py=r()*y*0.68;
    line(c,'#fff5dba8',1,px-w*0.08,py,px+w*0.11,py);
    for(let j=0;j<6;j++)ellipse(c,'#fffae036',px+j*w*.012,py-4,w*(.008+r()*.021),r()*y*.029);
  }
  for(const [center,size,high] of [[.5,.8,.37],[.24,.53,.51],[.96,.72,.42]]) {
    islet(c,center*w,y*0.94,w*size,y*high,['#539693','#e1dfbd'],Math.round(center*97));
  }
  islet(c,.02*w,y,.66*w,y*.78,['#21596a','#45948a','#94c1ab'],97);
  islet(c,.36*w,y,.31*w,y*.29,['#276d76','#5dada2','#c0d1a8'],231);
  islet(c,w,y,.44*w,y*.45,['#376e79','#589790','#b1c8a6'],54);
  c.fillStyle=band(c,y*0.78,y,['#fff5d400','#fbedcaad']);
  c.fillRect(0,y*0.78,w,y*.22);
}

let backdrop, backdropKey;
export function coast(c,{width:w,height:h}, {surface, bay, theme, opening, portrait, onBranchY, xy, seed},drawShore) {
  const key=[w,h,surface,bay,theme,opening,seed].join('/');
  if(backdrop && backdropKey===key) {
    c.drawImage(backdrop,0,0,w,h);
    return;
  }
  backdropKey=key;
  const sheet=document.createElement('canvas');
  const dpr=Math.min(2, c.getTransform().a, 2160/w,1760/h);
  sheet.width=Math.ceil(w*dpr);
  sheet.height=Math.ceil(h*dpr);
  const g=sheet.getContext('2d',{alpha:false,willReadFrequently:true});
  g.scale(dpr,dpr);
  backdrop=sheet;
  const rng=createMulberry32(197);
  mountains(g,w,h,bay,theme);
  g.fillStyle=band(g,bay,surface,['#89cabc','#48b3b5','#238895']);
  g.fillRect(0,bay,w,surface-bay+1);
  g.fillStyle=band(g,surface,h,['#359e9d','#116978','#0c4356','#052b37','#04262e']);
  g.fillRect(0,surface,w,h-surface);
  for(let i=0;i<340;i++) {
    const px=rng()*w,py=bay+rng()*(surface-bay);
    const glint=Math.abs(px/w-0.77)<0.04+rng()*0.075;
    ellipse(g, glint?'#fff2aea6':'#dcf6cd62',px,py,rng()*w*.038,rng()*1.8+0.28);
  }
  for(let i=0;i<26;i++) {
    const px=w*rng(),dx=w*(rng()*0.1+0.06);
    polygon(g,'#92ede514',px,surface,px+dx*.62,surface,px-dx,h,px-2*dx,h);
  }
  for(let i=0;i<205;i++) {
    const px=w*rng(),py=surface+(h-surface)*rng();
    ellipse(g,'#90d2bd63',px,py,rng()*1.6+0.08,rng()*1.2+0.08);
  }
  if(!opening) {
    cliff(g,xy(129),onBranchY,surface,h);
    drawShore(g);
  }
  const layer=g.getImageData(0,0,sheet.width,sheet.height);
  for (let i=0;i<layer.data.length;i+=4) {
    const tone=(rng()-.5)*12;
    layer.data[i]+=tone;
    layer.data[i+1]+=tone;
    layer.data[i+2]+=tone;
  }
  g.putImageData(layer,0,0);
  if (opening) {
    floweringTree(g,portrait ? -w*0.03 : w*0.09, surface, Math.min(w*.47,h*.49));
    floweringTree(g,w*1.04, surface+5, Math.min(h*.31,w*.35));
  }
  c.drawImage(sheet,0,0,w,h);
}

function cliff(c,x,y,surface,height) {
  c.save();
  c.translate(0,y);
  const bottom=height-y;
  const sea=surface-y;
  polygon(c,'#153e41',0,-sea*.54,x*.46,-sea*.38,x*.9,-5,x+3,4,.74*x,sea*.63,x*1.2,sea*1.26,x*0.86,bottom,0,bottom);
  polygon(c,'#346456',0,-sea*.55,x*.44,-sea*.4,x*.9,-6,.67*x,sea*.61,.34*x,sea*.75,.4*x,sea*.39);
  polygon(c,'#60805c',0,-sea*.55,x*.44,-sea*.4,x*.9,-6,x*.5,sea*.06,.3*x,-sea*.29);
  polygon(c,'#a1a658',0,-sea*.55,.45*x,-sea*.43,x*.94,-3,x*.62,-5,.28*x,-sea*.33);
  line(c,'#512c20',6,.32*x,-25,.73*x,0, x*1.23,1);
  line(c,'#ca9150',2,.8*x,-2,x*1.22,0);
  floweringTree(c,0,7,Math.min(x*0.77,sea*0.96));
  c.restore();
}
