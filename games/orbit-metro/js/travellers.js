// Two articulated profiles. Local origin at the feet, facing right.
// At full reach their fingertips meet at (42,-64) regardless of screen width.
import { clamp, lerp } from '../../../shared/app-kit.js';

const drawings=new Map();
function silk(c,shape,fill,stroke,line=1) {
  if (!drawings.has(shape)) drawings.set(shape,new Path2D(shape));
  const path=drawings.get(shape);
  if (fill) { c.fillStyle=fill; c.fill(path); }
  if (stroke) { c.strokeStyle=stroke; c.lineWidth=line; c.stroke(path); }
}

export function ellipse(c,x,y,rx,ry,color,tilt=0) {
  c.fillStyle=color;
  c.beginPath();
  c.ellipse(x,y,rx,ry,tilt,0,Math.PI*2);
  c.fill();
}

function stroke(c,color,width,...points) {
  c.strokeStyle=color;
  c.lineWidth=width;
  c.beginPath();
  c.moveTo(points[0],points[1]);
  for (let i=2;i<points.length;i+=2) c.lineTo(points[i],points[i+1]);
  c.stroke();
}

const dark='#11152f', gold='#fbd38d', pale='#ffe3b9', skin='#ffc993';

function scarf(c,who,time,walking) {
  const dy=Math.sin(time*1.92)*6;
  const swell=Math.cos(time*1.67)*7;
  c.save();
  c.translate(-3,-71);
  c.scale(who?1:.72,who?1:.66);
  for (let i=0;i<2;i++) {
    const far=i===1;
    const x=-69-(far?18:0)-walking*8;
    const y=(far?-1:23)+dy+i*8;
    c.beginPath();
    c.moveTo(0,2+i*4);
    c.bezierCurveTo(-28,45+swell,-44,-9+dy,x,y);
    c.bezierCurveTo(x+26, -15+dy+4*i, -32, 33+swell,1,-2+i*3);
    c.fillStyle=who?(far?'#f78b8fc9':'#ffc2a5eb'):(far?'#188887':'#73dec9');
    c.fill();
    c.strokeStyle=who?'#ffedbc':'#d2ffe4';
    c.lineWidth=.62;
    c.stroke();
  }
  c.restore();
}

function head(c,who,reach,time) {
  c.save();
  c.translate(1,-79);
  c.rotate(.03 + Math.sin(time*1.6)*.014 - reach*.038);
  if (who) {
    silk(c,'M-6-15Q-17-7-15 13Q-16 42-31 49Q-8 45-7 15L-2-7Z',dark,'#795784',.55);
    ellipse(c,-7,-21,7.1,5.4,dark,-.65);
    ellipse(c,-10,-24,3.8,6,'#18132c',-.52);
    silk(c,'M-11-28Q-7-15-21-11Q-24-22-11-28Z','#271936',gold,.7);
    silk(c,'M-12-24Q-19-26-18-20Q-19-13-13-13L-8-20Z','#e86479',pale,.5);
  } else {
    ellipse(c,-4,-21,5.6,5.1,dark,.14);
    silk(c,'M-9-17L-10-20L1-19L1-16Z','#ae5430',gold,.6);
    silk(c,'M-6-17Q-16-13-17-6Q-11-8-7-6Z','#712e34',gold,.6);
  }
  silk(c,'M-5 7L-6-2Q-14-13 0-17Q9-17 9-9L11-5L9-4Q9 0 6 1L3 1L4 6Z',skin,'#76403f',.73);
  silk(c,'M-4-8Q7-18 8-8L10-5L8-4Q8 0 5 0L0-2Q-4-4-4-8Z','#ffe2ab');
  silk(c,'M-11 1Q-10-3-11-9Q-12-18-2-19Q8-21 11-12L5-14Q4-10-2-8L-3-3Q-5-9-6-6L-5-1Z',dark,'#38233a',.6);
  silk(c,'M-9-8Q-11-17 0-18Q6-17 8-15Q0-18-9-8Z','#3b3856');
  silk(c,'M2-9Q5-11 8-10M3-7Q5-6 7-7',null,dark,.72);
  ellipse(c,6.25,-6.6,.75,.92,dark);
  stroke(c,'#c6534c',.78,6.7,-2.9,8.5,-3);
  if(who) {
    ellipse(c,2,-4,2.5,1.55,'#f8908175');
    stroke(c,gold,1.3,-19,-18,1,-14);
    stroke(c,pale,.62,-16,-18,-17,-3);
    for(let i=0;i<5;i++) {
      ellipse(c,-8+Math.cos(i*1.26)*3,-14+Math.sin(i*1.26)*3,2.3,1.6,i%2?'#e8465b':'#fc808a',i*1.26);
    }
    ellipse(c,-8,-14,1.5,1.5,gold);
    ellipse(c,-17,-3,1.15,2.2,gold);
    stroke(c,gold,.56,-4,-5,-5,2);
    ellipse(c,-5,2,1.2,1.6,pale);
  } else {
    silk(c,'M-10-13Q-2-10 9-13L9-11Q0-8-10-11Z','#2f9787',gold,.42);
  }
  c.restore();
}

