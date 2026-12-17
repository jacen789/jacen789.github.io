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

// Clamping a pattern against two walls can put two opponents in the same
// corner. Find the nearest clear position within a single unupgraded dash.
function entryPosition(world, x, y, boss = false) {
  const p = world.player;
  const margin = boss ? 84 : 44;
  const maxX = world.halfW - margin, maxY = world.halfH - margin;
  const clear = (a, b) => world.enemies.every(e => e.dead || Math.hypot(a - e.x, b - e.y) >= 84);
  x = clamp(x, -maxX, maxX);
  y = clamp(y, -maxY, maxY);
  const distance = Math.hypot(x - p.x, y - p.y);
  const min = boss ? 185 : 155;
  if (distance >= min && distance <= 375 && clear(x, y)) return { x, y };

  let best = Infinity, result;
  for (const r of [190, 240, 302, 366]) {
    for (let i = 0; i < 48; i++) {
      const a = p.x + Math.cos(i * Math.PI / 24) * r;
      const b = p.y + Math.sin(i * Math.PI / 24) * r;
      if (Math.abs(a) > maxX || Math.abs(b) > maxY) continue;
      const cost = (a - x) ** 2 + (b - y) ** 2;
      if (cost < best && clear(a, b)) {
        best = cost;
        result = { x: a, y: b };
      }
    }
  }
  return result || { x, y };
}

// Early encounters introduce one decision at a time. Turn the pattern toward
// the open half of the court instead of teleporting the player between rounds.
function openingFormation(world, wave) {
  const p = world.player;
  const towards = Math.atan2(-p.y, -p.x);
  const dir = Math.hypot(p.x, p.y) > 50 ? towards : -Math.PI / 2;
  const along = Math.cos(dir), across = Math.sin(dir);
  const place = (type, ahead, side, extra) => {
    const spot = entryPosition(world, p.x + ahead * along - side * across, p.y + ahead * across + side * along);
    addEnemy(world, type, spot.x, spot.y, extra);
  };
  if (wave === 1) {
    // All three targets are within one dash of each other, even after rotation.
    const x = Math.min(world.halfW - 55, 200);
    const y = Math.min(world.halfH - 55, 230);
    addEnemy(world, 'ronin', x * .5, -y * .35, { practice: true });
    addEnemy(world, 'ronin', x, -y * .7, { practice: true });
    addEnemy(world, 'ronin', -x * .32, y * .46, { practice: true });
  } else if (wave === 2) {
    place('ronin', 175, -74);
    place('ronin', 320, -135);
    place('archer', 238, 151, { stateTimer: 1.45 });
  } else if (wave === 3) {
    const pairId = world._nextPairId++;
    place('twins', 169, 82, { pairId });
    place('twins', 280, 136, { pairId });
    place('archer', 314, -114, { stateTimer: 1.2 });
    place('ronin', 180, -178);
  } else {
    place('warden', 265, 0);
    place('archer', 330, 157, { stateTimer: 1.5 });
    place('ronin', 191, 148);
    place('ronin', 283, -178);
    place('ember', 171, -108);
  }
}

