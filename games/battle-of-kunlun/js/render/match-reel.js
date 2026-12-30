import { ARENA_BASES, ARENA_BUSHES, ARENA_FOUNTAINS, ARENA_PORTALS, ARENA_TURRETS, ARENA_WILDLIFE,
  HERO_ROSTER } from '../core/constants.js';
import { getMechLength } from '../core/roster.js';
import { visibleCastTime } from '../core/beast-motion.js';
import { THICKET, FLOWER, RIPE } from '../core/reeds.js';
import { rateClash } from '../core/director.js';
import { passObstacles } from '../core/mountain-passes.js';
import { updateMatchWeather } from '../core/river-weather.js';
import { projectileHeight } from '../core/valley.js';
import { clamp, normalizeAngle } from '../core/math.js';

// One five-second rolling lead and ONE winning sequence, including its
// peak and tail. No world references, input log, replay simulation or IO.
const LEAD = 50, CLIP = LEAD * 2 + 1;
const gates = [...ARENA_BASES, ...ARENA_TURRETS];
const lit = ['ghostTimer', 'frostTimer', 'frenzyTimer', 'hasteTimer', 'greedTimer',
  'voltStunTimer', 'spellbladeTimer', 'spawnProtectTimer', 'overlordBuffTimer',
  'woundTimer', 'tailReadyTimer', 'shellGuardTimer', 'shortGlide', 'overfly'];
const names = new Set(['style', 'kind', 'artId', 'color', 'aaHero']);
const fractions = new Set(['alpha', 'angle', 'castAimAngle', 'attackAimAngle', 'dashTimer', 'spread',
  'attackAnimTimer', 'castAnimTimer', 'hitFlashTimer', 'flash', 'life', 'maxLife', 'delay', 'laserBeamTimer', 'fuse', 'maxFuse']);

// A column occupies one signed word. Separate fixed spans let a busy lane
// shed distant extras without evicting a hero, an impact or the next frame.
// A replay needs the silhouette, not the next growth tick. One bit
// per reed and two per fruit tree fit all 52 roots in five words.
let bits = 0;
const plants = ARENA_BUSHES.map(({ id, wood }) => {
  if (wood && bits % 2) bits++;
  const slot = { id, wood, word: 1 + gates.length + (bits >> 4), shift: bits % 16 };
  bits += wood ? 2 : 1;
  return slot;
});
let words = 1 + gates.length + Math.ceil(bits / 16);
function group(key, limit, fields, stable = false) {
  const columns = fields.split(' ').map(name => ({
    name, scale: names.has(name) ? 0 : fractions.has(name) ? 100 : 1,
  }));
  const base = words, width = columns.length;
  words += 1 + limit * width;
  return { key, limit, columns, base, width, stable };
}

const groups = [
  group('mechs', 10, 'beast x y angle lastSpeed hp maxHp powerLen castAnimTimer castAimAngle attackAnimTimer attackAimAngle dashTimer shieldCharges hitFlashTimer lights', true),
  group('minions', 14, 'serial x y team ranged flash', true),
  group('neutrals', 6, 'index x y hp hitFlashTimer', true),
  group('shockwaves', 8, 'x y radius maxRadius alpha color style team'),
  group('barrageArrows', 8, 'x y angle height style ownerTeam aaHero color empowered'),
  group('castFlares', 4, 'x y angle life maxLife kind color team heroIdx radius distance'),
  group('slashArcs', 3, 'x y angle radius spread life maxLife color empowered'),
  group('zones', 6, 'x y radius kind artId team delay life maxLife'),
  group('blazeZones', 3, 'x y r ownerTeam fuse maxFuse'),
  group('vfxArcs', 3, 'x1 y1 x2 y2 style life maxLife color team'),
  group('beams', 2, 'index laserTargetX laserTargetY laserBeamTimer'),
];

