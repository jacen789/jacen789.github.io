import { HERO_ROSTER } from '../../star-core-arena/js/core/constants.js';
import { CommandBattle, MISSIONS, ORDERS } from '../../star-core-arena/js/engine/command-battle.js';
import { recordCommands, replayCommands, validRecording } from '../../star-core-arena/js/engine/command-history.js';
import { CommandRenderer } from '../../star-core-arena/js/render/command.js';
import { readStorageItem, removeStorageItem, writeStorageItem } from '../../star-core-arena/js/platform/storage.js';

const STORAGE = 'star_command_v1';
const SAVED = 'star_command_match_v1';
const COACH = 'star_command_coach';
const PACE = 'star_command_pace';
const ACTIONS = { advance: '全队推进', guard: '展开护盾', burst: '星爆出击' };
const GOALS = [9, 11, 13];
const PACES = [
  { id: 'calm', label: '从容', rate: 1.05 },
  { id: 'steady', label: '标准', rate: 1.3 },
  { id: 'brisk', label: '利落', rate: 1.65 },
];

function loadProgress() {
  let data;
  try { data = JSON.parse(readStorageItem(STORAGE)); } catch { /* invalid record */ }
  let locked = false;
  return MISSIONS.map((_, i) => {
    const best = data?.[i];
    if (locked || !Number.isInteger(best?.steps) || best.steps <= 0) {
      locked = true;
      return null;
    }
    return { steps: best.steps, defended: best.defended === true, independent: best.independent === true };
  });
}

export function nextInstruction(b, coach = true) {
  if (b.phase === 'moving') return ACTIONS[b.order] + ' · 行动后会停下来等你';
  if (!coach) {
    if (b.incoming) return '风暴会同时攻击我方机甲和建筑。';
    if (b.stormIn === 2) return '下一步有风暴。护盾用过要歇一步。';
    if (b.target.armored) return '敌方' + b.targetName + '有重甲，普通攻击只能打出四分之一伤害。';
    if (!b.turn) return b.rules.description;
    return b.inReach ? '队伍已接近敌方' + b.targetName + '，推进时会集中火力。' :
      '本步目标 · ' + (b.enemyTower.destroyed ? '摧毁水晶' : '攻下守护塔') + '　/　' + b.stormIn + ' 步后有风暴';
  }
  if (!b.turn) return b.mission === 0 ? '先点「推进」。队伍会自己走，走完就停。' : b.rules.description;
  if (b.burstFinishesTarget && b.enemyTower.destroyed) return b.incoming ?
    '星爆比风暴快！现在就能击破水晶。' : '只差最后一击。星爆可以直接击破水晶。';
  if (b.incoming) return b.canGuard ? '风暴将至！用护盾保护全队和建筑。'
    : '护盾还没准备好，先攻击敌方' + b.targetName + '。';
  if (b.stormIn === 2) return b.canBurst ? '先用星爆。留好护盾，下一步有风暴。' :
    '下一步有风暴。现在用护盾，下步就用不了。';
  if (b.recommendation === 'guard') return '队友受伤了。护盾能恢复生命，也能攒能量。';
  if (b.target.armored) return b.canBurst ? '用星爆击碎' + b.targetName + '的重甲。' : '先推进攒能量，再用星爆破甲。';
  if (b.canBurst) return '能量满了！点「星爆」攻击' + b.targetName + '和附近的敌人。';
  if (b.turn === 1) return '再推进一次，攒满两格能量就能用星爆。';
  return (b.enemyTower.destroyed ? '击破敌方水晶就能获胜。' : '先攻下敌方守护塔。') + '想好再点，不限时。';
}

