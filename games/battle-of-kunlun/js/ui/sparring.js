import { bindDialogFallback, closeDialog, openDialog } from '../../../../shared/app-kit.js';
import { CORE_MODULES, HERO_ROSTER, LENGTH_TIERS, ROLE_ORDER, SKILL_ROLES, getHeroMaxHp } from '../core/constants.js';

const frontLine = hero => hero.role === 'warrior' || hero.skill === 'warden';

// Choices stay local to the drill. A canceled dialog restores the
// exact exchange, even a frozen result or an in-flight projectile.
export function chooseSparring(ground) {
  if (ground.sparring) return;
  const dialog = document.getElementById('sparring-dialog');
  const select = document.getElementById('sparring-rival');
  const toggle = document.getElementById('sparring-toggle');
  const seal = document.getElementById('sparring-seal');
  const difficulty = document.getElementById('sparring-difficulty');
  const levels = [...dialog.querySelectorAll('[data-level]')];
  const { rival, level } = ground.world.practice.exchange;
  const { heroIdx, coreMod } = ground.settings;
  const resume = !ground.suspended && !ground.finished;
  const hint = ground.help.textContent;
  ground.suspend();
  if (!select.options.length) {
    for (const role of ROLE_ORDER) {
      const group = document.createElement('optgroup');
      group.label = SKILL_ROLES[role].name;
      for (const hero of HERO_ROSTER) {
        if (hero.role === role) group.append(new Option(hero.name, String(hero.idx)));
      }
      select.append(group);
    }
  }
  if (!seal.options.length) {
    CORE_MODULES.forEach((mod, idx) => seal.append(new Option(mod.shortName, String(idx))));
  }
  seal.value = String(rival.coreMod);
  difficulty.value = ground.world.practice.exchange.difficulty;
  select.value = String(rival.heroIdx);
  let duelLevel = level;
  const abort = new AbortController();
  const opts = { signal: abort.signal };
  const update = () => {
    const enemy = HERO_ROSTER[Number(select.value)];
    const len = LENGTH_TIERS[duelLevel - 1].minLen;
    const hp = getHeroMaxHp(heroIdx, len, coreMod);
    document.getElementById('sparring-hp').textContent = '我方 ' + hp + ' 血 · 对手 ' + getHeroMaxHp(enemy.idx, len, Number(seal.value)) + ' 血';
    toggle.textContent = frontLine(enemy) ? '换后排' : '换前排';
    for (const btn of levels) btn.setAttribute('aria-pressed', String(Number(btn.dataset.level) === duelLevel));
  };
  const dispose = () => {
    abort.abort();
    ground.sparring = null;
    closeDialog(dialog);
  };
  ground.sparring = { close: dispose };
  bindDialogFallback(dialog, null, abort.signal);
  select.addEventListener('change', update, opts);
  seal.addEventListener('change', update, opts);
  for (const btn of levels) btn.addEventListener('click', () => {
    duelLevel = Number(btn.dataset.level);
    update();
  }, opts);
  dialog.querySelector('[data-dismiss]').addEventListener('click', () => closeDialog(dialog), opts);
  dialog.addEventListener('close', () => {
    dispose();
    if (resume && !document.hidden && !ground.app._screenBlocked) ground.resume(0);
    ground.help.textContent = hint;
  }, opts);
  const start = rivalIdx => {
    dispose();
    Object.assign(ground.settings, {
      rivalIdx, duelLevel, frontline: frontLine(HERO_ROSTER[rivalIdx]),
      rivalCoreMod: Number(seal.value), rivalDifficulty: difficulty.value,
    });
    ground.reset();
  };
  toggle.addEventListener('click', () => {
    const front = !frontLine(HERO_ROSTER[Number(select.value)]);
    const roles = front ? ['shield', 'warden'] : ['sniper', 'barrage'];
    const skill = roles[Number(HERO_ROSTER[heroIdx].skill === roles[0])];
    start(HERO_ROSTER.findIndex(h => h.skill === skill));
  }, opts);
  document.getElementById('sparring-apply').addEventListener('click', () => start(Number(select.value)), opts);
  update();
  openDialog(dialog);
}
