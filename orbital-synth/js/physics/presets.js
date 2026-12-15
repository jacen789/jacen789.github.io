import { DEFAULT_G, DEFAULT_SOFTENING } from './integrator.js';

export const MASS_PROFILES = {
  comet: {
    id: 'comet',
    label: '彗星',
    mass: 8,
    radius: 5.5,
    color: '#7dd3fc',
  },
  planet: {
    id: 'planet',
    label: '行星',
    mass: 28,
    radius: 9.5,
    color: '#38bdf8',
  },
  giant: {
    id: 'giant',
    label: '巨星',
    mass: 95,
    radius: 15,
    color: '#2dd4bf',
  },
  star: {
    id: 'star',
    label: '恒星',
    mass: 480,
    radius: 23,
    color: '#e2a84b',
  },
};

export const BODY_PALETTE = [
  '#e2a84b', // 0: Brass Gold (Stars)
  '#38bdf8', // 1: Ice Cyan
  '#2dd4bf', // 2: Emerald Teal
  '#f0c474', // 3: Bright Brass
  '#7dd3fc', // 4: Sky Ice
  '#fb7185', // 5: Solar Crimson
  '#34d399', // 6: Aurora Mint
  '#f59e0b', // 7: Amber Core
];

export function radiusForMass(mass) {
  if (mass >= 340) return Math.min(34, 18 + Math.cbrt(mass) * 0.72);
  if (mass >= 75) return Math.min(20, 9.5 + Math.cbrt(mass) * 1.15);
  return Math.max(4.8, Math.min(14, 3.2 + Math.cbrt(mass) * 2.05));
}

function centerMomentum(bodies) {
  let movingMass = 0;
  let px = 0;
  let py = 0;
  let cx = 0;
  let cy = 0;

  for (const b of bodies) {
    cx += b.mass * b.x;
    cy += b.mass * b.y;
    if (!b.fixed) {
      movingMass += b.mass;
      px += b.mass * b.vx;
      py += b.mass * b.vy;
    }
  }
  const hasFixed = bodies.some((b) => b.fixed);
  if (!hasFixed && movingMass > 0) {
    const dvx = px / movingMass;
    const dvy = py / movingMass;
    const totalM = bodies.reduce((s, b) => s + b.mass, 0);
    const dcx = totalM > 0 ? cx / totalM : 0;
    const dcy = totalM > 0 ? cy / totalM : 0;
    for (const b of bodies) {
      b.x -= dcx;
      b.y -= dcy;
      b.vx -= dvx;
      b.vy -= dvy;
    }
  }
  return bodies;
}

function createMulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function buildLaplacePreset() {
  const starMass = 560;
  const r0 = 115;
  // Exact 1 : 2 : 4 : 8 Keplerian orbital period resonance via r_k = r0 * (2^k)^(2/3)
  const radii = [
    r0,
    r0 * Math.pow(2, 2 / 3),
    r0 * Math.pow(4, 2 / 3),
    r0 * Math.pow(8, 2 / 3),
  ];
  const masses = [12, 18, 28, 22];
  const angles = [0, Math.PI * 0.52, Math.PI * 1.15, Math.PI * 1.65];
  const colors = ['#7dd3fc', '#38bdf8', '#2dd4bf', '#f0c474'];

  const bodies = [
    { x: 0, y: 0, vx: 0, vy: 0, mass: starMass, r: 24, color: '#e2a84b', fixed: false },
  ];

  for (let i = 0; i < radii.length; i++) {
    const r = radii[i];
    const ang = angles[i];
    const x = Math.cos(ang) * r;
    const y = Math.sin(ang) * r;
    const v = Math.sqrt((DEFAULT_G * (starMass + masses[i])) / r);
    const vx = -Math.sin(ang) * v;
    const vy = Math.cos(ang) * v;
    bodies.push({
      x,
      y,
      vx,
      vy,
      mass: masses[i],
      r: radiusForMass(masses[i]),
      color: colors[i],
      fixed: false,
    });
  }

  centerMomentum(bodies);

  // 4 cosmic harp strings spanning orbital lanes in distinct musical lengths
  const strings = [
    { x1: 95, y1: -230, x2: 330, y2: -65, color: '#7dd3fc' },
    { x1: -285, y1: -115, x2: -105, y2: 195, color: '#2dd4bf' },
    { x1: 115, y1: 145, x2: 430, y2: 235, color: '#e2a84b' },
    { x1: -440, y1: 120, x2: -185, y2: -240, color: '#38bdf8' },
  ];

  return {
    id: 'laplace',
    name: '拉普拉斯谐波',
    subtitle: '1:2:4:8 轨道共振',
    description: '4 颗行星轨道半长轴遵循 aₖ ∝ 2^(2k/3) 精准比例，构成 1:2:4:8 天体复调谐振拍点。',
    G: DEFAULT_G,
    softening: DEFAULT_SOFTENING,
    mergers: false,
    scale: 'pentatonic',
    root: 'D',
    timbre: 'harp',
    cameraZoom: 0.92,
    bodies,
    strings,
  };
}

