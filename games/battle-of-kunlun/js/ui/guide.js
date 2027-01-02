import { bindDialogFallback, openDialog } from '../../../../shared/app-kit.js';
import { drawKunlunDiagram } from '../../../../shared/kunlun-diagram.js';
import { drawBreach } from './overview.js';
import { setupBook } from './beast-book.js';

const maps = {
  overview: ['breach', '以中路为例 · 先破外门，再破内门和高地门'],
  lane: ['lane', '○外门 □内门 △高地门\n浅圈标出射程'],
  terrain: ['terrain', '山墙挡视线。绿叶是草丛，菱形是云门。'],
  wild: ['boss', '烛龙睁眼，穷奇展翼\n金牙双方都能抢'],
};

export function setupGuide(dialog, selectedHero, onPick) {
  const doc = dialog.ownerDocument;
  const tabs = Array.from(dialog.querySelectorAll('[role=tab]'));
  const panels = tabs.map(tab => doc.getElementById(tab.getAttribute('aria-controls')));
  const map = doc.getElementById('manual-map');
  const book = setupBook(dialog, selectedHero, onPick);
  const abort = new AbortController();
  const options = { signal: abort.signal };
  bindDialogFallback(dialog, null, abort.signal);

  const hunts = doc.getElementById('manual-hunt');
  const visits = doc.getElementById('manual-observe');
  const wildlife = doc.querySelectorAll('#wild-trials [data-camp]');
  const caption = map.querySelector('figcaption');
  function describeWildMap() {
    caption.textContent = visits.getAttribute('aria-pressed') === 'true' ?
      '点天气变天，点兽名换营地\n靠得太近会惊动它们' : maps.wild[1];
  }
  function chooseWildTrial(observe) {
    hunts.setAttribute('aria-pressed', String(!observe));
    visits.setAttribute('aria-pressed', String(observe));
    doc.getElementById('wild-combat').hidden = observe;
    doc.getElementById('wild-sightings').hidden = !observe;
    for (const button of wildlife) button.dataset.trial = observe ? 'observe' : 'jungle';
    describeWildMap();
  }
  hunts.addEventListener('click', () => chooseWildTrial(false), options);
  visits.addEventListener('click', () => chooseWildTrial(true), options);

  function show(index, topic) {
    for (let i = 0; i < tabs.length; i++) {
      tabs[i].setAttribute('aria-selected', String(i === index));
      tabs[i].tabIndex = i === index ? 0 : -1;
      panels[i].hidden = i !== index;
    }
    const panel = panels[index];
    const key = panel.id.slice('reading-'.length);
    const layer = maps[key];
    map.hidden = !layer;
    if (layer) {
      if (key === 'overview') drawBreach(map.querySelector('svg'));
      else drawKunlunDiagram(layer[0], map.querySelector('svg'));
      if (key === 'wild') describeWildMap();
      else caption.textContent = layer[1];
    }
    if (key === 'annals') book.open(topic);
    panel.scrollTop = 0;
  }
  tabs.forEach((tab, i) => {
    tab.addEventListener('click', () => show(i), options);
    tab.addEventListener('keydown', e => {
      const n = tabs.length;
      const next = { ArrowRight: (i + 1) % n, ArrowLeft: (i + n - 1) % n, Home: 0, End: n - 1 }[e.key];
      if (!Number.isInteger(next)) return;
      e.preventDefault();
      show(next);
      tabs[next].focus();
    }, options);
  });
  dialog.addEventListener('click', e => {
    const link = e.target.closest('[data-book]');
    if (link) openAt('annals', link.dataset.book);
  }, options);
  function openAt(key, topic) {
    const index = tabs.indexOf(doc.getElementById('manual-' + key));
    chooseWildTrial(false);
    show(index, topic);
    if (!dialog.open) openDialog(dialog);
    panels[index].scrollTop = 0;
    tabs[index].focus({ preventScroll: true });
  }
  doc.getElementById('guide-btn').addEventListener('click', () => openAt('play'), options);
  doc.getElementById('quick-guide')?.addEventListener('click', () => openAt('overview'), options);
  doc.getElementById('quick-compare').addEventListener('click', () => openAt('annals'), options);
  return () => { book.destroy(); abort.abort(); };
}