const beastKey = m => m.heroIdx * 2 + m.team;
const missing = -32768;
function quantize(u, column, index, palette) {
  const { name, scale } = column;
  let value = u[name];
  switch (name) {
    case 'beast': return beastKey(u);
    case 'powerLen': return getMechLength(u);
    case 'index': return index;
    case 'height': return projectileHeight(u);
    case 'angle': value ??= Math.atan2(u.dirY, u.dirX); break;
    case 'shieldCharges': return u.shieldTimer > 0 ? u.shieldCharges || 1 : 0;
    case 'castAnimTimer': value = visibleCastTime(u); break;
    case 'dashTimer': value = u.dashTimer > 0 ? u.dashTimer / u.dashMaxTimer : 0; break;
    case 'lights': {
      let bits = 0;
      for (let i = 0; i < lit.length; i++) if (u[lit[i]] > 0) bits |= 1 << i;
      return bits;
    }
  }
  if (value == null) return missing;
  if (scale) return Math.round(value * scale);
  const code = palette.indexOf(value);
  if (code >= 0) return code;
  // Only the game's finite spell and palette names, never player names.
  return palette.length < 192 ? palette.push(value) - 1 : missing;
}

function writeFrame(tape, frame, world, focus) {
  const { data, palette } = tape;
  const start = words * frame;
  tape.times[frame] = world.simTime;
  data[start] = world.openPasses;
  data.fill(0, start + 1 + gates.length, start + groups[0].base);
  for (const p of plants) {
    const growth = world.foliage?.[p.id] ?? RIPE;
    const phase = growth < THICKET ? 0 : !p.wood || growth < FLOWER ? 1 : growth < RIPE ? 2 : 3;
    data[start + p.word] |= phase << p.shift;
  }
  for (let i = 0; i < gates.length; i++) {
    const s = world.structures[i];
    data[start + 1 + i] = !s || s.obscured ? missing : s.destroyed ? 0 : Math.max(1, s.hp);
  }
  for (const { key, base, width, limit, columns } of groups) {
    const units = key === 'beams' ? world.structures : world[key];
    let count = 0;
    for (let i = (units?.length || 0) - 1; i >= 0 && count < limit; i--) {
      const u = units[i];
      if (u.dead || u.obscured || u.alive === false) continue;
      if (key === 'beams' && !(u.laserBeamTimer > 0)) continue;
      if (key !== 'mechs' && ((u.x ?? u.x2) - focus.x) ** 2 + ((u.y ?? u.y2) - focus.y) ** 2 > 1070 ** 2) continue;
      const at = start + base + 1 + width * count++;
      for (let j = 0; j < width; j++) data[at + j] = quantize(u, columns[j], i, palette);
    }
    data[start + base] = count;
  }
}

export class MatchReel {
  constructor(team) {
    this.team = team;
    this.data = new Int16Array((CLIP + LEAD) * words);
    this.times = new Float32Array(CLIP + LEAD);
    this.palette = [];
    this.previous = new Int32Array(HERO_ROSTER.length * 2);
    this.lastSeen = new Int32Array(this.previous.length);
    this.best = { score: 0 };
    this.focus = {};
    this.next = this.recorded = this.length = this.peak = 0;
  }

