import { keyLabel } from './key-layout.js';
import { buttonName, LESSON_KEYS, comboSteps } from '../engine/lesson-steps.js';
import { HERO_ROSTER } from '../core/constants.js';
import { ROUTES } from '../engine/combo-routes.js';
import { lessonResult } from './lesson-result.js';
import { glideSource, hasWaterPath } from '../core/valley.js';
import { basicAttackPlan } from '../engine/basic-attack.js';

const finishTips = {
  barrage: '看飞鳞连续追射', sniper: '看猎影再次扑来', greed: '留在伤员身边',
  dance: '等第三拍落下', drought: '看完三轮灼伤',
};

// Free play never stops to ask for an input. Reading a jump or volley
// here allows the outcome to change after the player's last release.
export function attemptHint(world, pilot) {
  const { attempt, exchange: round, echoHits } = world.practice;
  const { index, steps, fan, jump } = attempt;
  const trace = attempt.variants;
  if (trace?.choice) return '点 AI 示范看用法';
  if (attempt.aimHint && index) return attempt.aimHint;
  if (!index && trace?.recent.length) {
    if (trace.recent.length === 1) {
      const { slot } = trace.recent[0];
      return LESSON_KEYS[slot + 1] + ' · ' + buttonName(pilot.heroIdx, slot);
    }
    return '刚才 ' + trace.recent.map(press => LESSON_KEYS[press.slot + 1]).join('→');
  }
  if (!index && attempt.started) return '试从 ' + steps[0].key + ' 起手';
  if (round.lesson?.subject?.length === 1) {
    const { slot, key, hint } = steps[0];
    return index ? hint : key + ' · ' + buttonName(pilot.heroIdx, slot);
  }
  if (jump) {
    if (pilot.landing === jump) return jump.charged ? '已合鼓 · 等落地' : '落地前按 Q';
    if (!jump.charged) return index > 1 ? 'Q 晚了 · 起跳就按' : '错过合鼓 · 起跳按 Q';
    if (!round.rear) return pilot.featHits > attempt.beforeJump ? '合鼓命中' : '已合鼓 · 调整落点';
    if (echoHits > attempt.echoes) return '余雷命中';
    if (round.rival.shieldTimer > 0) return '护盾还在 · 跳近些';
    if (index === 2) return '落地了 · 按 F';
    if (world.groundMarks.some(mark => mark.source)) return '余雷沿水传开';
    return hasWaterPath(world, round.rival, round.rear) ? '留意震地范围' : '水路未接通';
  }
  if (fan) {
    const hits = fan.get(round.rival.id) || 0;
    if (hits) {
      const next = steps[index];
      return 'Q 射中 ' + hits + ' 箭' + (next ? ' · ' + (next.back ? '向后拖 ' : '按 ') + next.key : '');
    }
    if (!world.barrageArrows.some(a => a.volley === fan)) return 'Q 落空 · 贴近再试';
  }
  if (index < steps.length) {
    const { key, hint } = steps[index];
    return key === 'J' && !hint.includes('普攻') ? 'J 普攻 · ' + hint : key + ' · ' + hint;
  }
  if (pilot.allyHealing > 0) return '为同伴恢复 ' + Math.round(pilot.allyHealing) + ' 血';
  const seconds = (attempt.lastAt - attempt.firstAt).toFixed(2);
  return steps.length + ' 键用时 ' + seconds + ' 秒';
}

// A long glide still misses at either end. Wait for the side arrows
// before suggesting a correction. A later salvo has its own hit map.
export function fanTip(world, pilot) {
  const { attempt, exchange } = world.practice;
  const fan = attempt?.fan;
  if (!fan) return '';
  const hits = fan.get(exchange.rival.id);
  if (!hits || hits >= 3 || world.barrageArrows.some(a => a.volley === fan)) return '';
  if (attempt.steps[0].key === 'Q') return '贴近对手再按 Q';
  if (!attempt.firedInAir) return 'Q 晚了 · 落地会推远';
  if (pilot.shortGlide) return '岸上短跃 · 试入夜';
  return attempt.index < attempt.steps.length ? '出箭时还没飞近' : '下次飞近再按 Q';
}

// The normal pads and their real targeting preview double as the visual cue.
// Never put a prompt over the player, a projectile or the landing position.
export class ComboCoach {
  constructor(ground) {
    this.ground = ground;
    this.card = document.getElementById('combo-coach');
    this.caption = document.getElementById('lesson-title');
    this.row = document.getElementById('combo-keys');
    this.hint = document.getElementById('combo-hint');
    this.show = document.getElementById('combo-show');
    this.follow = document.getElementById('combo-follow');
  }

