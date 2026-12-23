// The same jointed figures are used on the title page and on the live
// landscape. The dragon's spine is sampled from the visitor's own stroke.
const figures=new Map();
export function shape(c,d,color,edge,width=1.3) {
  if(!figures.has(d)) figures.set(d,new Path2D(d));
  const figure=figures.get(d);
  if(color) {c.fillStyle=color;c.fill(figure);}
  if(edge) {c.strokeStyle=edge;c.lineWidth=width;c.stroke(figure);}
}

export function oval(c,x,y,rx,ry,tint,tilt=0) {
  c.fillStyle=tint;
  c.beginPath();
  c.ellipse(x,y,rx,ry,tilt,0,Math.PI*2);
  c.fill();
}

export function contour(c,tint,width,...points) {
  c.lineJoin=c.lineCap='round';
  c.strokeStyle=tint;
  c.lineWidth=width;
  c.beginPath();
  c.moveTo(points[0],points[1]);
  for(let j=2;j<points.length;j+=2) c.lineTo(points[j],points[j+1]);
  c.stroke();
}

export function polygon(c,tint,...points) {
  c.beginPath();
  c.moveTo(points[0],points[1]);
  for(let j=2;j<points.length;j+=2) c.lineTo(points[j],points[j+1]);
  c.closePath();c.fillStyle=tint;c.fill();
}

const black='#0c2d37',night='#062230',jade='#16817b',bloom='#7bd7af',cream='#fff1b9',gold='#efb952';
const red='#c14128';

function antler(c,far) {
  c.save();
  if(far){c.translate(10,-6);c.rotate(.35);c.scale(.94,.86);}
  shape(c,'M-10-16Q-17-37-44-41Q-59-43-73-61Q-62-56-52-53L-57-67Q-46-51-33-50Q-25-50-25-67L-19-54Q-9-45-5-37L-2-50Q3-39 0-29L-2-16Z',
    far?'#c47d2c':gold,black,2.1);
  shape(c,'M-4-22 Q-11-45-42-48Q-60-50-71-60M-25-65Q-20-46-33-47M-56-66Q-54-51-46-49',null,cream,1.55);
  c.restore();
}

function head(c,clock) {
  antler(c,true);
  // Ribbon-like beard and flame crest respond to the motion of the jaws.
  c.save();
  c.rotate(.06*Math.sin(clock*2.7));
  shape(c,'M-7-26Q-43-52-73-29L-53-32Q-91-12-104-27Q-98-4-71-6Q-84 4-117 6Q-102 27-73 12Q-82 24-97 32Q-44 28-19 15Z',jade,black,1.8);
  shape(c,'M-28-24Q-53-21-66-15Q-81-7-101-20Q-98-5-77-7Q-51-13-34-16M-21-19Q-57 11-107 9Q-87 22-64 8L-75 19Q-46 14-27-5',bloom);
  c.restore();
  shape(c,'M-26-23L-16-37Q-3-31 2-32Q19-35 28-18Q34-8 49-10L61-2L44 21L20 10Q12 8 5 22Q-3 41-20 43Q-8 31-12 18L-38 31L-27 14L-52 20L-36 0L-53 1L-38-16L-62-20L-27-27Z',
    '#12756f',black,2.8);
  shape(c,'M-35-21Q-17-19-20-4Q-40-8-52-24Q-46-21-35-21Z','#c25b32',gold,1.8);
  shape(c,'M-18-16Q-27-18-33-20Q-9-3-25 11Q-4 4-7-10L-2-22Z','#82d7ad');
  antler(c,false);
  shape(c,'M-10-19Q10-33 23-16L27-3Q32-2 39-5Q44-15 51-12L62-6Q68-1 57 8L36 7L17-2Q6-5 1 4L-5-6Z',bloom,black,1.8);
  shape(c,'M21-17Q26-2 39-4L36-1Q23 1 12-5Z','#5aa284');
  shape(c,'M-1-18Q9-20 20-12Q16-5 5-9Z',night);
  oval(c,12,-12,5.1,4.2,'#ffcd51',.22);
  oval(c,13,-12,1.1,4.3,night,-.13);
  oval(c,11,-14,1.3,1.2,cream);
  shape(c,'M19-12Q12-18 2-18Q-7-18-8-28Q-3-25 4-27L5-34Q18-32 22-20L28-21L22-15Z',gold,black,1.4);
  shape(c,'M0-24Q16-27 21-15',null,cream,1.6);
  shape(c,'M47-7Q53-11 57-3Q51 0 47-7',night);
  shape(c,'M8 2Q27-2 35 4L58 6L46 18L21 8Q4 10 5 16Z','#7c2424',black,1.3);
  shape(c,'M13 6Q36 14 45 13L57 11Q62 15 58 19Q54 23 42 23L17 17L11 22L6 13Z','#df8737',black,2);
  shape(c,'M19 2L25 2L23 9L19 2M39 5L45 5L42 11L39 5M49 5L56 5L51 15L49 5M32 11L36 6L37 13Z',cream);
  shape(c,'M-15 5Q5-16 11 1Q16 10-2 24Q4 12-7 14Q-3 7-15 5Z',gold,black,1.2);
  shape(c,'M-4 4Q-1-1 3 2Q7 4 2 9M28 16Q48 23 56 16',null,cream,1.5);
  c.save();
  c.translate(40,-2);
  c.rotate(.09*Math.cos(clock*2));
  shape(c,'M2-1C-20-11-60 53-88 42Q-103 39-92 28Q-84 24-87 34 M-5 0Q-34 44-56 51T-93 55',null,black,3.5);
  shape(c,'M2-1C-20-11-60 53-88 42Q-103 39-92 28Q-84 24-87 34 M-5 0Q-34 44-56 51T-93 55',null,gold,1.8);
  c.restore();
  shape(c,'M29 20Q41 45 16 47Q12 57-2 57Q16 47 7 35Q24 35 20 18Z',gold,black,1.3);
  shape(c,'M25 20Q32 43 14 44',null,cream,1.45);
}

