import { isOnWater } from '../core/valley.js';
import { practiceVariants } from './combo-variants.js';
import { castPracticeSkill } from './practice.js';
import { stepExample, tap } from './lesson-scenes.js';

const hasLanded = pilot => !(pilot.dashTimer > 0);
const inFlight = pilot => pilot.landing?.skill.id === 'pulse_e';
const arrowInReach = (pilot, world) => world.practice.exchange.rival.role === 'warrior' ||
  world.barrageArrows.some(a => a.ownerTeam !== pilot.team && Math.hypot(a.x - pilot.x, a.y - pilot.y) < 260);
const recipes = {
  frenzy: [
    tap('J', '引对手还击'), tap('E', '来箭时展羽', .24, arrowInReach), tap('Q', '护送伤员', .32),
  ],
  sniper: [
    tap('E', '爪印封路'), tap('Q', '飞翎减速', .23), tap('J', '补一发钩羽', .4), tap('F', '扑向慢敌', .22),
  ],
  shield: [
    tap('E', '先开甲盾'), tap('Q', '顶向对手', .25), tap('J', '趁近身横扫', .31, hasLanded), tap('F', '反震护身', .25),
  ],
  ghost: [
    tap('E', '五尾在身前交会'), tap('F', '开大准备穿身', .45), tap('Q', '穿过对手', .2), tap('J', '回头追击', .25, hasLanded),
  ],
  frost: [
    tap('Q', '向前引水'), tap('J', '水到时补一击', .35), tap('E', '借水推远', .32),
  ],
  blaze: [
    tap('E', '横排布火'), tap('Q', '双翎点燃足火', .18), tap('J', '爆开后追击', .4),
  ],
  pulse: [
    tap('E', '跃向对手'), tap('Q', '落地前击鼓', .21, inFlight),
  ],
  decoy: [
    tap('F', '放出两只狐影'), tap('E', '趁狐影还在拉回', .2), tap('Q', '穿身留影', .3), tap('J', '回头补一击', .24, hasLanded),
  ],
  barrage: [
    // Both side arrows can miss a few frames after the landing push.
    tap('E', '从岸边跃近'), tap('Q', '飞近，在空中射', .26), tap('J', '落地接普攻', .26, hasLanded), tap('F', '飞鳞追射', .28),
  ],
  greed: [
    tap('Q', '唱退追兵'), tap('E', '接唱疗伤', .34), tap('F', '留在伤员身边', .31),
  ],
  stone: [
    tap('Q', '向对手投石'), tap('E', '石滩成形再跳', .38), tap('J', '落地补一击', .36, hasLanded),
  ],
  quill: [
    tap('Q', '让背毫穿过去'), tap('F', '收回地上的刺', .24), tap('J', '等回刺时补射', .4),
  ],
  venom: [
    tap('Q', '先铺毒泽'), tap('E', '入水再拉近', .3), tap('F', '九首沿水咬', .34),
  ],
  drought: [
    tap('E', '蒸干水面'), tap('Q', '双身扫干地', .33), tap('F', '封住退路', .29),
  ],
  warden: [
    tap('Q', '虎爪钩回'), tap('J', '贴身补一爪', .32), tap('F', '立门推开', .22),
  ],
  flood: [
    tap('E', '引水聚敌'), tap('J', '靠近后补一击', .5), tap('Q', '踏水顶角', .18), tap('F', '顺流冲走', .3, hasLanded),
  ],
  coil: [
    tap('Q', '停半秒再钩', .5, pilot => pilot.tailReadyTimer > 0), tap('J', '近身补一击', .34),
    tap('F', '甩尾困住', .19), tap('J', '收尾前再打', .56),
  ],
  hunt: [
    tap('Q', '先扑近身'), tap('J', '落地再咬', .28, hasLanded), tap('J', '再咬一次', .46),
    tap('F', '贴身追扑', .14), tap('J', '落地接虎齿', .38, hasLanded),
  ],
  dance: [
    tap('Q', '跳到伤员身边'), tap('F', '落脚起舞', .34, hasLanded), tap('Q', '金羽合拢再跳', 1), tap('E', '振羽护住队友', .32, hasLanded),
  ],
  longevity: [
    tap('E', '先给伤员延年'), tap('Q', '奔向伤员', .34), tap('F', '靠近后群疗', .45, hasLanded),
  ],
};

