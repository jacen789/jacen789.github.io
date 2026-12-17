import { CORE_MODULES, ROLE_BASIC_ATTACK } from '../core/constants.js';
import { SimulationWorld } from './world.js';
import { damageSnake, healSnake } from './combat.js';
import { damageStructure, getTeamBase, getTeamTurret } from './objectives.js';
import { findNavNextWaypoint } from './nav-graph.js';
import { deployInLane, isSnakeIntangible } from './unit.js';

export const MISSIONS = [
  { name: '破晓峡谷', description: '先攻下守护塔，再击破水晶。', tower: 720, crystal: 1360, counter: 4, salvo: 360 },
  { name: '风暴前线', description: '每三步一场风暴，留好护盾。', tower: 880, crystal: 1690, counter: 3, salvo: 540 },
  { name: '钢铁要塞', description: '敌方建筑有重甲，星爆能破甲。', tower: 1060, crystal: 1980, counter: 4, salvo: 700, armor: true },
];

export const ORDERS = ['advance', 'burst', 'guard'];
const STEP = 1 / 30;
const TICKS = 84;
const distance = (a, b) => Math.hypot(b.x - a.x, b.y - a.y);
const ready = unit => !unit.dead && unit.hp > 0;

// Mulberry32 for the simulation only. The renderer, audio and cosmetic effects
// can sample Math.random freely without changing a replayed decision.
function seededRandom(seed) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ seed >>> 15, 1 | seed);
    t ^= t + Math.imul(t ^ t >>> 7, 61 | t);
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}

// Command matches have an independent world. They use the arena's real hero
// kits, tower targeting and collisions but never touch ranked or network state.
export class CommandBattle {
  constructor({ mission = 0, heroIdx, team, coreMod, seed = Math.floor(Math.random() * 4294967296) } = {}) {
    this.mission = MISSIONS[mission] ? mission : 0;
    this.rules = MISSIONS[this.mission];
    this.seed = seed >>> 0;
    this.history = [];
    const world = this.world = new SimulationWorld({ random: seededRandom(this.seed) });
    const hero = world.startSolo({ heroIdx, team, coreMod, aiEnabled: true });
    this.team = hero.team;
    this.hero = hero;
    this.away = getTeamBase(world, 1 - this.team);
    this.home = getTeamBase(world, this.team);
    this.enemyTower = getTeamTurret(world, 1 - this.team);
    this.ownTower = getTeamTurret(world, this.team);
    this.turn = 0;
    this.charge = 0;
    this.guardReady = 0;
    this.blocked = 0;
    this.bursts = 0;
    this.order = null;
    this.ticks = 0;
    this.accumulator = 0;
    this.phase = 'ready';
    this.upgrade = null;
    this.feedback = '';
    this.fx = [];
    this.squad = world.snakes.filter(s => s.team === this.team);
    this.rivals = world.snakes.filter(s => s.team !== this.team);
    this.slots = new Map();
    this.fallen = new Set();

    // Start at the front rather than spending the first decisions in transit.
    // Each pilot keeps a distinct lane, even after a return from the fountain.
    for (const side of [this.squad, this.rivals]) {
      side.sort((a, b) => ROLE_BASIC_ATTACK[a.role].range - ROLE_BASIC_ATTACK[b.role].range);
      side.forEach((unit, i) => {
        this.slots.set(unit, [-64, 64, 0, -140, 140][i]);
        this.deploy(unit, i < 2 ? 235 : i === 2 ? 145 : 80);
      });
    }
    for (const structure of world.structures) {
      const isEnemy = structure.team !== this.team;
      const hp = structure.kind === 'base' ? this.rules.crystal : this.rules.tower;
      structure.hp = structure.maxHp = isEnemy ? hp : structure.maxHp;
      structure.regenRate = 0;
      structure.armored = isEnemy && Boolean(this.rules.armor);
    }
    // No side camps on a two-objective introductory battlefield.
    world.neutrals = [];
    world.portals = [];
    world._meteorTimer = Infinity;
    world._worldMaintainCd = Infinity;
    world.energyOrbs = [];
    world.boostRings = [];
    world.bushes = [];
  }