function wing(c,x,y,s,clock,far) {
  c.save();
  c.translate(x,y);
  c.scale(s*(far?.80:1),s*(far?.94:1));
  c.rotate((far?.058:-.47)+.078*Math.sin(clock*2.48));
  shape(c,'M0 9Q-30 4-52-34Q-72-69-100-75Q-141-80-175-138Q-121-119-80-111Q-36-99-20-70L1-6Z',
    far?'#1b736f':'#1b5c64',black,2.4);
  for(let i=0;i<10;i++) {
    c.save();
    c.translate(-42-i*.2,-58+i*4.3);
    c.rotate(.47-i*.081+Math.sin(i*.48+clock*2)*.034);
    c.scale(1.09-i*.049,1);
    shape(c,'M5 3Q-64 32-149-12Q-110-6-36-11Q-3-11 5 3Z',i%2?'#208075':'#2d9a82',black,1.7);
    shape(c,'M-1 1Q-92 13-146-11Q-136 2-104 6L-115 2Q-49 15-1 1',i%2?gold:cream);
    shape(c,'M-1 1Q-56-9-120-9',null,bloom,1.1);
    c.restore();
  }
  shape(c,'M-3 4Q-35-22-85-26L-65-37L-106-55L-79-56L-114-82L-78-73L-108-102Q-52-105-33-73Q-12-40 4-3Z',
    '#10525c',black,1.8);
  shape(c,'M-3-5Q-8-43-46-71Q-50-51-33-43Q-18-38-24-56M-31-43Q-35-32-65-49M-43-76Q-65-95-93-90M-50-68Q-67-83-82-77',
    null,gold,3.5);
  shape(c,'M-7-6Q-30-28-58-30Q-41-39-26-34Q-61-55-67-65Q-26-58-7-6',bloom);
  c.restore();
}

function paw(c,x,y,scale,clock,back) {
  c.save();c.translate(x,y);c.scale(scale,scale);
  c.rotate((back?.37:-.39)+.14*Math.sin(clock*1.9));
  shape(c,'M-4-6Q-32 20-8 32L8 46Q13 55 24 44L19 37L1 21Q4 10 9 4Z',jade,black,2.7);
  shape(c,'M-14 13L-33 20L-16 21L-28 35L-7 28Q-17 22-14 13',gold,black,1.6);
  for(let i=0;i<3;i++) {
    c.save();c.translate(15+i*4,41);c.rotate(.48-i*.52);
    shape(c,'M-3 1Q-11 16-2 20Q-1 11 6 7L3 0Z',cream,black,1.8);
    c.restore();
  }
  c.restore();
}

function spinePoint(path,i) {
  const a=path[Math.max(0,i-1)],b=path[Math.min(path.length-1,i+1)];
  const angle=Math.atan2(a.y-b.y,a.x-b.x);
  const {x,y}=path[i];
  const t=i/(path.length-1);
  const r=t<.64?1-.12*Math.sin(t*5):Math.max(.05,1-(t-.64)/.37);
  return {x,y,angle,r};
}

