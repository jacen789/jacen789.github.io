import { roundedRect } from '../../../shared/canvas-path.js';
import { clamp, lerp } from '../../../shared/app-kit.js';
import { createMulberry32 } from '../../../shared/rng.js';
import { giant, staff } from './giant.js';
import { valley, grain, oval, stroke, pine, paintWash } from './valley.js';
import { MARSH } from './stride.js';

export function roadCamera(game, width, height) {
  const portrait = width < height * 0.94;
  const origin = width * (game.casting ? 0.175 : portrait ? 0.23 : 0.27);
  const unit = (width - origin) / (game.casting ? 30 : portrait ? 16 : 20);
  return {
    unit, origin,
    floor: height * (portrait ? 0.64 : 0.73),
    person: Math.min(height * (portrait ? 0.29 : 0.393), width * 0.425),
    portrait,
  };
}

function ground(c,w,h,y,scroll,clock,scale) {
  paintWash(c, 'road', w, h - y + h * 0.04, y - h * 0.04, ['#cc5b32','#7e3029','#3b1924','#25131e','#1d1120']);
  const random = createMulberry32(292);
  for (let i = 0; i < 95; i++) {
    const x = ((random() * 19 + (30 - scroll) % 19 + 19) % 19) / 19 * w;
    const ry = y + (random() - 0.23) * h * 0.17;
    oval(c,i % 3 === 0 ? '#feaa5040' : '#290f2436',x,ry,random() * scale * 0.19,random() * scale * 0.007);
  }
  stroke(c, '#ffad536f', 1.3, 0,y,w,y);
  c.save();
  c.beginPath();
  c.moveTo(0, h);
  for (let i = 0; i <= 104; i++) {
    const x = w * i / 104;
    c.lineTo(x, y + h * (0.095 + 0.019 * Math.sin(i * 0.29 + scroll * 0.84) + 0.01 * Math.sin(i)));
  }
  c.lineTo(w, h);
  c.fillStyle = '#1d111c';
  c.fill();
  c.restore();
  for (let i = 0; i < 25; i++) {
    const x = ((random() + clock * 0.026) % 1) * w;
    const yy = y - h * 0.65 * ((random() + clock * 0.056) % 1);
    oval(c, '#ffefa196', x, yy, 0.9, 1.5, 0.5);
  }
}

function marker(c, x, y, text, color, scale) {
  c.save();
  c.translate(x, y);
  c.font = `600 ${scale}px system-ui,sans-serif`;
  const w = c.measureText(text).width + 17;
  c.fillStyle = '#211620f7';
  c.beginPath();
  roundedRect(c, -w/2, -scale * 0.93, w, scale * 1.86, 6);
  c.fill();
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  c.fillStyle = color;
  c.fillText(text, 0, -0.2);
  c.restore();
}

function river(c, river, x, end, y, h, clock, w) {
  const width = end - x;
  const fraction = river.left / river.capacity;
  const wave = h * 0.047;
  c.save();
  c.translate(x, y);
  c.fillStyle = '#402037';
  c.fillRect(0, -wave, width, wave * 2);
  if (fraction > 0) {
    const top = wave * (0.68 - 1.68 * fraction);
    const surface = c.createLinearGradient(0, top, 0, wave);
    surface.addColorStop(0, '#b5fcf9');
    surface.addColorStop(0.19, '#42cdd8');
    surface.addColorStop(1, '#214068');
    c.fillStyle = surface;
    c.fillRect(0, top, width, wave - top);
    for (let i = 0; i < 13; i++) {
      const xx = (Math.sin(i + clock * 1.52) * 0.06 + 0.45 + 0.34 * Math.cos(i)) * width;
      const yy = lerp(top, wave, Math.abs(Math.sin(i * 2.58)));
      stroke(c, '#fff6d7b0', 1.5, xx, yy, xx + width * 0.085, yy);
    }
  }
  for (const xx of [0, width]) {
    stroke(c, '#f6be60', 1.5, xx, -wave, xx, wave);
  }
  c.restore();
  if (end > w * 0.1 && x < w * 0.92) {
    marker(c, clamp((end + x)/2, 38, w - 38), y - wave - 18, river.name + ' · ' + Math.ceil(river.left),
      '#9cf8ff', clamp(h * 0.023, 12, 16));
  }
}