  get target() { return this.enemyTower.destroyed ? this.away : this.enemyTower; }
  get defended() { return this.ownTower.destroyed ? this.home : this.ownTower; }
  get targetName() { return this.enemyTower.destroyed ? '水晶' : '守护塔'; }
  get stormIn() {
    return Math.max(1, Math.min(this.rules.counter - this.turn % this.rules.counter, 19 - this.turn));
  }
  get incoming() { return this.stormIn === 1; }
  get canGuard() { return this.turn >= this.guardReady; }
  get canBurst() { return this.charge >= 2; }
  get burstPower() { return this.upgrade === 'power' ? 540 : 360; }
  get burstFinishesTarget() {
    // The command map has no temporary damage pickups. Starburst strips
    // armor before it hits, so only the chosen module modifies its power.
    return this.canBurst && this.target.hp <= Math.round(this.burstPower * (CORE_MODULES[this.hero.coreMod]?.dmgMult || 1));
  }
  get progress() { return this.ticks / TICKS; }
  get inReach() {
    return this.squad.some(s => ready(s) && distance(s, this.target) <= 570);
  }
  get recommendation() {
    if (this.target === this.away && this.burstFinishesTarget) return 'burst';
    if (this.incoming && this.canGuard) return 'guard';
    if (this.canBurst) return 'burst';
    if (this.canGuard && this.stormIn > 2 &&
        this.squad.filter(s => ready(s) && s.hp < s.maxHp * .45).length >= 2) return 'guard';
    return 'advance';
  }

  deploy(s, offset) {
    const anchor = getTeamTurret(this.world, s.team);
    const origin = anchor.destroyed ? getTeamBase(this.world, s.team) : anchor;
    deployInLane(s, origin, offset, this.slots.get(s));
  }

  // Retain the combat AI for aiming and skills. An order owns movement and
  // objective priority, so the squad does not go off to chase jungle camps.
  direct(s, plan) {
    const ours = s.team === this.team;
    const target = ours ? this.target : this.defended;
    const cfg = ROLE_BASIC_ATTACK[s.role];
    const range = cfg.range + target.r;
    const d = distance(s, target);
    const lane = this.slots.get(s) || 0;
    const dir = s.team === 0 ? 1 : -1;
    const spread = cfg.melee ? .4 : 1;
    const goalX = target.x + dir * lane * spread * Math.SQRT1_2;
    const goalY = target.y + dir * lane * spread * Math.SQRT1_2;
    const guard = ours && this.order === 'guard';
    const opponents = ours ? this.rivals : this.squad;
    let threat = null, nearest = cfg.range + 74;
    for (const other of opponents) {
      if (isSnakeIntangible(other)) continue;
      const gap = distance(other, s);
      if (gap < nearest) { threat = other; nearest = gap; }
    }
    if (threat && (guard || !ours || d >= range)) {
      plan.angle = Math.atan2(threat.y - s.y, threat.x - s.x);
      plan.throttle = guard || nearest < cfg.range * .78 ? 0 : .9;
      if (nearest < cfg.range) {
        plan.attack = true;
        plan.attackAim = null;
      }
      return;
    }
    plan.angle = findNavNextWaypoint(s.x, s.y, goalX, goalY, this.world.obstacles).angle;
    plan.throttle = d < range - 24 || guard ? 0 : 1;
    if (d < range - 6 && !guard && (!plan.attack || (ours && this.order === 'advance'))) {
      plan.attack = true;
      plan.attackAim = Math.atan2(target.y - s.y, target.x - s.x);
    }
  }

  choose(order) {
    if (this.phase !== 'ready' || !ORDERS.includes(order)) return false;
    if ((order === 'burst' && !this.canBurst) || (order === 'guard' && !this.canGuard)) return false;
    this.history.push(order);
    this.order = order;
    this.counter = this.incoming;
    this.turn++;
    this.ticks = 0;
    this.accumulator = 0;
    this.phase = 'moving';
    this.feedback = '';
    this.before = { target: this.target, hp: this.target.hp };
    this.charge = order === 'burst' ? 0 : Math.min(2, this.charge + 1);
    if (order === 'burst') this.bursts++;
    if (order === 'guard') {
      this.guardReady = this.turn + 1;
      this.protect();
    }
    if (this.upgrade === 'repair') this.repair(22);
    return true;
  }

  enhance(choice) {
    if (this.phase !== 'upgrade' || !['power', 'repair'].includes(choice)) return false;
    this.history.push(choice);
    this.upgrade = choice;
    if (choice === 'repair') this.repair(60);
    this.feedback = choice === 'power' ? '星爆已强化' : '每一步都能恢复生命';
    this.phase = 'ready';
    return true;
  }

  repair(amount) {
    for (const s of this.squad) {
      if (ready(s)) healSnake(this.world, s, amount, '#55e2bd', this.hero);
    }
  }