  // Called only with the render layer's already surveyed field. Compare
  // consecutive sightings only: a lost sightline isn't a killing blow.
  sample(field) {
    if (field.simTime < this.next || field.duelMode || field.practice || field.state !== 'playing') return;
    this.next = Math.max(this.next + .1, field.simTime + .05);
    const { focus, best, recorded } = this;
    focus.score = -1;
    for (const m of field.mechs) {
      if (m.dead) continue;
      const id = beastKey(m);
      const previous = this.previous[id], kills = m.kills || 0;
      let impact = 0;
      if (recorded && this.lastSeen[id] === recorded) {
        const loss = Math.max(0, (previous & 65535) - m.hp);
        impact = Math.min(30, loss * .6) + Math.max(0, kills - (previous >> 16)) * 39;
      }
      this.lastSeen[id] = recorded + 1;
      this.previous[id] = kills << 16 | Math.round(m.hp);
      rateClash(field, m, focus, field.cinema, impact);
    }
    if (focus.score < 0) {
      focus.x = best.x;
      focus.y = best.y;
    }
    const head = recorded % LEAD;
    if (focus.score > best.score && focus.score > 4) {
      Object.assign(best, focus);
      this.length = this.peak = Math.min(LEAD, recorded);
      for (let i = 0; i < this.peak; i++) this.copy(CLIP + (recorded - this.peak + i) % LEAD, i);
    }
    writeFrame(this, CLIP + head, field, focus);
    if (best.score && this.length <= this.peak + LEAD) this.copy(CLIP + head, this.length++);
    this.recorded++;
  }

  copy(src, dest) {
    this.data.copyWithin(dest * words, src * words, (src + 1) * words);
    this.times[dest] = this.times[src];
  }

  get ready() { return this.length > 1; }
}

// Only interpolate identities present on BOTH sides. Fog, deaths and
// portals are hard cuts. A projectile has no persistent id, so pair it
// only with a like shot directly ahead on its flight path.
function adjacent(data, section, at, next) {
  const { key, stable, width } = section;
  if (!stable && key !== 'barrageArrows' && key !== 'shockwaves') return at;
  for (let i = 0; i < data[next]; i++) {
    const b = next + 1 + i * width;
    if (stable) {
      if (data[at] !== data[b]) continue;
      const dx = data[b + 1] - data[at + 1], dy = data[b + 2] - data[at + 2];
      if (dx * dx + dy * dy < 144 ** 2) return b;
    } else if (key === 'barrageArrows') {
      if (data[at + 2] !== data[b + 2] || data[at + 4] !== data[b + 4] || data[at + 5] !== data[b + 5]) continue;
      const dx = data[b] - data[at], dy = data[b + 1] - data[at + 1];
      const angle = data[at + 2] / 100, x = Math.cos(angle), y = Math.sin(angle);
      if (dx * dx + dy * dy < 215 ** 2 && x * dx + y * dy > 0 && Math.abs(y * dx - x * dy) < 5) return b;
    } else if (key === 'shockwaves' && data[at] === data[b] && data[at + 1] === data[b + 1] &&
        data[at + 6] === data[b + 6] && data[b + 4] <= data[at + 4]) return b;
  }
  return at;
}

function readUnits(scene, section, frame, next, ratio) {
  const { key, base, width, columns, stable } = section;
  const { data, palette } = scene.reel;
  const pool = scene.pools[key], list = scene[key];
  list.length = data[frame + base];
  for (let i = 0; i < list.length; i++) {
    const at = frame + base + 1 + width * i;
    const id = stable ? data[at] & 65535 : i;
    const u = list[i] = pool[id] ??= {};
    const b = adjacent(data, section, at, next + base);
    for (let j = 0; j < width; j++) {
      const { name, scale } = columns[j];
      const value = data[at + j];
      if (value === missing && name !== 'serial') u[name] = undefined;
      else if (!scale) u[name] = palette[value];
      else {
        let v = value / scale;
        if (b !== at && data[b + j] !== missing) {
          const diff = data[b + j] / scale - v;
          if (name === 'angle') v += ratio * normalizeAngle(diff);
          else if (name === 'x' || name === 'y' || name === 'height' || name === 'radius' ||
                   name === 'alpha' || name === 'dashTimer' && diff < 0) v += ratio * diff;
        }
        u[name] = v;
      }
    }
    if (key === 'mechs') {
      u.id = id;
      u.team = id & 1;
      u.heroIdx = id >> 1;
      u.ownSkill = HERO_ROSTER[u.heroIdx].skill;
      u.dashMaxTimer = 1;
      u.shieldTimer = u.shieldCharges;
      for (let j = 0; j < lit.length; j++) u[lit[j]] = (u.lights >> j) & 1;
    } else if (key === 'beams') {
      Object.assign(scene.structures[u.index], u);
    } else if (key === 'neutrals' || key === 'minions') {
      u.alive = true;
      if (key === 'minions') {
        u.id = u.serial = id;
        u.kind = 'minion';
        u.r = u.ranged ? 15 : 19;
      }
    }
  }
}

