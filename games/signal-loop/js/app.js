import { SIGNAL_LOOP_KEY } from '../../../shared/campaign-record.js';
import { byId, campaign, dayKey, element, setup } from '../../../shared/studio.js';
import { generate, powered, solution, turn } from './engine.js';

const play = setup();
const map = campaign(SIGNAL_LOOP_KEY);
const mode = byId('mode');
const board = byId('board');
const isCampaign = () => mode.value === '0';
let seed, game, history, hints, won;

function render() {
  const live = powered(game);
  const size = game.tiles.length;
  won = live.size === size;
  const stars = Math.max(1, 3 - hints - Number(history.length > game.target) - Number(history.length > game.target * 1.35));
  Array.from(board.children).forEach((button, i) => {
    button.classList.toggle('lit', live.has(i));
    const paths = [];
    Array.from(button.children).forEach((arm, k) => {
      arm.hidden = !(game.tiles[i] & (1 << k));
      if (!arm.hidden) paths.push('上右下左'[k]);
    });
    button.ariaLabel = [i === game.source ? '电源' : '', live.has(i) ? '点亮' : '断开',
      paths.join(''), game.locked.has(i) ? '固定' : game.gears.has(i) ? '联动右格' : ''].join(' ');
  });
  if (won) {
    const score = Math.max(1, size * 20 - history.length - hints * 12);
    map.finish(score, isCampaign() ? stars : 0);
    play(920, 0.5);
    byId('status').textContent = '全网点亮  ' + '★'.repeat(stars) + '  ·  ' + score + ' 分';
  } else {
    byId('status').textContent = game.gears.size ? '↻ 同时转右格 · 方框固定' :
      '点击旋转，接通所有节点' + (game.locked.size ? ' · 方框固定' : '');
  }
  byId('score').textContent = live.size + '/' + size + ' 点亮  ·  ' + history.length + ' 步 / 目标 ' + game.target + '  ·  最佳 ' + map.best;
  byId('next').hidden = !won || !isCampaign();
  byId('undo').disabled = won || !history.length;
  byId('hint').disabled = won;
}

function move(i, assist = false) {
  if (won || !turn(game, i)) return;
  board.querySelector('.helped')?.classList.remove('helped');
  if (assist) {
    hints++;
    board.children[i].classList.add('helped');
  }
  history.push(i);
  play(310 + powered(game).size * 12);
  render();
}

function reset(fresh = false) {
  const daily = mode.value === '4';
  const stage = daily ? 16 : isCampaign() ? map.level : 1;
  if (fresh) seed = daily ? dayKey() : isCampaign() ? stage * 1357 : Date.now();
  game = generate(daily || isCampaign() ? 4 + Math.floor((stage - 1) / 8) : Number(mode.value) + 3, seed, stage);
  hints = 0;
  history = [];
  byId('level').hidden = !isCampaign();
  byId('fresh').hidden = isCampaign() || daily;
  board.style.setProperty('--size', game.size);
  board.replaceChildren(...game.tiles.map((_, i) => {
    const tile = element('button', '', i === game.source ? 'source' : '');
    tile.disabled = game.locked.has(i);
    if (game.gears.has(i)) tile.classList.add('gear');
    for (let k = 0; k < 4; k++) tile.append(element('i', ''));
    tile.onclick = () => move(i);
    return tile;
  }));
  render();
}
byId('undo').onclick = () => {
  const i = history.pop();
  for (let j = 0; j < 3; j++) turn(game, i);
  render();
};
byId('hint').onclick = () => move(solution(game)[0], true);
byId('restart').onclick = () => reset();
byId('next').onclick = () => { map.advance(); reset(true); };
mode.onchange = byId('level').onchange = byId('fresh').onclick = () => reset(true);
if (new URLSearchParams(location.search).get('mode') === 'daily') mode.value = '4';
reset(true);
