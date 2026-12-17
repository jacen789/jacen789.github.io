const ISSEN_STORAGE_KEY = 'issen_records_v1';

function read(key) {
  try { return JSON.parse(localStorage.getItem(key)); }
  catch { return null; }
}

// This page can return from the back-forward cache after a game. Update the
// link as well as its label, including when the local records were cleared.
export function syncProgress() {
  const story = read('issen_lanterns_v1');
  const seasons = read('issen_seasons_v1');
  const battles = read('star_command_v1');
  const command = read('star_command_match_v1');
  let lit = 0, seasonLit = 0, wins = 0;
  while (lit < 9 && Array.isArray(story?.routes?.[lit]) && story.routes[lit].length) lit++;
  while (seasonLit < 12 && Array.isArray(seasons?.routes?.[seasonLit]) && seasons.routes[seasonLit].length) seasonLit++;
  while (wins < 3 && Number.isInteger(battles?.[wins]?.steps) && battles[wins].steps > 0) wins++;
  const lanterns = document.getElementById('play-lanterns');
  lanterns.href = lit === 9 && seasonLit < 12
    ? './games/issen/?mode=seasons'
    : lit === 9
      ? './games/issen/?mode=garden-today'
      : './games/issen/?mode=lanterns';
  lanterns.querySelector('span').textContent = lit === 9 && seasonLit < 12
    ? (seasonLit ? '继续四季别院' : '四季别院')
    : lit === 9
      ? '今日一庭'
      : lit || story?.path?.length ? '继续点灯' : '月下点灯';
  document.getElementById('lantern-tag').textContent = lit === 9 && seasonLit
    ? '四季别院 ' + seasonLit + ' / 12 庭'
    : lit ? '已点亮 ' + lit + ' / 9 庭' : '不限时解谜';
  document.getElementById('command-tag').textContent = wins ? '已攻下 ' + wins + ' / 3 站' : '回合制闯关';
  document.querySelector('#play-command span').textContent = Array.isArray(command?.actions) && command.actions.length
    ? '继续指挥' : '一指指挥';
}

export function syncHeroRecordBadge() {
  if (typeof document === 'undefined') return;
  const badge = document.getElementById('hero-record-badge');
  if (!badge) return;
  const rec = read(ISSEN_STORAGE_KEY);
  const trial = read('issen_trial_v1');
  const saved = Number.isInteger(trial?.wave) && trial.wave > 1;
  document.querySelector('#issen-info a.primary').textContent = saved ? '继续试炼' : '无尽试炼';
  if (saved) {
    badge.textContent = '已保存第 ' + trial.wave + ' 阵。这里可以反复练习，不影响进度。';
  } else if (Number(rec?.bestScore) > 0) {
    const score = Number(rec.bestScore).toLocaleString();
    const wave = Math.max(1, Number(rec.bestWave) || 1);
    const combo = Math.max(0, Number(rec.bestCombo) || 0);
    badge.textContent = `个人最佳 ${score} · 第 ${wave} 阵 · 最高 ${combo} 连斩`;
  } else {
    badge.textContent = '这里可以反复练习，不计分。无尽试炼中可随时暂停，调慢敌人。';
  }
}
