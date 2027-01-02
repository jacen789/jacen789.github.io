import { ARENA_BASES, ARENA_BUSHES, ARENA_FOUNTAINS, ARENA_PORTALS, ARENA_TURRETS, ARENA_WILDLIFE,
  HERO_ROSTER, STONE_SOURCE } from '../core/constants.js';
import { getMechLength } from '../core/roster.js';
import { WILD_IMPACT_SECONDS } from '../core/wild-strike.js';
import { visibleCastTime } from '../core/beast-motion.js';
import { THICKET, FLOWER, RIPE } from '../core/reeds.js';
import { CUE_STYLES, TURNS, isFieldCue } from '../core/field-cues.js';
import { ease, rateClash } from '../core/director.js';
import { passObstacles } from '../core/mountain-passes.js';
import { updateMatchWeather } from '../core/river-weather.js';
import { projectileHeight } from '../core/valley.js';
import { clamp, normalizeAngle } from '../core/math.js';

// One five-second rolling lead and ONE winning sequence, including its
// peak and tail. No world references, input log, replay simulation or IO.
const LEAD = 50, CLIP = LEAD * 2 + 1;
const WILD_SEATS = 6, PROP_RANGE_SQ = 1070 ** 2;
const gates = [...ARENA_BASES, ...ARENA_TURRETS];
const lit = ['ghostTimer', 'frostTimer', 'frenzyTimer', 'hasteTimer', 'greedTimer',
  'voltStunTimer', 'spellbladeTimer', 'spawnProtectTimer', 'overlordBuffTimer',
  'woundTimer', 'tailReadyTimer', 'shellGuardTimer', 'shortGlide', 'overfly'];
const names = new Set(['style', 'kind', 'artId', 'color']);
const fractions = new Set(['alpha', 'angle', 'castAimAngle', 'attackAimAngle', 'dashTimer', 'spread',
  'castAnimTimer', 'hitFlashTimer', 'life', 'maxLife', 'delay', 'laserBeamTimer', 'fuse', 'maxFuse']);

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
  group('mechs', 10, 'beast x y angle lastSpeed hp maxHp powerLen castAnimTimer castAimAngle attackAimAngle dashTimer contact lights', true),
  group('minions', 14, 'serial x y march', true),
  group('neutrals', WILD_SEATS, 'index x y hp hitFlashTimer aimX aimY wildTime', true),
  group('shockwaves', 8, 'x y radius maxRadius alpha color style team'),
  group('barrageArrows', 8, 'x y angle height style ownerTeam shot color'),
  group('castFlares', 4, 'x y angle life maxLife kind color team heroIdx radius distance'),
  group('slashArcs', 3, 'x y angle radius spread life maxLife color swing'),
  group('zones', 6, 'x y areaRadius tell artId life maxLife'),
  group('blazeZones', 3, 'x y r ownerTeam fuse maxFuse'),
  group('vfxArcs', 3, 'x1 y1 x2 y2 style life maxLife color team'),
  group('streams', 4, 'x1 y1 x2 y2 areaRadius life remaining'),
  group('swoops', 2, 'x1 y1 x2 y2 ownerTeam width windup life maxLife'),
  group('beams', 2, 'index laserTargetX laserTargetY laserBeamTimer'),
];

const beastKey = m => m.heroIdx * 2 + m.team;
const missing = -32768;
// An attack already has one flag word. The low byte indexes the same
// finite palette as every other effect (zero means an unstyled strike).
const HEAVY = 1 << 8, PIERCING = 1 << 9, STONE = 1 << 10;
function paletteCode(palette, value) {
  if (value == null) return missing;
  const code = palette.indexOf(value);
  if (code >= 0) return code;
  // Only the game's finite spell and palette names, never player names.
  return palette.length < 192 ? palette.push(value) - 1 : missing;
}

