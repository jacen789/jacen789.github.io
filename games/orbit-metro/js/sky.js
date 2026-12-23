import { createMulberry32 } from '../../../shared/rng.js';
import { ellipse } from './travellers.js';

export function star(c,x,y,r,tint) {
  c.save();
  c.translate(x,y);
  c.beginPath();
  for(let i=0;i<4;i++) {
    c.lineTo(0,-r);
    c.quadraticCurveTo(1,0,r,0);
    c.rotate(Math.PI/2);
  }
  c.fillStyle=tint;
  c.fill();
  c.restore();
}

export function glow(c,x,y,r,inner,outer) {
  const halo = c.createRadialGradient(x,y,0,x,y,r);
  halo.addColorStop(0,inner);
  halo.addColorStop(1,outer);
  c.fillStyle=halo;
  c.fillRect(x-r,y-r,r*2,r*2);
}

function paintMoon(c,x,y,r,rng) {
  glow(c,x,y,r*1.92,'#ffe6bcca','#f9caac00');
  const gradient=c.createLinearGradient(x,y-r,x,y+r);
  gradient.addColorStop(0,'#fff9dd');
  gradient.addColorStop(.7,'#ffdbc6');
  gradient.addColorStop(1,'#eb94aa');
  ellipse(c,x,y,r,r,gradient);
  c.save();
  c.beginPath();
  c.arc(x,y,r,0,Math.PI*2);
  c.clip();
  for(let i=0;i<46;i++) {
    const a=rng()*Math.PI*2, d=rng()*r;
    const size=(rng()*.22+.03)*r;
    ellipse(c,x+d*Math.sin(a),y+d*Math.cos(a),size,size,'#fffdec2a');
  }
  for(let i=0;i<14;i++) {
    const px=x+(rng()*1.6-.8)*r,py=y+r*(rng()*1.9-.85);
    ellipse(c,px,py,r*(.12+rng()*.52),r*.015,'#fffadc91');
  }
  c.restore();
  for(const [ratio,alpha] of [[1.055,'#ffdcad92'],[1.12,'#ffdcad4a']]) {
    c.beginPath();
    c.arc(x,y,r*ratio,0,Math.PI*2);
    c.strokeStyle=alpha;
    c.lineWidth=.85;
    c.stroke();
  }
}

// A luminous current of individual stars rather than a set of board edges.
function skyRiver(c,w,h,front,rng) {
  c.save();
  c.translate(w*(front?.69:.52),h*.45);
  c.rotate(front?-.52:-.28);
  const a=Math.hypot(w,h)*.58,b=Math.min(w,h)*.29;
  for(let j=0;j<5;j++) {
    c.beginPath();
    const dy=(j-3)*b*.105;
    c.moveTo(-a,b*.6+dy);
    c.bezierCurveTo(-a*.42,b*(-1.08+j*.24),a*.32,b*(1.06-j*.16),a,-b*1.04+dy);
    c.strokeStyle=j===1?'#83eafe09':j===4?'#ffdfff24':'#a6c8ea16';
    c.lineWidth=j===1?b*.67:j===4?.96:3.6;
    c.stroke();
  }
  for(let j=0;j<1950;j++) {
    const m=rng()*2-1;
    const spread=(rng()+rng()+rng()+rng()-2)*b*.35;
    const x=m*a,y=b*(-Math.sin(m*4.1)*.27-m*.83)+spread;
    const r=rng()**4*1.7+.2;
    ellipse(c,x,y,r,r,['#b4d4ff91','#84e2db4f','#ffefd575','#ffe3c299'][j%4]);
    if (j%186===23) star(c,x,y,5,'#fffaccde');
  }
  c.restore();
}

function clouds(c,w,h,rng) {
  const base=Math.min(w,h);
  for(let i=0;i<24;i++) {
    const x=w*rng(), y=h*(.63+rng()*.42);
    const radius=base*(.084+rng()*.065);
    c.save();
    c.translate(x,y);
    const mist=c.createLinearGradient(0,-radius,0,radius*.9);
    mist.addColorStop(0,'#ffcfb059');
    mist.addColorStop(.32,'#b67da45b');
    mist.addColorStop(1,'#53377a16');
    for (let k=-2;k<=2;k++) {
      const r=radius*(1-Math.abs(k)*.2)*(.44+rng()*.35);
      ellipse(c,k*radius*.62,radius*.2,r*2,r*.83,mist,-.075);
    }
    c.beginPath();
    c.moveTo(-radius*3,0);
    c.bezierCurveTo(-radius,-radius*.1,-radius*.72,-radius*.05,-radius*.56,-radius*.27);
    c.bezierCurveTo(0,-radius*.75,radius*.5,radius*.29,radius*1.85,-radius*.46);
    c.strokeStyle='#edc3b655';c.lineWidth=1.4;c.stroke();
    c.restore();
  }
}