function buildFigure8Preset() {
  // Exact Chenciner-Montgomery 3-body periodic choreography
  const m = 480;
  const L = 215;
  const vScale = Math.sqrt((DEFAULT_G * m) / L);

  const rx = 0.97000436 * L;
  const ry = -0.24308753 * L;
  const vx3 = -0.93240737 * vScale;
  const vy3 = -0.86473146 * vScale;

  const bodies = [
    { x: rx, y: ry, vx: -vx3 * 0.5, vy: -vy3 * 0.5, mass: m, r: 17, color: '#e2a84b', fixed: false },
    { x: -rx, y: -ry, vx: -vx3 * 0.5, vy: -vy3 * 0.5, mass: m, r: 17, color: '#38bdf8', fixed: false },
    { x: 0, y: 0, vx: vx3, vy: vy3, mass: m, r: 17, color: '#2dd4bf', fixed: false },
  ];

  const strings = [
    { x1: 0, y1: -180, x2: 0, y2: 180, color: '#f0c474' },
    { x1: -155, y1: -140, x2: -155, y2: 140, color: '#7dd3fc' },
    { x1: 155, y1: -140, x2: 155, y2: 140, color: '#2dd4bf' },
  ];

  return {
    id: 'figure8',
    name: '三体八字舞',
    subtitle: 'Chenciner–Montgomery 特解',
    description: '三颗等质量星体沿同一 8 字形闭合轨道零角动量追逐，演示四阶辛积分的时间可逆与能量守恒。',
    G: DEFAULT_G,
    softening: 1.0,
    mergers: false,
    scale: 'lydian',
    root: 'C',
    timbre: 'bell',
    cameraZoom: 1.15,
    bodies,
    strings,
  };
}

function buildBinaryPreset() {
  const starMass = 360;
  const R = 86; // separation = 172
  const starV = Math.sqrt((DEFAULT_G * starMass) / (4 * R));

  const bodies = [
    { x: -R, y: 0, vx: 0, vy: -starV, mass: starMass, r: 21, color: '#e2a84b', fixed: false },
    { x: R, y: 0, vx: 0, vy: starV, mass: starMass, r: 21, color: '#fb7185', fixed: false },
  ];

  const totalM = starMass * 2;
  const circSpecs = [
    { r: 270, ang: 0.4, mass: 18, color: '#38bdf8' },
    { r: 365, ang: 2.35, mass: 26, color: '#2dd4bf' },
    { r: 455, ang: -1.1, mass: 14, color: '#7dd3fc' },
  ];

  for (const p of circSpecs) {
    const v = Math.sqrt((DEFAULT_G * totalM) / p.r);
    bodies.push({
      x: Math.cos(p.ang) * p.r,
      y: Math.sin(p.ang) * p.r,
      vx: -Math.sin(p.ang) * v,
      vy: Math.cos(p.ang) * v,
      mass: p.mass,
      r: radiusForMass(p.mass),
      color: p.color,
      fixed: false,
    });
  }

  centerMomentum(bodies);

  const strings = [
    { x1: 0, y1: -145, x2: 0, y2: 145, color: '#f0c474' },
    { x1: -230, y1: -230, x2: -40, y2: -320, color: '#7dd3fc' },
    { x1: 230, y1: 230, x2: 40, y2: 320, color: '#2dd4bf' },
    { x1: 280, y1: -260, x2: 420, y2: -60, color: '#38bdf8' },
  ];

  return {
    id: 'binary',
    name: '双星华尔兹',
    subtitle: '双恒星环绕系统',
    description: '两颗等质量双星在中心互绕起舞，外圈行星受周期性双极引力微扰穿梭四条共鸣星弦。',
    G: DEFAULT_G,
    softening: DEFAULT_SOFTENING,
    mergers: false,
    scale: 'dorian',
    root: 'E',
    timbre: 'harp',
    cameraZoom: 0.88,
    bodies,
    strings,
  };
}

