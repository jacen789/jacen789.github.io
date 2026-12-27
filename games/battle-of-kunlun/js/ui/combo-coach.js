import { getHeroKit } from '../core/constants.js';
import { glideSource, hasWaterPath } from '../core/valley.js';
import { basicAttackPlan } from '../engine/basic-attack.js';
import { comboKeys, comboSteps } from '../engine/combo-lesson.js';

const finishTips = {
  barrage: '看飞鳞连续追射', sniper: '看猎影再次扑来', greed: '留在伤员身边',
  dance: '等第三拍落下', drought: '看完三轮灼伤',
};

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
    this.row.setAttribute('aria-label', comboKeys(pilot.ownSkill, lesson?.round));
    this.keys = comboSteps(pilot.ownSkill, lesson?.round).map(step => {
      const k = document.createElement('kbd');
      k.textContent = step.key;
      return k;
    });
    this.row.replaceChildren(...this.keys);
    if (lesson) this.sync();
  }

  sync() {
    const { app, title, help, renderer, lesson, suspended } = this.ground;
    const { mode, phase, next, index, steps, wrong, pilot, round, world } = lesson;
    const state = [phase, index, wrong, suspended].join('/');
    if (state === this.state) return;
    this.state = state;
    const watching = mode === 'watch';
    const done = round.done;
    const cue = phase === 'cue' && !suspended;
    this.show.textContent = watching ? (done ? '再看' : suspended ? '继续' : '暂停') : 'AI 示范';
    this.follow.textContent = watching ? '跟练' : suspended && !done ? '继续' : '重练';
    this.keys.forEach((k, i) => {
      k.classList.toggle('complete', i < index);
      if (i === index && cue) k.setAttribute('aria-current', 'step');
      else k.removeAttribute('aria-current');
    });
    this.lit?.classList.remove('lesson-cue');
    this.lit = null;
    renderer.setSkillAim(null);
    const sky = round.comparison?.sky?.title;
    if (done) {
      const success = phase === 'finished' && !pilot.dead && !next;
      title.textContent = success ? (watching ? '示范结束' : '跟练完成') : '未连上';
      this.hint.textContent = success ? (watching ? '点跟练，换你试试' : '点自由练，自己连') : '归位再试一次';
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
    title.textContent = (sky ? sky + '·' : '') + action + Math.min(steps.length, index + 1) + '/' + steps.length;
    if (suspended) {
      this.hint.textContent = '已暂停';
      help.textContent = '点继续，接着上一招';
      return;
    }
    if (!cue) {
      this.hint.textContent = next ? '等 ' + next.key + ' 亮起' : '按键已完成';
      help.textContent = next?.hint || (round.rear ? '看蛊雕的血条' : finishTips[pilot.ownSkill] || '看招式生效');
      return;
    }
    const { slot, key } = next;
    this.lit = slot < 0 ? app.input.attackButton : app.input.skillButtons[slot];
    this.lit.classList.add('lesson-cue');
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
