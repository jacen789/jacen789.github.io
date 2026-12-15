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

function radialChord(rStart, rEnd, angle, color) {
  return {
    x1: Math.cos(angle) * rStart,
    y1: Math.sin(angle) * rStart,
    x2: Math.cos(angle) * rEnd,
    y2: Math.sin(angle) * rEnd,
    color,
  };
}

function buildLaplacePreset() {
  const starMass = 960;
  const r0 = 96;
  // Exact 1 : 2 : 4 : 8 Keplerian orbital period resonance via r_k = r0 * (2^k)^(2/3)
  const radii = [
    r0,
    r0 * Math.pow(2, 2 / 3),
    r0 * Math.pow(4, 2 / 3),
    r0 * Math.pow(8, 2 / 3),
  ];
  const masses = [3.2, 4.5, 6.2, 4.8];
  const angles = [0.15, 1.72, 3.35, 4.95];
  const colors = ['#7dd3fc', '#38bdf8', '#2dd4bf', '#f0c474'];

  const bodies = [
    { x: 0, y: 0, vx: 0, vy: 0, mass: starMass, r: 25, color: '#e2a84b', fixed: false },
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

  // 5 distinct-length radial/oblique cosmic harp chords spanning the resonant lanes
  const strings = [
    radialChord(78, 206, 0.52, '#fde68a'),    // ~128px (high chime)
    radialChord(82, 268, 2.35, '#7dd3fc'),    // ~186px
    radialChord(132, 396, 4.18, '#2dd4bf'),   // ~264px
    radialChord(84, 408, -1.05, '#e2a84b'),   // ~324px
    { x1: -204, y1: 235, x2: 204, y2: 235, color: '#38bdf8' }, // 408px (deep bass, non-overlapping)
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
    cameraZoom: 0.96,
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

  // 3 distinct harmonic lengths across figure-8 waist and left/right lobes
  const strings = [
    { x1: 0, y1: -84, x2: 0, y2: 84, color: '#f0c474' },          // 168px
    { x1: -156, y1: -108, x2: -110, y2: 122, color: '#7dd3fc' }, // ~235px
    { x1: 96, y1: -162, x2: 184, y2: 162, color: '#2dd4bf' },    // ~336px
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
  const R = 92;
  const starV = Math.sqrt((DEFAULT_G * starMass) / (4 * R));

  const bodies = [
    { x: -R, y: 0, vx: 0, vy: -starV, mass: starMass, r: 21, color: '#e2a84b', fixed: false },
    { x: R, y: 0, vx: 0, vy: starV, mass: starMass, r: 21, color: '#fb7185', fixed: false },
  ];

  const totalM = starMass * 2;
  const circSpecs = [
    { r: 255, ang: 0.45, mass: 7.5, color: '#38bdf8' },
    { r: 340, ang: 2.35, mass: 10, color: '#2dd4bf' },
    { r: 420, ang: -1.15, mass: 7, color: '#7dd3fc' },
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

  // 4 distinct Dorian string lengths cutting both binary interior & circumbinary lanes
  const strings = [
    { x1: 0, y1: -108, x2: 0, y2: 108, color: '#f0c474' },        // 216px (stars sweep twice per rev)
    radialChord(220, 360, 0.95, '#7dd3fc'),                       // 140px
    radialChord(185, 455, -2.1, '#2dd4bf'),                       // 270px
    { x1: 40, y1: -285, x2: 375, y2: -115, color: '#38bdf8' },    // ~376px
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
    cameraZoom: 0.92,
    bodies,
    strings,
  };
}

function buildDiskPreset() {
  const rng = createMulberry32(7892026);
  const starMass = 740;
  const bodies = [
    { x: 0, y: 0, vx: 0, vy: 0, mass: starMass, r: 25, color: '#e2a84b', fixed: false },
  ];

  const palette = ['#38bdf8', '#7dd3fc', '#2dd4bf', '#34d399', '#f0c474'];
  for (let i = 0; i < 28; i++) {
    const r = 115 + (i / 27) * 300 + (rng() - 0.5) * 14;
    const ang = (i * 2.399963) + (rng() - 0.5) * 0.3;
    const mass = 6 + rng() * 12;
    const speedJitter = 0.95 + rng() * 0.1;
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
    radialChord(110, 260, -0.5, '#7dd3fc'),   // 150px
    radialChord(140, 365, 2.25, '#2dd4bf'),   // 225px
    radialChord(115, 425, 4.4, '#f0c474'),    // 310px
    { x1: -280, y1: -290, x2: 120, y2: -210, color: '#38bdf8' }, // ~408px
  ];

  return {
    id: 'disk',
    name: '星云坍缩盘',
    subtitle: '动量守恒吸积演化',
    description: '28 颗原行星碎片在开普勒盘中发生碰撞吸积，质量聚合触发和弦冲击波并留下清洁主序轨道。',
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
  const starMass = 640;
  const bodies = [
    { x: 0, y: 0, vx: 0, vy: 0, mass: starMass, r: 24, color: '#e2a84b', fixed: false },
  ];

  // Staggered periapsis radii with eccentric orbits that repeatedly whip through periapsis & harp fan
  const comets = [
    { r: 88, ang: Math.PI * 0.92, eccFactor: 1.22, mass: 4.5, color: '#7dd3fc' },
    { r: 102, ang: Math.PI * 0.68, eccFactor: 1.24, mass: 5.0, color: '#38bdf8' },
    { r: 118, ang: Math.PI * 1.18, eccFactor: 1.25, mass: 4.8, color: '#2dd4bf' },
    { r: 136, ang: Math.PI * 0.42, eccFactor: 1.21, mass: 5.5, color: '#f0c474' },
    { r: 154, ang: Math.PI * 1.48, eccFactor: 1.23, mass: 5.2, color: '#fb7185' },
  ];

  for (const c of comets) {
    const v = Math.sqrt((DEFAULT_G * (starMass + c.mass)) / c.r) * c.eccFactor;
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

  // 6-string graded harp fan placed right across the comet trajectories
  const strings = [
    { x1: 90, y1: -80, x2: 175, y2: 6, color: '#fde68a' },      // ~121px
    { x1: 135, y1: -120, x2: 260, y2: 4, color: '#f0c474' },     // ~176px
    { x1: 175, y1: -165, x2: 345, y2: -2, color: '#7dd3fc' },    // ~236px
    { x1: 205, y1: -215, x2: 420, y2: -10, color: '#38bdf8' },   // ~297px
    { x1: -280, y1: -145, x2: -85, y2: 165, color: '#2dd4bf' },  // ~366px
    { x1: -340, y1: 195, x2: 40, y2: 390, color: '#34d399' },    // ~427px
  ];

  return {
    id: 'slingshot',
    name: '引力弹弓链',
    subtitle: '偏心椭圆八音盒',
    description: '高偏心率彗星群掠过恒星近日点获得加速，触发脉冲微音并依次拨动扇形分级星弦奏出天体琶音。',
    G: DEFAULT_G,
    softening: DEFAULT_SOFTENING,
    mergers: false,
    scale: 'hirajoshi',
    root: 'A',
    timbre: 'bell',
    cameraZoom: 0.88,
    bodies,
    strings,
  };
}

function buildLagrangePreset() {
  // Gascheau mass ratio mu = 20 / 840 ≈ 0.0238 (< 0.0385 threshold) ensures long-term L4/L5 stability
  const starMass = 820;
  const planetMass = 20;
  const R = 240;
  const vPlanet = Math.sqrt((DEFAULT_G * (starMass + planetMass)) / R);

  const bodies = [
    { x: 0, y: 0, vx: 0, vy: 0, mass: starMass, r: 24, color: '#e2a84b', fixed: false },
    { x: R, y: 0, vx: 0, vy: vPlanet, mass: planetMass, r: radiusForMass(planetMass), color: '#38bdf8', fixed: false },
  ];

  // L4 (+60 deg) and L5 (-60 deg) Trojan clusters separated cleanly along co-orbital ring
  const trojanAngles = [
    Math.PI / 3 - 0.14,
    Math.PI / 3,
    Math.PI / 3 + 0.14,
    -Math.PI / 3 - 0.14,
    -Math.PI / 3,
    -Math.PI / 3 + 0.14,
  ];
  for (let i = 0; i < trojanAngles.length; i++) {
    const ang = trojanAngles[i];
    bodies.push({
      x: Math.cos(ang) * R,
      y: Math.sin(ang) * R,
      vx: -Math.sin(ang) * vPlanet,
      vy: Math.cos(ang) * vPlanet,
      mass: 1.0,
      r: 4.8,
      color: i < 3 ? '#2dd4bf' : '#7dd3fc',
      fixed: false,
    });
  }

  centerMomentum(bodies);

  // 4 distinct harmonic-series strings intersecting the R=240 co-orbital ring cleanly
  const strings = [
    radialChord(172, 308, Math.PI * 0.25, '#fde68a'),  // 136px
    radialChord(142, 338, Math.PI * 0.75, '#7dd3fc'),  // 196px
    radialChord(102, 378, Math.PI * 1.25, '#2dd4bf'),  // 276px
    radialChord(62, 428, Math.PI * 1.75, '#38bdf8'),   // 366px
  ];

  return {
    id: 'lagrange',
    name: '拉格朗日特洛伊',
    subtitle: 'L4 / L5 稳定三角平动点',
    description: '满足 Gascheau 稳定性判据（μ ≈ 0.024）的 L4/L5 特洛伊小行星群，随巨行星稳态共轨绕行。',
    G: DEFAULT_G,
    softening: DEFAULT_SOFTENING,
    mergers: false,
    scale: 'harmonic',
    root: 'F',
    timbre: 'pad',
    cameraZoom: 0.96,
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
