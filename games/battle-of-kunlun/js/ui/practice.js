import { isRaining, RAIN_POOL, updateMatchWeather } from '../core/river-weather.js';
import { aboveWater } from '../core/stone-ford.js';
import { hiddenFrom, isBrushExposed, pilotSight } from '../core/team-sight.js';
import { performBasicAttack } from '../engine/basic-attack.js';
import { inWildStrike, waveConnected } from '../core/wild-strike.js';
import { siegeHint } from '../core/siege.js';
import { clamp, lineBlockedByWalls } from '../core/math.js';
import { planArt } from '../core/art-targets.js';
import { getHeroKit, laneName, SKILL_CONFIG } from '../core/constants.js';
import { CAMP_LABELS, portalAt, fangControl, inFangRing, ledByFang, pilotFeat } from '../core/battle-guide.js';
import { getSkillAimSpec, songRelay } from '../core/skill-targeting.js';
import { GROUND_SCALE, glideSource, hasWaterPath, isOnWater, viewSign, zoneContains } from '../core/valley.js';
import { castPracticeSkill, createPracticeWorld, placePracticeTarget, stoppedByRival, stopPracticePush } from '../engine/practice.js';
import { feedingChannel, shoalActivity } from '../core/wild-habits.js';
import { ValleyAtlas } from './atlas.js';
import { changeSky, viewingOrder } from '../engine/observation.js';
import { ComboAttempt, ComboLesson } from '../engine/combo-lesson.js';
import { ComboCoach, fanTip } from './combo-coach.js';
import { setPracticeFrame } from '../engine/world-camera.js';
import { clearQueuedActions } from '../engine/unit.js';
import { OPENING_HINTS } from './battle-tips.js';
import { artRevision } from '../render/sprites.js';

const resultFade = 1.25;
const traces = {
  single: '震到鱼 · 未传雷', blocked: '石滩截住了雷', cut: '水断 · 雷止半途',
  empty: '已躲开余雷', hit: '余雷击中精卫', guard: '挡住余雷',
};

function bendHint(world, pilot) {
  const { camp, weather: sky } = world.practice;
  const bird = sky.defending ? pilot : world.mechs[1];
  if (sky.lift > 0 && !hiddenFrom(world, world.mechs[1], pilot.team)) return '夔抬足 · 快衔石';
  if (world.groundMarks.some(m => m.source)) return sky.defending ? '快横移上岸' : '余雷沿水传开';
  if (sky.until > world.simTime) return traces[sky.outcome];
  if (!camp.alive) return '鱼已败 · 归位再试';
  if (!world.hasSight(pilot.team, camp)) return '回河湾找鱼';
  if (camp.strike) return '十身收拢 · 躲浪';
  if (hiddenFrom(world, bird, pilot.team)) return '靠近看水路';
  if (Math.hypot(camp.x - bird.x, camp.y - bird.y) > SKILL_CONFIG.waterEcho.reach) return '已离开传雷范围';
  if (!sky.defending && Math.hypot(pilot.x - camp.x, pilot.y - camp.y) >
      getHeroKit(pilot.heroIdx)[0].radius + camp.r) return '靠近鱼再击鼓';
  if (hasWaterPath(world, camp, bird)) return sky.defending ? '看夔何时抬足' : '水通 · 击鼓震鱼';
  if (sky.defending) return isOnWater(world, pilot) ? '沟断 · 潭里安全' : '高岸不传雷';
  return '沟断 · 试击鼓';
}

const blockedHint = '被挡住了 · 斜走绕开';
const dodgeHints = {
  fledgling: '横移躲羽', young_ape: '后撤躲拍',
  heluo: '横移或上岸', flood_ape: '躲开拍水', earth_boar: '躲开拱土',
  blue_buff: '横移躲羽', red_buff: '走出落点', tyrant: '横移躲火线', overlord: '走出爪印',
};
const scenes = {
  sight: { title: '试视野', hint: '相隔 520 步', action: '对手出招' },
  roam: { title: '游山海', hint: '点山海图看风物', action: '山海图' },
  observe: { title: '观兽', hint: '站在巢外观察', action: '换一处' },
  weather: { title: '河湾', hint: '击鼓震鱼', action: '换精卫' },
  combo: { title: '满血后排', hint: '对手受伤后还击', action: '换前排' },
  river: { title: '弱水试招', hint: '拖动对手调整站位', next: 'siege', action: '练攻门' },
  siege: { title: '攻门试招', hint: '等白甲蛫进圈', next: 'defense', action: '练守门' },
  defense: { title: '守门试招', hint: '移动开练 · 躲猎影', next: 'jungle', action: '练打野' },
  skip: { title: '弱水首投', hint: '横移 · 留意队友', action: '换土坡' },
  jungle: { next: 'fang', action: '练夺牙' },
  fang: { title: '夺牙试招', hint: '打穷奇 · 可拖敌入圈', next: 'portal', action: '练传送' },
  portal: { title: '云门试招', hint: '点传送 · 路过不触发', next: 'river', action: '回河道' },
};

// Follow only the stone that was in the air at the start. A second
// throw, healing spell or unrelated hit cannot change the first result.
export function firstThrowHint(world, pilot) {
  const { firstStone: shot, stoneHit } = world.practice;
  if (world.barrageArrows.includes(shot)) return shot.skipped ? '弹起来了' : '';
  if (stoneHit?.blocked) return '护盾挡住飞石';
  if (stoneHit?.victim === pilot) return shot.skipped ? '水漂 · 你被击中' : '你被击中';
  if (stoneHit) return shot.skipped ? '水漂 · 击中队友' : '队友接下飞石';
  if (shot.dist + .01 < shot.maxRange) return '飞石被截住';
  if (shot.skipped) return '水漂 · 两人都躲开';
  return '落地 · 没再弹起';
}

function openingHunt(camp, pilot) {
  if (camp.kind === 'earth_boar') return pilot.ownSkill === 'stone' ? '躲开拱土再归山' : '引它拱土 · 盖住弱水';
  if (camp.kind === 'heluo') return '听到短吠 · 横移避浪';
  if (camp.kind === 'flood_ape') return '引它拍水 · 借水出招';
  return '击败' + CAMP_LABELS[camp.kind];
}

