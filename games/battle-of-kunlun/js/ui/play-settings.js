// These preferences only affect this screen and its audio graph.
export function bindPlaySettings(app, bindButton) {
  const prefs = app.preferences;
  for (const [id, key] of [['sfx-volume', 'sfxVolume'], ['music-volume', 'musicVolume']]) {
    const slider = document.getElementById(id);
    const level = slider.nextElementSibling;
    slider.value = Math.round(prefs[key] * 100);
    const display = () => {
      level.value = slider.value + '%';
      slider.setAttribute('aria-valuetext', level.value);
    };
    display();
    app._listen(slider, 'input', () => {
      display();
      prefs[key] = slider.valueAsNumber / 100;
      app.sound?.setVolumes(prefs.sfxVolume, prefs.musicVolume);
    });
    app._listen(slider, 'change', () => app._savePreferences());
  }

  const shell = document.querySelector('.app-shell');
  const sync = () => {
    shell.classList.toggle('left-hand', prefs.leftHand);
    shell.classList.toggle('high-contrast', prefs.highContrast);
    document.getElementById('joy-pad').setAttribute('aria-label', (prefs.leftHand ? '右' : '左') + '下角浮动摇杆触控区');
    const side = prefs.leftHand ? '右' : '左';
    document.getElementById('quick-signal').setAttribute('aria-label', '轻点集合，向' + side + '上拖进攻，向' + side + '下拖撤退');
    if (app.renderer) app.renderer.highContrast = prefs.highContrast;
  };
  for (const [id, key] of [['btn-left-hand', 'leftHand'], ['btn-contrast', 'highContrast']]) {
    const button = document.getElementById(id);
    button.setAttribute('aria-pressed', String(prefs[key]));
    bindButton(id, () => {
      if (key === 'leftHand') app.input?.resetInputs();
      prefs[key] = !prefs[key];
      button.setAttribute('aria-pressed', String(prefs[key]));
      sync();
      app.updateTopBarClearance();
      app._savePreferences();
    });
  }
  sync();
}
