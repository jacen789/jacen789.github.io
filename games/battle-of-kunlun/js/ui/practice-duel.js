import { fanTip } from './combo-coach.js';

export const RESULT_FADE = 1.25;

export function prepareDuel(ground, scene, manual) {
  const { exchange } = ground.world.practice;
  if (!exchange) return;
  const pilot = ground.world.getLocalMech();
  if (manual) {
    document.getElementById('practice-scene').textContent = '练单挑';
    const sky = exchange.comparison?.sky?.title;
    ground.title.textContent = sky ? sky + '·自由练' : '自由练';
    ground.hint = exchange.lesson?.steps?.[0]?.hint || (pilot.role === 'support' ? '试着救助同伴' : exchange.rear ? '留意蛊雕的血条' : scene.hint);
    ground.help.textContent = ground.hint;
  } else if (ground.lesson) {
    document.getElementById('practice-scene').textContent = '自由练';
    document.getElementById('practice-rule').textContent = '';
  }
  ground.coach.setup(pilot);
}

function showExchange(ground, round, won) {
  const basic = Math.round(round.basic);
  const total = Math.round(round.basic + round.skill);
  document.getElementById('exchange-total').textContent = total;
  document.getElementById('exchange-basic').textContent = basic;
  document.getElementById('exchange-skill').textContent = total - basic;
  document.getElementById('exchange-bar').style.width = (total ? 100 * basic / total : 0) + '%';
  let comparison = '';
  if (won && !ground.world.practice.attempt) {
    const time = Math.round((round.lastAt - round.firstAt) * 100);
    const key = [round.rival.heroIdx, round.rival.coreMod, round.difficulty, round.level, round.cover].join('/');
    const previous = ground.lastWins.get(key);
    if (previous != null) {
      const delta = previous - time;
      comparison = delta === 0 ? '与上次同速' :
        (delta > 0 ? '快' : '慢') + '了 ' + (Math.abs(delta) / 100).toFixed(2) + ' 秒';
    }
    ground.lastWins.set(key, time);
  }
  document.getElementById('exchange-delta').textContent = comparison;
  ground.showResult(true);
}

export function exchangeFeedback(ground, pilot, round) {
  const rival = round.rival;
  const { attempt, echoHits } = ground.world.practice;
  if (attempt) ground.coach.review(pilot);
  if (rival.dead || pilot.dead) {
    const title = rival.dead ? (pilot.dead ? '同时倒下' : '击倒对手') : '对练落败';
    ground.title.textContent = title;
    document.getElementById('practice-rule').textContent = !attempt && ground.tide.hidden ? '归位再练' : '';
    // One clock per exercise. The coach times releases. Only the
    // independent duel measures time from the first hit to a kill.
    ground.help.textContent = !rival.dead || !round.hits ? '对手剩 ' + Math.ceil(rival.hp) + ' 血'
      : attempt ? '共命中 ' + round.hits + ' 次'
      : round.hits + ' 击 · ' + (round.lastAt - round.firstAt).toFixed(2) + ' 秒';
    round.done = true;
    showExchange(ground, round, rival.dead && !pilot.dead && round.hits > 0);
    ground.fade = RESULT_FADE;
    ground.clearInput();
    return;
  }
  const rear = round.rear;
  let note = fanTip(ground.world, pilot);
  if (attempt && pilot.allyHealing > 0 && attempt.index < attempt.steps.length) {
    note = '同伴恢复 ' + Math.round(pilot.allyHealing) + ' 血';
  } else if (round.blockedAt != null && ground.world.simTime - round.blockedAt < 1.1) {
    note = '蛫挡下虎齿';
  } else if (rear && attempt && (echoHits > 0 || attempt.index === attempt.steps.length)) {
    note = rear.name + ' ' + Math.ceil(rear.maxHp) + ' → ' + Math.ceil(rear.hp);
  } else if (!note) {
    note = round.hits ? round.hits + ' 击 · 剩 ' + Math.ceil(rival.hp) + ' 血' : ground.hint;
  }
  if (ground.help.textContent !== note) ground.help.textContent = note;
  if (round.hits || pilot.recoverCd > 0 || pilot.skillCooldowns.some(cd => cd > 0)) ground.resume(.3);
}