// A visible attack occupies the spare nine bits of the marching word.
// 32 headings and 15 steps of reach reproduce its pose and contact,
// without following a victim or spending another slot in every frame.
function marchWord(u) {
  const flash = Math.max(0, Math.min(31, Math.round(u.flash * 100)));
  const word = u.team | (u.ranged ? 2 : 0) | (flash << 2);
  if (!flash || !Number.isFinite(u.hitX) || !Number.isFinite(u.hitY)) return word;
  const dx = u.hitX - u.x, dy = u.hitY - u.y;
  const heading = Math.round(Math.atan2(dy, dx) * 16 / Math.PI) & 31;
  const steps = clamp(Math.round(Math.hypot(dx, dy) / (u.ranged ? 20 : 6)), 1, 15);
  return word | (heading << 7) | (steps << 12);
}

function quantize(u, column, index, palette) {
  const { name, scale } = column;
  let value = u[name];
  switch (name) {
    case 'beast': return beastKey(u);
    case 'march': return marchWord(u);
    // Radius and side share a word. A ground tell is at most two
    // seconds, so its centiseconds fit beside the palette index.
    // These twelve saved words hold both teams' second channels.
    case 'areaRadius': return Math.round(u.radius) * 4 + ((u.team ?? -2) + 2);
    case 'tell': return Math.max(0, paletteCode(palette, u.kind) + 1) |
      (Math.round((u.delay || 0) * 100) << 8);
    case 'shot': return Math.max(0, paletteCode(palette, u.aaHero) + 1) |
      (u.empowered ? HEAVY : 0) | (u.ownerIdx === STONE_SOURCE ? STONE : 0);
    case 'swing': return Math.max(0, paletteCode(palette, u.style) + 1) |
      (u.empowered ? HEAVY : 0) | (u.wallPierce ? PIERCING : 0);
    case 'team': if (u.kind === 'contact') value = u.ownerTeam; break;
    case 'heroIdx': if (u.kind === 'contact') value = u.aaHeroIdx | (u.empowered ? HEAVY : 0); break;
    case 'alpha': if (u.maxAlpha) value /= u.maxAlpha; break;
    case 'powerLen': return getMechLength(u);
    case 'index': return index;
    // A pending cast must not round down to a fired shot.
    case 'windup': return u.fired ? 0 : Math.max(1, Math.round(u.windup * 100));
    case 'height': return projectileHeight(u);
    case 'angle': value ??= Math.atan2(u.dirY, u.dirX); break;
    // Six bits each for the two short contact clocks (16 and 24 cs)
    // and three for shield layers. Spend the saved words on wild shots.
    case 'contact': return Math.min(63, Math.round((u.attackAnimTimer || 0) * 100)) |
      (Math.min(63, Math.round((u.hitFlashTimer || 0) * 100)) << 6) |
      ((u.shieldTimer > 0 ? Math.min(7, u.shieldCharges || 1) : 0) << 12);
    case 'aimX': value = u.strike?.x; break;
    case 'aimY': value = u.strike?.y; break;
    case 'wildTime': {
      // No coordinates on a radial tell. A positive value is always
      // pending, even at a fraction of a tick before contact.
      if (!u.strike && !(u.aoeWindup > 0 || u.aoeFlashTimer > 0)) return missing;
      const clock = u.strike?.remaining ?? (u.aoeWindup || -u.aoeFlashTimer);
      const ticks = Math.round(clock * 100);
      return clock > 0 ? Math.max(1, ticks) : ticks;
    }
    case 'castAnimTimer': value = visibleCastTime(u); break;
    case 'dashTimer': value = u.dashTimer > 0 ? u.dashTimer / u.dashMaxTimer : 0; break;
    case 'lights': {
      let bits = 0;
      for (let i = 0; i < lit.length; i++) if (u[lit[i]] > 0) bits |= 1 << i;
      return bits;
    }
  }
  if (value == null) return missing;
  return scale ? Math.round(value * scale) : paletteCode(palette, value);
}