export class CommandView {
  constructor(root, { sound, playSound, toggleSound, selection, setSelection, sprites, onExit }) {
    this.root = root;
    this.selection = selection;
    this.setSelection = setSelection;
    this.onExit = onExit;
    this.sound = sound;
    this.playSound = playSound;
    this.active = false;
    this.previewOrder = null;
    this.popups = [];
    this.shake = 0;
    this.progress = loadProgress();
    this.saved = null;
    try {
      const data = JSON.parse(readStorageItem(SAVED));
      if (validRecording(data) && (!data.mission || this.progress[data.mission - 1])) this.saved = data;
    } catch { /* A damaged save must not prevent starting a new game. */ }
    this.coach = readStorageItem(COACH) !== 'off';
    const savedPace = readStorageItem(PACE);
    const pIdx = PACES.findIndex(p => p.id === savedPace);
    this.paceIndex = pIdx >= 0 ? pIdx : 1;
    const get = name => root.querySelector('#cmd-' + name);
    this.get = get;
    this.buttons = [...root.querySelectorAll('.cmd-orders button')];
    this.screen = root.querySelector('.cmd-screen');
    this.shade = root.querySelector('.cmd-shade');
    this.timer = root.querySelector('.cmd-timer');
    this.renderer = new CommandRenderer(get('canvas'), sprites, () => this.redraw());
    this.observer = new ResizeObserver(() => this.redraw());
    this.observer.observe(get('canvas'));
    this.abort = new AbortController();
    const bind = (el, type, fn) => el?.addEventListener(type, fn, { signal: this.abort.signal });
    for (const btn of this.buttons) {
      bind(btn, 'click', () => this.choose(btn.value));
      bind(btn, 'pointerenter', () => { this.previewOrder = btn.value; this.redraw(); });
      bind(btn, 'focus', () => { this.previewOrder = btn.value; this.redraw(); });
      bind(btn, 'pointerleave', () => { if (this.previewOrder === btn.value) { this.previewOrder = null; this.redraw(); } });
      bind(btn, 'blur', () => { if (this.previewOrder === btn.value) { this.previewOrder = null; this.redraw(); } });
    }
    bind(get('menu'), 'click', () => this.pause(true));
    bind(get('undo'), 'click', () => this.undo());
    bind(get('pause'), 'click', () => this.pause());
    bind(get('pace'), 'click', () => this.cyclePace());
    bind(get('coach'), 'click', () => this.setCoach(!this.coach));
    bind(get('mute'), 'click', () => { toggleSound(); this.syncSound(); });
    bind(root, 'cancel', e => { e.preventDefault(); this.togglePause(); });
    bind(window, 'keydown', e => {
      if (!this.active) return;
      if (e.repeat && (e.key === 'Enter' || e.key === ' ')) e.preventDefault();
      if (e.ctrlKey || e.metaKey || e.altKey || e.repeat) return;
      const order = ORDERS[Number(e.key) - 1];
      if (e.key === 'Escape' || e.key.toLowerCase() === 'p') {
        e.preventDefault();
        this.togglePause();
      } else if (e.key.toLowerCase() === 'z' && this.shade.hidden) {
        e.preventDefault();
        this.undo();
      } else if (order && this.shade.hidden) {
        e.preventDefault();
        this.choose(order);
      }
    });
    this.syncEntry();
  }

  syncEntry() {
    const note = document.getElementById('cmd-entry-note');
    if (!note) return;
    const n = this.progress.filter(Boolean).length;
    note.textContent = this.saved
      ? '继续　/　' + MISSIONS[this.saved.mission].name
      : n ? '单人 5V5　/　已通关 ' + n + ' 站' : '轻松入门　/　单人 5V5';
  }

  open(index) {
    if (index === undefined && this.saved) {
      this.restore(this.saved);
      return;
    }
    const first = this.progress.findIndex(entry => !entry);
    const mission = index ?? (first < 0 ? 0 : first);
    if (!MISSIONS[mission] || (mission && !this.progress[mission - 1])) return;
    this.startBattle(new CommandBattle({ ...this.selection(), mission }));
  }

  startBattle(battle, usedCoach = false) {
    this.active = true;
    this.usedCoach = usedCoach;
    this.battle = battle;
    this.previewOrder = null;
    this.popups = [];
    this.shake = 0;
    this._stormHandledTurn = -1;
    if (typeof this.root.showModal === 'function' && !this.root.open) this.root.showModal();
    this.renderer.center = null;
    this.get('mission').textContent = (battle.mission + 1) + '/' + MISSIONS.length + '　' + battle.rules.name;
    this.syncSound();
    this.checkpoint();
    if (battle.phase === 'upgrade') {
      this.sync();
      this.redraw();
      this.showUpgrade();
    } else this.resume();
  }

  cyclePace() {
    this.paceIndex = (this.paceIndex + 1) % PACES.length;
    writeStorageItem(PACE, PACES[this.paceIndex].id);
    this.sync();
  }

  checkpoint() {
    const b = this.battle;
    this.saved = b.turn && (b.phase === 'ready' || b.phase === 'upgrade')
      ? recordCommands(b, this.usedCoach) : null;
    this.persistent = this.saved
      ? writeStorageItem(SAVED, JSON.stringify(this.saved))
      : removeStorageItem(SAVED);
  }

