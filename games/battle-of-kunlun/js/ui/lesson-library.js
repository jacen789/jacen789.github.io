import { bindDialogFallback, closeDialog, openDialog } from '../../../../shared/app-kit.js';
import { HERO_ROSTER } from '../core/constants.js';
import { comboSteps } from '../engine/combo-lesson.js';
import { ROUTES, lessonSubject } from '../engine/combo-routes.js';
import { FEATURES, LESSON_KEYS, buttonName } from '../engine/lesson-scenes.js';

function label(tag, text) {
  const el = document.createElement(tag);
  el.textContent = text;
  return el;
}

function populate(ground, dialog) {
  const { heroIdx, subject = 'combo' } = ground.settings;
  const { skill, name } = HERO_ROSTER[heroIdx];
  const button = value => {
    const el = document.createElement('button');
    el.type = 'button';
    el.dataset.subject = value;
    if (value === subject) el.setAttribute('aria-current', 'true');
    return el;
  };
  dialog.querySelector('h2').textContent = name + ' · AI 演示';
  const routes = Object.entries(ROUTES[skill]).map(([value, plan]) => {
    const el = button(value);
    const keys = plan.steps || comboSteps(skill);
    const keysLabel = keys.map(step => step.key + (step.back ? '向后' : '')).join(' ');
    el.append(label('strong', plan.title), label('kbd', keysLabel), label('small', plan.when));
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

export function chooseLesson(ground) {
  const dialog = document.getElementById('lesson-library');
  if (dialog.open) return;
  if (!ground.libraryBound) {
    const { signal } = ground.abort;
    bindDialogFallback(dialog, null, signal);
    dialog.addEventListener('click', event => {
      const target = event.target.closest('button');
      if (!target) return;
      closeDialog(dialog, target.dataset.subject ?? '');
    }, { signal });
    dialog.addEventListener('close', () => {
      const { returnValue } = dialog;
      dialog.returnValue = '';
      if (returnValue) {
        const { settings } = ground;
        settings.subject = lessonSubject(HERO_ROSTER[settings.heroIdx].skill, returnValue);
        settings.skyIndex = undefined;
        settings.cover = 'open';
        settings.frontline = false;
        ground.lessonMode = 'watch';
        ground.reset();
        ground.coach.show.focus({ preventScroll: true });
      } else if (ground.resumeLesson && !ground.app._screenBlocked && !document.hidden) {
        ground.resume();
      }
    }, { signal });
    ground.libraryBound = true;
  }
  ground.resumeLesson = !ground.suspended && !ground.finished;
  if (ground.resumeLesson) ground.suspend();
  populate(ground, dialog);
  openDialog(dialog);
  dialog.querySelector('[aria-current]')?.focus({ preventScroll: true });
}

export function closeLessons() {
  closeDialog(document.getElementById('lesson-library'));
}