// Spend one of the existing three stroke slots on the actual contact.
// Array order is not importance: a cosmetic arc may have been added last.
function leadStroke(units, focus) {
  let found = -1, rank = 0;
  for (let i = 0; i < units?.length; i++) {
    const u = units[i];
    if (!isFieldCue(u) || (u.x2 - focus.x) ** 2 + (u.y2 - focus.y) ** 2 > 620 ** 2) continue;
    const kind = u.turn || u.style;
    // Two impacts of the same type can happen at opposite ends of the
    // skirmish. Protect the selected coordinates even if the list grew.
    if (kind === focus.turn && Math.abs(u.x2 - focus.x - focus.dx * .5) < 1 &&
        Math.abs(u.y2 - focus.y - focus.dy * .5) < 1) return i;
    const value = TURNS[kind].weight;
    if (value > rank) { found = i; rank = value; }
  }
  return found;
}

// A small trace in a quiet corner cannot beat a duel. For a genuine
// reversal, score witnesses and peril around the impact itself, never
// borrow a kill or a crowd from a separate fight on the far bank.
function frameTurn(field, focus) {
  const battleX = focus.x, battleY = focus.y;
  for (const arc of field.vfxArcs || []) {
    if (!isFieldCue(arc) || arc.maxLife - arc.life > .23) continue;
    const kind = arc.turn || arc.style, turn = TURNS[kind];
    const { x1, y1, x2, y2 } = arc;
    let bodies = 0, sides = 0, active = 0, peril = false;
    for (const m of field.mechs) {
      if (m.dead || (m.x - x2) ** 2 + (m.y - y2) ** 2 > 440 ** 2) continue;
      bodies++;
      sides |= 1 << m.team;
      if (m.combatDelay > 0 || m.castAnimTimer > 0) active++;
      if (m.hp < m.maxHp * .32) peril = true;
    }
    const local = focus.battle > 4 && (battleX - x2) ** 2 + (battleY - y2) ** 2 < 330 ** 2;
    if (!bodies || (!turn.line && (!local || !active || sides !== 3))) continue;
    const tension = (peril ? 19 : 0) + Math.min(4, active) * 5 + (sides === 3 ? 12 : 0);
    const score = turn.line ? turn.weight * 2 + tension
      : focus.battle + turn.weight + (peril ? 6 : 0);
    if (score <= focus.score) continue;
    focus.score = score;
    focus.turn = kind;
    focus.x = (x1 + x2) * .5;
    focus.y = (y1 + y2) * .5;
    focus.dx = x2 - x1;
    focus.dy = y2 - y1;
    focus.zoom = bodies > 4 ? .86 : bodies > 2 ? .98 : 1.1;
  }
}

// Fixed camp order puts idle fish and young last on the map. Reserve
// space first for visible strikes, then for the closest other animals.
// Keep the map indices so the same animal interpolates between seats.
function chooseCamps(tape, units, focus) {
  const { camps, distances } = tape;
  let count = 0;
  for (let i = 0; i < units?.length; i++) {
    const c = units[i];
    if (c.obscured || !c.alive) continue;
    let d = (c.x - focus.x) ** 2 + (c.y - focus.y) ** 2;
    if (d > PROP_RANGE_SQ) continue;
    if (c.strike || c.aoeWindup > 0 || c.aoeFlashTimer > 0) d -= PROP_RANGE_SQ;
    if (count === WILD_SEATS && d >= distances[count - 1]) continue;
    let at = Math.min(count, WILD_SEATS - 1);
    while (at && d < distances[at - 1]) {
      camps[at] = camps[at - 1];
      distances[at] = distances[at - 1];
      at--;
    }
    camps[at] = i;
    distances[at] = d;
    if (count < WILD_SEATS) count++;
  }
  return count;
}