// After each boss give the player a short, rewarding line to cut through,
// then build back up through ranged attacks, linked pairs and shield guards.
// These are discrete positions so even a crowded round has no stacked spawns.
function laterFormation(world, wave) {
  const p = world.player;
  const act = wave % 5;
  const extra = Math.min(4, Math.floor(wave / 5) - 1);
  const formations = [
    null,
    ['ronin', 'ronin', 'ronin', 'ronin', 'archer'],
    ['ronin', 'ronin', 'archer', 'archer', 'ronin', 'ember'],
    ['twins', 'twins', 'ember', 'twins', 'twins', 'ronin', 'archer'],
    ['twins', 'twins', 'warden', 'archer', 'ronin', 'ember', 'archer', 'warden'],
  ];
  const members = formations[act].concat(['ronin', 'ember', 'archer', 'warden'].slice(0, extra));
  const hints = ['', '找一条直线，一次穿过两个。', '点飞来的光球，借力反击。',
    '连在一起的红圈，一刀穿过就能引爆。', '盾牌挡住去路时，可以再点它一次。'];
  if (wave < 10) world.showHint(hints[act], 3);
  const mx = world.halfW - 45, my = world.halfH - 45;
  const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
  const candidates = [];
  for (let row = -2; row <= 2; row++) {
    for (let col = -2; col <= 2; col++) {
      const spot = { x: mx * col / 2 + world._randRange(-8, 8), y: my * row / 2 + world._randRange(-8, 8) };
      if (dist(spot, p) >= 165) candidates.push(spot);
    }
  }
  let archer = 0, pendingTwin = null;
  // Past the second boss, reward a deliberate hold over more splash damage.
  // Keep both the first five rounds and the daily challenge unchanged.
  let plates = Math.min(4, Math.max(0, Math.floor((wave - 6) / 5)));
  if (wave >= 11 && wave < 15) world.showHint('有金甲的目标，按到金光亮起再松手。也能连点两次。', 4);
  for (let i = 0; i < members.length; i++) {
    const kind = members[i];
    const prev = world.enemies.at(-1);
    const linked = kind === 'twins' && pendingTwin !== null;
    const align = linked || (i === 1 && act === 1);
    let best = 0, price = Infinity;
    for (let j = 0; j < candidates.length; j++) {
      const s = candidates[j];
      const d = dist(s, p);
      let cost = Math.abs(d - (kind === 'archer' ? 395 : 232)) + world._rand() * 140;
      if (align) {
        const offset = Math.abs((s.x - p.x) * (prev.y - p.y) - (s.y - p.y) * (prev.x - p.x)) / d;
        cost = offset * 4 + dist(s, prev) + Math.max(0, d - world.getMaxRange()) * 3;
      }
      if (cost < price) { price = cost; best = j; }
    }
    const [s] = candidates.splice(best, 1);
    const props = {};
    if (kind === 'twins') {
      props.pairId = pendingTwin ?? world._nextPairId++;
      pendingTwin = linked ? null : props.pairId;
    }
    if (kind === 'archer') props.stateTimer = 1 + .7 * archer++;
    if (plates && (kind === 'ronin' || kind === 'archer' || kind === 'ember')) {
      props.plated = true;
      plates--;
    }
    addEnemy(world, kind, s.x, s.y, props);
  }
}

export function spawnWave(world, waveNum) {
  world.wave = waveNum;
  const isBoss = waveNum % 5 === 0;
  world.waveBannerTimer = isBoss ? 2.1 : 1.35;
  world.events.push({ type: 'wave', wave: waveNum, boss: isBoss });
  if (world.mode === 'endless') {
    world.player.focus = world.player.maxFocus;
    world.player.charges = world.player.maxCharges;
    world.player.chargeProgress = 0;
    world.breath = waveNum <= 5 ? 1.15 : .45;
    const hint = [
      '', '点金圈里的目标，一次穿过两个',
      '点红圈出击。也可以按住，让时间慢下来。',
      '一刀穿过相连的两个红圈，会引发连锁。',
      '遇到盾牌，连点两次就能破盾。',
      '连点鬼面。打掉金色花瓣，鬼面会停下来。',
    ][waveNum];
    if (hint) world.showHint(hint, waveNum === 1 ? 12 : 4);
    if (waveNum < 5) {
      openingFormation(world, waveNum);
      return;
    }
  }

  if (isBoss) {
    const spot = world.mode === 'endless' ? entryPosition(world, 0, -215, true)
      : { x: 0, y: -Math.min(180, world.halfH * 0.45) };
    const bossTier = Math.floor(waveNum / 5);
    const guarded = world.mode === 'endless' && bossTier > 1;
    if (guarded) world.showHint('花瓣保护着鬼面。按住等金光，松手破甲。', 4);
    const petalCount = Math.min(5, 2 + bossTier);
    const petals = [];
    for (let i = 0; i < petalCount; i++) {
      petals.push({ angle: (i * Math.PI * 2) / petalCount, radius: 15 });
    }
    world.enemies.push({
      id: world._nextEntityId++,
      kind: 'oni',
      guarded,
      x: spot.x,
      y: spot.y,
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

  if (world.mode === 'endless') {
    laterFormation(world, waveNum);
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