function mountain(c,w,h,rng,layer) {
  const base=h*(.8+layer*.078);
  const shift=rng()*8;
  c.beginPath();
  c.moveTo(0,h);
  for(let i=0;i<=200;i++) {
    const t=i/200;
    const crest=Math.sin(t*11+shift)*.06+Math.cos(t*23+shift)*.021+Math.sin(t*47)*.01+Math.sin(t*69)*.007+rng()*.009;
    c.lineTo(w*t,base+h*(crest-.05*Math.abs(2*t-1)));
  }
  c.lineTo(w,h);
  c.closePath();
  c.fillStyle=['#64396579','#382a5ac2','#191936'][layer];
  c.fill();
}

function pavilion(c,x,y,h) {
  c.save();
  c.translate(x,y);
  c.scale(h/130,h/130);
  c.fillStyle='#171937';
  c.fillRect(-12,-125,24,141);
  for (let i=0;i<4;i++) {
    const w=36-i*4;
    const top=-i*27-24;
    c.fillStyle='#352046';
    c.fillRect(-w*.65,top,w*1.3,32);
    for (let j=-2;j<=2;j++) {
      c.fillStyle=j%2?'#ffbd85':'#ffde9e';
      c.fillRect(j*w*.22-1.6,top+5,3,11);
    }
    c.fillStyle='#191b38';
    c.fillRect(-w*.81,top+16,w*1.62,5);
    c.beginPath();
    c.moveTo(-w,top-8);
    c.quadraticCurveTo(-w*.63,top+2,0,top-17);
    c.quadraticCurveTo(w*.72,top+2,w,top-8);
    c.lineTo(w*.75,top+3);
    c.lineTo(-w*.75,top+3);
    c.closePath();
    c.fill();
    c.strokeStyle='#b0616b';c.lineWidth=1;c.stroke();
  }
  c.fillStyle='#17172d';c.fillRect(-1,-144,2,32);
  ellipse(c,0,-143,1.9,1.9,'#ffce91');
  c.restore();
}

let background,key;
export function sky(c,view,frame,progress) {
  const { width:w,height:h }=view;
  const { focus,portrait,moonX:x,moonY:y,radius:r }=frame;
  const scale=Math.min(h,w);
  const id=[w,h,x,y,r,focus].join('/');
  if (!background || key!==id) {
    key=id;
    background=document.createElement('canvas');
    const dpr=Math.min(c.getTransform().a,2,2160/w,1820/h);
    background.width=Math.ceil(w*dpr);
    background.height=Math.ceil(h*dpr);
    const g=background.getContext('2d',{alpha:false,willReadFrequently:true});
    g.scale(dpr,dpr);
    const field=g.createLinearGradient(0,0,0,h);
    field.addColorStop(0,'#0b133c');
    field.addColorStop(.4,'#2a3972');
    field.addColorStop(.68,'#745086');
    field.addColorStop(.83,'#c37587');
    field.addColorStop(1,'#140f37');
    g.fillStyle=field;
    g.fillRect(0,0,w,h);
    const rand=createMulberry32(0x9707);
    glow(g,.3*w,.36*h,scale*.82,'#135c876d','#1c427c00');
    glow(g,.86*w,.24*h,scale*.66,'#a34d8559','#81367700');
    skyRiver(g,w,h,focus,rand);
    for(let i=0;i<420;i++) {
      const x=rand()*w,y=rand()*h*.82;
      if(i%27===0) star(g,x,y,rand()*4+2,'#fce08db3');
      else ellipse(g,x,y,rand()*1.32+.19,rand()*.82+.32,'#fff9cb8e');
    }
    paintMoon(g,x,y,r,rand);
    clouds(g,w,h,rand);
    mountain(g,w,h,rand,0);
    mountain(g,w,h,rand,1);
    pavilion(g,w*.092,h*.93,scale*.135);
    pavilion(g,w*.895,h*.919,scale*(portrait?.2:.18));
    mountain(g,w,h,rand,2);
    const texture=g.getImageData(0,0,background.width,background.height);
    for(let i=0;i<texture.data.length;i+=4){
      const n=(rand()-.5)*12;
      texture.data[i]+=n;texture.data[i+1]+=n;texture.data[i+2]+=n;
    }
    g.putImageData(texture,0,0);
  }
  c.drawImage(background,0,0,w,h);
  if (progress>0) {
    const dawn=c.createLinearGradient(0,h*.2,0,h);
    dawn.addColorStop(0,'#ef967500');dawn.addColorStop(.73,'#ffae88c4');dawn.addColorStop(1,'#fff3b482');
    c.save();
    c.globalAlpha=progress;
    c.fillStyle=dawn;
    c.fillRect(0,0,w,h);
    c.restore();
  }
}