  undo() {
    if (this.replay || !this.battle?.history.length || this.battle.phase === 'won') return;
    const prior = recordCommands(this.battle, this.usedCoach);
    prior.actions.pop();
    this.restore(prior);
  }

  restore(recording) {
    this.active = true;
    this.battle = null;
    if (typeof this.root.showModal === 'function' && !this.root.open) this.root.showModal();
    this.panel(MISSIONS[recording.mission].name, '正在回到战场', '准备好再发令，战局会等你。');
    this.option('返回作品库', () => this.close());
    this.recording = recording;
    this.replay = replayCommands(recording);
    this.replayBatch();
  }

  replayBatch() {
    const end = performance.now() + 11;
    do {
      const result = this.replay.next();
      if (!result.done) continue;
      this.replay = null;
      if (result.value) {
        result.value.feedback = '回到第 ' + (result.value.turn + 1) + ' 步';
        this.startBattle(result.value, this.recording.usedCoach);
      } else {
        this.open(this.recording.mission);
        this.get('feedback').textContent = '存档无法恢复，本关从头开始';
        this.get('feedback').hidden = false;
      }
      return;
    } while (performance.now() < end);
  }

  close() {
    this.replay = null;
    this.active = false;
    if (typeof this.root.close === 'function' && this.root.open) this.root.close();
    this.syncEntry();
    this.battle = null;
    if (this.onExit) this.onExit();
  }

  syncSound() {
    const mute = this.get('mute');
    mute.title = this.sound.enabled ? '关闭声音' : '打开声音';
    mute.setAttribute('aria-pressed', String(this.sound.enabled));
  }

  setCoach(value) {
    this.coach = value;
    writeStorageItem(COACH, value ? 'on' : 'off');
    this.sync();
  }

  choose(order) {
    const b = this.battle;
    if (!this.shade.hidden || b.phase !== 'ready') return;
    if (!b.choose(order)) {
      if (order === 'burst') this.get('hint').textContent =
        '星爆还差 ' + (2 - b.charge) + ' 格。推进和护盾各攒一格。';
      if (order === 'guard') this.get('hint').textContent = '护盾要歇一步。先选其他指令，下步就能用。';
      return;
    }
    this.previewOrder = null;
    if (order === 'guard' && this.popups) {
      this.popups.push({ x: b.defended.x, y: b.defended.y, text: '+65 护盾', color: '#6bf0cc', born: performance.now() });
    }
    this.usedCoach ||= this.coach;
    this.sound.unlock();
    this.playSound(order === 'burst' ? 'phaseShift' : order === 'guard' ? 'heal' : 'boost');
    this.sync();
  }

  togglePause() {
    if (this.replay) this.close();
    else if (this.shade.hidden) this.pause();
    else if (this.canResume) this.resume();
    else if (this.battle?.phase === 'lost' || this.battle?.phase === 'won') this.open(this.battle.mission);
    else if (this.battle?.phase === 'upgrade') this.resume();
  }

  chooseLeader() {
    const b = this.battle;
    if (!b || !this.setSelection) return;
    const cur = this.selection();
    this.panel('星核指挥　/　领队与阵营', '切换领队机甲', '切换后将从当前关卡第 1 步重新出发。');
    this.canResume = true;
    this.option('继续当前对局', () => this.resume(), true);
    this.option(cur.team === 0 ? '切换为红方阵营' : '切换为蓝方阵营', () => {
      this.setSelection({ heroIdx: cur.heroIdx, team: cur.team === 0 ? 1 : 0 });
      this.open(b.mission);
    });
    HERO_ROSTER.forEach((hero, idx) => {
      const label = (idx === cur.heroIdx ? '✓ ' : '') + hero.name;
      this.option(label, () => {
        this.setSelection({ heroIdx: idx, team: cur.team });
        this.open(b.mission);
      }, false, hero.roleLabel || hero.title || '');
    });
  }