// A second camp can reach the pilot during a retreat. Give the first
// visible hit priority over advice about the ground left by the last one.
function nearbyStrike(world, camp, pilot) {
  let threat = null;
  for (const other of world.neutrals) {
    if (!other.alive || !(other.strike?.remaining > 0) ||
        (threat && other.strike.remaining >= threat.strike.remaining) ||
        !inWildStrike(other, pilot, world) || !world.hasSight(pilot.team, other) ||
        lineBlockedByWalls(other.x, other.y, pilot.x, pilot.y, world.obstacles)) continue;
    threat = other;
  }
  if (!threat || threat === camp) return null;
  return threat.name + ' · ' + dodgeHints[threat.kind];
}

const lowWater = Object.freeze({ level: 0 });

function fordHint(world, pilot, fish) {
  const rock = aboveWater(world.weather, pilot.x, pilot.y, world.zones);
  if (!isOnWater(world, pilot)) {
    if (!rock) return '脚下已干 · 浪上不来';
    if (pilot.ownSkill === 'frost') return '白石挡浪 · 试引水';
    if (pilot.ownSkill === 'flood') return '白石挡浪 · 试涌泉';
    return '踏上白石 · 浪上不来';
  }
  if (fish.strike?.remaining > 0) {
    if (!waveConnected(world, fish)) return '水路已断 · 可以反击';
    if (!inWildStrike(fish, pilot, world)) return '已出范围 · 可以反击';
    if (pilot.ownSkill === 'stone') return '横移或衔石截浪';
    if (pilot.ownSkill === 'drought') return '横移或蒸泽断水';
    return '横移或上岸';
  }
  if (!hasWaterPath(world, fish, pilot)) return '水路已断 · 可以反击';
  if (aboveWater(lowWater, pilot.x, pilot.y, world.zones)) return '水漫白石 · 浪能通过';
  return fish.aggroTargetId === pilot.id ? '还在水中 · 留意短吠' : '十身收拢 · 横移避浪';
}

function shoalHint(world, pilot, fish) {
  const sky = world.weather;
  const activity = shoalActivity(world, fish);
  if (!activity) return '惊动了 · 留意短吠';
  if (activity === 'return') return '等鱼回到河里';
  if (sky.foraging > 0) {
    if (activity === 'cruise') return '断流 · 鱼留在河里';
    return activity === 'feed' ? '沟口觅食 · 试退水' : '鱼正游向沟口';
  }
  if (sky.level < 1) return sky.rain ? '水正漫进浅沟' : '沟已干 · 鱼在河里';
  if (!hasWaterPath(world, fish, feedingChannel(fish).pool)) return '已截流 · 点雨歇';
  if (pilot.ownSkill === 'stone') return '朝水潭拖 Q 截流';
  if (pilot.ownSkill === 'drought') return '朝水潭拖 E 蒸泽';
  return '雨歇后看沟口';
}

function moundHint(world, pilot, mound) {
  if (pilot.landing?.skill.id === 'stone_e') return '归山中 · 看落点';
  const tap = planArt(world, pilot, 1, null, true);
  if (mound.life <= tap.sk.dashDur) return '土坡将散 · 先衔石';
  if (tap.target === mound) return '点归山 · 落坡得盾';
  const aim = Math.atan2(mound.y - pilot.y, mound.x - pilot.x);
  if (planArt(world, pilot, 1, aim, true).target === mound) return '朝土坡拖动归山';
  if (zoneContains(mound, pilot)) return '离开土坡再归山';
  return '靠近土坡再归山';
}

function groundHint(world, pilot, camp, field) {
  const skill = pilot.ownSkill;
  const wet = isOnWater(world, pilot);
  if (field.kind === 'bank') {
    if (skill === 'stone') return moundHint(world, pilot, field);
    if (skill === 'pulse') return '土坡断水 · 余雷不通';
    if (zoneContains(field, pilot)) {
      if (skill === 'sniper') return '离坡入水再穿墙';
      if (skill === 'barrage') return '离坡入水再远跃';
      if (skill === 'flood') return '离坡入水再加速';
    }
    return '土坡上击退变短';
  }
  // A newer shore can cover the pool even while its timer is running.
  if (!wet && !isOnWater(world, field)) return '水洼中心已干';
  switch (skill) {
    case 'sniper': return wet ? '掠水翎可穿墙' : '入水再放掠水翎';
    case 'barrage': return wet ? '出水凌空可远跃' : glideSource(world, pilot) ? '夜飞 · 岸上也能远跃' : '入水再用出水凌空';
    case 'flood': return wet ? '已入水 · 移速提高' : '走进水洼能加速';
    case 'frost': return isOnWater(world, camp) ? '回澜能推得更远' : '引它入水再回澜';
    case 'pulse': return '命中水中目标可传雷';
    case 'drought': return '蒸泽能晒干水洼';
    case 'stone': return '衔石能盖住水洼';
    default: return '水中击退更远';
  }
}

