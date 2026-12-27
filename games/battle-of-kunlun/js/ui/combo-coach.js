import { getHeroKit } from '../core/constants.js';
import { basicAttackPlan } from '../engine/basic-attack.js';
import { comboKeys, comboSteps } from '../engine/combo-lesson.js';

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
    this.row.setAttribute('aria-label', comboKeys(pilot.ownSkill));
    this.keys = comboSteps(pilot.ownSkill).map(step => {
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
    if (done) {
      const success = phase === 'finished' && !pilot.dead && !next;
      title.textContent = success ? (watching ? '示范结束' : '跟练完成') : '未连上';
      this.hint.textContent = success ? (watching ? '点跟练，换你试试' : '点自由练，自己连') : '归位再试一次';
      help.textContent = pilot.allyHealing > 0 ? '为同伴恢复 ' + Math.round(pilot.allyHealing) + ' 血'
        : round.hits + ' 击 · ' + (round.rival.dead ? '击倒对手' : '剩 ' + Math.ceil(round.rival.hp) + ' 血');
      return;
    }
    title.textContent = (watching ? 'AI 示范 ' : '跟练 ') + Math.min(steps.length, index + 1) + '/' + steps.length;
    if (suspended) {
      this.hint.textContent = '已暂停';
      help.textContent = '点继续，接着上一招';
      return;
    }
    if (!cue) {
      this.hint.textContent = next ? '等 ' + next.key + ' 亮起' : '看最后一击';
      help.textContent = next?.hint || '等待招式生效';
      return;
    }
    const { slot, key } = next;
    this.lit = slot < 0 ? app.input.attackButton : app.input.skillButtons[slot];
    this.lit.classList.add('lesson-cue');
    renderer.setSkillAim(slot < 0 ? { slot, basic: basicAttackPlan(world, pilot, null) } : { slot });
    const name = slot < 0 ? '普攻' : getHeroKit(pilot.heroIdx)[slot].name;
    this.hint.textContent = (watching ? 'AI 按 ' : wrong ? '请按 ' : '按 ') + key + ' · ' + name;
    help.textContent = wrong ? '点右侧亮起的键' :
      pilot.ownSkill === 'frenzy' && slot === 1 && round.rival.role === 'warrior' ? '展羽治疗伤员' : next.hint;
  }
}