export function dragon(c,path,s,clock,hero=false) {
  const list=path.map((_,i)=>spinePoint(path,i));
  const neck=list[Math.floor(list.length*.19)];
  const rear=list[Math.floor(list.length*.58)];
  c.save();c.lineCap=c.lineJoin='round';
  if(hero) {
    wing(c,neck.x,neck.y,s*.66,clock,true);
    paw(c,rear.x,rear.y,s,clock,true);
  }
  const point=(j,k)=>{
    const { x,y,angle,r }=list[j];
    const offset=k*r*s*19;
    return [x-Math.sin(angle)*offset,y+Math.cos(angle)*offset];
  };
  for(let i=3;i<list.length-1;i+=hero?2:4) {
    const top=point(i+1,-1.78);
    polygon(c,'#efa43e',...point(i-1,-.78),...top,...point(i+1,-.84));
    contour(c,gold,Math.max(.65,s*1.1),...point(i-1,-.78),...top);
  }
  function band(low,high,color) {
    c.beginPath();
    for(let i=0;i<list.length;i++) c.lineTo(...point(i,low));
    for(let i=list.length-1;i>=0;i--) c.lineTo(...point(i,high));
    c.closePath();
    c.fillStyle=color;
    c.fill();
  }
  band(-1.06,1.06,night);
  band(-.98,.97,'#0b6465');
  band(-.95,-.66,'#55c58f');
  band(.36,.94,gold);
  band(.44,.62,cream);
  if(hero){
    for(let i=1;i<list.length-1;i++) {
      const { r }=list[i];
      for(let row=0;row<3;row++) {
        const at=i;
        const k=row*.4-.82;
        c.strokeStyle=row===2?'#15716c':'#72ce93';
        c.lineWidth=s*(row===1?1.56:1.15)*r;
        c.beginPath();c.moveTo(...point(at,k));
        c.quadraticCurveTo(...point(at+1,k+.2),...point(at,k+.43));
        c.stroke();
      }
      contour(c,'#af7032',s*1.27*r,...point(i,.44),...point(i,.86));
    }
  }
  if(hero) {
    wing(c,neck.x,neck.y,s*.79,clock,false);
    paw(c,neck.x+s*16,neck.y+s*5,s*.89,clock,false);
  }
  const {x,y,angle}=list[0];
  c.translate(x,y);
  c.rotate(angle);
  c.scale(s,Math.cos(angle)<0?-s:s);
  head(c,clock);
  c.restore();
}

export function turtle(c,x,y,size,clock,working=0,dir=1) {
  c.save();
  c.translate(x,y);
  c.scale(dir*size/178,size/178);
  c.lineJoin=c.lineCap='round';
  shape(c,'M-47-22Q-86 5-106-19Q-95 13-52-6Z',jade,night,2);
  for(let leg=0;leg<4;leg++) {
    c.save();
    c.translate((leg%2?33:-48)+(leg<2?14:0),-16);
    c.rotate((leg%2?-.5:.44)+Math.sin(clock*6+leg*2)*working*.28);
    c.scale(.93,1);
    shape(c,'M-11-9Q-22 9-14 19L8 23Q22 16 10 11L11-7Z',leg<2?night:'#266969',night,2.6);
    for(let i=0;i<3;i++) oval(c,i*6-2,18,1.8,4,gold,-.35);
    c.restore();
  }
  shape(c,'M-64-18Q-22-5 54-20L47-8Q-10 12-58-6Z','#e19d45',night,3);
  c.save();c.translate(34,-24);c.rotate(.1*Math.cos(clock*2)+working*.4);
  shape(c,'M3-8Q26 2 37-21Q50-34 64-23L70-10Q68 4 52 1Q41 17 4 15Z','#246868',night,3);
  shape(c,'M16 4Q37 2 37-12Q45-10 48-4L68-7Q62 2 48 1Q29 17 8 12Z','#ffc97a');
  shape(c,'M40-19Q50-24 62-16L55-12L41-12Z',gold,black,1.4);
  oval(c,52,-17,3.5,3.7,night);
  oval(c,53,-18.5,1,1,cream);
  shape(c,'M36-6Q42-1 35 0Q30 2 27 7M32-10Q25 0 12-1',null,bloom,1.55);
  c.restore();
  shape(c,'M-78-21Q-59-70 1-66Q40-60 55-20Q-2-2-78-21Z','#173c50',night,3);
  shape(c,'M-74-22L-48-48L-27-37L-34-19L-54-19Z','#387b78',gold,2.3);
  shape(c,'M-47-49L-25-60L-4-56L-6-40L-25-37Z','#1a6569',gold,2.3);
  shape(c,'M-32-17L-25-37L-6-40L13-30L7-14Z','#245960',gold,2.3);
  shape(c,'M-6-40L-3-56L19-51L35-37L13-30Z','#398e7b',gold,2.3);
  shape(c,'M13-30L35-37L48-23L40-18L7-14Z','#146775',gold,2.3);
  shape(c,'M-17-34L-23-26L-11-19L3-26L-12-32L-16-27L-9-25M-54-39L-60-27L-44-25L-43-33L-49-34L-51-30',
    null,'#90ddae',2.1);
  shape(c,'M-78-22Q-21-9 57-23L51-17Q-8-2-77-17Z',gold,night,1.6);
  // A low mound of moist clay held in a willow pannier.
  shape(c,'M-53-56L-42-67L-27-67L-13-76L-4-74L7-69L18-68L28-53Z','#948356',night,2);
  shape(c,'M-44-60L-32-64L-22-64L-15-73L-5-71L9-65L17-63L10-58L-20-62Z','#b6c18b');
  shape(c,'M-54-60Q-19-53 31-60L26-51L-49-51Z','#a96732',gold,1.8);
  contour(c,'#f6d486',1.5,-43,-58,-25,-9,12,-9,24,-58);
  c.restore();
}