function buildDiskPreset() {
  const rng = createMulberry32(7892026);
  const starMass = 680;
  const bodies = [
    { x: 0, y: 0, vx: 0, vy: 0, mass: starMass, r: 25, color: '#e2a84b', fixed: false },
  ];

  const palette = ['#38bdf8', '#7dd3fc', '#2dd4bf', '#34d399', '#f0c474'];
  for (let i = 0; i < 32; i++) {
    const r = 115 + (i / 31) * 305 + (rng() - 0.5) * 18;
    const ang = rng() * Math.PI * 2;
    const mass = 6 + rng() * 14;
    const speedJitter = 0.94 + rng() * 0.12;
    const v = Math.sqrt((DEFAULT_G * starMass) / r) * speedJitter;
    bodies.push({
      x: Math.cos(ang) * r,
      y: Math.sin(ang) * r,
      vx: -Math.sin(ang) * v,
      vy: Math.cos(ang) * v,
      mass,
      r: radiusForMass(mass),
      color: palette[i % palette.length],
      fixed: false,
    });
  }

  centerMomentum(bodies);

  const strings = [
    { x1: 110, y1: -245, x2: 335, y2: -130, color: '#7dd3fc' },
    { x1: -360, y1: 60, x2: -175, y2: 280, color: '#2dd4bf' },
    { x1: -120, y1: -360, x2: 145, y2: -340, color: '#f0c474' },
  ];

  return {
    id: 'disk',
    name: '星云坍缩盘',
    subtitle: '动量守恒吸积演化',
    description: '32 颗原行星碎片在开普勒盘中发生碰撞吸积，质量聚合触发和弦冲击波并留下清洁主序轨道。',
    G: DEFAULT_G,
    softening: DEFAULT_SOFTENING,
    mergers: true,
    scale: 'pentatonic',
    root: 'G',
    timbre: 'pluck',
    cameraZoom: 0.92,
    bodies,
    strings,
  };
}

function buildSlingshotPreset() {
  const starMass = 580;
  const bodies = [
    { x: 0, y: 0, vx: 0, vy: 0, mass: starMass, r: 24, color: '#e2a84b', fixed: false },
  ];

  const comets = [
    { r: 105, ang: Math.PI, eccFactor: 1.24, mass: 9, color: '#7dd3fc' },
    { r: 120, ang: Math.PI * 0.78, eccFactor: 1.26, mass: 11, color: '#38bdf8' },
    { r: 138, ang: Math.PI * 1.22, eccFactor: 1.28, mass: 10, color: '#2dd4bf' },
    { r: 162, ang: Math.PI * 0.55, eccFactor: 1.22, mass: 14, color: '#f0c474' },
    { r: 185, ang: Math.PI * 1.48, eccFactor: 1.25, mass: 12, color: '#fb7185' },
  ];

  for (const c of comets) {
    const v = Math.sqrt((DEFAULT_G * starMass) / c.r) * c.eccFactor;
    bodies.push({
      x: Math.cos(c.ang) * c.r,
      y: Math.sin(c.ang) * c.r,
      vx: -Math.sin(c.ang) * v,
      vy: Math.cos(c.ang) * v,
      mass: c.mass,
      r: radiusForMass(c.mass),
      color: c.color,
      fixed: false,
    });
  }

  centerMomentum(bodies);

  // Fan of 6 graded-length cosmic harp strings on the aphelion side
  const strings = [
    { x1: 120, y1: -95, x2: 195, y2: 35, color: '#f0c474' },
    { x1: 185, y1: -155, x2: 280, y2: 45, color: '#e2a84b' },
    { x1: 255, y1: -215, x2: 375, y2: 55, color: '#7dd3fc' },
    { x1: 325, y1: -275, x2: 470, y2: 65, color: '#38bdf8' },
    { x1: -260, y1: -160, x2: -135, y2: 140, color: '#2dd4bf' },
    { x1: -370, y1: -220, x2: -210, y2: 205, color: '#34d399' },
  ];

  return {
    id: 'slingshot',
    name: '引力弹弓链',
    subtitle: '偏心椭圆八音盒',
    description: '高偏心率彗星群掠过恒星近日点获得加速，再依次拨动扇形分级星弦，奏出非对称天体琶音。',
    G: DEFAULT_G,
    softening: DEFAULT_SOFTENING,
    mergers: false,
    scale: 'hirajoshi',
    root: 'A',
    timbre: 'bell',
    cameraZoom: 0.86,
    bodies,
    strings,
  };
}

