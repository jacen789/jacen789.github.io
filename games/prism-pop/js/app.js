import { PRISM_POP_KEY } from '../../../shared/campaign-record.js';
import { byId, element, setup, campaign, dayKey } from '../../../shared/studio.js';
import { charged, color, group, createGame, symbols, suggest, projectMove } from './engine.js';

const play = setup();
const map = campaign(PRISM_POP_KEY);
const mode = byId('mode');
const status = byId('status');
const board = byId('board');
let seed, state, history, hammer, selection, done;
const buttons = Array.from({ length: 64 }, (_, i) => {
  const tile = element('button', '');
  tile.onclick = () => select(i);
  board.append(tile);
  return tile;
});

function render(message = '') {
  const preview = selection.length ? projectMove(state, selection) : null;
  byId('hammer').setAttribute('aria-pressed', String(hammer));
  const hits = preview?.hits ?? [];
  const remaining = state.tiles.filter(Boolean).length;
  const cleared = state.target ? state.collected >= state.goal : !remaining;
  const failed = (state.target && state.moves >= state.limit) || (!state.hammers && !suggest(state).length);
  done = cleared || failed;
  board.dataset.mode = hammer ? 'hammer' : selection.length ? 'preview' : 'idle';
  board.dataset.outcome = cleared ? 'win' : failed ? 'fail' : '';
  byId('score').dataset.lowMoves = String(Boolean(state.target && !done && (state.limit - state.moves) <= 2));
  status.dataset.phase = cleared ? 'win' : failed ? 'fail' : hammer ? 'hammer' : preview ? 'preview' : 'ready';
  buttons.forEach((tile, i) => {
    for (const animation of tile.getAnimations?.() ?? []) {
      if (!animation.transitionProperty) animation.cancel();
    }
    const value = state.tiles[i];
    const type = color(value);
    tile.disabled = !value;
    tile.classList.toggle('charged', charged(value));
    tile.dataset.type = type;
    tile.classList.toggle('selected', selection.includes(i));
    tile.classList.toggle('splash', hits.includes(i) && !selection.includes(i));
    tile.ariaLabel = (Math.floor(i / 8) + 1) + ' 行 ' + (i % 8 + 1) + ' 列 ' +
      ['空', '圆形', '菱形', '三角形', '花朵', '五角星'][type] + (charged(value) ? type % 2 ? '横向闪电' : '纵向闪电' : '');
    tile.textContent = symbols[type] + (charged(value) ? type % 2 ? '↔' : '↕' : '');
  });
  if (done) map.finish(state.score, cleared && state.target ? Math.min(3, state.limit - state.moves + 1) : 0);
  const target = byId('target');
  target.hidden = !state.target;
  target.dataset.type = state.target;
  target.textContent = symbols[state.target] || '';
  byId('collection').textContent = state.target
    ? state.collected + '/' + state.goal + ' · 剩 ' + (state.limit - state.moves) + ' 步'
    : '余 ' + remaining + ' 块';
  byId('points').textContent = state.score + ' 分 · 最高 ' + map.best;
  const projected = preview ? preview.next.collected : state.collected;
  byId('progress').style.setProperty('--projected', (100 * projected / (state.goal || 1)) + '%');
  byId('undo').disabled = cleared || !history.length;
  byId('hint').disabled = done;
  byId('hammer').disabled = done || !state.hammers;
  byId('hammer').textContent = hammer ? '取消' : '锤 ×' + state.hammers;
  byId('progress').hidden = !state.target;
  byId('progress').max = state.goal || 1;
  byId('progress').value = state.collected;
  byId('next').hidden = !cleared || !state.target;
  if (done) {
    const rating = Math.min(3, state.limit - state.moves + 1);
    status.textContent = cleared ? state.target ? '收集达成  ' + '★'.repeat(rating) : '清盘！已加 500 分'
      : state.target ? '还差 ' + (state.goal - state.collected) + ' 块 · 可撤回上一步' : '未清盘 · 可撤回或重试';
    play(cleared ? 920 : 240, 0.5);
  } else status.textContent = message || (hammer && !preview ? '点选锤击目标，再点同一块确认' :
    preview ? (hammer ? '再点锤击 ' : '再点消除 ') + hits.length + ' 块 · +' + (preview.next.score - state.score) + ' 分' +
    (state.target ? ' · ' + symbols[state.target] + ' +' + (preview.next.collected - state.collected) : '') :
    !suggest(state).length ? '没有色组了，试试锤子' : state.target ? '连片消除，收集 ' + symbols[state.target] : '点两次消除相连的同色块');
}

function select(i) {
  if (done) return;
  if (hammer && selection[0] !== i) {
    selection = [i];
    play(330);
    return render();
  }
  if (!hammer && !selection.includes(i)) {
    selection = group(state.tiles, i);
    if (selection.length < 2) {
      selection = [];
      return render('至少需要两块，或使用锤子');
    }
    play(350);
  } else {
    history.push(state);
    const { next, origins, hits } = projectMove(state, hammer ? [i] : selection);
    const gained = next.score - state.score;
    state = next;
    play(470 + selection.length * 23);
    selection = [];
    hammer = false;
    render('消除 ' + hits.length + ' 块 · +' + gained + ' 分');
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const step = buttons[1].offsetLeft - buttons[0].offsetLeft;
    origins.forEach((from, to) => {
      if (from === to) return;
      const dx = (from % 8 - to % 8) * step;
      const dy = (Math.floor(from / 8) - Math.floor(to / 8)) * step;
      buttons[to].animate?.([
        { transform: `translate(${dx}px, ${dy}px)` },
        { transform: 'translateY(0) scaleY(.91)', offset: .82 },
        { transform: 'none' }
      ], { duration: 210, easing: 'ease-out' });
    });
    return;
  }
  render();
}
function reset(fresh = false) {
  if (fresh) seed = mode.value === '2' ? dayKey() : mode.value === '0' ? map.level * 7901 : Date.now();
  state = createGame(seed, mode.value === '0' ? map.level : 0);
  history = [];
  selection = [];
  hammer = false;
  byId('level').hidden = mode.value !== '0';
  byId('fresh').hidden = mode.value !== '1';
  render();
}
byId('undo').onclick = () => {
  state = history.pop();
  selection = [];
  hammer = false;
  render();
};
byId('hammer').onclick = () => { hammer = !hammer; selection = []; render(); };
byId('hint').onclick = () => { hammer = false; selection = suggest(state); render(); };
byId('restart').onclick = () => reset();
byId('next').onclick = () => { map.advance(); reset(true); };
byId('fresh').onclick = byId('level').onchange = mode.onchange = () => reset(true);
if (new URLSearchParams(location.search).get('mode') === 'daily') mode.value = '2';
reset(true);
