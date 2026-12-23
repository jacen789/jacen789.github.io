// 文首、白喙、赤足。The elbow folds on the upstroke and the outer
// primaries lag the wrist. The beak follows the angle of the breast.
const cache = new Map();
function draw(c, d, fill, edge, width = 1.6) {
  if (!cache.has(d)) cache.set(d, new Path2D(d));
  const path = cache.get(d);
  if (fill) { c.fillStyle = fill; c.fill(path); }
  if (edge) { c.lineWidth = width; c.strokeStyle = edge; c.stroke(path); }
}

function wing(c, phase, far, resting, coasting) {
  c.save();
  c.translate(far ? 10 : 2, far ? -6 : 1);
  const swing = coasting ? 0.65 + 0.05 * Math.sin(phase) : Math.cos(phase);
  const fold = Math.sin(phase);
  const ink = far ? '#1c4158' : '#0b233b';
  const blue = far ? '#42858e' : '#25516d';
  const sun = far ? '#fec776' : '#edaf54';
  if (resting) {
    c.rotate(-0.85);
    c.scale(0.64, 0.5);
  } else {
    c.rotate((far ? 0.48 : -0.22) + swing * 0.76);
    c.scale(far ? 0.83 : 1,0.76 + Math.abs(swing) * 0.24);
  }
  draw(c,'M-22 13 Q-49-2-59-23 Q-64-40-47-47 Q-30-52 6-24 Q24-5 16 12Z',ink);
  c.save();
  c.translate(-46,-32);
  if (!resting) c.rotate(-0.16 + fold * 0.24);
  for (let i=0;i<11;i++) {
    c.save();
    c.rotate(0.84 - 0.133 * i + fold * 0.012 * (i - 5));
    c.scale((111 - i * 4.5) * (resting ? 0.6 : 1) / 100,0.92);
    draw(c,'M9 4 Q-32 24-80 10 L-93 5 L-78 6 Q-92 2-100-7 Q-72 0-35-7 Q-2-14 9 4Z',
      i%2 ? ink : blue, far ? '#3c7580' : '#1c3e59', 0.9);
    draw(c,'M-9 0 Q-53 6-91-3',null,i<4 ? '#fbcc78' : '#558c91',1.38);
    draw(c,'M-70 1Q-91 2-100-7Q-95 1-78 6Z',sun);
    c.restore();
  }
  c.restore();
  draw(c,'M9 12Q-52 9-91-31Q-71-25-67-39L-79-47Q-56-40-53-57Q-25-53 12-26Z',ink);
  draw(c,'M7-9Q-23-9-30-29Q-36-43-46-34Q-51-24-39-24Q-32-25-40-31M-28-23Q-53-10-71-33',null,sun,2.1);
  draw(c,'M-11 1Q-52-10-68-29M-50-43Q-35-52-19-29',null,blue,3);
  c.restore();
}

export function pebble(c, x, y, size, color = '#744937', top = '#ed9f49') {
  c.save();
  c.translate(x,y);
  c.scale(size / 38, size / 38);
  draw(c,'M-18 4L-9-10L4-13L18-4L17 5L8 12L-12 11Z',color,'#5a3b2c',1);
  draw(c,'M-18 4L-9-10L4-13L18-4L7-6L-3 2Z',top);
  draw(c,'M-10 5L2 4L15-3L9 5L-13 9Z','#ffdfa045');
  c.restore();
}

export function branch(c,x,y,width,turn=0) {
  c.save();
  c.translate(x,y);
  c.scale(width / 100,width / 100);
  c.rotate(turn);
  draw(c,'M-49-1L-21-5L9-2L24-12L31-14L22-5L49-6L51-3L15 3L-24 1L-49 4Z','#935125','#462e27',1);
  draw(c,'M-42-1L-23-3L11 0L43-4',null,'#e8aa64');
  draw(c,'M22-8Q5-7 7-22Q20-23 22-8 M29-11Q32-23 44-17Q43-8 29-11','#8cb36a','#224d3e',1.5);
  c.restore();
}

export function seabird(c,x,y,width,pose={}) {
  const { phase=0, heading=1, tilt=0, resting=false, coasting=false, load=null } = pose;
  const wingTime = resting ? 0 : phase;
  c.save();
  c.translate(x,y);
  c.scale(width/260 * heading,width/260);
  c.rotate(tilt);
  c.lineJoin = c.lineCap = 'round';
  c.translate(21,0);
  wing(c,wingTime+0.045,true,resting,coasting);
  for (const side of [-1,1]) {
    c.save();
    c.translate(-24+side*12,15);
    c.rotate(resting ? -0.08 : 0.82 + Math.sin(phase)*0.07);
    draw(c,'M1-2L-3 16L0 26L14 24M0 26L11 29M0 26L-5 29',null,'#bd301e',4);
    c.restore();
  }
  c.save();
  c.translate(-38,6);
  c.rotate(resting ? -0.36 : 0.1+0.12*Math.sin(phase-0.4));
  for (let i=0;i<4;i++) {
    c.rotate(i===0 ? -0.14 : 0.13);
    draw(c,'M10-7Q-36-20-94 9Q-71 7-53 13Q-18 17 10-7Z',i%2?'#123b4d':'#112941','#49858c');
    draw(c,'M-11-4Q-46-6-83 8',null,i===1?'#f5b948':'#70aaa1',1.5);
  }
  c.restore();
  draw(c,'M-70 4Q-27 2 3-19Q29-34 42-24Q66 2 32 22Q-7 41-70 4Z','#0b283d','#0f3044');
  draw(c,'M-44 14Q-16 22-4 13Q17 30 46-3Q25 31-4 27Q-31 24-44 14Z','#32758a');
  draw(c,'M13 8Q37-14 43-25Q61-28 61-6Q53 10 25 21Q36 12 35 8Z','#11394b');
  wing(c,wingTime,false,resting,coasting);
  // Flame-shaped crown and pale bill, distinct even at small scale.
  draw(c,'M13-10Q15-34 39-36Q62-37 67-15L63-3Q49 5 41 6Z','#102438');
  draw(c,'M56-30Q34-60 15-51Q0-48-19-53Q-14-39 12-41Q37-48 48-26Z','#cf3c1c');
  draw(c,'M44-35Q1-30 3-50Q15-39 33-46Q61-54 56-31Z','#f06827');
  draw(c,'M58-27Q45-41 23-37Q6-31-8-41Q-5-23 23-30Q45-34 55-24Z','#d33e1c');
  draw(c,'M63-17Q73-21 91-11L69-8L61-10Z','#fff8d8','#845534',1.5);
  draw(c,'M62-8L81-7L64-3L56-4Z','#ffe3a7');
  draw(c,'M25-20Q48-33 59-21Q43-25 25-20 M18-13Q40-17 50-9Q32-9 18-13','#ffc965');
  draw(c,'M40-18Q52-28 58-17Q52-5 40-18Z','#ffbe4b');
  draw(c,'M47-18a4 4 0 1 0 8 0a4 4 0 1 0-8 0Z','#061320');
  draw(c,'M51-19a1.6 1.6 0 1 0 3.2 0a1.6 1.6 0 1 0-3.2 0Z','#fff9dc');
  if (load === 'stone') pebble(c,82,2,30);
  if (load === 'wood') branch(c,80,-6,88,-0.34);
  c.restore();
}