function stepLeg(c,time,side,walking,who) {
  const swing=walking*Math.sin(time+side*Math.PI);
  const lift=walking*Math.max(0,Math.cos(time+side*Math.PI));
  const foot=(side?4:-5)+swing*11;
  const y=-3-lift*7;
  stroke(c,side?'#242749':'#101b30',8,side*5-3,-36,foot*.5+lift*7,-19,foot,y-1);
  stroke(c,who?'#fc8f72':'#64bbae',2.8,foot-2,y-4,foot+2,y-4);
  c.save();
  c.translate(foot,y);
  silk(c,'M-4 2L-4-3L2-3Q4-1 9-2L10-4Q12 1 8 2Z',dark,gold,.72);
  c.restore();
}

function robe(c,who,swing) {
  if (who) {
    silk(c,'M-8-73L4-78Q11-72 11-61L6-51Q10-25 25-7Q2 0-38-5Q-13-23-12-55L-16-66Z','#b43854','#ffd99b',1.1);
    silk(c,'M-9-50L4-52Q1-28 15-6Q-9-5-29-8Q-12-17-9-50Z','#ff926f');
    silk(c,'M-6-51L-1-51Q-4-26-15-6L-23-6Q-6-30-6-51Z','#df4d60');
    silk(c,'M-2-46Q-3-21 1-7L-6-7Q-3-25-2-46Z','#ffdf9c');
    silk(c,'M-7-79L6-77Q14-73 10-60L5-50L-9-51L-16-65Z','#fff0d4');
    silk(c,'M7-76L-4-63L-12-55M-7-79L3-72M-30-10Q-7-4 20-10',null,'#db674f',1.5);
    silk(c,'M-11-54L7-55L8-50L-12-48Z','#b82d4f',gold,.8);
    c.save();
    c.translate(-7,-52);
    c.rotate(swing*.055);
    silk(c,'M0 0Q-20 28-43 30Q-36 32-32 36Q-8 22 1 1Z','#ffe2af','#b25367',.5);
    c.restore();
  } else {
    // Straw hat tied to his back, indigo work coat and a cross collar.
    ellipse(c,-14,-63,6.8,22,'#d39742',.42);
    ellipse(c,-13,-63,3.45,22,'#7c4a30',.42);
    silk(c,'M-6-79L7-74L12-58L7-49L18-22L2-14L-4-22L-6-13L-30-18Q-12-36-12-53L-16-65Z','#146976','#a7f0c3',1.05);
    silk(c,'M-4-77L5-75L11-61L6-52L-6-51L-9-70Z','#51b0a5');
    silk(c,'M-5-78L6-66L-7-50L-11-54L2-66L-8-76Z','#d6f3cb',dark,.5);
    silk(c,'M-13-54L9-56L9-50L-12-48Z','#ae5136',gold,.7);
    silk(c,'M-2-49Q-7-32-16-17L-28-18Q-17-31-13-49Z','#10415e');
    silk(c,'M3-46L8-23L15-26L7-47Z','#28888e');
    silk(c,'M-24-21L-9-17L-3-26L2-19L14-25',null,'#e6c580',.86);
    silk(c,'M-9-51Q-23-37-29-40L-24-34L-9-47Z','#a44e36','#efaf65',.68);
  }
}

