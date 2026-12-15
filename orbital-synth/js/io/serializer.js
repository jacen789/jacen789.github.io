import { BODY_PALETTE, radiusForMass } from '../physics/presets.js';

function encodeBase64Url(str) {
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(str, 'utf8')
      .toString('base64')
      .replace(/\+/g, '-')
      .replace(/\//g, '_')
      .replace(/=+$/, '');
  }
  const bytes = new TextEncoder().encode(str);
  let bin = '';
  for (let i = 0; i < bytes.length; i++) {
    bin += String.fromCharCode(bytes[i]);
  }
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function decodeBase64Url(token) {
  const padded = token.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((token.length + 3) % 4);
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(padded, 'base64').toString('utf8');
  }
  const bin = atob(padded);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    bytes[i] = bin.charCodeAt(i);
  }
  return new TextDecoder().decode(bytes);
}

const r1 = (n) => Math.round(n * 10) / 10;

export function encodeScene(world, synthConfig = {}) {
  const payload = {
    v: 1,
    G: r1(world.G),
    s: r1(world.softening),
    m: world.mergers ? 1 : 0,
    sc: synthConfig.scaleId || 'pentatonic',
    rt: synthConfig.rootKey || 'D',
    tb: synthConfig.timbre || 'harp',
    b: world.bodies.slice(0, 80).map((body) => {
      const ci = Math.max(0, BODY_PALETTE.indexOf(body.color));
      return [
        r1(body.x),
        r1(body.y),
        r1(body.vx),
        r1(body.vy),
        Math.round(body.mass * 100) / 100,
        body.fixed ? 1 : 0,
        ci,
      ];
    }),
    st: world.strings.slice(0, 32).map((s) => [
      r1(s.x1),
      r1(s.y1),
      r1(s.x2),
      r1(s.y2),
      Math.max(0, BODY_PALETTE.indexOf(s.color)),
    ]),
  };

  return `scene=${encodeBase64Url(JSON.stringify(payload))}`;
}

export function decodeScene(hashOrToken) {
  if (!hashOrToken || typeof hashOrToken !== 'string') return null;
  let raw = hashOrToken.trim();
  if (raw.startsWith('#')) raw = raw.slice(1);
  if (raw.startsWith('scene=')) raw = raw.slice(6);
  if (!raw || raw.length > 16000) return null;

  try {
    const json = decodeBase64Url(raw);
    const data = JSON.parse(json);
    if (!data || data.v !== 1 || !Array.isArray(data.b)) return null;

    const bodies = [];
    for (const row of data.b.slice(0, 80)) {
      if (!Array.isArray(row) || row.length < 5) continue;
      const [x, y, vx, vy, mass, fixed, ci] = row.map(Number);
      if (![x, y, vx, vy, mass].every(Number.isFinite)) continue;
      const safeMass = Math.max(1, Math.min(10000, mass));
      bodies.push({
        x: Math.max(-6000, Math.min(6000, x)),
        y: Math.max(-6000, Math.min(6000, y)),
        vx: Math.max(-5000, Math.min(5000, vx)),
        vy: Math.max(-5000, Math.min(5000, vy)),
        mass: safeMass,
        r: radiusForMass(safeMass),
        fixed: Boolean(fixed),
        color: BODY_PALETTE[Math.max(0, Math.min(BODY_PALETTE.length - 1, Math.round(ci) || 0))],
      });
    }

    const strings = [];
    if (Array.isArray(data.st)) {
      for (const row of data.st.slice(0, 32)) {
        if (!Array.isArray(row) || row.length < 4) continue;
        const [x1, y1, x2, y2, ci] = row.map(Number);
        if (![x1, y1, x2, y2].every(Number.isFinite)) continue;
        strings.push({
          x1: Math.max(-6000, Math.min(6000, x1)),
          y1: Math.max(-6000, Math.min(6000, y1)),
          x2: Math.max(-6000, Math.min(6000, x2)),
          y2: Math.max(-6000, Math.min(6000, y2)),
          color: BODY_PALETTE[Math.max(0, Math.min(BODY_PALETTE.length - 1, Math.round(ci) || 4))],
        });
      }
    }

    const G = Number.isFinite(Number(data.G)) ? Math.max(500, Math.min(20000, Number(data.G))) : 4500;
    const softening = Number.isFinite(Number(data.s)) ? Math.max(0.5, Math.min(20, Number(data.s))) : 2.0;

    return {
      G,
      softening,
      mergers: Boolean(data.m),
      scaleId: typeof data.sc === 'string' ? data.sc : 'pentatonic',
      rootKey: typeof data.rt === 'string' ? data.rt : 'D',
      timbre: typeof data.tb === 'string' ? data.tb : 'harp',
      bodies,
      strings,
    };
  } catch {
    return null;
  }
}