const riverDrum = [
  tap('E', '跳到陆吾身前'), tap('Q', '落地前合鼓破盾', .21, inFlight),
  tap('F', '看雷能否传到后排', .55, hasLanded),
];

export function comboSteps(skill, round) {
  return round?.lesson?.steps ?? (round?.rear ? riverDrum : recipes[skill]);
}

export function comboKeys(skill, round) {
  return comboSteps(skill, round).map(step => step.key).join(' → ');
}

// Read only successful releases. A queued press may fire several ticks
// later or be cancelled. This observer must never decide when to cast.
export class ComboAttempt {
  constructor(world) {
    const { exchange } = world.practice;
    const skill = world.getLocalMech().ownSkill;
    this.steps = comboSteps(skill, exchange);
    this.variants = practiceVariants(skill, exchange, recipes[skill]);
    this.index = 0;
    this.started = false;
  }

  record(world, pilot, slot) {
    if (pilot.id !== world.localMechId || world.practice.exchange.done) return;
    const { rival } = world.practice.exchange;
    const aimed = slot >= 0 && Number.isFinite(pilot.castAimAngle);
    const back = aimed && Math.cos(pilot.castAimAngle - Math.atan2(rival.y - pilot.y, rival.x - pilot.x)) < 0;
    this.variants?.record(slot, world.simTime, back, world.weather);
    const first = this.steps[0].slot === slot;
    if (this.index === this.steps.length && !first) return;
    this.started = true;
    if (slot !== this.steps[this.index]?.slot) this.index = 0;
    if (!this.index) {
      this.fan = this.jump = this.aimHint = null;
      if (!first) return;
      this.firstAt = world.simTime;
      this.echoes = world.practice.echoHits || 0;
    }
    const step = this.steps[this.index];
    if (step.back && !back) this.aimHint = step.key + ' 要背向对手';
    if (pilot.ownSkill === 'pulse' && slot === 1 && this.steps[this.index + 1]?.key === 'Q') {
      this.jump = pilot.landing;
      this.beforeJump = pilot.featHits || 0;
    }
    if (pilot.ownSkill === 'barrage' && slot === 0) {
      this.fan = world.barrageArrows.at(-1)?.volley;
      this.firedInAir = pilot.dashTimer > 0;
    }
    this.index++;
    this.lastAt = world.simTime;
  }
}

// Some finishers keep firing after the last key. Read the live casts and
// missiles, including the flight after the final salvo. The drum exercise
// instead stops at the first echo, while the water link is still visible.
function hasFollowThrough(world, pilot) {
  switch (pilot.ownSkill) {
    case 'barrage':
      return pilot.barrageTimer > 0 || world.barrageArrows.some(a => a.owner === pilot.id);
    case 'sniper':
      return pilot.sniperTimer > 0 || world.swoops.some(a => a.owner === pilot.id);
    case 'greed':
      return pilot.greedTimer > 0;
    case 'dance':
      return world.zones.some(z => z.caster === pilot && z.kind === 'dance');
    case 'drought':
      return world.zones.some(z => z.caster === pilot && z.sk?.id === 'drought' && z.beats < 2);
    default:
      return false;
  }
}

// Only the coach owns this clock. A slow screen, a long pause while reading
// or a tap on the wrong key must not cost the player an airborne cast.
const tick = 1 / 60;
export class ComboLesson {
  constructor(world, mode) {
    this.world = world;
    world.practice.coached = true;
    this.pilot = world.getLocalMech();
    this.round = world.practice.exchange;
    this.steps = comboSteps(this.pilot.ownSkill, this.round);
    this.mode = mode;
    this.index = 0;
    this.firstCastAt = null;
    this.lastCastAt = 0;
    // One moment to find the pilot after a reset. The first cast and
    // every subsequent cast still happen on the same simulation ticks.
    this.preview = mode === 'realtime' ? .75 : 0;
    this.remainder = 0;
    this.phase = 'moving';
    this.prepare();
  }

