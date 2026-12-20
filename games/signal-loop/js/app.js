import { SIGNAL_LOOP_KEY } from '../../../shared/campaign-record.js';
import { byId, campaign, dayKey, element, setup } from '../../../shared/studio.js';
import { generate, openEnds, powered, solution, turn } from './engine.js';

const play = setup();
const map = campaign(SIGNAL_LOOP_KEY);
const mode = byId('mode');
const board = byId('board');
const isCampaign = () => mode.value === '0';
let seed, game, history, hints, won;
const undone = [];

function render(previous) {
  const live = powered(game);
  const size = game.tiles.length;
  won = live.size === size;
  const stars = Math.max(1, 3 - hints - Number(history.length > game.target) - Number(history.length > game.target * 1.35));
  Array.from(board.children).forEach((button, i) => {
    button.classList.toggle('lit', live.has(i));
    const paths = [];
    const gaps = openEnds(game, i);
    button.classList.toggle('fed', !!previous && !previous.has(i) && live.has(i));
    Array.from(button.children).forEach((arm, k) => {
      arm.hidden = !(game.tiles[i] & (1 << k));
      arm.classList.toggle('gap', !!(gaps & (1 << k)));
      if (!arm.hidden) paths.push('上右下左'[k]);
    });
    button.ariaLabel = [i === game.source ? '电源' : '', live.has(i) ? '点亮' : '断开',
      paths.join(''), gaps ? '有断口' : '', game.locked.has(i) ? '固定' : game.gears.has(i) ? '联动右格' : ''].join(' ');
  });
  if (won) {
    const score = Math.max(1, size * 20 - history.length - hints * 12);
    map.finish(score, isCampaign() ? stars : 0);
    play(920, 0.5);
    byId('status').textContent = '全网点亮  ' + '★'.repeat(stars) + '  ·  ' + score + ' 分';
  } else {
    byId('status').textContent = game.gears.size ? '↻ 带动右格 · 金点为断口' :
      '旋转线路，接通金色断口' + (game.locked.size ? ' · 方框固定' : '');
  }
  byId('power').textContent = live.size + '/' + size;
  byId('steps').textContent = history.length + ' 步 / ' + game.target;
  byId('best').textContent = map.best;
  const scoreEl = byId('score');
  scoreEl.style.setProperty('--charge', (100 * live.size / size) + '%');
  scoreEl.dataset.over = String(!won && history.length > game.target);
  board.dataset.won = String(won);
  byId('status').dataset.state = won ? 'won' : (history.length > game.target ? 'over' : 'live');
  byId('next').hidden = !won || !isCampaign();
  byId('undo').disabled = won || !history.length;
  byId('redo').disabled = won || !undone.length;
  byId('hint').disabled = won;
}

function move(i, assist = false, redo = false) {
  if (won) return;
  const previous = powered(game);
  if (!turn(game, i)) return;
  const tile = board.children[i];
  if (tile) {
    tile.classList.remove('turned');
    void tile.offsetWidth;
    tile.classList.add('turned');
  }
  board.querySelector('.helped')?.classList.remove('helped');
  if (assist) {
    hints++;
    board.children[i].classList.add('helped');
  }
  if (!redo) undone.length = 0;
  history.push(i);
  const count = powered(game).size;
  play(310 + count * 12);
  render(previous);
  if (!won) {
    const diff = count - previous.size;
    byId('status').textContent = (assist ? '校准 · ' : game.gears.has(i) ? '右格联动 · ' : '') +
      (diff > 0 ? '接通 ' + diff + ' 个节点' : diff < 0 ? '断开 ' + -diff + ' 个节点' : '沿金色断口接通线路');
  }
}

function reset(fresh = false) {
  const daily = mode.value === '4';
  const stage = daily ? 16 : isCampaign() ? map.level : 1;
  if (fresh) seed = daily ? dayKey() : isCampaign() ? stage * 1357 : Date.now();
  game = generate(daily || isCampaign() ? 4 + Math.floor((stage - 1) / 8) : Number(mode.value) + 3, seed, stage);
  hints = 0;
  history = [];
  undone.length = 0;
  byId('level').hidden = !isCampaign();
  byId('fresh').hidden = isCampaign() || daily;
  board.style.setProperty('--size', game.size);
  board.replaceChildren(...game.tiles.map((_, i) => {
    const tile = element('button', '', i === game.source ? 'source' : '');
    tile.disabled = game.locked.has(i) || game.tiles[i] === 15;
    if (game.gears.has(i)) tile.classList.add('gear');
    for (let k = 0; k < 4; k++) tile.append(element('i', ''));
    tile.onclick = () => move(i);
    return tile;
  }));
  render();
}
byId('undo').onclick = () => {
  board.querySelector('.helped')?.classList.remove('helped');
  const i = history.pop();
  undone.push(i);
  for (let j = 0; j < 3; j++) turn(game, i);
  render();
};
byId('redo').onclick = () => {
  if (undone.length && !won) move(undone.pop(), false, true);
};
byId('hint').onclick = () => move(solution(game)[0], true);
byId('restart').onclick = () => reset();
byId('next').onclick = () => { map.advance(); reset(true); };
mode.onchange = byId('level').onchange = byId('fresh').onclick = () => reset(true);
if (new URLSearchParams(location.search).get('mode') === 'daily') mode.value = '4';
reset(true);
