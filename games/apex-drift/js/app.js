import { mountStory, writeLabel } from '../../../shared/story.js';
import { SunJourney } from './stride.js';
import { drawSunRoad, roadCamera } from './scene.js';

function chase({ canvas, audio, byId, hold, notify, running, complete, record, invalidate }) {
  const stage = byId('stage-name');
  const water = byId('water-left');
  const bar = byId('water-bar');
  const forecast = byId('water-preview');
  const step = byId('leap');
  const sip = byId('sip');
  let game;
  let nextRoute;
  let pointer = null;
  let key = '';

  const where = event => {
    const rect = canvas.getBoundingClientRect();
    const cam = roadCamera(game, rect.width, rect.height);
    return (event.clientX - rect.left - cam.origin) / cam.unit;
  };
  function cancel() {
    game?.cancel();
    pointer = null;
    key = '';
    step.classList.remove('held');
    sip.classList.remove('held');
  }

  // Keyboard repeat and pointer movements may arrive between two idle frames.
  // Commit the forecast before a quick release or Enter can consume that aim.
  function aim(distance) {
    game.point(distance);
    sync();
    invalidate();
  }

  hold(step, () => game.beginAim(), () => game.release(), cancel);
  hold(sip, () => game.drink(), () => game.release(), cancel);
  canvas.addEventListener('pointerdown', event => {
    if (!running() || !game.canAim || pointer !== null || event.button !== 0) return;
    canvas.focus({ preventScroll: true });
    const target = where(event);
    const accepted = target < 1.8 && game.river ? game.drink() : game.beginAim(target);
    if (!accepted) return;
    pointer = event.pointerId;
    canvas.setPointerCapture(pointer);
  });
  canvas.addEventListener('pointermove', event => {
    if (running() && pointer === event.pointerId && game.held) aim(where(event));
  });
  canvas.addEventListener('pointerup', event => {
    if (pointer !== event.pointerId) return;
    pointer = null;
    if (running()) game.release();
  });
  for (const type of ['pointercancel','lostpointercapture']) {
    canvas.addEventListener(type, event => { if (pointer === event.pointerId) cancel(); });
  }

  function cue() {
    if (game.phase === 'throw' || game.phase === 'grow') return '';
    if (game.phase === 'drink') return `俯饮${game.drinking.name}水 · 还剩 ${Math.ceil(game.drinking.left)}`;
    if (game.stranded) return '水已尽 · 饮水继续，或留在河边掷杖';
    if (game.aim != null) {
      if (game.casting) {
        const grove = game.plant(game.target);
        return (grove.moisture > 0.25 ? '湿土' : '旱地') + ` · 可为 ${grove.saved} 人遮荫`;
      }
      const river = game.rivers.find(r => r.left > 0 && r.start <= game.target && r.end >= game.target);
      if (river) return `落在${river.name}中，可以饮水`;
      const { cost, shade } = game.estimate(game.aim);
      return `${shade || '向阳'} · ${cost >= game.water ? '落地后力竭' : '这一步用水 ' + Math.ceil(cost)}`;
    }
    if (game.casting) return '最后一掷 · 将杖投进青色的湿土';
    if (game.river) return `已到${game.river.name}边 · 按住饮水，再向前`;
    if (!game.paces.length) return '点地面落脚，或按住跨步，松手出发';
    const next = game.rivers.find(r => r.start > game.x && r.start <= game.x + 13);
    if (next) return `落在蓝色的${next.name}水中，停步饮水`;
    if (game.status && game.until > game.time) return game.status;
    const old = game.oldShade;
    if (old && old[0] <= game.x + game.range && old[1] > game.x + game.min) return '前面是上一趟的邓林 · 在林荫里落脚';
    if (game.x > 118 && game.water < 28) return '前路还有人在烈日下赶路……';
    if (game.lit) return '落在树荫里省水，趁日落前追上它';
    return '';
  }

  function sync() {
    writeLabel(stage, game.stage);
    writeLabel(water, '水 ' + Math.ceil(game.water));
    bar.style.width = game.water + '%';
    bar.dataset.low = String(game.water < 24);
    const showForecast = !game.casting && game.aim != null;
    forecast.hidden = !showForecast;
    if (showForecast) {
      const cost = Math.min(game.water, game.estimate(game.aim).cost);
      forecast.style.left = (game.water - cost) + '%';
      forecast.style.width = cost + '%';
    }
    const drinking = Boolean(game.river) && !game.casting && game.phase !== 'step';
    sip.hidden = !drinking;
    sip.disabled = !game.canAim && game.phase !== 'drink';
    step.disabled = !game.canAim;
    step.hidden = ['throw', 'grow'].includes(game.phase);
    writeLabel(step, game.casting ? '按住掷杖' : game.stranded ? '就地弃杖' : drinking ? '继续跨步' : '按住跨步');
    const message = cue();
    if (byId('cue').textContent !== message) notify(message);
  }

  function sound(event) {
    if (audio.isMuted()) return;
    switch (event) {
      case 'stride':
        audio.noise({ dur: 0.2, filterFreq: 400, endFilterFreq: 1200, gain: 0.08 });
        break;
      case 'land':
        audio.tone({ freq: 96, endFreq: 34, dur: 0.3, gain: 0.24 });
        audio.noise({ dur: 0.21, filterFreq: 340, endFilterFreq: 92, gain: 0.16 });
        break;
      case 'water':
      case 'bank':
        audio.noise({ dur: event === 'water' ? 1.5 : 0.46, filterFreq: 2100, endFilterFreq: 710, gain: 0.11 });
        audio.arp([493,659,740], { gain: 0.08, step: 0.14, dur: 0.36 });
        break;
      case 'breath':
        audio.tone({ freq: 75, endFreq: 52, dur: 0.2, gain: 0.19 });
        audio.noise({ dur: 0.36, filterFreq: 1250, endFilterFreq: 510, gain: 0.11 });
        break;
      case 'thirst':
        audio.tone({ type: 'triangle', freq: 175, endFreq: 83, gain: 0.12, dur: 1.6 });
        break;
      case 'throw':
        audio.noise({ dur: 0.7, filterFreq: 570, endFilterFreq: 2600 });
        break;
      case 'grow':
        audio.arp([146.8,220,293.7,370,440,587.3,739.9], { step: 0.26, dur: 2, gain: 0.11 });
        break;
      default:
        audio.arp(event === 'sun' ? [294,440,587,880] : [294,220,196], { step: 0.24, dur: 0.72, gain: 0.12 });
    }
  }

  return {
    maxDpr: 1.65,
    paintInterval: () => game.canAim && !game.held ? 1 / 20 : 0,
    intro() { game = new SunJourney(); },
    summary: record => record.runs ? `走过 ${record.runs} 回 · 邓林最多为 ${record.best} 人遮荫` : '',
    reset(route) {
      const today = route ?? nextRoute ?? { day: record().runs, grove: record().grove };
      game = new SunJourney(today);
      sync();
    },
    retry: () => game.route,
    key(event, down) {
      if (['ArrowLeft', 'ArrowRight'].includes(event.code)) {
        if (down) aim((game.aim ?? (game.casting ? 10 : 7)) + (event.code === 'ArrowRight' ? 0.5 : -0.5));
        return true;
      }
      if (event.code === 'Enter') {
        if (down && !event.repeat && !game.held && game.move(game.aim ?? (game.casting ? 10 : 7))) {
          sync();
          invalidate();
        }
        return true;
      }
      if (!['Space', 'KeyS', 'ArrowDown'].includes(event.code)) return false;
      if (down && !key && !event.repeat) {
        const drinking = event.code !== 'Space';
        if (drinking ? game.drink() : game.beginAim()) {
          key = event.code;
          (drinking ? sip : step).classList.add('held');
        }
      } else if (!down && key === event.code) {
        key = '';
        game.release();
        sip.classList.remove('held');
        step.classList.remove('held');
      }
      return true;
    },
    tick(dt) {
      game.tick(dt);
      while (game.events.length) sound(game.events.shift());
      if (game.phase === 'end') {
        const saved = game.grove.saved;
        const lakes = game.rivers.filter(r => r.left !== r.capacity).map(r => r.name).join('、');
        const { landing, radius } = game.grove;
        nextRoute = { day: game.route.day + 1, grove: { landing, radius } };
        complete({
          title: saved >= 7 ? '杖化邓林，荫庇行人' : saved ? '道渴而死，弃杖成林' : '荒原上，第一株桃树',
          text: `${game.enteredSun ? '追入日光' : '落日西沉'}，${lakes ? '饮于' + lakes : '错过河渭'}。未至大泽，你的手杖长出了 ${game.grove.trees} 株树。`,
          detail: `跨出 ${game.paces.length} 步 · 为 ${saved} 人遮荫`,
          score: saved, chapters: Number(game.enteredSun) | (game.drinks === 2 ? 2 : 0) | (saved >= 7 ? 4 : 0),
          action: '再逐一次', next: nextRoute, grove: nextRoute.grove,
        });
      }
    },
    paint(ctx, view) { drawSunRoad(ctx, game, view); },
    sync, cancel,
  };
}

mountStory(chase);