  pause(chooseStage = false) {
    if (!this.active || !this.shade.hidden) return;
    const b = this.battle;
    const note = this.persistent ? '离开后下次打开会从上次完成的那一步继续。' : '存储不可用，关闭页面后进度会丢失。';
    this.panel('星核指挥　/　' + HERO_ROSTER[b.hero.heroIdx].name, chooseStage ? '选择关卡' : '已暂停',
      chooseStage ? '选关会重新开始。' + (this.persistent ? '通关纪录保存在这台设备上。' : note) :
      '先攻塔，再击破水晶。推进和护盾各攒一格能量，两格可放星爆。' + note);
    this.canResume = true;
    this.option('继续本局', () => this.resume(), true);
    if (chooseStage) {
      MISSIONS.forEach((m, index) => {
        const best = this.progress[index];
        const locked = index > 0 && !this.progress[index - 1];
        const detail = locked ? '通过上一关开启' : best ? '最佳 ' + best.steps + ' 步' +
          (best.defended ? ' · 守塔成功' : '') + (best.independent ? ' · 独立指挥' : '') : m.description;
        this.option((index + 1) + '　' + m.name, () => this.open(index), false, detail, locked);
      });
    } else {
      this.option('重新开始本关', () => this.open(b.mission));
    }
    if (this.setSelection) {
      this.option('切换领队机甲 / 阵营', () => this.chooseLeader(), false, '当前：' + HERO_ROSTER[b.hero.heroIdx].name + (b.team === 0 ? ' · 蓝方' : ' · 红方'));
    }
    this.option('返回作品库', () => this.close());
  }

  panel(eyebrow, title, description) {
    this.canResume = false;
    this.screen.inert = true;
    this.shade.hidden = false;
    this.get('eyebrow').textContent = eyebrow;
    this.get('title').textContent = title;
    this.get('description').textContent = description;
    this.get('choices').replaceChildren();
    this.get('title').focus({ preventScroll: true });
    this.shade.scrollTop = 0;
  }

  option(text, run, main = false, sub = '', disabled = false) {
    const btn = document.createElement('button');
    btn.textContent = text;
    if (sub) {
      const details = document.createElement('small');
      details.textContent = sub;
      btn.append(details);
    }
    if (main) btn.className = 'primary';
    btn.disabled = disabled;
    btn.addEventListener('click', run);
    this.get('choices').append(btn);
  }

  resume() {
    this.shade.hidden = true;
    this.screen.inert = false;
    this.sync();
    this.redraw();
    this.focusAction();
  }

  focusAction() {
    if (this.battle.phase === 'ready') {
      const current = this.buttons.indexOf(document.activeElement);
      const index = this.coach ? ORDERS.indexOf(this.battle.recommendation) : Math.max(0, current);
      this.buttons[index].focus({ preventScroll: true });
    }
  }

  showUpgrade() {
    const b = this.battle;
    this.panel('守护塔已攻下　/　' + b.turn + ' 步', '选一次强化', '下一站是敌方水晶。强化持续到本局结束。');
    const take = choice => {
      if (!b.enhance(choice)) return;
      this.checkpoint();
      this.resume();
    };
    this.option('强化星爆', () => take('power'), true, '星爆对水晶的伤害提高一半，适合快速取胜。');
    this.option('自动修复', () => take('repair'), false, '立刻恢复全队生命，此后每一步再恢复一些。');
    this.option('退回攻塔前', () => this.undo());
    this.option('稍后再选，返回作品库', () => this.close());
  }

  result() {
    const b = this.battle, win = b.phase === 'won';
    const current = this.progress[b.mission];
    const next = b.mission + 1;
    const goal = GOALS[b.mission];
    const summary = b.turn + ' 步 · ' + b.bursts + ' 次星爆 · 挡下 ' + b.blocked + ' 次风暴';
    if (win) {
      this.progress[b.mission] = {
        steps: Math.min(current?.steps ?? Infinity, b.turn),
        defended: Boolean(current?.defended || !b.ownTower.destroyed),
        independent: Boolean(current?.independent || !this.usedCoach),
      };
      writeStorageItem(STORAGE, JSON.stringify(this.progress));
      const stars = 1 + Number(!b.ownTower.destroyed) + Number(b.turn <= goal);
      const bonus = (b.ownTower.destroyed ? '下次试试保住我方塔' : '守塔成功') +
        (b.turn <= goal ? ' · 速胜达成' : ' · ' + goal + ' 步内可获速胜');
      this.panel('★'.repeat(stars) + '☆'.repeat(3 - stars) + '　' + b.rules.name + (this.usedCoach ? '' : '　独立指挥'),
        next === MISSIONS.length ? '三站全胜' : '攻下水晶', summary + '\n' + bonus);
      if (next < MISSIONS.length) {
        this.option('下一站　' + MISSIONS[next].name, () => this.open(next), true, MISSIONS[next].description);
      }
    } else {
      const advice = b.bursts === 0 || b.target.armored ? '能量满了就用星爆，能破甲也能直接打到建筑。'
        : b.blocked < Math.floor(b.turn / b.rules.counter) ? '看到风暴预告再用护盾，可以保护我方建筑。' : '试试先攻塔，攻下后选强化星爆。';
      this.panel(b.rules.name + '　/　' + (b.enemyTower.destroyed ? '已破守护塔' : '防守战'), '我方水晶失守', summary + '\n' + advice);
    }
    if (!win) this.option('退一步，换个指令', () => this.undo(), true);
    if (win && next === MISSIONS.length && this.usedCoach) {
      this.option('挑战独立指挥', () => { this.setCoach(false); this.open(b.mission); }, true, '关掉金色提示，再过这一关。随时可以重新开启。');
    } else {
      this.option('再试一次', () => this.open(b.mission), win && next === MISSIONS.length);
    }
    this.option('返回作品库', () => this.close());
  }

