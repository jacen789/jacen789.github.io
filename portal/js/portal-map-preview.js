import { drawKunlunDiagram } from '../../shared/kunlun-diagram.js?v=11';

export function initMapPreview() {
  const overlay = document.getElementById('map-overlay');
  const buttons = document.querySelectorAll('.map-views button');
  const notes = document.querySelectorAll('#map-note [data-layer]');
  function activate(button) {
    const view = button.dataset.view;
    for (const peer of buttons) peer.setAttribute('aria-pressed', String(peer === button));
    for (const note of notes) note.setAttribute('aria-hidden', String(note.dataset.layer !== view));
    drawKunlunDiagram(view, overlay);
  }
  for (const button of buttons) button.addEventListener('click', () => activate(button));
  activate(buttons[0]);
}
