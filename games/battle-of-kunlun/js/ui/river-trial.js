import { hiddenFrom } from '../core/team-sight.js';
import { prepareLessonArt } from '../render/sprites.js';
import { RESULT_FADE } from './practice-duel.js';

// One beat of the regular river drill. Reuse its reset button and keyboard
// binding. Swapping actor or tide returns to free practice.
export class RiverTrial {
  constructor(ground) {
    this.ground = ground;
    this.strip = document.getElementById('river-trial');
    this.hint = document.getElementById('river-hint');
    this.button = document.getElementById('practice-reset');
    this.close = document.getElementById('practice-close');
    this.skill = ground.app.input.skillButtons[0];
    this.strip.append(this.button);
    this.strip.hidden = false;
    this.close.textContent = '备战';
    this.touch = ground.app._isTouchDevice;
    this.first = true;
  }

  reset() {
    this.stopped = this.first;
    if (this.first) {
      this.first = false;
      this.wait = 2.5;
      prepareLessonArt(this.ground.world.mechs).then(() => { this.wait = 0; });
    }
    this.label(this.stopped ? '开始' : '重来');
    this.cue(this.stopped ? '夔抬脚时' + (this.touch ? '点「衔石」' : '按 Q 衔石') : '等夔抬脚');
  }

  loading(step) {
    if (this.wait <= 0 || this.stopped) return false;
    this.wait -= step;
    this.cue('正在载入河湾');
    return true;
  }

  label(text) {
    this.button.textContent = text;
    this.button.title = text + ' (' + this.button.getAttribute('aria-keyshortcuts') + ')';
    this.strip.classList.toggle('running', !this.stopped);
  }

  cue(text, light = false) {
    if (this.hint.textContent === text) return;
    this.hint.textContent = text;
    this.skill.classList.toggle('lesson-cue', light);
  }

  follow(pilot, traces) {
    if (this.stopped || this.wait > 0) return;
    const { ground } = this;
    const { world } = ground;
    const sky = world.practice.weather;
    // The initial hit on the fish can still turn into a midstream cut.
    if (world.groundMarks.some(mark => mark.source)) return this.cue('余雷沿水追来');
    if (sky.outcome || world.simTime >= 4) {
      this.stopped = true;
      ground.fade = RESULT_FADE;
      this.label('再试');
      return this.cue(sky.echoDamage ? '余雷命中 · −' + Math.round(sky.echoDamage) :
        traces[sky.outcome] || '夔未出手 · 等抬脚');
    }
    if (pilot.skillCooldowns[0] > 0) return this.cue('看石滩落在哪');
    if (sky.lift > 0 && !hiddenFrom(world, world.mechs[1], pilot.team)) {
      return this.cue(this.touch ? '现在点「衔石」' : '现在按 Q 衔石', true);
    }
    this.cue('等夔抬脚');
  }

  leave() {
    this.skill.classList.remove('lesson-cue');
    this.strip.hidden = true;
    this.close.before(this.button);
    this.close.textContent = '返回';
    this.label('归位');
    this.ground.trial = null;
  }
}
