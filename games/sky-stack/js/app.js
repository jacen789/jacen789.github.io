import { SKY_STACK_KEY } from '../../../shared/campaign-record.js';
import { byId, campaign, element, setup } from '../../../shared/studio.js';
import { ScreenAwake } from '../../../shared/screen-awake.js';
import { newTower, alignment, position, expand, land, wind, supply } from './engine.js';

const play = setup();
const map = campaign(SKY_STACK_KEY);
const awake = new ScreenAwake();
const mode = byId('mode');
const board = byId('board');
const status = byId('status');
const prompt = element('button', '', 'launch');
const skyline = element('div', '', 'skyline');
const block = element('div', '', 'floor moving');
const marker = element('div', '', 'landing');
const gauge = element('div', '', 'gauge');
const crate = element('div', '⚡', 'crate');
const upgrades = element('div', '', 'upgrades');
let tower, phase, time, lastFrame, floors, frame, x;

for (let i = 0; i < 20; i++) {
  const building = element('i', '');
  building.style.height = (20 + i * 67 % 79) + '%';
  skyline.append(building);
}

function draw(node, left, width, height) {
  node.style.width = width + '%';
  node.style.left = left + '%';
  node.style.bottom = height + '%';
}

function trackLanding() {
  const landing = alignment(tower, x);
  const outcome = landing === 'miss' && tower.shields ? 'shield' : landing;
  if (block.dataset.outcome !== outcome) block.dataset.outcome = outcome;
}

function paint() {
  const base = Math.max(0, tower.height - 8);
  floors.forEach((floor, i) => {
    draw(floor.node, floor.left, floor.width, i * 6);
  });
  x = position(tower, time);
  draw(block, x, tower.width, (tower.height - base + 1) * 6);
  draw(marker, tower.left, tower.width, (tower.height - base + 1) * 6);
  const tolerance = Math.min(100, (2.3 + tower.magnet) * 100 / tower.width);
  marker.style.setProperty('--tolerance', tolerance + '%');
  trackLanding();
  const target = supply(tower);
  crate.hidden = target === null;
  crate.style.left = target + '%';
  crate.style.bottom = (tower.height - base + 1) * 6 + '%';
  board.style.setProperty('--night', Math.min(0.76, tower.height / 42));
}

function animate(now) {
  time += Math.max(0, Math.min(0.06, (now - lastFrame) / 1000));
  lastFrame = now;
  x = position(tower, time);
  block.style.left = x + '%';
  trackLanding();
  frame = requestAnimationFrame(animate);
}

function refresh() {
  const running = phase === 'running';
  byId('height').textContent = tower.height + (tower.level ? '/' + tower.target : '') + ' 层';
  byId('best').textContent = '最佳 ' + map.best;
  byId('power').textContent = '⚡ 能量 ' + tower.power;
  byId('streak').textContent = '连击 ' + tower.streak;
  const elevation = byId('elevation');
  elevation.hidden = !tower.level;
  if (tower.level) {
    elevation.style.setProperty('--floor-count', tower.target);
    elevation.style.setProperty('--built', (100 * tower.height / tower.target) + '%');
  }
  gauge.textContent = '楼宽 ' + Math.round(tower.width) + '%  ·  完美 ' + tower.perfects +
    (tower.level ? '/' + Math.ceil(tower.target / 3) : '') + '  ·  盾 ' + tower.shields;
  marker.hidden = !running;
  const braceBtn = byId('brace');
  const slowBtn = byId('slow');
  braceBtn.disabled = !running || tower.expanded || tower.power < 3 || tower.width >= 48;
  slowBtn.disabled = !running || tower.slowed || tower.power < 2;
  braceBtn.dataset.ready = String(!braceBtn.disabled);
  slowBtn.dataset.active = String(!!tower.slowed);
  board.dataset.slowed = String(!!tower.slowed);
  byId('score').dataset.streak = String(tower.streak >= 2);
  status.dataset.phase = phase;
  byId('pause').disabled = !running;
  byId('next').hidden = !tower.ended || tower.height < tower.target;
  prompt.hidden = running || phase === 'shop';
  prompt.textContent = phase === 'pause' ? '继续建造' : phase === 'end' ? '再来一局' : '点击开工';
  upgrades.hidden = phase !== 'shop';
  block.hidden = tower.ended;
  if (tower.ended) crate.hidden = true;
}

function changePhase(next, text) {
  cancelAnimationFrame(frame);
  phase = next;
  status.textContent = text;
  awake.setWanted(next === 'running');
  if (next === 'running') {
    board.focus({ preventScroll: true });
    lastFrame = performance.now();
    frame = requestAnimationFrame(animate);
  }
  refresh();
  if (next === 'pause' || next === 'end') prompt.focus({ preventScroll: true });
}