  clear() {
    this.lit?.classList.remove('lesson-cue');
    this.lit = null;
    this.ground.renderer.setSkillAim(null);
    this.card.hidden = true;
    this.ground.app.hud.shell.removeAttribute('data-combo');
    this.ground.app.hud.shell.removeAttribute('data-lesson');
    this.state = '';
  }

  setup(pilot) {
    const { app, lesson } = this.ground;
    app.hud.shell.setAttribute('data-combo', '');
    if (lesson) app.hud.shell.setAttribute('data-lesson', lesson.mode);
    this.card.hidden = false;
    this.show.textContent = 'AI 示范';
    this.follow.textContent = '跟练';
    this.hint.textContent = keyLabel('J 普攻 · 按顺序出招');
    const trace = this.ground.world.practice.attempt?.variants;
    if (trace) this.row.style.setProperty('--combo-rows', trace.limit);
    else this.row.style.removeProperty('--combo-rows');
    this.showSteps(pilot);
    if (lesson) this.sync();
    else if (this.ground.world.practice.attempt) this.review(pilot);
  }

  showSteps(pilot, variant = null) {
    this.variant = variant;
    this.state = '';
    const round = this.ground.world.practice.exchange;
    const subject = round.lesson?.subject;
    const { name, skill } = HERO_ROSTER[pilot.heroIdx];
    const main = ROUTES[skill].combo;
    this.caption.textContent = variant ? '按法 · ' + variant.title : subject === 'trait' ? round.lesson.title :
      name + ' · ' + (subject?.length === 1 ? '单招' : round.rear ? '借水传雷' : round.lesson?.title || main.title);
    const steps = variant?.steps ?? comboSteps(skill, round);
    this.row.setAttribute('aria-label', steps.map(s => keyLabel(s.key) + (s.back ? '向后' : '')).join(' → '));
    this.keys = [];
    this.row.replaceChildren(...steps.map(step => {
      const line = document.createElement('span');
      const k = document.createElement('kbd');
      k.textContent = keyLabel(step.key);
      this.keys.push(k);
      const label = document.createElement('span');
      label.textContent = buttonName(pilot.heroIdx, step.slot);
      line.append(k, label);
      if (step.slot < 0 || step.back) {
        const detail = document.createElement('small');
        detail.textContent = step.back ? '向后' : '普攻';
        line.append(detail);
      }
      return line;
    }));
  }

  review(pilot) {
    const { world } = this.ground;
    const { attempt } = world.practice;
    const variant = attempt.variants?.choice ?? null;
    if (this.variant !== variant) this.showSteps(pilot, variant);
    const completed = variant ? variant.steps.length : attempt.index;
    if (this.state !== completed) {
      this.state = completed;
      this.keys.forEach((key, i) => key.classList.toggle('complete', i < completed));
    }
    const hint = keyLabel(attemptHint(world, pilot));
    if (this.hint.textContent !== hint) this.hint.textContent = hint;
  }