export function engineer(c,x,y,height,time,working=0,dir=1) {
  c.save();c.translate(x,y);
  c.scale(height/156*dir,height/156);
  c.lineCap=c.lineJoin='round';
  contour(c,night,12,-7,-52,-26,-30,-35,-6);
  contour(c,night,12,11,-56,22,-28,29,-6);
  for(const side of [-1,1]) {
    const dx=side<0?-34:29;
    contour(c,'#633e2c',8,dx-4,-4,dx+11,-4);
    for(let i=0;i<3;i++) contour(c,gold,2,dx-5+side*i*2,-9-i*4,dx+5+side*i*2,-11-i*4);
  }
  c.save();c.rotate(-.13+.24*working);
  c.translate(0,-75);
  c.save();c.rotate(Math.sin(time*3.2)*.14);
  shape(c,'M-6-26C-25-20-54-56-80-37C-43-40-37 3-12-12L-29-2L-12 1Z',red,'#7c3520',1.2);
  shape(c,'M-24-24Q-57-47-76-37Q-57-38-26-19Z',gold);
  c.restore();
  shape(c,'M-16-40L10-47L18-16L17 5L39 35L-1 30L-5 17L-17 34L-44 30Q-16 4-19-14Z',
    '#8b3b26',black,2.2);
  shape(c,'M-13-38L8-44L17-13L8-1L-16-4L-22-20Z','#d47739');
  shape(c,'M-12-40L8-24L-6-2L-16-4L1-25L-17-35Z',cream,black,1.4);
  shape(c,'M-16 0Q-1 10 18 4L37 32L7 27L0 11Q-4 31-34 29Z','#ca602b',gold,1.3);
  shape(c,'M-23-6L17-1L18 7L-23 2Z','#235957',night,1.6);
  oval(c,5,2,5,5,gold);
  shape(c,'M-20-27Q-18-51-7-56L10-51L10-40L13-28L-1-23Z','#ba673d');
  shape(c,'M-17-63L13-65L21-55L20-47L24-43L19-40L17-31L5-30L-5-39L-13-44Z','#e7a253',black,1.4);
  shape(c,'M-15-37L-17-52L0-53L9-43L17-41Q24-43 21-35Q19-20 9-15Q12-24 4-25L-6-32L0-27L-14-34Z','#132f35');
  shape(c,'M2-37Q8-35 13-25M-4-42L0-35L7-29',null,'#727454',1.3);
  contour(c,black,2.5,9,-51,17,-48);
  oval(c,14,-46,2.4,1,night);
  shape(c,'M-39-44L-29-57L-6-76L22-65L37-58Q7-58-21-47Z','#e0a950',black,2.2);
  shape(c,'M-39-44L-20-52L-5-74L-22-59Z','#8c4b30');
  for(let i=0;i<5;i++)contour(c,'#ae7636',1,-6,-75,-23+i*12,-51-i*1.5);
  shape(c,'M-19-66Q-6-62 5-69L12-68L-16-60Z',red);
  c.save();
  c.translate(29,-18);
  c.rotate(.08-.87*working);
  contour(c,black,8,0,-63,0,97);
  contour(c,'#9f6029',4.8,0,-63,0,97);
  contour(c,gold,1.3,1.2,-62,1.2,96);
  shape(c,'M-16-66L3-70L24-65L29-54L2-57L-16-59Z',jade,black,2.1);
  shape(c,'M23-65L29-54L19-56L17-66Z',cream);
  shape(c,'M-4 79L4 79L10 99L-5 104L-7 98Z','#477979',black,1.8);
  oval(c,0,-10,6.5,5.2,'#f1bb68');
  oval(c,0,22,6.7,5.2,'#f1bb68');
  c.restore();
  contour(c,'#c7783e',8,10,-36,19,-25,30-working*8,-28);
  contour(c,'#e3a659',9,-15,-20,-6,-5,28+working*16,1);
  shape(c,'M-15-36L-26-32L-24-17L-17-3L-2-14L-9-30Z','#bb552b',gold,1.6);
  contour(c,'#315652',3,12,-10,13,-1);
  c.restore();
  c.restore();
}