function addFloor() {
  const node = element('div', '', 'floor');
  floors.push({ node, left: tower.left, width: tower.width });
  board.append(node);
  if (floors.length > 9) floors.shift().node.remove();
}

function reset() {
  const campaignMode = mode.value === '0';
  byId('level').hidden = !campaignMode;
  tower = newTower(campaignMode ? map.level : 0, mode.value === '2');
  time = 0;
  floors = [];
  for (const button of upgrades.children) button.disabled = false;
  board.replaceChildren(skyline, marker, block, crate, prompt, upgrades, gauge);
  addFloor();
  paint();
  changePhase('ready', '点击或空格落楼 · ' + (wind(tower) ? '注意阵风' : '连续三次完美可补宽'));
}

function tap() {
  if (phase === 'shop') return;
  if (phase === 'end') reset();
  if (phase !== 'running') {
    play(510);
    return changePhase('running', '对齐塔顶再落下 · 完美落点 +2 电能');
  }
  const offset = x - tower.left;
  const powerBefore = tower.power;
  const { missed, perfect, saved, cut, caught } = land(tower, x);
  if (!missed) {
    if (cut) {
      const shard = element('div', '', 'floor falling');
      draw(shard, cut.left, cut.width, Math.min(tower.height, 9) * 6);
      board.append(shard);
      setTimeout(() => shard.remove(), 800);
    }
    addFloor();
    time = 0;
    paint();
  }
  play(missed ? 130 : perfect ? 830 : 380);
  if (tower.ended) {
    const stars = missed ? 0 : 1 + Number(tower.width >= 20) + Number(tower.perfects >= tower.target / 3);
    map.finish(tower.height, stars);
    changePhase('end', missed ? (offset < 0 ? '偏左' : '偏右') + '落空 · 本次 ' + tower.height + ' 层' : '工程竣工  ' + '★'.repeat(stars));
  } else if (tower.height % 5 === 0) {
    changePhase('shop', '选择一项升级 · 本局持续生效');
  } else {
    const gained = tower.power - powerBefore;
    const result = saved ? '护盾接住' : perfect ? '完美' : (offset < 0 ? '偏左 ' : '偏右 ') + Math.round(cut.width) + '%';
    status.textContent = result + (caught ? ' · 补给' : '') + (gained ? ' +' + gained + '⚡' : '') +
      (tower.power === 8 ? ' · 电能已满' : '') + ' · 风力 ' + Math.round(wind(tower) * 10);
    refresh();
  }
}

for (const [label, field] of [['磁吸 · 容差 +1%', 'magnet'], ['护盾 · 抵消一次落空', 'shields'], ['涡轮 · 每三层多 1 电能', 'turbine']]) {
  const button = element('button', label);
  button.onclick = () => {
    tower[field]++;
    if (field !== 'shields' && tower[field] === 3) button.disabled = true;
    paint();
    changePhase('running', label + ' · 已装备');
  };
  upgrades.append(button);
}
board.onclick = event => { if (!upgrades.contains(event.target)) tap(); };
byId('slow').textContent = '缓时 2';
byId('slow').onclick = () => {
  tower.power -= 2;
  tower.slowed = true;
  time /= 0.48;
  status.textContent = '本层速度降低 52%';
  refresh();
};
byId('brace').textContent = '扩建 3';
byId('brace').onclick = () => {
  tower.power -= 3;
  tower.expanded = true;
  expand(tower);
  Object.assign(floors[floors.length - 1], { left: tower.left, width: tower.width });
  paint();
  refresh();
};
function pause() {
  if (phase === 'running') changePhase('pause', '建造已暂停');
}
byId('pause').onclick = pause;
byId('help').addEventListener('click', pause);
document.addEventListener('visibilitychange', () => { if (document.hidden) pause(); });
window.addEventListener('pagehide', pause);
window.addEventListener('keydown', event => {
  if (event.ctrlKey || event.altKey || event.metaKey || byId('guide').open || phase === 'shop') return;
  if (event.code === 'KeyP' && !event.repeat) {
    if (phase === 'pause') tap();
    else pause();
    return;
  }
  if (event.target.matches('select, a')) return;
  if (event.code === 'Space' && (phase === 'running' || !event.target.matches('button') || event.target === prompt)) {
    event.preventDefault();
    if (!event.repeat) tap();
  }
});
mode.onchange = byId('level').onchange = byId('restart').onclick = reset;
byId('next').onclick = () => { map.advance(); reset(); };
reset();