  status() {
    const b = this.battle;
    for (const [id, target] of [['ally', b.defended], ['rival', b.target]]) {
      const bar = this.get(id);
      const percent = Math.ceil(100 * target.hp / target.maxHp);
      bar.style.setProperty('--team', target.team === 0 ? '#65c5ff' : '#ff8276');
      bar.querySelector('span').textContent = (id === 'ally' ? '我方' : '敌方') +
        (target.kind === 'base' ? '水晶' : '塔') + (target.armored ? ' · 重甲' : '');
      bar.querySelector('strong').textContent = percent + '%';
      bar.querySelector('i').style.transform = 'scaleX(' + percent / 100 + ')';
    }
    this.timer.firstElementChild.style.transform = 'scaleX(' + b.progress + ')';
  }

  sync() {
    const b = this.battle;
    const busy = b.phase === 'moving';
    const undo = this.get('undo');
    undo.hidden = !b.history.length;
    undo.textContent = busy ? '撤回' : ORDERS.includes(b.history.at(-1)) ? '退一步' : '改选强化';
    this.timer.hidden = !busy;
    this.get('turn').textContent = '第 ' + (b.turn + Number(!busy)) + ' 步';
    const coach = this.get('coach');
    coach.textContent = this.coach ? '提示开' : '提示关';
    coach.setAttribute('aria-pressed', String(this.coach));
    this.get('hint').textContent = nextInstruction(b, this.coach);
    const feedback = this.get('feedback');
    feedback.textContent = busy ? ACTIONS[b.order] : b.feedback;
    feedback.hidden = !feedback.textContent;
    const wind = this.get('wind');
    wind.hidden = b.stormIn > 2 || busy;
    wind.textContent = b.incoming ? '本步风暴' : '下步风暴';
    wind.classList.toggle('soon', !b.incoming);
    this.get('canvas').setAttribute('aria-label', (b.team === 0 ? '蓝' : '红') +
      '方指挥，目标为敌方' + b.targetName + '。' + b.feedback);
    const goal = b.inReach ? (b.enemyTower.destroyed ? '攻水晶' : '攻塔') : '前进';
    this.buttons[0].querySelector('small').textContent = b.canBurst ? goal : goal + ' · +1';
    this.buttons[1].querySelector('small').textContent = !b.canBurst ? '能量 ' + b.charge + ' / 2' :
      b.burstFinishesTarget ? (b.enemyTower.destroyed ? '击破水晶' : '直接破塔') :
      b.target.armored ? '击碎重甲' : '能量已满';
    this.buttons[2].querySelector('small').textContent = !b.canGuard ? '下步可用' : b.incoming ? '挡住风暴' : '全队回血';
    for (const btn of this.buttons) {
      const locked = (!b.canBurst && btn.value === 'burst') || (!b.canGuard && btn.value === 'guard');
      btn.setAttribute('aria-disabled', String(busy || locked));
      btn.classList.toggle('active', busy ? btn.value === b.order : this.coach && btn.value === b.recommendation);
    }
    const pace = this.get('pace');
    if (pace) {
      const cfg = PACES[this.paceIndex] || PACES[1];
      pace.textContent = '节奏 · ' + cfg.label;
    }
    const chargePips = this.get('charge-pips');
    const chargeWrap = this.get('charge-wrap');
    if (chargePips) {
      chargePips.replaceChildren(...[0, 1].map(i => {
        const d = document.createElement('i');
        d.className = i < b.charge ? 'cmd-pip is-energy' : 'cmd-pip';
        return d;
      }));
      chargeWrap?.classList.toggle('is-ready', b.canBurst);
    }
    const stormPips = this.get('storm-pips');
    const stormWrap = this.get('storm-wrap');
    const stormLabel = this.get('storm-label');
    if (stormPips) {
      const cycle = b.rules.counter;
      const elapsed = cycle - Math.min(cycle, b.stormIn);
      stormPips.replaceChildren(...Array.from({ length: cycle }, (_, i) => {
        const d = document.createElement('i');
        if (i === cycle - 1) {
          d.className = b.incoming ? 'cmd-pip is-storm is-now' : b.stormIn === 2 ? 'cmd-pip is-storm is-soon' : 'cmd-pip is-storm';
        } else {
          d.className = i < elapsed ? 'cmd-pip is-step is-done' : 'cmd-pip is-step';
        }
        return d;
      }));
      stormWrap?.classList.toggle('is-danger', b.incoming);
      if (stormLabel) stormLabel.textContent = b.incoming ? '本步风暴' : b.stormIn === 2 ? '下步风暴' : b.stormIn + ' 步后风暴';
    }
    this.status();
  }

