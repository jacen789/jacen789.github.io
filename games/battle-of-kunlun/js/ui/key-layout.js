// Lesson subjects, links, recordings and simulation slots always use J/Q/E/F.
// Translate only at the physical keyboard and display boundaries.
const mouseLabels = { J: 'E', Q: 'Q', E: 'W', F: 'R', H: 'D', G: 'F', R: 'X' };
const actions = Object.fromEntries(Object.entries(mouseLabels).map(([action, key]) => [key, action]));
let mouseKeys = false;

export function keyLabel(text) {
  return mouseKeys && typeof text === 'string' ? text.replace(/\b[JQEFHGR]\b/g, letter => mouseLabels[letter]).replaceAll('WASD 移动', '右键走位') : text;
}

export function keyAction(event, mouse = mouseKeys) {
  const key = (event.key || '').toLowerCase();
  const code = event.code || '';
  if (mouse) {
    const letter = /^Key[A-Z]$/.test(code) ? code.slice(3) : key.toUpperCase();
    const action = actions[letter];
    if (action) return { code: 'Key' + action, key: action.toLowerCase() };
    if (letter === 'A' || letter === 'S') return { code: '', key: '' };
  }
  return { key, code };
}

export function bindKeyLayout(app, bind) {
  const labels = [];
  for (const root of document.querySelectorAll('#controls-guide, .hero-skill-orb small, .skill-keycap, #btn-play-again .kbd-hint')) {
    const text = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    while (text.nextNode()) {
      const node = text.currentNode;
      if (/\b[JQEFHGR]\b|WASD/.test(node.data)) labels.push([node, node.data]);
    }
  }
  const shortcuts = [...document.querySelectorAll('[aria-keyshortcuts], #btn-restart')]
    .map(el => [el, el.getAttribute('aria-keyshortcuts'), el.title]);
  const sync = () => {
    mouseKeys = !!app.mouseKeys;
    for (const [node, original] of labels) node.data = keyLabel(original);
    for (const [el, key, title] of shortcuts) {
      if (key) el.setAttribute('aria-keyshortcuts', keyLabel(key));
      if (['btn-restart', 'practice-reset', 'btn-recover'].includes(el.id)) el.title = keyLabel(title);
    }
    const description = mouseKeys ? '右键走位。Q、W、R 放招，E 普攻，D 急救，F 传送，X 重开。'
      : 'WASD 走位。Q、E、F 放招，J 普攻，H 急救，G 传送。空格停步。';
    for (const id of ['solo-keys', 'btn-key-layout']) {
      const button = document.getElementById(id);
      button.textContent = mouseKeys ? '鼠标 · QWER/DF' : 'WASD + QEF';
      button.title = description + (mouseKeys ? '点按切回 WASD + QEF' : '点按切换鼠标走位 + QWER/DF');
      button.setAttribute('aria-label', button.title);
    }
    document.getElementById('key-description').textContent = description;
    for (const id of ['solo-walk', 'btn-click-move']) {
      const button = document.getElementById(id);
      button.setAttribute('aria-pressed', String(!!app.clickMove));
      if (id === 'btn-click-move') button.textContent = app.clickMove ? '右键走位开' : '右键走位关';
    }
    if (app.input?.joyGuideCenter && !app._isTouchDevice) app.input.joyGuideCenter.textContent = mouseKeys ? '右键' : 'WASD';
  };
  sync();
  if (mouseKeys) app.lobby.updateHeroSelection(app.soloHeroIdx);
  const change = (mouse, walk) => {
    app.input?.resetInputs();
    app.input?.cancelWalk();
    app.mouseKeys = mouse && walk;
    app.clickMove = walk;
    sync();
    app.lobby.updateHeroSelection(app.soloHeroIdx);
    app._savePreferences();
  };
  for (const id of ['solo-walk', 'btn-click-move']) bind(id, () => change(mouseKeys, !app.clickMove));
  for (const id of ['solo-keys', 'btn-key-layout']) bind(id, () => change(!mouseKeys, true));
}