// Keep the battle controller, canvas, camera, controls and HUD. Only the
// simulation is temporary. In particular the room still owns its old world.
export class TrainingGround {
  constructor(app) {
    this.app = app;
    this.menu = app.world;
    document.getElementById('practice-close').title = this.menu.state === 'gameover' ? '返回战报 (Esc)' : '返回备战 (Esc)';
    this.canvas = app.canvas;
    this.renderer = app.renderer;
    this.help = document.getElementById('practice-help');
    this.title = document.getElementById('practice-title');
    this.tide = document.getElementById('practice-tide');
    this.coach = new ComboCoach(this);
    this.abort = new AbortController();
    const on = (type, handler) => this.canvas.addEventListener(type, handler,
      { capture: true, signal: this.abort.signal, passive: false });
    on('pointerdown', e => this.begin(e));
    on('pointermove', e => this.move(e));
    on('touchstart', e => {
      // The touch fallback must not steer the pilot during placement.
      if (this.drag) this.consume(e);
    });
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) {
      on(type, e => {
        if (e.pointerId !== this.drag?.id) return;
        this.consume(e);
        const { unit, moved } = this.drag;
        this.endPlacement(type === 'pointerup');
        if (type === 'pointerup' && !moved && unit.team !== this.settings.team && e.pointerType === 'mouse') {
          const pilot = this.world.getLocalMech();
          this.cast(-1, Math.atan2(unit.y - pilot.y, unit.x - pilot.x));
        }
      });
    }
  }

  open(heroIdx, team, coreMod, slot, scene = 'river', campKind, lessonMode) {
    this.fromLesson = Boolean(lessonMode);
    // Bring the existing speaker into the drill. Its pressed state and
    // keyboard shortcut belong to the same sound engine on both screens.
    this.speaker = document.getElementById('btn-lobby-sound');
    this.speaker.classList.add('icon-btn');
    document.getElementById('practice-camera').before(this.speaker);
    this.lessonMode = lessonMode;
    this.lastWins = new Map();
    this.settings = { heroIdx, team, coreMod, scene, campKind };
    if (scene === 'roam') {
      this.atlas = new ValleyAtlas(this);
      this.music = document.getElementById('btn-lobby-bgm');
      this.musicHome = this.music.parentElement;
      this.musicAfter = this.music.nextSibling;
      document.getElementById('atlas-close').before(this.music);
    }
    this.app.hud.shell.toggleAttribute('data-practice', true);
    this.app.hud.hideOverlays();
    this.reset();
    const btn = lessonMode ? this.coach.show : scene === 'portal' ? document.getElementById('btn-portal') :
      slot === 'aa' ? this.app.input.attackButton : this.app.input.skillButtons[slot];
    btn?.focus({ preventScroll: true });
  }

  startLesson(mode) {
    if (!this.world.practice.exchange) return;
    if (mode === this.lessonMode && this.suspended && !this.finished) return this.resume();
    if (!mode) this.settings.skyIndex = undefined;
    this.lessonMode = mode;
    this.reset();
  }

  showDemo() {
    if (this.lesson?.watching && !this.finished) return this.suspended ? this.resume() : this.suspend();
    this.startLesson(this.lessonMode === 'watch' ? 'realtime' : 'watch');
  }

  switchScene() {
    const rival = this.world.practice.lookout;
    if (rival) {
      performBasicAttack(this.world, rival, rival.angle);
      return this.feedback(this.world.getLocalMech());
    }
    if (this.atlas) return this.atlas.open();
    if (this.lesson) return this.startLesson('manual');
    if (this.lessonMode === 'manual') return this.startLesson(null);
    if (this.world.practice.observation) {
      const i = viewingOrder.indexOf(this.camp.kind);
      this.settings.campKind = viewingOrder[(i + 1) % viewingOrder.length];
      this.settings.skyIndex = undefined;
      return this.reset();
    }
    if (this.settings.scene === 'weather') {
      this.settings.defending = !this.settings.defending;
      this.settings.wetStart = this.settings.defending;
    } else if (this.settings.scene === 'combo') this.settings.frontline = !this.settings.frontline;
    else if (this.settings.scene === 'skip') this.settings.bank = !this.settings.bank;
    else this.settings.scene = scenes[this.settings.scene].next;
    this.settings.campKind = undefined;
    this.reset();
  }

  showClearing() {
    const { index, skies } = this.world.practice.observation;
    const when = skies[index];
    this.title.textContent = when.title + '·' + this.camp.name;
    this.tide.hidden = false;
    this.tide.textContent = when.action;
    this.tide.title = '变天，保持站位与伤势';
    const next = viewingOrder[(viewingOrder.indexOf(this.camp.kind) + 1) % viewingOrder.length];
    const camp = this.world.neutrals.find(n => n.kind === next);
    document.getElementById('practice-scene').textContent = '看' + camp.name;
  }

  changeTide() {
    if (this.world.practice.lookout) {
      this.settings.skyIndex = this.world.weather.night ? 0 : 1;
      updateMatchWeather(this.world.weather, this.settings.skyIndex ? 90 : 4);
      return this.feedback(this.world.getLocalMech());
    }
    if (this.atlas) return this.atlas.turn();
    if (this.world.practice.observation) {
      changeSky(this.world);
      this.settings.skyIndex = this.world.practice.observation.index;
      this.showClearing();
      this.resume();
      this.dirty = true;
      return;
    }
    const comparison = this.world.practice.exchange?.comparison;
    if (comparison) {
      this.settings.skyIndex = comparison.next;
      return this.reset();
    }
    const { weather, ford } = this.world.practice;
    const sky = ford ? this.world.weather : weather;
    if (sky) this.settings.wetStart = sky.level < .5;
    else if (this.world.practice.exchange && this.world.getLocalMech().ownSkill === 'hunt') {
      const { cover } = this.world.practice.exchange;
      this.settings.cover = cover === 'open' ? 'river' : cover === 'river' ? 'bank' : 'open';
    } else return;
    this.reset();
  }

  get finished() {
    return Boolean(this.world?.practice?.exchange?.done);
  }

  showResult(visible) {
    this.app.hud.shell.toggleAttribute('data-exchange-end', visible);
    document.getElementById('practice-reset').textContent = visible ? '再练' : '归位';
  }

  reset() {
    if (this.atlas && this.world) return this.atlas.returnToSite();
    this.clearInput();
    this.showResult(false);
    const { app, settings } = this;
    this.coach.clear();
    this.world = app.world = createPracticeWorld({ ...settings, teaching: Boolean(this.lessonMode) });
    const manual = this.lessonMode === 'manual';
    this.lesson = this.lessonMode && !manual ? new ComboLesson(this.world, this.lessonMode) : null;
    if (manual) this.world.practice.attempt = new ComboAttempt(this.world);
    this.world.setCameraMode(this.menu.cameraMode);
    const scene = settings.frontline && settings.scene === 'combo'
      ? { ...scenes.combo, title: '满血前排', action: '换后排' }
      : settings.scene === 'skip' && settings.bank
      ? { title: '土坡首投', hint: '横移 · 试狸力土坡', action: '换弱水' }
      : scenes[settings.scene];
    const defending = settings.scene === 'defense';
    const lane = defending || settings.scene === 'siege' ? 'mid' : settings.scene === 'fang' ? 'bottom' : null;
    const towerTeam = defending ? settings.team : 1 - settings.team;
    this.tower = lane && this.world.structures.find(s =>
      s.lane === lane && s.role === 'outer' && s.team === towerTeam);
    const pilot = this.world.getLocalMech();
    this.camp = this.world.practice.camp;
    const jungle = settings.scene === 'jungle';
    this.suspended = false;
    this.running = this.atlas || this.world.practice.lookout || settings.scene === 'weather' || this.world.practice.observation ? Infinity : ['siege', 'jungle', 'fang'].includes(settings.scene) ? 3 :
      (settings.scene === 'river' || manual) && pilot.ownSkill === 'coil' ? .6 : 0;
    this.defeatedFor = this.cameraTime = 0;
    this.pushes = this.healing = 0;
    this.echoHits = 0;
    this.feat = '';
    this.returnHits = null;
    this.glideUntil = 0;
    this.blockedAt = null;
    this.leap = this.pounce = null;
    this.resultAt = 0;
    this.waitForTide = this.fan = null;
    this.hint = settings.scene === 'river' ? OPENING_HINTS[pilot.ownSkill] :
      jungle ? openingHunt(this.camp, pilot) : scene.hint;
    const { exchange, weather, ford } = this.world.practice;
    const hunt = exchange && pilot.ownSkill === 'hunt';
    const comparison = exchange?.comparison;
    this.tide.hidden = !this.atlas && !weather && !hunt && !ford && !comparison;
    this.title.textContent = jungle ? this.camp.name + '试招' : scene.title;
    if (comparison) {
      this.tide.textContent = comparison.action;
      this.tide.title = comparison.title;
    } else if (hunt) {
      const { cover } = exchange;
      const wet = cover === 'river';
      this.tide.textContent = cover === 'open' ? '加蛫' : wet ? '上坡' : '撤蛫';
      this.tide.title = cover === 'open' ? '让蛫在弱水中护卫对手' : wet ? '让蛫站到狸力的土坡上' : '撤掉蛫和土坡';
      if (cover !== 'open') {
        this.title.textContent = (wet ? '水中' : '坡上') + (settings.frontline ? '前排' : '后排');
        this.hint = '虎搏后等蛫让开';
      }
    } else {
      this.tide.title = '切换晴雨并归位';
      if (ford) {
        const high = this.world.weather.level >= .5;
        this.title.textContent = this.camp.name + (high ? '·雨' : '·晴');
        this.tide.textContent = high ? '候晴' : '候雨';
      }
    }
    this.help.textContent = this.hint;
    document.getElementById('practice-rule').textContent = !this.tide.hidden ? '' : settings.scene === 'combo'
      ? '实战冷却' : settings.scene === 'portal'
      ? SKILL_CONFIG.portalCd + ' 秒冷却' : '技能免冷却';
    document.getElementById('practice-scene').textContent = settings.defending ? '换夔' : scene.action;
    if (this.world.practice.observation) {
      this.showClearing();
      document.getElementById('practice-rule').textContent = '';
    }
    if (this.atlas) {
      this.tide.title = '去下一个时辰，保留地上的水和石';
      this.atlas.sync();
    }
    if (this.world.practice.lookout) {
      this.tide.hidden = false;
      this.tide.title = '切换昼夜，保留站位和出手计时';
      document.getElementById('practice-rule').textContent = '';
    }
    if (this.world.practice.weather || this.world.practice.lookout) this.feedback(pilot);
    app.hud.clearKillFeed();
    this.renderer.reset(0);
    if (exchange) {
      if (manual) {
        document.getElementById('practice-scene').textContent = '练单挑';
        const sky = comparison?.sky?.title;
        this.title.textContent = sky ? sky + '·自由练' : '自由练';
        this.hint = pilot.role === 'support' ? '试着救助同伴' : exchange.rear ? '留意蛊雕的血条' : scene.hint;
        this.help.textContent = this.hint;
      } else if (this.lesson) {
        document.getElementById('practice-scene').textContent = '自由练';
        document.getElementById('practice-rule').textContent = '';
      }
      this.coach.setup(pilot);
    }
    app.syncPauseUI();
    app.fitCanvasFrame();
    this.paint();
  }

  fitOpening() {
    setPracticeFrame(this.world, this.tower);
    if (!this.world.simTime && !this.world._camPeek && !this.world._camSkillAim && !this.world._camAttackAim) {
      this.world.snapCameraToLocal();
    }
    this.cameraTime = 1.4;
  }

  clearInput() {
    this.endPlacement(false);
    this.app.input.resetInputs();
    this.app._handleSkillAim(null);
    this.world?.setCameraPeek(null);
    if (this.world) clearQueuedActions(this.world.getLocalMech());
    this.canvas.style.cursor = '';
    this.dirty = true;
  }

  suspend() {
    this.clearInput();
    this.suspended = true;
    if (this.lesson) this.coach.sync();
    else if (!this.finished) this.help.textContent = '走位或出招继续';
    this.app._syncScreenAwake();
  }

  resume(duration = 3.2) {
    if (this.finished) return;
    if (this.suspended) {
      this.suspended = false;
      if (this.lesson) this.coach.sync();
      else this.help.textContent = this.hint;
      this.app._syncScreenAwake();
    }
    this.running = Math.max(this.running, duration);
  }

  cast(slot, angle, aimDistance) {
    if (this.finished) return false;
    if (this.lesson) {
      if (this.lesson.mode !== 'follow') return false;
      if (this.suspended) this.resume();
      const fired = this.lesson.press(slot);
      this.coach.sync();
      if (fired) this.app.vibrate(10);
      this.dirty = true;
      return fired;
    }
    this.endPlacement(true);
    const pilot = this.world.getLocalMech();
    if (pilot.dead) return false;
    const before = pilot.featHits || 0;
    const fired = castPracticeSkill(this.world, slot, angle, aimDistance);
    if (fired && this.atlas && slot >= 0) {
      const point = this.world.zones.find(z => z.caster === pilot && z.sk.slot === slot && z.sk.aim === 'spot');
      if (point) {
        this.world.practice.roam.placement = { x: point.x, y: point.y };
        this.world.practice.opening = null;
        this.fitOpening();
      }
    }
    if (this.world.practice.liveCooldowns) {
      // Even a press inside the attack cooldown can queue a real follow-up.
      this.resume();
      if (slot >= 0 && fired) this.app.vibrate(10);
      return fired;
    }
    if (!fired) return false;
    if (pilot.ownSkill === 'stone' && slot === 1) this.returnHits = before;
    // Keep the instruction while arrows converge or the body is still
    // travelling. A secondary splash must not replace a combo mid-cast.
    if (slot >= 0) {
      this.resultAt = this.world.simTime + .48;
      this.waitForTide = pilot.ownSkill === 'frost' && slot === 1 ? pilot.waterPushes : null;
    }
    this.clearBlockHint();
    const fields = this.world.zones.reduce((max, z) => Math.max(max, z.delay + z.life), 0);
    this.resume(Math.max(3.2, fields, (pilot[pilot.ownSkill + 'Timer'] || 0) + 2));
    if (pilot.landing?.skill.id === 'pulse_e') {
      if (this.leap !== pilot.landing) this.beforeLeap = before;
      this.leap = pilot.landing;
      this.help.textContent = this.leap.charged ? '重鼓已蓄 · 落地震退' : '现在接夔鼓震地';
    } else if (pilot.ownSkill === 'frost' && slot === 0) {
      this.help.textContent = '水到脚下再用回澜';
    } else if (pilot.ownSkill === 'frenzy' && slot === 1) {
      const arrows = (pilot.featHits || 0) - before;
      this.help.textContent = arrows ? '截住 ' + arrows + ' 支飞箭' : '等箭进圈再展羽';
      this.feat = pilotFeat(pilot);
    } else if (pilot.ownSkill === 'decoy' && slot === 0) {
      this.help.textContent = '按住共鸣看推拉方向';
    } else if (pilot.ownSkill === 'barrage' && slot === 0) {
      // Only the newly fired fan counts, even if a previous fan had more hits.
      const arrows = this.world.barrageArrows;
      this.fan = arrows[arrows.length - 1]?.volley;
      this.fanAt = this.world.simTime;
    } else if (pilot.ownSkill === 'barrage' && slot === 1) {
      if (this.camp?.kind === 'flood_ape' || this.world.practice.observation) this.glideUntil = this.world.simTime + .9;
      const hits = this.fan && this.world.simTime - this.fanAt < .8 ? Math.max(0, ...this.fan.values()) : 0;
      const short = Number.isFinite(aimDistance) && aimDistance < getSkillAimSpec(pilot, 1, this.world).range;
      this.glideHint = pilot.shortGlide ? '岸上短跃 · 入水再试' :
        glideSource(this.world, pilot) === 'night' ? (short ? '夜飞短跃' : '夜飞远跃') : (short ? '借水短跃' : '借水长跃');
      this.help.textContent = !pilot.shortGlide && hits > 1 ? hits + ' 箭齐中 · ' + this.glideHint : this.glideHint;
      this.fan = null;
    } else if (pilot.ownSkill === 'stone' && slot === 0) {
      this.help.textContent = '等石滩出现再点归山';
    } else if (pilot.ownSkill === 'quill' && slot === 2) {
      this.help.textContent = '侧移 · 让回刺穿过对手';
    } else if (pilot.ownSkill === 'hunt' && pilot.landing && (slot === 2 || slot === 0)) {
      this.pounce = pilot.landing;
      this.help.textContent = slot === 2 ? '逐豹追击中' : '虎搏扑击中';
    } else if (pilot.ownSkill === 'dance' && slot === 2) {
      this.help.textContent = '金羽合拢再接踏歌';
    } else if (slot === 2 && pilot.ownSkill === 'ghost') this.help.textContent = '穿身后拉开一身位再折返';
    if (slot !== -1) this.app.vibrate(10);
    return true;
  }

  consume(e) {
    if (e.cancelable) e.preventDefault();
    e.stopImmediatePropagation();
  }

  grab(e) {
    if (this.world.practice.liveCooldowns || this.world._camPeek || !this.renderer.camera) return null;
    const rect = this.canvas.getBoundingClientRect();
    const sx = this.renderer.logicalW / rect.width, sy = this.renderer.logicalH / rect.height;
    const px = (e.clientX - rect.left) * sx, py = (e.clientY - rect.top) * sy;
    const mm = this.renderer.minimapRect;
    if (mm && px >= mm.x && px <= mm.x + mm.w && py >= mm.y && py <= mm.y + mm.h) return null;
    const unit = this.renderer.pickTarget(px, py, this.world.mechs);
    if (!unit || unit.dead || unit === this.world.getLocalMech()) return null;
    const { x, y, combatDelay } = unit;
    const camera = this.renderer.camera;
    const zoom = camera.camZoom * viewSign(camera.team);
    return { unit, origin: { x, y, combatDelay }, sx: sx / zoom, sy: sy / (zoom * GROUND_SCALE) };
  }

  begin(e) {
    if (this.drag || e.button !== 0) return;
    const selection = this.grab(e);
    if (!selection) return;
    this.consume(e);
    this.drag = { ...selection, id: e.pointerId, x: e.clientX, y: e.clientY };
    this.canvas.style.cursor = 'grabbing';
    this.canvas.setPointerCapture(e.pointerId);
  }

  move(e) {
    const action = this.drag;
    if (!action) {
      if (e.pointerType === 'mouse') this.canvas.style.cursor = this.grab(e) ? 'grab' : '';
      return;
    }
    if (action.id !== e.pointerId) return;
    this.consume(e);
    if (!action.moved && Math.hypot(e.clientX - action.x, e.clientY - action.y) < 4) return;
    action.moved = true;
    const { unit, origin, sx, sy } = action;
    const rect = this.canvas.getBoundingClientRect();
    const x = clamp(e.clientX, rect.left + 28, rect.right - 28) - action.x;
    const y = clamp(e.clientY, rect.top + 30, rect.bottom - 28) - action.y;
    placePracticeTarget(this.world, unit, origin.x + x * sx, origin.y + y * sy);
    const { camp } = this;
    const pilot = this.world.getLocalMech();
    if (this.world.practice.firstStone) {
      this.help.textContent = firstThrowHint(this.world, pilot) || '挪开队友再横移';
    } else if (unit.team === pilot.team) {
      const r = getSkillAimSpec(pilot, 1, this.world).teamRadius;
      const inReach = Math.hypot(pilot.x - unit.x, pilot.y - unit.y) <= r;
      if (pilot.ownSkill !== 'greed') this.help.textContent = !inReach ? '队友离开范围' :
        pilot.ownSkill === 'dance' ? '在翼下 · 试试振羽' : '在护命范围内';
      else this.help.textContent = songRelay(this.world, pilot, r) ? '能接力 · 试试同声相和'
        : inReach ? '队友在歌声内' : '相隔太远 · 靠近队友';
    } else if (camp?.kind === 'overlord' && (camp.alive || camp.dropTime > 0)) {
      this.help.textContent = inFangRing(camp, unit)
        ? '对手在圈内' : '对手在圈外';
    } else {
      this.help.textContent = isOnWater(this.world, unit) ? '水上 · 击退更远' : '岸上 · 普通击退';
    }
    this.dirty = true;
  }

  endPlacement(commit) {
    if (!this.drag) return;
    const { unit, origin, moved, id } = this.drag;
    if (!commit) Object.assign(unit, origin);
    else if (moved) stopPracticePush(unit);
    this.drag = null;
    if (this.canvas.hasPointerCapture(id)) this.canvas.releasePointerCapture(id);
    this.canvas.style.cursor = '';
    if (moved) {
      // A retry can start before the next frame. Rebuild the hit targets
      // now so a cancelled drag never turns into steering the pilot.
      if (!commit || unit.team !== this.settings.team) {
        this.help.textContent = this.camp ? this.drillHint(this.world.getLocalMech()) : this.hint;
      }
      this.paint();
    }
  }

  drillHint(pilot) {
    const { tower, camp, world } = this;
    if (camp && !tower) {
      if (world.practice.observation && !world.hasSight(pilot.team, camp)) {
        return camp.kind === 'heluo' ? '回到河湾再看' : '回到林边再看';
      }
      const danger = nearbyStrike(world, camp, pilot);
      if (danger) return danger;
      if (world.practice.ford) {
        if (!world.hasSight(pilot.team, camp)) return '回石梁找鱼';
        if (camp.alive) {
          // Hold one readable cue through the short shove. The landing
          // can change from open water to exposed rock during this step.
          if (pilot.pulsePushTime > 0 && this.help.textContent) return this.help.textContent;
          return fordHint(world, pilot, camp);
        }
      }
    }
    if (camp?.alive) {
      if (camp.aoeWindup > 0) return '退出震地圈';
      if (camp.strike?.remaining > 0) {
        // The ground appears on impact, not when the pilot sidesteps.
        // Keep one readable instruction until that instant.
        if (camp.kind === 'earth_boar' && pilot.ownSkill === 'stone') return this.hint;
        if (camp.kind === 'flood_ape') return '躲开拍水 · 留意水洼';
        if (camp.kind === 'earth_boar') return '躲开拱土 · 留意干地';
        if (!tower && !inWildStrike(camp, pilot, world)) return '已出范围 · 可以反击';
        return dodgeHints[camp.kind];
      }
      if (!tower) {
        if (this.glideUntil > world.simTime) return this.glideHint;
        if (this.returnHits != null && pilot.featHits > this.returnHits && pilot.shieldCharges > 0) {
          return '归山落地 · 已得盾';
        }
        if (world.practice.observation && camp.kind === 'heluo') return shoalHint(world, pilot, camp);
        if (world.practice.observation && pilot.ownSkill === 'pulse') {
          if (pilot.landing?.skill.id === 'pulse_e' && !pilot.landing.charged) return '落地前按 Q';
          const pool = world.zones.find(z => z.artId === RAIN_POOL.id && z.caster === pilot && z.life > 0);
          if (pool) return !isOnWater(world, pool) ? '干地截水' : pilot.pulseTimer > 0 ? '留意水中目标' : '积水 · 按 F 连震';
          if (isRaining(world.weather) && !camp.isBoss && !camp.aggroTargetId) return '雨中 E 接 Q 留水';
        }
        const field = world.zones.find(z => z.originCamp === camp.id && z.life > 0 && z.delay <= 0);
        if (field && world.hasSight(pilot.team, field)) return groundHint(world, pilot, camp, field);
        if (world.practice.observation) {
          if (camp.aggroTargetId != null) return '惊动了 · ' + dodgeHints[camp.kind];
          if (camp.isBoss) {
            if (camp.habit === 'home' || camp.returning) return '正在回到祭坛';
            if (camp.kind === 'tyrant') return camp.habit === 'vigil' ? '瞑目不眠 · 靠近会反击' : '昼巡夜守 · 看眼睛';
            return camp.habit === 'sleep' ? '收翼伏眠 · 贴边过' : '入夜展翼巡山';
          }
          if (camp.habit === 'sleep' || camp.habit === 'shelter') return '警戒变小 · 贴边过';
          if (camp.habit === 'carry') return camp.kind === 'blue_buff' ? '看喙上的果子' : '看手上的果子';
          if (camp.habit === 'share') return '看谁先接到食物';
          return { blue_buff: '白天外出觅食', red_buff: '夜里出来采果',
            flood_ape: '雨中拍出水洼', earth_boar: '天晴拱出土坡' }[camp.kind];
        }
        return this.hint;
      }
      if (inFangRing(camp, pilot)) return '守住圈 · 击败穷奇';
      if (world.mechs.some(m => m.team !== pilot.team && !m.dead && inFangRing(camp, m))) return '先进圈再打穷奇';
      return this.hint;
    }
    if (camp?.dropTime > 0) {
      if (pilot.ghostTimer > 0) return '现形后占圈';
      if (!inFangRing(camp, pilot)) return '走进金圈 · 夺牙';
      return fangControl(camp, world.mechs).contested ? '把对手逼出圈' : '守住圈 · 等牙落地';
    }
    if (!tower) {
      if (camp?.kind === 'heluo' || camp?.kind === 'flood_ape' || camp?.kind === 'earth_boar') return '经验已结算 · 无需拾取';
      if (camp?.hasYoung) {
        const young = world.neutrals.some(n => n.alive && n.parentId === camp.id && world.hasSight(pilot.team, n));
        const blessing = camp.kind === 'blue_buff' ? pilot.blueBuffTimer > 0 && '回气加快'
          : pilot.redBuffTimer > 0 && '疾行生效';
        if (blessing) return blessing + (young ? ' · 留意幼兽' : ' · 无需拾取');
        return young ? '击败幼兽可得经验' : '归位再练';
      }
      if (pilot.tyrantBuffTimer > 0) return '全队加速增伤';
      if (pilot.overlordBuffTimer > 0) return '已夺牙 · 近兵攻城翻倍';
      return '归位再练';
    }
    if (world.practice.scene === 'defense') {
      if (tower.destroyed) return '外门失守 · 归位再练';
      if (world.swoops.some(b => b.ownerTeam !== pilot.team && !b.fired)) return '横移躲猎影';
      if (!world.minions.length) {
        if (tower.lockedTargetId != null) return '断兵了 · 击退敌人';
        return '守住了 · 门余 ' + Math.ceil(tower.hp);
      }
      return world.minions.some(u => u.ranged && u.alive) ? '先打后排举父' : '清掉蛫 · 断兵线';
    }
    if (tower.destroyed) return '已破外门 · 归位再练';
    if (!world.minions.length && (camp || tower.lockedTargetId !== pilot.id)) {
      if (!camp && !pilot.siegeDamage && tower.hp < tower.maxHp) return '门余 ' + Math.ceil(tower.hp) + ' · 下次跟兵攻门';
      return '兵线已断 · 归位再练';
    }
    if (camp) {
      if (pilot.overlordBuffTimer > 0) {
        return world.minions.some(u => ledByFang(u, world.mechs)) ? '金圈小兵 · 攻城翻倍'
          : '持牙靠近' + laneName(tower.lane, pilot.team) + '小兵';
      }
      if (world.mechs.some(m => m.team !== pilot.team && m.overlordBuffTimer > 0)) return '对手夺牙 · 归位再练';
      return '牙已消散 · 归位再练';
    }
    return siegeHint(world, tower, pilot);
  }

  clearBlockHint() {
    if (this.blockedAt == null) return;
    if (this.help.textContent === blockedHint) this.help.textContent = this.feat || this.hint;
    this.blockedAt = null;
  }

  showExchange(round, won) {
    const basic = Math.round(round.basic);
    const total = Math.round(round.basic + round.skill);
    document.getElementById('exchange-total').textContent = total;
    document.getElementById('exchange-basic').textContent = basic;
    document.getElementById('exchange-skill').textContent = total - basic;
    document.getElementById('exchange-bar').style.width = (total ? 100 * basic / total : 0) + '%';
    let comparison = '';
    if (won && !this.world.practice.attempt) {
      const time = Math.round((round.lastAt - round.firstAt) * 100);
      const key = round.rival.heroIdx + '/' + round.cover;
      const previous = this.lastWins.get(key);
      if (previous != null) {
        const delta = previous - time;
        comparison = delta === 0 ? '与上次同速' :
          (delta > 0 ? '快' : '慢') + '了 ' + (Math.abs(delta) / 100).toFixed(2) + ' 秒';
      }
      this.lastWins.set(key, time);
    }
    document.getElementById('exchange-delta').textContent = comparison;
    this.showResult(true);
  }

  exchangeFeedback(pilot, round) {
    const rival = round.rival;
    const { attempt, echoHits } = this.world.practice;
    if (attempt) this.coach.review(pilot);
    if (rival.dead || pilot.dead) {
      const title = rival.dead ? (pilot.dead ? '同时倒下' : '击倒对手') : '对练落败';
      this.title.textContent = title;
      document.getElementById('practice-rule').textContent = !attempt && this.tide.hidden ? '归位再练' : '';
      // One clock per exercise. The coach times releases. Only the
      // independent duel measures time from the first hit to a kill.
      this.help.textContent = !rival.dead || !round.hits ? '对手剩 ' + Math.ceil(rival.hp) + ' 血'
        : attempt ? '共命中 ' + round.hits + ' 次'
        : round.hits + ' 击 · ' + (round.lastAt - round.firstAt).toFixed(2) + ' 秒';
      round.done = true;
      this.showExchange(round, rival.dead && !pilot.dead && round.hits > 0);
      this.fade = resultFade;
      this.clearInput();
      return;
    }
    const rear = round.rear;
    let note = fanTip(this.world, pilot);
    if (attempt && pilot.allyHealing > 0 && attempt.index < attempt.steps.length) {
      note = '同伴恢复 ' + Math.round(pilot.allyHealing) + ' 血';
    } else if (round.blockedAt != null && this.world.simTime - round.blockedAt < 1.1) {
      note = '蛫挡下虎齿';
    } else if (rear && attempt && (echoHits > 0 || attempt.index === attempt.steps.length)) {
      note = rear.name + ' ' + Math.ceil(rear.maxHp) + ' → ' + Math.ceil(rear.hp);
    } else if (!note) {
      note = round.hits ? round.hits + ' 击 · 剩 ' + Math.ceil(rival.hp) + ' 血' : this.hint;
    }
    if (this.help.textContent !== note) this.help.textContent = note;
    if (round.hits || pilot.recoverCd > 0 || pilot.skillCooldowns.some(cd => cd > 0)) this.resume(.3);
  }

  feedback(pilot) {
    const rival = this.world.practice.lookout;
    if (rival) {
      const sky = this.world.weather;
      const title = (sky.night ? '夜 ' : '昼 ') + pilotSight(sky) + '步';
      const toggle = sky.night ? '天亮' : '入夜';
      const status = hiddenFrom(this.world, rival, pilot.team) ? '未见' :
        isBrushExposed(rival) ? '显形' : '可见';
      const gap = Math.ceil(Math.hypot(pilot.x - rival.x, pilot.y - rival.y));
      const note = rival.dead ? '已击败 · 点归位' : '相距' + gap + ' · ' + status;
      if (this.title.textContent !== title) this.title.textContent = title;
      if (this.tide.textContent !== toggle) this.tide.textContent = toggle;
      if (this.help.textContent !== note) this.help.textContent = note;
      return;
    }
    if (this.atlas) return this.atlas.sync();
    const round = this.world.practice?.exchange;
    if (round) return this.exchangeFeedback(pilot, round);
    const sky = this.world.practice.weather;
    if (sky) {
      const cue = bendHint(this.world, pilot);
      const title = sky.phase;
      const tide = sky.level < .5 ? '候雨' : '候晴';
      if (this.title.textContent !== title) this.title.textContent = title;
      if (this.tide.textContent !== tide) this.tide.textContent = tide;
      if (this.help.textContent !== cue) this.help.textContent = cue;
      return;
    }
    if (this.world.practice.firstStone) {
      const note = firstThrowHint(this.world, pilot);
      if (note && this.help.textContent !== note) this.help.textContent = note;
      return;
    }
    if (this.world.practice.scene === 'portal') {
      const door = portalAt(this.world, pilot);
      const note = !door ? '走进门边的光圈' :
        door.cd > 0 ? door.lair + '岸 · 两端冷却' : this.hint;
      if (this.help.textContent !== note) this.help.textContent = note;
      return;
    }
    if (this.tower || this.camp) {
      const hint = this.drillHint(pilot);
      if (this.help.textContent !== hint) this.help.textContent = hint;
      return;
    }
    if (stoppedByRival(this.world, pilot)) {
      this.blockedAt ??= this.world.simTime;
      if (this.world.simTime - this.blockedAt > .22 && this.help.textContent !== blockedHint) {
        this.help.textContent = blockedHint;
      }
    } else this.clearBlockHint();
    if (this.pounce && !pilot.landing) {
      const leap = this.pounce.skill.id === 'hunt';
      this.help.textContent = this.pounce.hits > 0
        ? (leap ? '逐豹命中 · 试试虎搏' : '虎搏命中')
        : (leap ? '逐豹落空 · 换个落点' : '虎搏落空 · 靠近再扑');
      this.pounce = null;
      this.feat = pilotFeat(pilot);
      return;
    }
    if (this.leap && !pilot.landing) {
      const hits = (pilot.featHits || 0) - this.beforeLeap;
      this.help.textContent = hits > 0 ? '一鼓击中 ' + hits + ' 名对手' :
        this.leap.charged ? '未伤到对手 · 换个落点' : '试试在空中接鼓震';
      this.feat = pilotFeat(pilot);
      this.leap = null;
      return;
    }
    if (this.world.practice?.echoHits > this.echoHits) {
      this.echoHits = this.world.practice.echoHits;
      this.help.textContent = '余雷命中 · 试把对手拖上岸';
      return;
    }
    const ready = this.world.simTime >= this.resultAt;
    if (!ready && pilot.ownSkill === 'ghost') return;
    const result = pilotFeat(pilot);
    if (result !== this.feat) {
      this.feat = result;
      const reflected = pilot.ownSkill === 'shield' &&
        this.world.barrageArrows.some(a => a.owner === pilot.id && a.style === 'scute');
      this.help.textContent = reflected ? '格挡成功 · 飞箭弹回' : result || this.hint;
    } else if (!ready) {
      return;
    } else if (this.waitForTide != null && pilot.waterPushes === this.waitForTide) {
      this.waitForTide = null;
      this.help.textContent = '试试引水再推';
    } else if (!this.feat && pilot.waterPushes > this.pushes) {
      this.waitForTide = null;
      this.pushes = pilot.waterPushes;
      this.help.textContent = '借水击退 ' + this.pushes + ' 次';
    } else if (!this.feat && pilot.allyHealing > this.healing && pilot.ownSkill === 'greed') {
      this.healing = pilot.allyHealing;
      this.help.textContent = '为同伴恢复 ' + Math.round(this.healing) + ' 点';
    }
  }

  tick(dt) {
    if (document.hidden) return;
    const world = this.world;
    const pilot = world.getLocalMech();
    const step = Math.min(.06, dt);
    if (pilot.moveThrottle || pilot.input.attackHeld) this.resume(.8);
    if (world._camPeek || world._camAttackAim || this.renderer._skillAim) this.cameraTime = 1.4;
    const active = !this.drag && !this.suspended;
    if (active && this.finished && this.fade > 0) {
      // Leave the hit count and time available for comparison without
      // freezing a white impact or damage numerals over the character.
      this.fade -= step;
      // A lethal tap can end the simulation in the same frame it lit up.
      if (this.lesson && this.coach.lit) this.coach.sync(resultFade - this.fade);
      world.stepVFX(step);
      world.updateCamera(step);
    } else if (this.lesson && active && !this.finished) {
      this.lesson.advance(step);
      this.coach.sync();
      this.app._drainWorldAudioAndHaptics();
      if (this.finished) this.fade = resultFade;
    } else if (active && !this.finished && this.running > 0) {
      world.advanceFrame(step);
      this.app._drainWorldAudioAndHaptics();
      this.feedback(pilot);
      this.running -= step;
      const camp = this.camp;
      if (camp && world.neutrals.some(n => (n === camp || n.parentId === camp.id) && n.alive &&
          (n.aggroTargetId || n.strike || n.aoeWindup > 0 || n.pushTime > 0 ||
           Math.hypot(n.x - n.homeX, n.y - n.homeY) > .25))) this.resume(.3);
      if (world.portals[0]?.cd > 0 || (!world.practice.firstStone && world.zones.some(z => z.team === -1))) this.resume(.2);
      if (world.practice.scene === 'defense' && (world.mechs[1].sniperTimer > 0 || world.swoops.length)) this.resume(.3);
      if ((this.tower && !this.tower.destroyed && world.minions.length) || this.camp?.dropTime > 0) this.resume(1);
      if (!this.finished && (pilot.dead || (!this.tower && world.mechs.some(m => m.dead)))) {
        this.defeatedFor += step;
        this.resume(.2);
        if (this.defeatedFor > 1.2) return this.reset();
      }
    } else if (active && this.cameraTime > 0) {
      world.updateCamera(step);
      this.cameraTime -= step;
    } else if (!this.dirty && this.art === artRevision && this.layout === this.app._hudLayout && this.renderer.camera) {
      return;
    }
    this.paint();
  }

  paint() {
    this.app.hud.syncHUD(this.world);
    this.app.hud.syncSkillPads(this.world);
    this.app.renderWorld();
    this.art = artRevision;
    this.layout = this.app._hudLayout;
    this.dirty = false;
  }

  destroy() {
    this.abort.abort();
    this.atlas?.close();
    if (this.music) {
      this.musicHome.insertBefore(this.music, this.musicAfter);
      this.app.sound.stopBGM(.1);
    }
    this.speaker.classList.remove('icon-btn');
    document.getElementById('btn-lobby-bgm').before(this.speaker);
    this.clearInput();
    this.coach.clear();
    this.app.world = this.menu;
    this.app.practice = null;
    this.showResult(false);
    this.app.hud.shell.removeAttribute('data-practice');
  }

  close() {
    this.destroy();
    if (this.menu.state === 'gameover') {
      // Restore the original report, without settling this match a second time.
      const report = this.app.hud.elOvOver;
      report.classList.add('visible');
      report.setAttribute('aria-hidden', 'false');
      this.app.syncPauseUI();
      this.renderer.reset(0);
      document.getElementById('go-note-try').focus({ preventScroll: true });
      return;
    }
    this.app.returnToMenu();
    document.getElementById(this.atlas ? 'training-menu' : this.fromLesson ? 'learn-combo' : 'try-skill').focus({ preventScroll: true });
  }
}
