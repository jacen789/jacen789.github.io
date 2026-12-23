import { clamp, lerp } from '../../../shared/app-kit.js';
import { dragon, engineer, oval, turtle } from './guardians.js';
import { painting } from './scroll.js';
import { mapFrame, valley } from './valley.js';

function spirit(c,game,f,pen,clock) {
  if(!pen || (!pen.down && !pen.show && pen.fade<=0))return;
  const p=f.toPage(pen.x,pen.y);
  const size=clamp(f.cell*5.3,34,82);
  const role=game.role;
  const tone=['#aefcf4','#ffe29b','#ffceb0'][role];
  const facing=p.x>f.w*.84?-1:1;
  c.save();
  if(!pen.down&&!pen.show) c.globalAlpha=clamp(pen.fade*2.7,0,1);
  // The ring marks exactly the radius swept by that role's brush.
  for(const outer of [true,false]) {
    c.strokeStyle=outer?'#11342e':tone;
    c.lineWidth=outer?3.6:1.7;
    c.beginPath();
    c.ellipse(p.x,p.y,game.tool.radius*(f.portrait?f.dy:f.dx),game.tool.radius*(f.portrait?f.dx:f.dy),0,0,Math.PI*2);
    c.stroke();
  }
  const lift=p.y>size*1.7?1:-1;
  const offset=p.y-size*lift*.61;
  const force=pen.down?Math.abs(Math.sin(clock*9.4)):0;
  if (pen.down||pen.fade>0) {
    if(role===1) turtle(c,p.x-size*.2*facing,offset+size*.18,size*.92,clock,force,facing);
    if(role===2) engineer(c,p.x-size*.39*facing,offset+size*.48,size,clock,force,facing);
    if(role===0) {
      const path=[];
      const trace=pen.trace;
      const k=trace.length;
      let start={x:p.x,y:offset};
      for(let i=0;i<=17;i++){
        const t=i/17;
        const o=trace[Math.max(0,k-i-1)];
        const a=f.toPage(o.x,o.y);
        const q={x:a.x-facing*size*t*.67,y:lerp(offset,a.y,t)-lift*Math.sin(t*5)*size*.22};
        if(i===0) q.x+=facing*size*.18;
        if(i>0){
          q.x=lerp(start.x,q.x,.48);
          q.y=lerp(start.y,q.y,.48);
        }
        path.push(q);
        start=q;
      }
      dragon(c,path,size/124,clock);
    }
    if (pen.down) {
      for(let i=0;i<8;i++){
        const t=(clock*2.2+i*.144)%1;
        const x=p.x+Math.sin(i*7.23)*size*.57*t;
        const y=p.y-size*(.97*t-.84*t*t);
        oval(c,x,y,2.5*(1-t),3.8*(1-t),tone,t*4);
      }
    }
  }
  c.restore();
}

export function drawBasin(c,view,game,pen) {
  if(view.mode==='opening') {
    painting(c,view);
    return null;
  }
  const f=mapFrame(view);
  valley(c,game,view,f);
  if(view.mode==='playing') spirit(c,game,f,pen,view.reduced?0:view.clock);
  return f;
}