function buildLagrangePreset() {
  const starMass = 640;
  const planetMass = 26;
  const R = 245;
  const vPlanet = Math.sqrt((DEFAULT_G * (starMass + planetMass)) / R);

  const bodies = [
    { x: 0, y: 0, vx: 0, vy: 0, mass: starMass, r: 24, color: '#e2a84b', fixed: false },
    { x: R, y: 0, vx: 0, vy: vPlanet, mass: planetMass, r: radiusForMass(planetMass), color: '#38bdf8', fixed: false },
  ];

  // L4 (+60 deg) and L5 (-60 deg) Trojan clusters
  const trojanAngles = [
    Math.PI / 3 - 0.08,
    Math.PI / 3,
    Math.PI / 3 + 0.08,
    -Math.PI / 3 - 0.08,
    -Math.PI / 3,
    -Math.PI / 3 + 0.08,
  ];
  const trojanRadii = [R - 8, R, R + 8, R - 8, R, R + 8];
  for (let i = 0; i < trojanAngles.length; i++) {
    const ang = trojanAngles[i];
    const r = trojanRadii[i];
    const v = Math.sqrt((DEFAULT_G * starMass) / r);
    bodies.push({
      x: Math.cos(ang) * r,
      y: Math.sin(ang) * r,
      vx: -Math.sin(ang) * v,
      vy: Math.cos(ang) * v,
      mass: 4.5,
      r: 5.2,
      color: i < 3 ? '#2dd4bf' : '#7dd3fc',
      fixed: false,
    });
  }

  centerMomentum(bodies);

  const strings = [
    { x1: 110, y1: -230, x2: 290, y2: -130, color: '#2dd4bf' },
    { x1: 110, y1: 230, x2: 290, y2: 130, color: '#7dd3fc' },
    { x1: -260, y1: -110, x2: -150, y2: 110, color: '#e2a84b' },
    { x1: 215, y1: -55, x2: 275, y2: 55, color: '#38bdf8' },
  ];

  return {
    id: 'lagrange',
    name: '拉格朗日特洛伊',
    subtitle: 'L4 / L5 稳定三角平动点',
    description: '巨行星前后 ±60° 等边三角形顶点捕获两组特洛伊小行星群，随引力井共振同步前行。',
    G: DEFAULT_G,
    softening: DEFAULT_SOFTENING,
    mergers: false,
    scale: 'harmonic',
    root: 'F',
    timbre: 'pad',
    cameraZoom: 0.98,
    bodies,
    strings,
  };
}

export const PRESET_BUILDERS = [
  buildLaplacePreset,
  buildFigure8Preset,
  buildBinaryPreset,
  buildDiskPreset,
  buildSlingshotPreset,
  buildLagrangePreset,
];

export function listPresets() {
  return PRESET_BUILDERS.map((fn) => fn());
}

export function getPreset(id) {
  for (const fn of PRESET_BUILDERS) {
    const preset = fn();
    if (preset.id === id) return preset;
  }
  return buildLaplacePreset();
}
