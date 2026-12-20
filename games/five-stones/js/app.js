import { FIVE_STONES_KEY } from '../../../shared/campaign-record.js';
import { byId, element, setup, campaign } from '../../../shared/studio.js';
import { SIZE, analyzeMove, chooseMove, puzzle, winningLine } from './engine.js';

const play = setup();
const map = campaign(FIVE_STONES_KEY);
const mode = byId('mode');
const board = byId('board');
const status = byId('status');
const cells = Array.from({ length: SIZE ** 2 }, (_, i) => {
  const button = element('button', '');
  button.tabIndex = i === Math.floor(SIZE ** 2 / 2) ? 0 : -1;
  button.onfocus = () => {
    const previous = board.querySelector('[tabindex="0"]');
    if (previous) previous.tabIndex = -1;
    button.tabIndex = 0;
  };
  button.onkeydown = event => {
    const step = { ArrowUp: -SIZE, ArrowDown: SIZE, ArrowLeft: -1, ArrowRight: 1 }[event.key];
    if (!step) return;
    event.preventDefault();
    if (Math.abs(step) === 1 && Math.floor(i / SIZE) !== Math.floor((i + step) / SIZE)) return;
    cells[i + step]?.focus();
  };
  button.onclick = () => place(i);
  board.append(button);
  return button;
});

let start, moves, line, result, timer, hint, assists, replay;
const training = () => mode.value === '0';
const dual = () => mode.value === '3';
const whitePlayer = () => !dual() && !training() && byId('color').value === '2';
const side = () => moves.length % 2 + 1;

function position(count = moves.length) {
  const state = start.board.slice();
  moves.slice(0, count).forEach((i, j) => { state[i] = j % 2 + 1; });
  return state;
}

const reasons = {
  win: '连成五子，立即取胜', block: '封住对方的五连落点', fork: '一手造出两个胜点',
  force: '冲四，迫使对方应手', connect: '延长己方连线', open: '争取更多延伸方向'
};

function render() {
  const viewing = replay !== null;
  const count = replay ?? moves.length;
  const state = position(count);
  const analysis = viewing
    ? count && analyzeMove(position(count - 1), moves[count - 1], (count - 1) % 2 + 1)
    : hint >= 0 && analyzeMove(state, hint, side());
  cells.forEach((button, i) => {
    button.classList.toggle('linked', !!analysis && analysis.cells.includes(i) && !!state[i]);
    button.classList.toggle('finish', !!analysis && analysis.points.includes(i));
    button.dataset.stone = state[i];
    const turn = viewing && state[i] ? moves.indexOf(i) + 1 : 0;
    if (turn) button.dataset.turn = turn;
    else delete button.dataset.turn;
    button.classList.toggle('last', moves[count - 1] === i);
    button.classList.toggle('win', count === moves.length && line.includes(i));
    button.classList.toggle('hint', !viewing && hint === i);
    button.ariaLabel = (Math.floor(i / SIZE) + 1) + ' 行 ' + (i % SIZE + 1) + ' 列 ' + ['空', '黑', '白'][state[i]] + (turn ? ' 第' + turn + '手' : '');
  });
  byId('score').textContent = training() ? '残局 ' + map.cleared + '/12  ·  黑方 ' + start.turns + ' 手内胜'
    : '第 ' + count + ' 手  ·  人机胜场 ' + map.best;
  const activeSide = viewing || result || timer ? '' : String(side());
  board.dataset.turnSide = activeSide;
  status.dataset.stone = viewing || result ? '' : String(side());
  status.dataset.phase = viewing ? 'review' : result ? (line.length ? 'win' : 'end') : timer ? 'think' : 'play';
  status.textContent = viewing ? '复盘  ' + count + '/' + moves.length + (analysis ? ' · ' + reasons[analysis.type] : ' · 初始局面') :
    result || (timer ? '电脑思考中…' : analysis ? reasons[analysis.type] : side() === 1 ? '黑方落子' : '白方落子');
  byId('review').textContent = viewing ? '返回' : '复盘';
  byId('review').setAttribute('aria-pressed', String(viewing));
  byId('review').disabled = !moves.length || !!timer;
  byId('undo').textContent = viewing ? '上手' : '悔棋';
  byId('undo').disabled = viewing ? !count : moves.length <= Number(whitePlayer()) || !!result;
  byId('hint').textContent = viewing ? '下手' : '提示';
  byId('hint').disabled = viewing ? count === moves.length : !!result || !!timer;
  byId('next').hidden = viewing || !training() || !line.length || side() !== 2;
}

function place(i, cpu = false) {
  if (result || timer || replay !== null || position()[i] || i < 0) return;
  hint = -1;
  moves.push(i);
  const state = position();
  line = winningLine(state, i);
  play(line.length ? 880 : cpu ? 320 : 460);
  if (line.length) {
    result = (side() === 2 ? '黑' : '白') + '方获胜';
    if (!cpu && !dual()) {
      if (training()) {
        const stars = Math.max(1, 3 - assists);
        map.finish(0, stars);
        result += '  ' + '★'.repeat(stars);
      } else map.finish(map.best + 1);
    }
  } else if (training() && moves.length >= start.turns * 2 - 1) {
    result = '未能限手取胜 · 重开再试';
  } else if (!state.includes(0)) result = '和棋';
  else if (!dual() && !cpu) {
    timer = setTimeout(() => {
      timer = null;
      place(chooseMove(state, side(), mode.value !== '1'), true);
    }, 280);
  }
  render();
}

function reset() {
  clearTimeout(timer);
  timer = replay = null;
  moves = [];
  line = [];
  hint = -1;
  result = '';
  assists = 0;
  byId('level').hidden = !training();
  byId('color').hidden = training() || dual();
  if (whitePlayer()) moves.push(Math.floor(SIZE ** 2 / 2));
  start = training() ? puzzle(map.level) : { board: Array(SIZE ** 2).fill(0) };
  render();
}
byId('undo').onclick = () => {
  if (replay !== null) replay--;
  else {
    moves.splice(dual() || timer ? -1 : -2);
    clearTimeout(timer);
    timer = null;
    assists++;
    hint = -1;
  }
  render();
};
byId('hint').onclick = () => {
  if (replay !== null) replay++;
  else {
    hint = training() && !moves.length ? start.solution : chooseMove(position(), side());
    assists++;
  }
  render();
};
byId('review').onclick = () => {
  replay = replay === null ? 0 : null;
  render();
};
mode.value = '1';
mode.onchange = byId('color').onchange = byId('level').onchange = byId('restart').onclick = reset;
byId('next').onclick = () => { map.advance(); reset(); };
reset();