  protect() {
    this.repair(65);
    for (const s of this.squad) {
      if (!ready(s)) continue;
      s.shieldTimer = Math.max(3, s.shieldTimer || 0);
      s.shieldCharges = Math.max(2, s.shieldCharges || 0);
      this.world.addShockwave(s.x, s.y, 118, '#58e5ce');
    }
    this.world.pushSound('heal');
  }

  strike() {
    const world = this.world;
    const focus = this.target;
    if (focus !== this.before.target || focus.destroyed) return;
    const burst = this.order === 'burst';
    const power = this.upgrade === 'power';
    const allies = this.squad.filter(ready);
    const front = allies.sort((a, b) => distance(a, focus) - distance(b, focus))[0] || this.defended;
    if (burst) {
      focus.armored = false;
      const rivals = this.rivals.filter(ready);
      for (const s of rivals) {
        if (distance(s, front) > 720 && distance(s, focus) > 500) continue;
        damageSnake(world, s, power ? 87 : 63, this.hero.id, '星爆', { ignoreBurstCap: true, bypassShield: true });
        world.addVfxArc(front.x, front.y, s.x, s.y, '#ffdc7a', 'lightning', .4);
        world.addShockwave(s.x, s.y, 140, '#ffcc65');
      }
    }
    if (!burst && (!allies.length || distance(front, focus) > 570)) return;
    // Starburst can reach the marked objective even during a regroup.
    const dmg = burst ? this.burstPower : 80 + 9 * allies.length;
    const color = burst ? '#ffcd66' : '#9cdcff';
    world.addVfxArc(front.x, front.y, focus.x, focus.y, color, 'lightning', .48);
    world.addShockwave(focus.x, focus.y, burst ? 340 : 175, color);
    world.spawnBurst(focus.x, focus.y, color, burst ? 34 : 14);
    damageStructure(world, focus, dmg, this.hero.id);
    this.fx.push({ x: focus.x, y: focus.y, type: burst ? 'burst' : 'advance', start: world.simTime });
  }

  retaliate() {
    const world = this.world;
    const target = this.defended;
    if (this.order === 'guard') {
      this.blocked++;
      world.addShockwave(target.x, target.y, 440, '#59edc5');
      return;
    }
    for (const s of this.squad) {
      if (!ready(s)) continue;
      damageSnake(world, s, 46 + this.mission * 9, null, '风暴', { ownerTeam: 1 - this.team, ignoreBurstCap: true });
      world.addShockwave(s.x, s.y, 130, '#ff7567');
    }
    const damage = this.rules.salvo + Math.max(0, this.turn - 14) * 140;
    world.addShockwave(target.x, target.y, 320, '#ff695f');
    damageStructure(world, target, damage, null, { ownerTeam: 1 - this.team });
  }

  // A slow device runs the same number of simulation steps for each order.
  // Time spent thinking never accrues towards the next one.
  advance(dt) {
    if (this.phase !== 'moving') return;
    this.accumulator += Math.min(.15, dt);
    while (this.accumulator + 1e-9 >= STEP && this.phase === 'moving') {
      this.accumulator -= STEP;
      this.tick();
    }
  }

  tick() {
    const world = this.world;
    this.ticks++;
    if (this.ticks === 11 && this.order === 'burst') this.strike();
    if (this.ticks === 24 && this.counter) this.retaliate();
    if (this.ticks === 52 && this.order === 'advance') this.strike();
    if (world.state === 'playing') world.simulate(STEP, this);
    for (const s of world.snakes) {
      if (s.dead) {
        this.fallen.add(s);
        s.respawnTimer = Math.min(s.respawnTimer, s.team === this.team ? 3.2 : 4.5);
      } else if (this.fallen.delete(s)) {
        this.deploy(s, 120);
      }
    }
    if (world.state === 'gameover') {
      this.phase = world.gameoverVictory ? 'won' : 'lost';
      return;
    }
    // Destroying a tower should not silently cancel an announced storm.
    if (this.ticks >= TICKS || (this.before.target.destroyed && (!this.counter || this.ticks >= 24))) {
      const dealt = Math.round(this.before.hp - this.before.target.hp);
      if (this.before.target.destroyed) {
        this.phase = 'upgrade';
        this.feedback = '守护塔已攻下';
      } else {
        this.phase = 'ready';
        this.feedback = this.order === 'guard' ? (this.counter ? '成功挡住风暴' : '全队已获保护')
          : dealt > 0 ? '敌方' + this.targetName + ' −' + dealt : '队伍已推进';
      }
      this.fx.length = 0;
    }
  }
}
