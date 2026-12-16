import { clamp } from './math.js';

export function addEnemy(world, kind, x, y, extra = {}) {
  const base = {
    id: world._nextEntityId++,
    kind,
    x,
    y,
    vx: 0,
    vy: 0,
    radius: kind === 'warden' ? 18 : kind === 'ember' ? 15 : 14,
    hp: 1,
    maxHp: 1,
    stateTimer: world._randRange(0.4, 1.3),
    aimTimer: 0,
    lungeTimer: 0,
    lungeDirX: 0,
    lungeDirY: 0,
    aimAngle: Math.atan2(world.player.y - y, world.player.x - x),
    shieldAngle: Math.atan2(world.player.y - y, world.player.x - x),
    shieldHalfArc: 1.18, // ~68 deg half-arc -> ~136 deg front arc
    stunTimer: 0,
    flashTimer: 0,
    dead: false,
    ...extra,
  };
  world.enemies.push(base);
  return base;
}

export function spawnWave(world, waveNum) {
  world.wave = waveNum;
  const isBoss = waveNum % 5 === 0;
  world.waveBannerTimer = isBoss ? 2.1 : 1.35;
  world.events.push({ type: 'wave', wave: waveNum, boss: isBoss });

  if (isBoss) {
    const bossTier = Math.floor(waveNum / 5);
    const petalCount = Math.min(5, 2 + bossTier);
    const petals = [];
    for (let i = 0; i < petalCount; i++) {
      petals.push({ angle: (i * Math.PI * 2) / petalCount, radius: 15 });
    }
    world.enemies.push({
      id: world._nextEntityId++,
      kind: 'oni',
      x: 0,
      y: -Math.min(180, world.halfH * 0.45),
      vx: 0,
      vy: 0,
      radius: 30,
      hp: 4 + bossTier * 2,
      maxHp: 4 + bossTier * 2,
      petals,
      petalDist: 56,
      phase: 'orb_fan',
      phaseTimer: 1.1,
      aimAngle: Math.PI * 0.5,
      chargeVx: 0,
      chargeVy: 0,
      stunTimer: 0,
      flashTimer: 0,
      dead: false,
    });
    return;
  }

  // A readable opening pair teaches the chain refund before ranged pressure.
  if (waveNum === 1 && world.mode === 'endless') {
    const x = Math.min(world.halfW - 55, 265);
    const y = Math.min(world.halfH - 55, 240);
    addEnemy(world, 'ronin', x * .5, -y * .35);
    addEnemy(world, 'ronin', x, -y * .7);
    addEnemy(world, 'ronin', -x, -y * .42);
    addEnemy(world, 'archer', -x * .55, y, { stateTimer: 2.2 });
    return;
  }

  const totalCount = Math.min(14, 3 + waveNum);
  const marginX = world.halfW - 54;
  const marginY = world.halfH - 54;

  const pickSpawnPos = () => {
    for (let tries = 0; tries < 10; tries++) {
      const edge = Math.floor(world._rand() * 4);
      let sx = 0;
      let sy = 0;
      if (edge === 0) {
        sx = world._randRange(-marginX, marginX);
        sy = -marginY;
      } else if (edge === 1) {
        sx = world._randRange(-marginX, marginX);
        sy = marginY;
      } else if (edge === 2) {
        sx = -marginX;
        sy = world._randRange(-marginY, marginY);
      } else {
        sx = marginX;
        sy = world._randRange(-marginY, marginY);
      }
      if (Math.hypot(sx - world.player.x, sy - world.player.y) > 175 &&
          world.enemies.every(e => Math.hypot(e.x - sx, e.y - sy) > 65)) {
        return { x: sx, y: sy };
      }
    }
    return { x: marginX, y: -marginY };
  };

  let spawned = 0;
  // Guaranteed Twins pair starting Wave 4+
  if (waveNum >= 4 && spawned + 2 <= totalCount && world._rand() < 0.72) {
    const p1 = pickSpawnPos();
    const ang = world._rand() * Math.PI * 2;
    const p2 = {
      x: clamp(p1.x + Math.cos(ang) * 95, -marginX, marginX),
      y: clamp(p1.y + Math.sin(ang) * 95, -marginY, marginY),
    };
    const pairId = world._nextPairId++;
    addEnemy(world, 'twins', p1.x, p1.y, { pairId });
    addEnemy(world, 'twins', p2.x, p2.y, { pairId });
    spawned += 2;
  }

  while (spawned < totalCount) {
    const p = pickSpawnPos();
    const roll = world._rand();
    let kind = 'ronin';
    if (waveNum >= 3 && roll > 0.78) kind = 'warden';
    else if (waveNum >= 2 && roll > 0.56) kind = 'ember';
    else if (roll > 0.34) kind = 'archer';
    addEnemy(world, kind, p.x, p.y);
    spawned++;
  }
}