  _drawExtra(now = performance.now()) {
    if (this.popups?.length) {
      this.popups = this.popups.filter(p => now - p.born <= 1080);
    }
    return {
      previewOrder: this.battle?.phase === 'ready' ? (this.previewOrder || (this.coach ? this.battle.recommendation : null)) : null,
      popups: this.popups,
      shake: this.shake,
      now,
    };
  }

  redraw() {
    if (this.active && this.battle) this.renderer.draw(this.battle, 0, this._drawExtra());
  }

  tick(dt) {
    if (this.replay && !document.hidden) return this.replayBatch();
    const b = this.battle;
    if (!this.active || !b || document.hidden || !this.shade.hidden) return;
    const now = performance.now();
    if (this.shake > 0) this.shake = Math.max(0, this.shake - dt * 3.8);
    if (b.phase !== 'moving') {
      if (b.phase === 'ready' && !this.renderer.reduced) {
        this.renderer.draw(b, 0, this._drawExtra(now));
      }
      return;
    }
    const targetBefore = b.target;
    const hpBefore = targetBefore.hp;
    const armorBefore = targetBefore.armored;
    const defBefore = b.defended;
    const defHpBefore = defBefore.hp;
    const ticksBefore = b.ticks;
    const rate = (PACES[this.paceIndex] || PACES[1]).rate;
    b.advance(dt * rate);

    const dealt = Math.round(hpBefore - targetBefore.hp);
    if (armorBefore && !targetBefore.armored) {
      this.popups.push({ x: targetBefore.x, y: targetBefore.y - 44, text: '重甲击碎！', color: '#ffcf78', born: now });
      this.shake = Math.max(this.shake, 0.75);
    }
    if (dealt >= 18) {
      const big = dealt >= 260;
      this.popups.push({
        x: targetBefore.x,
        y: targetBefore.y,
        text: '−' + dealt,
        color: big ? '#ffcf78' : '#8fd5ff',
        born: now,
      });
      if (big) this.shake = Math.max(this.shake, 0.9);
    }
    if (b.counter && ticksBefore < 24 && b.ticks >= 24 && this._stormHandledTurn !== b.turn) {
      this._stormHandledTurn = b.turn;
      if (b.order === 'guard') {
        this.popups.push({ x: defBefore.x, y: defBefore.y, text: '完美挡下！', color: '#6bf0cc', born: now });
      } else {
        const lost = Math.round(defHpBefore - defBefore.hp);
        this.popups.push({ x: defBefore.x, y: defBefore.y, text: lost > 0 ? '风暴 −' + lost : '风暴冲击！', color: '#ff7b63', born: now });
        this.shake = Math.max(this.shake, 0.85);
      }
    }

    const { soundEvents } = b.world.drainEvents();
    // Keep only key feedback. Ten units can generate many events in a frame.
    const finished = b.phase === 'won' || b.phase === 'lost';
    if (finished) this.playSound(b.phase === 'won' ? 'victory' : 'gameover');
    else if (soundEvents.some(e => e.type === 'hitHeavy')) this.playSound('hitHeavy');
    this.renderer.draw(b, dt, this._drawExtra(now));
    if (b.phase === 'moving') {
      this.status();
      return;
    }
    this.checkpoint();
    this.sync();
    if (finished) this.result();
    else if (b.phase === 'upgrade') {
      this.playSound('streak', 3);
      this.showUpgrade();
    } else {
      if (this.buttons.includes(document.activeElement)) this.focusAction();
      this.playSound('eat', b.charge);
    }
  }

  destroy() {
    this.abort.abort();
    this.observer.disconnect();
    if (this.active) this.close();
  }
}