  get next() { return this.steps[this.index]; }
  get watching() { return this.mode === 'watch' || this.mode === 'realtime'; }

  prepare() {
    const { pilot, round, world, next } = this;
    const since = world.simTime - this.lastCastAt;
    const end = round.lesson?.stopAfter;
    const settled = !next && (end ? since >= end : since >= 1.6 && (since >= 6 || !hasFollowThrough(world, pilot)));
    if (pilot.dead || round.rival.dead || settled) {
      this.phase = 'finished';
      round.done = true;
      return;
    }
    if (!next) return;
    // If a rule changes (e.g. the expected projectile never appears), don't
    // wait forever or credit an action that could not be performed.
    if (since > 3) {
      this.phase = 'missed';
      round.done = true;
      return;
    }
    const cd = next.slot < 0 ? pilot.attackCd : pilot.skillCooldowns[next.slot];
    const delay = !round.lesson && this.pilot.ownSkill === 'hunt' && this.index === 1 && round.cover !== 'open'
      ? (round.cover === 'bank' ? .47 : .36) : next.after;
    if (since + 1e-8 < delay || cd > 0 || (next.ready && !next.ready(pilot, world))) return;
    this.phase = 'cue';
    if (this.mode !== 'realtime') this.remainder = 0;
    this.hold = this.index ? 1.08 : 1.55;
    this.wrong = false;
  }

  press(slot) {
    if (this.mode !== 'follow' || this.phase !== 'cue') return false;
    this.wrong = slot !== this.next.slot;
    return !this.wrong && this.cast();
  }

  get angle() { return this.next?.back ? (this.pilot.team ? 0 : Math.PI) : null; }

  cast() {
    const { world, pilot, next, round: { rival } } = this;
    // A projectile may hit or expire while waiting. Only credit the
    // exact opposing shot removed synchronously by this cast.
    const wave = pilot.ownSkill === 'frost' && next.key === 'E';
    const canClear = wave || (pilot.ownSkill === 'pulse' && next.key === 'Q');
    const arrow = canClear && world.barrageArrows.find(a => a.owner === rival.id);
    if (pilot.ownSkill === 'frost' && next.key === 'F') this.dryBeforeRain = !isOnWater(world, rival);
    const borrowedRain = wave && this.dryBeforeRain && isOnWater(world, rival);
    if (!castPracticeSkill(world, next.slot, this.angle, next.distance)) {
      this.phase = 'missed';
      this.round.done = true;
      return false;
    }
    if (arrow && !world.barrageArrows.includes(arrow)) this.intercepted = true;
    if (borrowedRain) this.rainPush = true;
    if (pilot.ownSkill === 'barrage' && next.slot === 0) {
      // This map belongs only to the fan that just left the wing.
      this.fan = this.world.barrageArrows.at(-1)?.volley;
    }
    this.firstCastAt ??= this.world.simTime;
    this.lastCastAt = this.world.simTime;
    this.phase = 'moving';
    this.index++;
    this.prepare();
    return true;
  }

  advance(dt) {
    if (this.round.done) return;
    const live = this.mode === 'realtime';
    if (this.phase === 'cue' && !live) {
      if (this.mode === 'watch' && (this.hold -= dt) <= 0) this.cast();
      return;
    }
    if (this.preview > 0) {
      const used = Math.min(this.preview, dt);
      this.preview -= used;
      dt -= used;
      if (this.preview > 0) return;
    }
    const waiting = !this.next && this.world.simTime - this.lastCastAt >= .55;
    this.remainder += dt * (live || waiting ? 1 : this.mode === 'watch' ? .55 : .82);
    while (!this.round.done) {
      if (this.phase === 'cue') {
        if (!live) break;
        this.cast();
        continue;
      }
      if (this.remainder + 1e-8 < tick) break;
      this.remainder -= tick;
      if (this.index) stepExample(this.world, this.pilot, this.round, this.world.simTime - this.lastCastAt);
      this.world.advanceFrame(tick);
      this.prepare();
    }
  }
}