function targets(c, g, cam, w, h) {
  const { origin, floor: y, unit } = cam;
  const range = g.range * unit;
  const length = (g.target - g.x) * unit;
  const x = origin + length;
  const cast = g.casting;
  const hover = g.aim !== null;
  const dy = cam.person * (cast ? 0.37 : 0.18);
  const lift = dy * (cast ? 1.25 : 0.75);
  if (cast) {
    const forest = g.plant(g.target);
    const width = forest.radius * unit;
    oval(c, '#99fec838', x, y, width, dy * 0.17);
    stroke(c, '#aff8cb', 2.5, x - width, y + 5, x + width, y + 5);
  }
  c.save();
  c.beginPath();
  c.setLineDash([3, 6]);
  c.strokeStyle = '#fff3b98c';
  c.lineWidth = 1.65;
  c.moveTo(origin + g.min * unit, y + 6);
  c.lineTo(origin + range, y + 6);
  c.stroke();
  c.restore();
  for (let i = 2; i < 23; i++) {
    const t = i / 23;
    oval(c, hover ? '#fff7c9' : '#ffdb8d91',origin + t * length, y - dy * (1 - t) - Math.sin(t * Math.PI) * lift, 2.15, 2.15);
  }
  const r = Math.max(11, Math.min(w * 0.038, h * 0.045));
  c.beginPath();
  c.ellipse(x, y, r, r * 0.38, 0, 0, 2 * Math.PI);
  c.fillStyle = '#ffa63752';
  c.fill();
  c.strokeStyle = hover ? '#fffde9' : '#ffda84';
  c.lineWidth = 2.6;
  c.stroke();
  c.beginPath();
  c.moveTo(x-6,y-15);c.lineTo(x,y-8);c.lineTo(x+6,y-15);
  c.lineTo(x,y-13);
  c.fillStyle = '#fff5c8';
  c.fill();
}

function walker(c, x, y, height, shaded) {
  const s = height / 20;
  c.save();
  c.translate(x, y);
  c.scale(s,s);
  const coat = shaded ? '#ffdf95' : '#381327';
  stroke(c, '#291221', 1.9, -2.2,0, 0,-6, 3,0);
  oval(c, coat, 0,-8,3.0,5);
  oval(c,'#28141d',1,-14,2.5,2.5);
  oval(c,'#ffd077',1,-16,5,1.1);
  stroke(c, '#301421', 1.6, 4,-13, 6,0);
  c.restore();
}

function tree(c, x, y, size, factor, seed) {
  const rand = createMulberry32(seed + 377);
  c.save();
  c.translate(x,y);
  c.scale(size * factor / 100, size * Math.sqrt(factor) / 100);
  c.lineCap = 'round';
  stroke(c,'#3a1721',4,0,2,6,-42,-2,-63,4,-88);
  for (let i = 0; i < 11; i++) {
    const dx = (i % 2 ? 1 : -1) * (11 + rand() * 32) * (1 - i * 0.05);
    const dy = -37 - i * 5;
    stroke(c,'#542325',1.8,2,dy+12,dx * 0.55,dy+6,dx,dy-3);
    const r = 12 + rand() * 10;
    oval(c, i % 3 ? '#bf3e41' : '#922536',dx,dy-5,r, r * 0.57);
    for (let k = 0; k < 8; k++) {
      oval(c,['#ff8976','#ffb087','#e85b5d','#ffd58e'][k % 4],dx + (rand()-0.5) * r * 1.65,dy-7-rand() * r * 0.62, 3+rand()*3,3);
    }
  }
  c.restore();
}

