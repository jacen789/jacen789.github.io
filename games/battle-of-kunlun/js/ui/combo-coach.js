import { getHeroKit } from '../core/constants.js';
import { glideSource, hasWaterPath } from '../core/valley.js';
import { basicAttackPlan } from '../engine/basic-attack.js';
import { comboKeys, comboSteps } from '../engine/combo-lesson.js';

const finishTips = {
  barrage: '看飞鳞连续追射', sniper: '看猎影再次扑来', greed: '留在伤员身边',
  dance: '等第三拍落下', drought: '看完三轮灼伤',
};

// Free play never stops to ask for an input. Reading a jump or volley
// here allows the outcome to change after the player's last release.
export function attemptHint(world, pilot) {
  const { attempt, exchange: round, echoHits } = world.practice;
  const { index, steps, fan, jump } = attempt;
  if (!index && attempt.started) return '试从 ' + steps[0].key + ' 起手';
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
      return 'Q 射中 ' + hits + ' 箭' + (next ? ' · 按 ' + next.key : '');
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
    this.hint.textContent = 'J 普攻 · 按顺序出招';
    const round = this.ground.world.practice.exchange;
    this.row.setAttribute('aria-label', comboKeys(pilot.ownSkill, round));
    this.keys = comboSteps(pilot.ownSkill, round).map(step => {
      const k = document.createElement('kbd');
      k.textContent = step.key;
      return k;
    });
    this.row.replaceChildren(...this.keys);
    if (lesson) this.sync();
    else if (this.ground.world.practice.attempt) this.review(pilot);
  }

  review(pilot) {
    const { world } = this.ground;
    const { attempt } = world.practice;
    if (this.state !== attempt.index) {
      this.state = attempt.index;
      this.keys.forEach((key, i) => key.classList.toggle('complete', i < attempt.index));
    }
    const hint = attemptHint(world, pilot);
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
    const sky = round.comparison?.sky?.title;
    if (done) {
      const success = phase === 'finished' && !pilot.dead && !next;
      title.textContent = success ? (watching ? '示范结束' : '跟练完成') : '未连上';
      if (watching) document.getElementById('practice-reset').textContent = '再看';
      this.hint.textContent = success ? (watching ? '点跟练，换你试试' : '点自由练，自己连') : '再试一次';
      if (success && live) {
        const span = (lesson.lastCastAt - lesson.firstCastAt).toFixed(2);
        this.hint.textContent = steps.length + ' 键用时 ' + span + ' 秒';
      }
      if (success && round.rear) {
        const { rear } = round;
        const reached = world.practice.echoHits > 0;
        this.hint.textContent = reached ? '余雷传到后排' : '岸边断水，没传到';
        help.textContent = rear.name + ' ' + Math.ceil(rear.maxHp) + ' → ' + Math.ceil(rear.hp);
        return;
      }
      if (success && lesson.fan) {
        const hits = lesson.fan.get(round.rival.id) || 0;
        this.hint.textContent = sky + ' · Q 射中 ' + hits + ' 箭';
      }
      help.textContent = pilot.allyHealing > 0 ? '为同伴恢复 ' + Math.round(pilot.allyHealing) + ' 血'
        : round.hits + ' 击 · ' + (round.rival.dead ? '击倒对手' : '剩 ' + Math.ceil(round.rival.hp) + ' 血');
      return;
    }
    const action = watching ? (sky ? '示范 ' : 'AI 示范 ') : '跟练 ';
    title.textContent = live ? (sky ? sky + '·' : 'AI ') + '原速示范' :
      (sky ? sky + '·' : '') + action + Math.min(steps.length, index + 1) + '/' + steps.length;
    if (suspended) {
      this.hint.textContent = '已暂停';
      help.textContent = '点继续，接着上一招';
      return;
    }
    if (live) {
      this.hint.textContent = '看右侧按键节奏';
      help.textContent = index ? 'AI 按 ' + steps[index - 1].key + ' · ' + index + '/' + steps.length : '准备出招';
      return;
    }
    if (!cue) {
      this.hint.textContent = next ? '等 ' + next.key + ' 亮起' : '按键已完成';
      help.textContent = next?.hint || (round.rear ? '看蛊雕的血条' : finishTips[pilot.ownSkill] || '看招式生效');
      return;
    }
    const { slot, key } = next;
    renderer.setSkillAim(slot < 0 ? { slot, basic: basicAttackPlan(world, pilot, null) } : { slot });
    const name = slot < 0 ? '普攻' : getHeroKit(pilot.heroIdx)[slot].name;
    this.hint.textContent = (watching ? 'AI 按 ' : wrong ? '请按 ' : '按 ') + key + ' · ' + name;
    let tip = next.hint;
    if (round.rear && slot === 2) {
      tip = hasWaterPath(world, round.rival, round.rear) ? '积水已连到河里' : '陆吾脚下是干地';
    } else if (pilot.ownSkill === 'barrage' && slot === 1) {
      tip = glideSource(world, pilot) === 'night' ? '借夜色飞得更远' : '白天从岸边短跃';
    } else if (pilot.ownSkill === 'frenzy' && slot === 1 && round.rival.role === 'warrior') {
      tip = '展羽治疗伤员';
    }
    help.textContent = wrong ? '点右侧亮起的键' : tip;
  }
}
