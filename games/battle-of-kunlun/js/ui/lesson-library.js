import { keyLabel } from './key-layout.js';
import { comboSteps, FEATURES, LESSON_KEYS, buttonName } from '../engine/lesson-steps.js';
import { bindDialogFallback, closeDialog, openDialog } from '../../../../shared/app-kit.js';
import { HERO_ROSTER } from '../core/constants.js';
import { ROUTES, lessonSubject } from '../engine/combo-routes.js';

function label(tag, text) {
  const el = document.createElement(tag);
  el.textContent = keyLabel(text);
  return el;
}

export function lessonRoutes(skill) {
  return Object.entries(ROUTES[skill]).map(([value, plan]) => {
    const steps = plan.steps || comboSteps(skill);
    const keys = steps.map(step => step.key + (step.back ? '向后' : '')).join(' → ');
    return { value, keys, title: plan.title, when: plan.when };
  });
}

function populate(dialog, heroIdx, subject) {
  const { skill, name } = HERO_ROSTER[heroIdx];
  const button = value => {
    const el = document.createElement('button');
    el.type = 'button';
    el.dataset.subject = value;
    if (value === subject) el.setAttribute('aria-current', 'true');
    return el;
  };
  dialog.querySelector('h2').textContent = name + ' · AI 演示';
  const routes = lessonRoutes(skill).map(({ value, title, when, keys }) => {
    const el = button(value);
    el.append(label('strong', title), label('kbd', keys), label('small', when));
    return el;
  });
  const singles = [...LESSON_KEYS].map((key, i) => {
    const el = button(key);
    el.append(label('kbd', key), label('span', buttonName(heroIdx, i - 1)));
    if (!i) el.append(label('small', '普攻'));
    return el;
  });
  const feature = button('trait');
  const [title, first, second] = FEATURES[skill];
  feature.append(label('strong', '特性 · ' + title), label('small', first + ' / ' + second + ' · 看对照'));
  dialog.querySelector('#lesson-routes').replaceChildren(...routes);
  dialog.querySelector('#lesson-singles').replaceChildren(...singles);
  dialog.querySelector('#lesson-feature').replaceChildren(feature);
}

// Delay staging a battle until a route is chosen. The same dialog can
// temporarily pause a running example without restarting it on cancel.
export function bindLessonLibrary(app, start) {
  const dialog = document.getElementById('lesson-library');
  if (!dialog) return () => {};
  const abort = new AbortController();
  app._cleanups.push(() => abort.abort());
  bindDialogFallback(dialog, null, abort.signal);
  let session;
  app._listen(dialog, 'click', event => {
    const target = event.target.closest('button');
    if (target) closeDialog(dialog, target.dataset.subject ?? '');
  });
  app._listen(dialog, 'close', () => {
    const value = dialog.returnValue;
    dialog.returnValue = '';
    const previous = session;
    session = null;
    if (!previous || previous.ground !== app.practice) return;
    const { ground, resume, heroIdx } = previous;
    if (!value) {
      if (resume && !app._screenBlocked && !document.hidden) ground.resume();
      const trigger = document.getElementById(ground ? 'lesson-change' : 'learn-combo');
      trigger?.focus({ preventScroll: true });
      return;
    }
    const subject = lessonSubject(HERO_ROSTER[heroIdx].skill, value);
    if (!ground) return start(subject);
    Object.assign(ground.settings, { subject, skyIndex: undefined, cover: 'open', frontline: false });
    ground.lessonMode = 'watch';
    ground.reset();
    ground.coach.show.focus({ preventScroll: true });
  });
  return () => {
    if (session || dialog.open) return;
    const ground = app.practice;
    const heroIdx = ground?.settings.heroIdx ?? app.soloHeroIdx;
    const resume = ground && !ground.suspended && !ground.finished;
    if (resume) ground.suspend();
    session = { ground, heroIdx, resume };
    const variant = ground?.world.practice.attempt?.variants?.choice;
    populate(dialog, heroIdx, ground && (variant?.subject || ground.settings.subject || 'combo'));
    openDialog(dialog);
    dialog.scrollTop = 0;
    const current = dialog.querySelector('[aria-current]') || dialog.querySelector('#lesson-routes button');
    current?.focus({ preventScroll: true });
  };
}

export function closeLessons() {
  closeDialog(document.getElementById('lesson-library'));
}