  sync(afterFinish = 0) {
    const { app, title, help, renderer, lesson, suspended } = this.ground;
    const { mode, watching, phase, next, index, steps, wrong, pilot, round, world } = lesson;
    const live = mode === 'realtime';
    // Slow playback previews the next tap. At match speed only flash
    // an actual release, including two successive taps on the same pad.
    const cue = !live && phase === 'cue';
    const flash = live && index > 0 && world.simTime - lesson.lastCastAt + afterFinish < .16;
    const lit = suspended ? -1 : cue ? index : flash ? index - 1 : -1;
    const state = [phase, index, wrong, suspended, lit].join('/');
    if (state === this.state) return;
    this.state = state;
    const done = round.done;
    const alternate = live ? '看慢放' : '看原速';
    this.show.textContent = watching ? (done ? alternate : suspended ? '继续' : '暂停') : 'AI 示范';
    this.follow.textContent = watching ? '跟练' : suspended && !done ? '继续' : '重练';
    this.keys.forEach((k, i) => {
      k.classList.toggle('complete', i < index && i !== lit);
      if (i === lit) k.setAttribute('aria-current', 'step');
      else k.removeAttribute('aria-current');
    });
    this.lit?.classList.remove('lesson-cue');
    this.lit = null;
    renderer.setSkillAim(null);
    if (lit >= 0) {
      const { slot } = steps[lit];
      this.lit = slot < 0 ? app.input.attackButton : app.input.skillButtons[slot];
      this.lit.classList.add('lesson-cue');
    }
    const sky = round.lesson?.condition || round.comparison?.sky?.title;
    if (done) {
      const success = phase === 'finished' && !pilot.dead && !next;
      title.textContent = success ? (watching ? '示范结束' : '跟练完成') : '未连上';
      if (watching) document.getElementById('practice-reset').textContent = '再看';
      this.hint.textContent = success ? (watching ? '点跟练，换你试试' : '点自由练，自己连') : '再试一次';
      if (!success) {
        help.textContent = keyLabel(next ? '没接上 ' + next.key + ' · ' + buttonName(pilot.heroIdx, next.slot) : '自己先倒下了');
        return;
      }
      if (live) {
        const span = (lesson.lastCastAt - lesson.firstCastAt).toFixed(2);
        this.hint.textContent = steps.length + ' 键用时 ' + span + ' 秒';
      }
      if (round.rear) {
        const { rear } = round;
        const reached = world.practice.echoHits > 0;
        this.hint.textContent = reached ? '余雷传到后排' : '岸边断水，没传到';
        help.textContent = rear.name + ' ' + Math.ceil(rear.maxHp) + ' → ' + Math.ceil(rear.hp);
        return;
      }
      if (round.lesson) {
        const result = lessonResult(lesson);
        const condition = round.lesson.condition;
        if (condition) {
          title.textContent = condition;
          const previous = this.readings?.get(round.comparison.action);
          this.hint.textContent = previous ? round.comparison.action + ' · ' + previous : '点「换' + round.comparison.action + '」对照';
          this.readings ??= new Map();
          this.readings.set(condition, result);
        } else if (round.lesson.steps.length === 1) {
          this.hint.textContent = watching ? '点跟练，自己试' : '点换课，看另一招';
        }
        help.textContent = keyLabel(result);
        return;
      }
      if (lesson.fan) {
        const hits = lesson.fan.get(round.rival.id) || 0;
        this.hint.textContent = keyLabel(sky + ' · Q 射中 ' + hits + ' 箭');
      }
      help.textContent = keyLabel(lessonResult(lesson));
      return;
    }
    const action = watching ? (sky ? '示范 ' : 'AI 示范 ') : '跟练 ';
    title.textContent = live ? (sky ? sky + '·' : 'AI ') + '原速示范' :
      (sky ? sky + '·' : '') + action + Math.min(steps.length, index + 1) + '/' + steps.length;
    if (round.lesson?.condition) title.textContent = round.lesson.condition;
    if (suspended) {
      this.hint.textContent = '已暂停';
      help.textContent = '点继续，接着上一招';
      return;
    }
    if (live) {
      this.hint.textContent = '看按键亮起的节奏';
      const last = steps[index - 1];
      help.textContent = keyLabel(last ? 'AI 按 ' + last.key + ' · ' + buttonName(pilot.heroIdx, last.slot) : '准备出招');
      return;
    }
    if (!cue) {
      const last = steps[index - 1];
      this.hint.textContent = keyLabel(next ? '等 ' + next.key + ' 亮起' :
        (watching ? 'AI 已按 ' : '已按 ') + last.key + ' · ' + buttonName(pilot.heroIdx, last.slot));
      help.textContent = keyLabel(next?.hint || (round.rear ? '看蛊雕的血条' : round.lesson ? last.hint : finishTips[pilot.ownSkill] || '看招式生效'));
      return;
    }
    const { slot, key } = next;
    renderer.setSkillAim(slot < 0 ? { slot, basic: basicAttackPlan(world, pilot, null) } :
      { slot, angle: lesson.angle, distance: next.distance, manual: next.back });
    const name = buttonName(pilot.heroIdx, slot);
    this.hint.textContent = keyLabel((watching ? 'AI 按 ' : wrong ? '请按 ' : '按 ') + key + ' · ' + name);
    let tip = next.hint;
    if (round.rear && slot === 2) {
      tip = hasWaterPath(world, round.rival, round.rear) ? '积水已连到河里' : '陆吾脚下是干地';
    } else if (pilot.ownSkill === 'barrage' && slot === 1 && !next.back) {
      const source = glideSource(world, pilot);
      tip = source === 'night' ? '借夜色飞得更远' : source === 'water' ? '借弱水飞得更远' : '白天从岸边短跃';
    } else if (pilot.ownSkill === 'frenzy' && slot === 1 && round.rival.role === 'warrior') {
      tip = '展羽治疗伤员';
    }
    if (!watching && next.back) tip = '跟练代瞄 · 自由练向后拖';
    help.textContent = keyLabel(wrong ? '点亮起的招式' : tip);
  }
}