function sleeve(c,who,t) {
  // Inverse kinematics with a bent elbow below the wrist and shoulder.
  const sx=-5, sy=-70, x=lerp(11,35,t), y=lerp(-45,-64,t);
  const dx=x-sx, dy=y-sy, dist=Math.hypot(dx,dy);
  const bend=Math.sqrt(Math.max(0,21*21-dist*dist/4));
  const ex=sx+dx*.5-dy/dist*bend, ey=sy+dy*.5+dx/dist*bend;
  const edge=who?'#d35753':'#185567';
  const fabric=who?'#fff1d5':'#3b9f95';
  c.save();
  c.translate(x,y);
  c.rotate((1-t)*.26);
  silk(c,'M-4-3L3-2L7 0L4 1L2 2L-3 2Z',skin,'#883644',.65);
  silk(c,'M0-1L4-3L6-2L2 0Z',pale);
  c.restore();
  c.beginPath();
  c.moveTo(sx-5,sy-2);
  c.quadraticCurveTo(sx-16,ey+11,ex-9,ey+(who?22:8));
  c.quadraticCurveTo(ex+9,ey+(who?29:10),x,y+5);
  c.lineTo(x-1,y-4);
  c.quadraticCurveTo(ex+3,ey-6,sx+4,sy-5);
  c.quadraticCurveTo(sx-3,sy-8,sx-5,sy-2);
  c.fillStyle=fabric;c.fill();
  c.lineWidth=1.15;c.strokeStyle=edge;c.stroke();
  c.beginPath();
  c.moveTo(sx-5,sy+1);
  c.quadraticCurveTo(ex-5,ey+6,x-6,y+5);
  c.quadraticCurveTo(ex-6,ey+12,sx-5,sy+1);
  c.fillStyle=who?'#f39a77':'#146377';c.fill();
  stroke(c,edge,2,x-3,y-4,x-2,y+5);
  stroke(c,gold,.9,x-1,y-4,x,y+4);
}

export function traveller(c,x,y,h,who,{ time=0,walk=0,reach=0,steps=0,heading=who?-1:1 } = {}) {
  c.save();
  c.translate(x,y);
  c.scale(h/106*heading,h/106);
  c.lineCap=c.lineJoin='round';
  const phase=walk*Math.PI*steps;
  const stride=walk>0?clamp(Math.sin(walk*Math.PI)*3,0,1):0;
  stepLeg(c,phase,0,stride,who);
  stepLeg(c,phase,1,stride,who);
  c.translate(0,-Math.abs(Math.cos(phase))*stride*2);
  scarf(c,who,time,stride);
  head(c,who,reach,time);
  robe(c,who,Math.cos(time*2.1));
  sleeve(c,who,reach);
  c.restore();
}

function wing(c,t,far) {
  c.save();
  c.translate(-1,-2);
  c.rotate((far?.26:-.25)+Math.sin(t)*.9);
  const k=far?.84:1;
  c.scale(k,k);
  silk(c,'M5 2Q-3-21-13-20L-32-18L-25-15L-32-14L-21-11L-28-9L-17-6L-21-4Q-12 2 5 4Z',
    far?'#23366a':'#141b39','#65add0',.72);
  silk(c,'M3 1Q-1-15-14-17L-19-14L-13-9Q-8-4 3 1Z',far?'#8cc7db':'#fff5dc');
  silk(c,'M-6-3L-20-9M-10-2L-19-5',null,'#658dae',.9);
  c.restore();
}

export function magpie(c,x,y,size,heading,time,support=false) {
  c.save();
  c.translate(x,y);
  c.scale(heading*size/56,size/56);
  c.lineJoin='round';
  const phase=support?.44+Math.sin(time)*.14:time;
  wing(c,phase+.28,true);
  silk(c,'M0 0L-34 12L-43 18L-22 12L-31 17L-1 6Z','#173053','#57a7c8',.75);
  silk(c,'M-13 8L-39 16L-21 8Z','#2382a8');
  silk(c,'M-14 4Q-11-6 6-7Q11-16 16-7Q17 1 11 1Q2 17-14 4Z','#131832','#f3d8a6',.8);
  silk(c,'M-10 6Q-5 1 6-3Q7 3 10 2Q2 12-10 6Z','#fff7e9');
  silk(c,'M16-7L24-6L15-4Z',gold,'#53384c',.4);
  ellipse(c,13,-7,1.05,1.2,'#fffbd3');
  wing(c,phase,false);
  c.restore();
}