function writeFrame(tape, frame, world, focus) {
  const { data, palette } = tape;
  const start = words * frame;
  tape.times[frame] = world.simTime;
  data[start] = world.openPasses | (world.dryBanks << 8);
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
    const first = key === 'vfxArcs' ? leadStroke(units, focus) : -1;
    let count = 0;
    // Save the chosen stroke first, then the newest remaining ones.
    const wild = key === 'neutrals';
    const last = wild ? chooseCamps(tape, units, focus) - 1 : (units?.length || 0) - 1;
    for (let cursor = first < 0 ? last : last + 1; cursor >= 0 && count < limit; cursor--) {
      if (cursor === first) continue;
      const i = wild ? tape.camps[cursor] : cursor > last ? first : cursor;
      const u = units[i];
      if (u.dead || u.obscured || u.alive === false) continue;
      if (key === 'beams' && !(u.laserBeamTimer > 0)) continue;
      if (!wild && key !== 'mechs' && ((u.x ?? u.x2) - focus.x) ** 2 + ((u.y ?? u.y2) - focus.y) ** 2 > PROP_RANGE_SQ) continue;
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
    this.palette = CUE_STYLES.slice();
    this.camps = new Uint8Array(WILD_SEATS);
    this.distances = new Float32Array(WILD_SEATS);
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
    focus.turn = null;
    focus.dx = focus.dy = 0;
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
    focus.battle = focus.score;
    if (field.vfxArcs?.length) frameTurn(field, focus);
    const head = recorded % LEAD;
    if (focus.score > best.score && focus.score > 4) {
      Object.assign(best, focus);
      this.length = this.peak = Math.min(LEAD, recorded);
      for (let i = 0; i < this.peak; i++) this.copy(CLIP + (recorded - this.peak + i) % LEAD, i);
    }
    writeFrame(this, CLIP + head, field, focus);
    if (best.score && this.length <= this.peak + LEAD) {
      // If a larger fight starts elsewhere, keep local props in the
      // winning tail without overwriting the next candidate's lead.
      if (best.turn && (focus.x - best.x) ** 2 + (focus.y - best.y) ** 2 > 390 ** 2) {
        writeFrame(this, this.length++, field, best);
      } else this.copy(CLIP + head, this.length++);
    }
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
  if (!stable && key !== 'barrageArrows' && key !== 'shockwaves' && key !== 'streams') return at;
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
    } else if (key === 'streams') {
      // Two branches can share the source and colour. A live crest
      // only advances along its own ray, never across to its sibling.
      if (data[at] !== data[b] || data[at + 1] !== data[b + 1] ||
          data[at + 4] !== data[b + 4] || data[at + 5] < data[b + 5]) continue;
      const x = data[at + 2] - data[at], y = data[at + 3] - data[at + 1];
      const dx = data[b + 2] - data[at + 2], dy = data[b + 3] - data[at + 3];
      if (dx * dx + dy * dy < 215 ** 2 && x * dx + y * dy >= 0 &&
          Math.abs(x * dy - y * dx) <= 2 * (Math.abs(x) + Math.abs(y) + Math.abs(dx) + Math.abs(dy))) return b;
    } else if (key === 'shockwaves' && data[at] === data[b] && data[at + 1] === data[b + 1] &&
        data[at + 6] === data[b + 6] && data[b + 4] <= data[at + 4]) return b;
  }
  return at;
}

