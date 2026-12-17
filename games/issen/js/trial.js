import { ARENA_MARGIN, BLESSING_MAP, MAX_FOCUS_SEC } from './constants.js';
import { createScarfNodes } from './ambient.js';

const COUNTERS = ['wave', 'score', 'kills', 'parries', 'combo', 'maxCombo', 'chainBurstCounter'];
const FLAGS = ['relaxed', 'usedRelaxed', 'canResumeRun'];

// Save only the beginning of an encounter, or a pending choice between them.
// Projectiles, button state, visual effects and active timers never leak into
// a later visit. The seed recreates the formation for the current screen size.
export function captureTrial(world) {
  if (world.mode !== 'endless' || world.wave < 2) return null;
  const save = {
    seed: world.trialSeed,
    x: world.player.x / (world.halfW - ARENA_MARGIN),
    y: world.player.y / (world.halfH - ARENA_MARGIN),
    hp: world.player.hp,
    comboTimer: Math.max(0, world.comboTimer),
    blessings: { ...world.blessings },
    cleared: world.atMilestone,
    choices: world.blessingChoices.map(b => b.id),
  };
  for (const key of [...COUNTERS, ...FLAGS]) save[key] = world[key];
  return save;
}

export function validTrial(save) {
  if (!save || !Number.isInteger(save.seed) || save.seed < 0 || save.seed > 0xffffffff) return false;
  if (!COUNTERS.every(k => Number.isSafeInteger(save[k]) && save[k] >= 0)) return false;
  if (!FLAGS.every(k => typeof save[k] === 'boolean') || (save.relaxed && !save.usedRelaxed)) return false;
  if (save.wave < 2 || save.wave > 1000000 || save.combo > save.maxCombo) return false;
  if (save.chainBurstCounter >= 3) return false;
  if (save.cleared !== undefined && (typeof save.cleared !== 'boolean' || (save.cleared && save.wave % 5 !== 0))) return false;
  if (![save.x, save.y].every(n => Number.isFinite(n) && Math.abs(n) <= 1.000001)) return false;
  if (!Number.isFinite(save.comboTimer) || save.comboTimer < 0 || save.comboTimer > 3) return false;
  if (!save.blessings || typeof save.blessings !== 'object' || Array.isArray(save.blessings)) return false;
  for (const [id, level] of Object.entries(save.blessings)) {
    if (!Object.hasOwn(BLESSING_MAP, id) || !Number.isInteger(level) || level < 1 || level > BLESSING_MAP[id].maxStacks) return false;
  }
  const maxHp = 3 + (save.blessings.renewal || 0);
  if (!Number.isInteger(save.hp) || save.hp <= 0 || save.hp > maxHp) return false;
  const choices = save.choices;
  return Array.isArray(choices) && choices.length <= 3 && new Set(choices).size === choices.length &&
    choices.every(id => typeof id === 'string' && Object.hasOwn(BLESSING_MAP, id) &&
      (save.blessings[id] || 0) < BLESSING_MAP[id].maxStacks);
}

export function restoreTrial(world, save) {
  if (!validTrial(save)) return false;
  world.startRun({ trialSeed: save.seed, relaxed: save.relaxed, waitForInput: true });
  world.enemies.length = 0;
  world.events.length = 0;
  for (const key of [...COUNTERS, ...FLAGS]) world[key] = save[key];
  world.comboTimer = save.comboTimer;
  world.blessings = { ...save.blessings };
  const p = world.player;
  p.x = save.x * (world.halfW - ARENA_MARGIN);
  p.y = save.y * (world.halfH - ARENA_MARGIN);
  p.facingAngle = Math.atan2(-p.y, -p.x);
  p.hp = save.hp;
  p.maxHp = 3 + world.getBlessing('renewal');
  p.charges = p.maxCharges = 3 + world.getBlessing('twin_step');
  p.focus = p.maxFocus = MAX_FOCUS_SEC * (1 + .45 * world.getBlessing('deep_focus'));
  world.scarf = createScarfNodes(8, p.x, p.y, p.facingAngle);
  if (save.choices.length || save.cleared) {
    world.blessingChoices = save.choices.map(id => BLESSING_MAP[id]);
    world.state = 'blessing';
    world.trial = save;
  } else {
    world.spawnWave(save.wave);
    world.showHint('已回到第 ' + save.wave + ' 阵，点一个目标继续。', 2);
  }
  return true;
}
