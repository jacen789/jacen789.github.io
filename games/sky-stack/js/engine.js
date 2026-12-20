export function newTower(level, storm = false) {
  return {
    level, storm, height: 0, target: level ? 8 + level * 2 : Infinity,
    left: 30, width: 40, perfects: 0, streak: 0, power: 2, shields: 0,
    magnet: 0, turbine: 0, slowed: false, expanded: false, ended: false
  };
}

export function wind(tower) {
  if (tower.storm) return 0.8;
  if (tower.level && tower.level < 4) return 0;
  return Math.min(0.7, (tower.level + tower.height / 3) * 0.045);
}

// Integrate a sinusoidal gust over elapsed time, independent of frame rate.
export function position(tower, seconds) {
  const speed = Math.min(2.3, 0.82 + tower.level * 0.038 + tower.height * 0.034);
  const phase = seconds * speed * (tower.slowed ? 0.48 : 1);
  const drift = phase + wind(tower) * Math.sin(phase * 5) / 5;
  const t = Math.abs(1 - drift % 2);
  return (tower.height % 2 ? t : 1 - t) * (100 - tower.width);
}

export function expand(tower) {
  const width = Math.min(48, tower.width + 8);
  tower.left = Math.max(0, Math.min(100 - width, tower.left - (width - tower.width) / 2));
  tower.width = width;
}

// In the upper districts a supply crate hangs just beyond the roof. The
// player trades a narrow slice of the floor for energy by catching it.
export function supply(tower) {
  if (tower.ended || (tower.level && tower.level < 5) || tower.height % 3 !== 2 || tower.width < 12) return null;
  const gap = tower.level >= 9 || tower.storm ? 6 : 4;
  const right = tower.left + tower.width;
  if (tower.left < gap + 2 || (right < 98 - gap && tower.height % 2 === 0)) return right + gap;
  return tower.left - gap;
}

export function alignment(tower, x) {
  const offset = Math.abs(x - tower.left);
  if (offset <= 2.3 + tower.magnet) return 'perfect';
  return tower.width - offset < 1 ? 'miss' : 'cut';
}

export function land(tower, x) {
  const crate = supply(tower);
  const caught = crate !== null && x <= crate && x + tower.width >= crate;
  const delta = x - tower.left;
  const perfect = alignment(tower, x) === 'perfect';
  let cut = null;
  let saved = false;
  if (perfect) {
    tower.perfects++;
    tower.streak++;
    if (tower.streak % 3 === 0) expand(tower);
  } else {
    tower.streak = 0;
    const remaining = tower.width - Math.abs(delta);
    if (remaining < 1) {
      if (!tower.shields) {
        tower.ended = true;
        return { missed: true };
      }
      saved = true;
      tower.shields--;
    } else {
      cut = { left: delta > 0 ? tower.left + tower.width : x, width: Math.abs(delta) };
      tower.left = Math.max(tower.left, x);
      tower.width = remaining;
    }
  }
  tower.height++;
  tower.power = Math.min(8, tower.power + (caught ? 4 : 0) + (perfect ? 2 : 0) + (tower.height % 3 ? 0 : 1 + tower.turbine));
  tower.expanded = tower.slowed = false;
  tower.ended = tower.height >= tower.target;
  return { cut, perfect, saved, caught };
}