function readUnits(scene, section, frame, next, ratio) {
  const { key, base, width, columns, stable } = section;
  const { data, palette } = scene.reel;
  const pool = scene.pools[key], list = scene[key];
  // Run down only a sampled effect's own clock. Never pair it with the
  // next occupant of this slot, or anticipate an unseen incoming strike.
  const age = Math.max(0, scene.simTime - scene.reel.times[frame / words]);
  list.length = 0;
  const count = data[frame + base];
  for (let i = 0; i < count; i++) {
    const at = frame + base + 1 + width * i;
    const id = stable ? data[at] & 65535 : i;
    const u = pool[id] ??= {};
    const b = adjacent(data, section, at, next + base);
    for (let j = 0; j < width; j++) {
      const { name, scale } = columns[j];
      const value = data[at + j];
      if (value === missing && name !== 'serial') u[name] = name === 'color' ? '#fff0bb' : undefined;
      else if (!scale) u[name] = palette[value];
      else {
        let v = value / scale;
        if (b !== at && data[b + j] !== missing) {
          const diff = data[b + j] / scale - v;
          if (name === 'angle') v += ratio * normalizeAngle(diff);
          else if (name === 'x' || name === 'y' || name === 'x2' || name === 'y2' || name === 'height' || name === 'radius' ||
                   name === 'alpha' || name === 'dashTimer' && diff < 0) v += ratio * diff;
        }
        u[name] = v;
      }
    }
    if (key === 'streams' || key === 'zones') {
      u.radius = u.areaRadius >>> 2;
      u.team = (u.areaRadius & 3) ? (u.areaRadius & 3) - 2 : undefined;
      if (key === 'zones') {
        u.kind = palette[(u.tell & 255) - 1];
        u.delay = ((u.tell >>> 8) & 255) / 100;
      }
    } else if (key === 'vfxArcs' || key === 'slashArcs' || key === 'castFlares') {
      u.life -= age;
      if (u.life < 0) continue;
      if (key === 'slashArcs') {
        u.style = palette[(u.swing & 255) - 1];
        u.empowered = !!(u.swing & HEAVY);
        u.wallPierce = !!(u.swing & PIERCING);
      } else if (u.kind === 'contact') {
        u.aaHeroIdx = u.heroIdx & 255;
        u.aaHero = HERO_ROSTER[u.aaHeroIdx]?.skill;
        u.ownerTeam = u.team;
        u.empowered = !!(u.heroIdx & HEAVY);
      }
    } else if (key === 'barrageArrows') {
      u.aaHero = palette[(u.shot & 255) - 1];
      u.empowered = !!(u.shot & HEAVY);
      u.ownerIdx = u.shot & STONE ? STONE_SOURCE : undefined;
    } else if (key === 'swoops') {
      u.fired = u.windup === 0;
      if (u.fired) {
        u.life -= age;
        if (u.life < 0) continue;
      } else u.windup = Math.max(.001, u.windup / 100 - age);
    } else if (key === 'mechs') {
      // Feet, muzzle and hit flash share the effect's clock. A later
      // snapshot may start a new attack and must never start it early.
      u.castAnimTimer = Math.max(0, (u.castAnimTimer || 0) - age);
      u.attackAnimTimer = Math.max(0, (u.contact & 63) / 100 - age);
      u.hitFlashTimer = Math.max(0, ((u.contact >> 6) & 63) / 100 - age);
      u.shieldCharges = u.contact >> 12;
      u.id = id;
      u.team = id & 1;
      u.heroIdx = id >> 1;
      u.ownSkill = HERO_ROSTER[u.heroIdx].skill;
      u.dashMaxTimer = 1;
      u.shieldTimer = u.shieldCharges;
      for (let j = 0; j < lit.length; j++) u[lit[j]] = (u.lights >> j) & 1;
    } else if (key === 'beams') {
      u.laserBeamTimer = Math.max(0, u.laserBeamTimer - age);
      Object.assign(scene.structures[u.index], u);
    } else if (key === 'neutrals') {
      u.alive = true;
      u.hitFlashTimer = Math.max(0, (u.hitFlashTimer || 0) - age);
      u.aoeWindup = u.aoeFlashTimer = 0;
      u.strike = null;
      if (u.wildTime != null) {
        const left = u.wildTime / 100;
        // Hold the last instant of a tell until we actually see its
        // release. A shove, dry bank or loss of sight may cancel it.
        if (u.aimX != null) {
          const remaining = left > 0 ? Math.max(.001, left - age) : left - age;
          if (remaining > -WILD_IMPACT_SECONDS) {
            u.strike = u.lock;
            u.lock.x = u.aimX;
            u.lock.y = u.aimY;
            u.lock.remaining = remaining;
          }
        } else if (left > 0) u.aoeWindup = Math.max(.001, left - age);
        else u.aoeFlashTimer = Math.max(0, -left - age);
      }
    } else if (key === 'minions') {
      u.alive = true;
      u.id = u.serial = id;
      u.kind = 'minion';
      u.ranged = !!(u.march & 2);
      u.team = u.march & 1;
      u.flash = Math.max(0, ((u.march >> 2) & 31) / 100 - age);
      const steps = (u.march >> 12) & 15;
      if (steps && u.flash > 0) {
        const angle = ((u.march >> 7) & 31) * Math.PI / 16;
        const distance = steps * (u.ranged ? 20 : 6);
        u.hitX = u.x + Math.cos(angle) * distance;
        u.hitY = u.y + Math.sin(angle) * distance;
      } else u.hitX = u.hitY = undefined;
      u.r = u.ranged ? 15 : 19;
    }
    list.push(u);
  }
}