export function drawSunRoad(c, g, info) {
  const { width: w, height: h, mode, reduced } = info;
  const intro = mode === 'opening';
  const ended = mode === 'ending';
  const photo = mode === 'postcard';
  const clock = reduced && intro ? 0.3 : info.clock;
  const cam = roadCamera(g, w, h);
  const { portrait, unit, origin, person } = cam;
  const floor = intro ? (portrait ? 0.49 : 0.81) * h : ended ? h * (portrait ? 0.56 : 0.53) : cam.floor;
  const position = v => origin + (v - g.x) * unit;
  const fall = Math.min(1, g.time / 14);
  const sunX = intro ? (portrait ? 0.62 : 0.758) * w : w * (g.enteredSun || g.missedSun ? 0.21 : clamp(0.27 + (g.sun - g.x) * 0.016, 0.27, portrait ? 0.76 : 0.85));
  const sunY = intro ? (portrait ? 0.238 : 0.41) * h : h * (0.30 + 0.10 * fall + 0.09 * Math.min(1, g.x / 109));
  const halo = Math.max(0, 1 - Math.abs(0.3 - (g.time - g.caughtAt)) / 0.98);
  const radius = intro ? Math.min(w * 0.33, h * 0.316) : Math.min(w * 0.204, h * (0.17 + halo * (reduced ? 0.02 : 0.085)));
  const style = { x: sunX, y: sunY, radius,
    travel: intro ? 0 : g.x * Math.min(unit, 40),
    faded: intro ? 0 : g.x / MARSH * 0.61 + (g.missedSun ? 0.1 : 0) };
  valley(c, { ...info, clock }, style);
  ground(c, w,h,floor, g.x * 0.23, reduced ? 0 : clock,person);

  if (intro) {
    pine(c,w * 0.96,floor+5,h * 0.15,'#370f20');
    pine(c,w * 0.87,floor+4,h * 0.09,'#381424');
    const scale = Math.min(h * 0.526, w * 0.466);
    const cx = w * (portrait ? 0.56 : 0.714);
    oval(c, '#30131fa3', cx - scale * 0.28, floor + 3, scale * 0.61, scale * 0.027);
    giant(c, cx, floor,scale,{ step: 0.42, air: 0.74, wind: 1.3 + Math.sin(clock*2)*0.7 });
    grain(c,w,h);
    return;
  }

  c.save();
  c.lineCap = 'round';
  if (!g.casting) {
    const old = g.oldShade;
    if (old && position(old[1]) > -unit && position(old[0]) < w + unit) {
      const [left, right] = old.map(position);
      const start = left + 4 * unit;
      for (let i=0;i<7;i++) {
        const x = start + (right-start)*i/6;
        if (x>-person && x<w+person)tree(c,x,floor-5,person*(.32+.08*Math.sin(i*3.2)),1,i);
      }
      oval(c,'#412540f2',(left+right)*.5,floor,(right-left)*.5,8);
      stroke(c,'#ffb89f',2.6,left,floor+6,right,floor+6);
      if (right>38 && start<w-25 && !g.river) {
        marker(c,clamp((start+right)*.5,35,w-35),floor-person*.56,'邓林','#ffb899',13);
      }
    }
    for (const [left,right] of g.road.pines) {
      const x = position(left);
      const end = position(g.shadeEnd(right));
      if (x >= w + unit || end < 0) continue;
      pine(c, x + unit * 0.4, floor - 3, person * 0.37, '#3c2731', left * 123);
      oval(c, '#1e2438ed',(x + end)/2,floor,(end-x)/2,7.5);
      stroke(c, '#ffe793', 2.3,x,floor+6,end,floor+6);
    }
    if (g.lit && position(g.sun) < w) {
      const ray = c.createLinearGradient(0, sunY,0,floor);
      ray.addColorStop(0,'#ffea890a');
      ray.addColorStop(1,'#fffa95d9');
      const x = position(g.sun);
      c.fillStyle = ray;
      c.beginPath();
      c.moveTo(sunX - radius * 0.5,sunY);c.lineTo(sunX + radius * 0.5,sunY);
      c.lineTo(x + unit,floor);c.lineTo(x - unit,floor);c.fill();
    }
  }
  if (halo > 0) {
    const flare = c.createRadialGradient(origin,floor - person * 0.5,0,origin,floor-person*0.5,person);
    flare.addColorStop(0,'#ffffb8');
    flare.addColorStop(0.4,'#ffcc35');
    flare.addColorStop(1,'#ffc11a00');
    c.save();
    c.fillStyle = flare;
    c.globalAlpha = halo * 0.96;
    c.fillRect(0,0,w,h);
    c.restore();
  }
  for (const lake of g.rivers) {
    const x = position(lake.start);
    const right = position(lake.end);
    if (x <= w && right >= 0) river(c,lake,x,right,floor,h,clock,w);
  }
  for (const p of g.paces) {
    const x = position(p.x);
    if (x > -20) oval(c, '#2e10239f', x, floor + 3, person * 0.11, person * 0.024);
  }
  for (const s of g.road.springs) {
    const x = position(s);
    if (x < -unit * 4 || x > w + unit * 4 || (!g.casting && g.x < 117)) continue;
    oval(c,'#124955',x,floor+2,4.1*unit,11);
    oval(c,'#62c0b7',x,floor-2,3.3*unit,7);
    if (g.phase === 'last' && x > 32 && x < w - 32) marker(c,x,floor - 0.27 * person,'湿土','#b5f5db',12.5);
  }
  const grown = g.grove ? (g.phase === 'end' ? 1 : g.progress) : 0;
  if (g.grove) {
    if (grown < 0.38) {
      const scale = person / 205 * (1 - grown / 0.38);
      staff(c,position(g.grove.landing),floor - 115 * scale,0,scale);
    }
    const { landing, trees, radius: r } = g.grove;
    const rand = createMulberry32(482);
    oval(c, '#341429d1',position(landing),floor+2,unit * r * grown,10);
    for (let i = 0; i < trees; i++) {
      const t = clamp(1.6 * grown - i * 0.5 / trees, 0, 1);
      const a = (i % 2 ? -1 : 1) * i / trees;
      const d = (0.58 + rand() * 0.54) * (1.2 - Math.abs(a) * 0.45);
      if (t) tree(c,position(landing + r*a),floor - 2 - rand()*7,person * d,1-(1-t)**3,i);
    }
  }
  if (g.casting || g.x > 118) {
    for (const v of g.road.travellers) {
      const x = position(v);
      const shaded = g.grove && Math.abs(g.grove.landing - v) <= g.grove.radius && grown > 0.75;
      if (x > -15 && x < w + 10) walker(c,x,floor+5,clamp(person * 0.19,16,45),shaded);
    }
  }

  const p = g.progress;
  const airborne = g.phase === 'step';
  const drink = g.phase === 'drink';
  const rise = airborne ? Math.sin(p * Math.PI) : 0;
  const pose = {
    step: p, kneel: drink ? clamp(g.phaseTime * 4.1, 0, 1) : Number(g.casting),
    drink: drink ? (Math.sin(g.phaseTime * 8.5) + 1) / 2 : 0,
    stride: airborne ? (g.to - g.from) / 12 : 0, wind: reduced ? 1 : clock * 5.7,
    air: rise, effort: (g.aim || 0) / g.range,
    rear: airborne && g.paces.length % 2 === 1,
    cast: g.phase === 'throw' ? 1 - p : 0,
    grip: !g.casting || g.phase === 'last',
    preparing: g.phase === 'last', drinking: drink,
    thirsty: drink ? 0 : g.exhaustion,
    fallen: grown,
  };
  if (g.casting && !g.grove) pose.kneel = 0.6;
  const groundY = floor + (g.river ? 0.015 * h : 0);
  oval(c,'#18091e69',origin-person*0.1,groundY,person*0.36,person*0.037);
  giant(c,origin,groundY,person,pose);
  if (g.phase === 'throw') {
    const x = lerp(origin + person * 0.32,position(g.to),p);
    const y = floor - person * (0.56 + (1 - p) * 0.02 + Math.sin(p * Math.PI) * 0.65);
    staff(c,x,y,p * Math.PI * 2,person / 205);
  } else if (g.phase === 'drink') {
    for (let i = 0; i < 4; i++) {
      const t = (g.phaseTime * 1.38 + i * 0.25) % 1;
      oval(c, '#c5fffa',origin + person * 0.43 * (1-0.27*t),floor - person * 0.44 * t,1.7,3);
    }
  }
  if (g.canAim && !g.stranded && mode === 'playing') targets(c,g,cam,w,h);
  c.restore();
  if (g.exhaustion > 0 && !drink) {
    const heat = c.createRadialGradient(origin, floor - person * 0.4, person * 0.3,
      origin, floor - person * 0.4, w * 0.78);
    heat.addColorStop(0, '#8c1b0f00');
    heat.addColorStop(0.67, '#ab331a4a');
    heat.addColorStop(1, '#631221aa');
    c.save();
    c.globalAlpha = g.exhaustion;
    c.fillStyle = heat;
    c.fillRect(0, 0, w, h);
    c.restore();
  }
  if (!intro && !photo) {
    paintWash(c, 'header',w,h * 0.2,0,['#1b0c1bad','#1c111a00']);
  }
  grain(c,w,h);
}