export function memoryScene(reel) {
  const pilot = { team: reel.team, dead: true, id: -1, angle: 0 };
  const scene = {
    reel, presentation: 'memory', state: 'playing', simTime: reel.times[0], index: 0,
    pools: {}, structures: gates.map(s => ({ ...s })), weather: {},
    foliage: new Uint8Array(ARENA_BUSHES.length),
    bases: ARENA_BASES, bushes: ARENA_BUSHES, fountains: ARENA_FOUNTAINS, portals: ARENA_PORTALS,
    decoys: [], afterimages: [], particles: [], groundDecals: [], groundMarks: [], streams: [],
    pendingSpawns: [], swoops: [], getLocalMech: () => pilot, isMechStealthedFrom: () => false,
    getOwnerTeam: id => id & 1, camX: reel.best.x, camY: reel.best.y,
  };
  for (const { key } of groups) {
    scene[key] = [];
    scene.pools[key] = {};
  }
  scene.pools.neutrals = ARENA_WILDLIFE.map(c => ({ ...c, homeX: c.x, homeY: c.y }));
  return scene;
}

export function projectMemory(scene, dt, reduced) {
  const { reel } = scene;
  const { data, times, length, peak, best } = reel;
  const distance = Math.abs(scene.simTime - times[peak]);
  const intensity = reduced ? 0 : clamp((.52 - distance) / .34, 0, 1);
  scene.slow = intensity > .4;
  scene.simTime += dt * (1 - intensity * .64);
  if (scene.simTime > times[length - 1] + .1) return false;
  while (scene.index + 1 < length && times[scene.index + 1] <= scene.simTime) scene.index++;
  const a = scene.index, b = Math.min(a + 1, length - 1);
  const ratio = a === b ? 0 : (scene.simTime - times[a]) / (times[b] - times[a]);
  scene.elapsed = scene.simTime;
  scene.openPasses = data[a * words];
  for (const p of plants) {
    const phase = (data[a * words + p.word] >> p.shift) & (p.wood ? 3 : 1);
    scene.foliage[p.id] = phase === 0 ? 28 : !p.wood || phase === 3 ? RIPE : phase === 2 ? FLOWER : THICKET;
  }
  scene.obstacles = passObstacles(scene.openPasses);
  updateMatchWeather(scene.weather, scene.simTime);
  for (let i = 0; i < scene.structures.length; i++) {
    const s = scene.structures[i], hp = data[a * words + 1 + i];
    s.obscured = hp === missing;
    s.hp = s.obscured ? undefined : hp;
    s.destroyed = hp === 0;
    s.laserBeamTimer = 0;
  }
  for (const section of groups) readUnits(scene, section, a * words, b * words, ratio);

  // Follow the group around the recorded peak without cutting away to a
  // later fight. A motion-reduced showing stays on the original mark.
  let x = best.x, y = best.y, weight = 1;
  for (const m of scene.mechs) {
    const influence = Math.max(0, 1 - Math.hypot(m.x - best.x, m.y - best.y) / 800);
    x += m.x * influence;
    y += m.y * influence;
    weight += influence;
  }
  const blend = reduced ? 0 : dt ? 1 - Math.exp(-dt * 4) : 1;
  scene.camX += (x / weight - scene.camX) * blend;
  scene.camY += (y / weight - scene.camY) * blend;
  scene.camZoom = reduced ? .95 : clamp(best.zoom, .86, 1.21) + intensity * .15;
}