// Look for the recorded plume at the first endpoint, once on opening.
// An inference about a kill cannot fill a missing shot or recover fog.
function mistLead(scene) {
  const { best, peak, times } = scene.reel;
  const x = best.x - best.dx / 2, y = best.y - best.dy / 2;
  const section = groups.find(g => g.key === 'zones');
  for (let i = 0; i < peak; i++) {
    const before = times[peak] - times[i];
    if (before > 3.2) continue;
    // Don't flash a line if there is no readable beat before contact.
    if (before < 1.6) break;
    readUnits(scene, section, i * words, i * words, 0);
    for (const z of scene.zones) {
      if (z.kind === 'steam' && (x - z.x) ** 2 + (y - z.y) ** 2 <= (z.radius + 2) ** 2) {
        return before;
      }
    }
  }
  return null;
}

export function memoryScene(reel) {
  const pilot = { team: reel.team, dead: true, id: -1, angle: 0 };
  const scene = {
    reel, presentation: 'memory', state: 'playing', simTime: reel.times[0], index: 0,
    pools: {}, structures: gates.map(s => ({ ...s })), weather: {},
    foliage: new Uint8Array(ARENA_BUSHES.length),
    bases: ARENA_BASES, bushes: ARENA_BUSHES, fountains: ARENA_FOUNTAINS, portals: ARENA_PORTALS,
    decoys: [], afterimages: [], particles: [], groundDecals: [], groundMarks: [],
    pendingSpawns: [], getLocalMech: () => pilot, isMechStealthedFrom: () => false,
    getOwnerTeam: id => id & 1, camX: reel.best.x, camY: reel.best.y,
  };
  for (const { key } of groups) {
    scene[key] = [];
    scene.pools[key] = {};
  }
  scene.pools.neutrals = ARENA_WILDLIFE.map(c => ({ ...c, homeX: c.x, homeY: c.y, lock: {} }));
  scene.plume = reel.best.turn === 'reversal' ? mistLead(scene) : 0;
  scene.zones.length = 0;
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
  scene.openPasses = data[a * words] & 255;
  scene.dryBanks = data[a * words] >>> 8;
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
  const story = TURNS[best.turn];
  if (story) {
    const age = scene.simTime - times[peak];
    // No subtitle on contact. Give the image and its sound a clean
    // beat, then let the second line recede before returning to play.
    const lead = Math.max(0, (scene.plume || 0) - 1.42);
    const begin = scene.plume || 2.8;
    const end = scene.plume ? Math.max(.5, begin - 1.6) : .67;
    scene.caption = scene.plume != null && age >= -begin && age < -end ? story.lead :
      age >= .18 && age < 1.88 ? story.result : '';
    const pan = (ease(clamp((age + 1.42 + lead) / (2.2 + lead), 0, 1)) - .5) * .68;
    const hold = 4 * clamp((3.4 - Math.max(age, -age - lead)) / 1.8, 0, 1);
    x += (best.x + pan * best.dx) * hold;
    y += (best.y + pan * best.dy) * hold;
    weight += hold;
  }
  const blend = reduced ? 0 : dt ? 1 - Math.exp(-dt * 4) : 1;
  scene.camX += (x / weight - scene.camX) * blend;
  scene.camY += (y / weight - scene.camY) * blend;
  scene.camZoom = reduced ? .95 : clamp(best.zoom, .86, 1.21) + intensity * .15;
}
