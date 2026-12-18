import {
  GRID_SIZE,
  InkScene,
  MAX_ZOOM,
  MIN_ZOOM,
  cloneElement,
  estimateTextSize,
  getElementBounds,
  snapValue,
} from './scene.js';
import {
  exportSceneToSvg,
  renderExportCanvas,
  renderScene,
  resolveDisplayColor,
} from './render.js';

export const STORAGE_KEY = 'ink_board_scene_v1';
export const THEME_KEY = 'ink_board_theme_v1';

export const TOOLS = Object.freeze([
  'select',
  'hand',
  'pen',
  'rect',
  'ellipse',
  'diamond',
  'arrow',
  'line',
  'text',
  'eraser',
]);

const TOOL_KEY_MAP = Object.freeze({
  v: 'select',
  h: 'hand',
  p: 'pen',
  r: 'rect',
  o: 'ellipse',
  d: 'diamond',
  a: 'arrow',
  l: 'line',
  t: 'text',
  e: 'eraser',
});

const HANDLE_CURSORS = Object.freeze({
  nw: 'nwse-resize',
  se: 'nwse-resize',
  ne: 'nesw-resize',
  sw: 'nesw-resize',
  n: 'ns-resize',
  s: 'ns-resize',
  e: 'ew-resize',
  w: 'ew-resize',
  start: 'move',
  end: 'move',
});

function formatTimestamp() {
  const now = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  return `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}`;
}

function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function isEditableTarget(target) {
  if (!target || typeof target !== 'object') return false;
  const tag = target.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable;
}

function installToolbarFocusFallback() {
  if (typeof HTMLElement === 'undefined' || 'focusGroup' in HTMLElement.prototype) return;
  for (const bar of document.querySelectorAll('[role="toolbar"]')) {
    const items = [...bar.querySelectorAll('button, a[href]')];
    if (items.length === 0) continue;
    items.forEach((el, idx) => {
      el.tabIndex = idx === 0 ? 0 : -1;
    });
    bar.addEventListener('focusin', (e) => {
      if (!items.includes(e.target)) return;
      items.forEach((el) => {
        el.tabIndex = el === e.target ? 0 : -1;
      });
    });
    bar.addEventListener('keydown', (e) => {
      const idx = items.indexOf(document.activeElement);
      if (idx === -1) return;
      const vertical = bar.getAttribute('aria-orientation') === 'vertical';
      let nextIdx = -1;
      if (e.key === 'Home') nextIdx = 0;
      else if (e.key === 'End') nextIdx = items.length - 1;
      else if (!vertical && e.key === 'ArrowRight') nextIdx = (idx + 1) % items.length;
      else if (!vertical && e.key === 'ArrowLeft') nextIdx = (idx - 1 + items.length) % items.length;
      else if (vertical && e.key === 'ArrowDown') nextIdx = (idx + 1) % items.length;
      else if (vertical && e.key === 'ArrowUp') nextIdx = (idx - 1 + items.length) % items.length;
      if (nextIdx !== -1) {
        e.preventDefault();
        items[nextIdx].focus();
      }
    });
  }
}

function installDialogFallbacks() {
  if (typeof HTMLButtonElement !== 'undefined' && !('commandForElement' in HTMLButtonElement.prototype)) {
    for (const btn of document.querySelectorAll('button[command="show-modal"][commandfor]')) {
      btn.addEventListener('click', () => {
        const dialog = document.getElementById(btn.getAttribute('commandfor'));
        if (dialog && typeof dialog.showModal === 'function' && !dialog.open) {
          dialog.showModal();
        }
      });
    }
  }
  if (typeof HTMLDialogElement !== 'undefined' && !('closedBy' in HTMLDialogElement.prototype)) {
    const outside = (e, dialog) => {
      const r = dialog.getBoundingClientRect();
      return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
    };
    for (const dialog of document.querySelectorAll('dialog[closedby="any"]')) {
      let pressedOutside = false;
      dialog.addEventListener('pointerdown', (e) => {
        pressedOutside = outside(e, dialog);
      });
      dialog.addEventListener('pointerup', (e) => {
        if (pressedOutside && outside(e, dialog)) dialog.close();
      });
    }
  }
}

export function initInkBoard() {
  const canvas = document.getElementById('board-canvas');
  if (!canvas) return null;
  const ctx = canvas.getContext('2d');

  const textEditor = document.getElementById('text-editor');
  const emptyHint = document.getElementById('empty-hint');
  const inspector = document.getElementById('inspector');
  const selectionBadge = document.getElementById('selection-badge');
  const toastBar = document.getElementById('toast-bar');
  const statusToast = document.getElementById('status-toast');
  const btnToastUndo = document.getElementById('btn-toast-undo');
  const zoomReadout = document.getElementById('btn-zoom-reset');
  const jsonFileInput = document.getElementById('json-file-input');
  const exportDialog = document.getElementById('export-dialog');

  const btnTheme = document.getElementById('btn-theme');
  const btnSnap = document.getElementById('btn-snap');
  const btnInspectorToggle = document.getElementById('btn-inspector-toggle');
  const btnInspectorClose = document.getElementById('btn-inspector-close');
  const btnUndo = document.getElementById('btn-undo');
  const btnRedo = document.getElementById('btn-redo');
  const btnLayerFront = document.getElementById('btn-layer-front');
  const btnLayerBack = document.getElementById('btn-layer-back');
  const btnDuplicate = document.getElementById('btn-duplicate');
  const btnDelete = document.getElementById('btn-delete');
  const btnBgTheme = document.getElementById('btn-bg-theme');
  const btnBgTransparent = document.getElementById('btn-bg-transparent');

  const toolButtons = [...document.querySelectorAll('.tool-btn[data-tool]')];
  const styleButtons = [...document.querySelectorAll('[data-style-mode]')];
  const swatchButtons = [...document.querySelectorAll('.swatch-btn[data-color]')];
  const widthButtons = [...document.querySelectorAll('[data-width]')];
  const fillButtons = [...document.querySelectorAll('[data-fill]')];
  const dashButtons = [...document.querySelectorAll('[data-dash]')];

  installToolbarFocusFallback();
  installDialogFallbacks();

  const initialTheme = document.documentElement.dataset.theme === 'light' ? 'light' : 'dark';
  const scene = new InkScene({ theme: initialTheme, styleMode: 'sketch' });

  const defaults = {
    stroke: '#f6f6f5',
    strokeWidth: 3.5,
    fillMode: 'none',
    dash: 'solid',
    styleMode: 'sketch',
    fontSize: 20,
  };

  let activeTool = 'select';
  let spacePanning = false;
  let exportWithBackground = true;
  let viewportW = window.innerWidth;
  let viewportH = window.innerHeight;
  let dpr = Math.min(window.devicePixelRatio || 1, 2);

  let rafPending = false;
  let saveTimer = null;
  let toastTimer = null;

  // Interactive gesture state
  let mode = null; // 'pan' | 'draw' | 'drag' | 'resize' | 'marquee' | 'erase' | 'pinch'
  let startScreen = null;
  let startWorld = null;
  let lastScreen = null;
  let draftElement = null;
  let dragOrigMap = null;
  let dragMoved = false;
  let resizeInfo = null;
  let marquee = null;
  let eraserTrail = null;
  let erasedDuringDrag = false;
  let editingText = null; // { id: string | null, wx, wy, align }
  const activePointers = new Map();
  let pinchPrev = null;

  function scheduleRender() {
    if (rafPending) return;
    rafPending = true;
    requestAnimationFrame(() => {
      rafPending = false;
      renderScene(ctx, scene, {
        width: viewportW,
        height: viewportH,
        dpr,
        draftElement,
        editingTextId: editingText?.id || null,
        marquee,
        eraserTrail,
      });
    });
  }

  function showToast(message, { showUndo = false, duration = 2600 } = {}) {
    statusToast.textContent = message;
    btnToastUndo.hidden = !showUndo;
    toastBar.dataset.visible = 'true';
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      toastBar.dataset.visible = 'false';
      btnToastUndo.hidden = true;
    }, showUndo ? 4500 : duration);
  }

  function saveToStorageNow() {
    try {
      localStorage.setItem(STORAGE_KEY, scene.toJSON());
      localStorage.setItem(THEME_KEY, scene.theme);
    } catch {
      // Ignore storage quota or private mode restrictions
    }
  }

  function scheduleAutosave() {
    if (saveTimer) clearTimeout(saveTimer);
    saveTimer = setTimeout(saveToStorageNow, 180);
  }

  function applyThemeToDocument(theme) {
    scene.setTheme(theme);
    document.documentElement.dataset.theme = scene.theme;
    const cs = document.querySelector('meta[name="color-scheme"]');
    if (cs) cs.content = scene.theme;
    const tc = document.querySelector('meta[name="theme-color"]');
    if (tc) tc.content = scene.theme === 'light' ? '#f7f4ec' : '#0c1017';
    if (btnTheme) {
      btnTheme.setAttribute('aria-pressed', String(scene.theme === 'light'));
    }
    if (editingText && !textEditor.hidden) {
      textEditor.style.color = resolveDisplayColor(editingText.stroke || defaults.stroke, scene.theme);
    }
    scheduleAutosave();
    scheduleRender();
  }

  function setActiveTool(tool) {
    if (!TOOLS.includes(tool)) return;
    if (editingText) commitTextEditor();
    activeTool = tool;
    for (const btn of toolButtons) {
      btn.setAttribute('aria-pressed', String(btn.dataset.tool === tool));
    }
    if (tool !== 'select') {
      scene.clearSelection();
    }
    updateCursorDefault();
    syncUI();
    scheduleRender();
  }

  function updateCursorDefault() {
    if (spacePanning || activeTool === 'hand') {
      canvas.dataset.cursor = mode === 'pan' ? 'grabbing' : 'grab';
    } else if (activeTool === 'select') {
      canvas.dataset.cursor = 'default';
    } else if (activeTool === 'text') {
      canvas.dataset.cursor = 'text';
    } else if (activeTool === 'eraser') {
      canvas.dataset.cursor = 'cell';
    } else {
      canvas.dataset.cursor = 'crosshair';
    }
  }

  function syncUI() {
    const selected = scene.getSelectedElements();
    const primary = selected[0] || null;
    const hasSelection = selected.length > 0;

    if (selectionBadge) {
      selectionBadge.textContent = hasSelection
        ? (selected.length === 1 ? '已选 1 项图形' : `已选 ${selected.length} 项图形`)
        : '默认笔触样式';
    }

    const activeStyle = primary ? primary.styleMode : defaults.styleMode;
    const activeColor = primary ? primary.stroke : defaults.stroke;
    const activeWidth = primary ? primary.strokeWidth : defaults.strokeWidth;
    const activeFill = primary ? primary.fillMode : defaults.fillMode;
    const activeDash = primary ? primary.dash : defaults.dash;

    for (const btn of styleButtons) {
      btn.setAttribute('aria-pressed', String(btn.dataset.styleMode === activeStyle));
    }
    for (const btn of swatchButtons) {
      btn.setAttribute('aria-pressed', String(btn.dataset.color.toLowerCase() === activeColor.toLowerCase()));
    }
    for (const btn of widthButtons) {
      btn.setAttribute('aria-pressed', String(Math.abs(Number(btn.dataset.width) - activeWidth) < 0.2));
    }
    for (const btn of fillButtons) {
      btn.setAttribute('aria-pressed', String(btn.dataset.fill === activeFill));
    }
    for (const btn of dashButtons) {
      btn.setAttribute('aria-pressed', String(btn.dataset.dash === activeDash));
    }

    for (const btn of [btnLayerFront, btnLayerBack, btnDuplicate, btnDelete]) {
      if (btn) btn.setAttribute('aria-disabled', String(!hasSelection));
    }

    if (btnUndo) btnUndo.setAttribute('aria-disabled', String(!scene.canUndo()));
    if (btnRedo) btnRedo.setAttribute('aria-disabled', String(!scene.canRedo()));
    if (btnSnap) btnSnap.setAttribute('aria-pressed', String(scene.snapToGrid));
    if (zoomReadout) zoomReadout.textContent = `${Math.round(scene.camera.zoom * 100)}%`;
    if (emptyHint) emptyHint.hidden = scene.elements.length > 0 || Boolean(draftElement) || Boolean(editingText);
  }

  function resizeCanvas() {
    viewportW = window.innerWidth;
    viewportH = window.innerHeight;
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.max(1, Math.round(viewportW * dpr));
    canvas.height = Math.max(1, Math.round(viewportH * dpr));
    scheduleRender();
  }

  function getCanvasCoords(clientX, clientY) {
    const rect = canvas.getBoundingClientRect();
    return { x: clientX - rect.left, y: clientY - rect.top };
  }

  function maybeSnap(val) {
    return scene.snapToGrid ? snapValue(val, scene.gridSize) : val;
  }

  // Inline text editing
  function autoSizeTextEditor() {
    textEditor.style.height = 'auto';
    textEditor.style.width = 'auto';
    const lines = (textEditor.value || ' ').split('\n');
    const longest = lines.reduce((m, s) => Math.max(m, s.length), 1);
    const pxSize = Math.max(12, (editingText?.fontSize || defaults.fontSize) * scene.camera.zoom);
    const estW = Math.max(110, longest * pxSize * 0.95 + 24);
    textEditor.style.width = `${Math.min(viewportW - 36, Math.ceil(estW))}px`;
    textEditor.style.height = `${Math.max(Math.ceil(pxSize * 1.5), textEditor.scrollHeight + 4)}px`;
  }

  function openTextEditor({ id = null, wx, wy, text = '', fontSize = defaults.fontSize, stroke = defaults.stroke, align = 'left' }) {
    editingText = { id, wx, wy, fontSize, stroke, align };
    const screen = scene.worldToScreen(wx, wy);
    const pxSize = Math.max(12, fontSize * scene.camera.zoom);
    textEditor.value = text;
    textEditor.style.fontSize = `${pxSize}px`;
    textEditor.style.color = resolveDisplayColor(stroke, scene.theme);
    textEditor.style.textAlign = align;
    textEditor.style.left = `${Math.max(12, Math.min(viewportW - 140, screen.x - (align === 'center' ? 60 : 0)))}px`;
    textEditor.style.top = `${Math.max(64, Math.min(viewportH - 96, screen.y))}px`;
    textEditor.hidden = false;
    autoSizeTextEditor();
    syncUI();
    scheduleRender();
    requestAnimationFrame(() => {
      textEditor.focus();
      textEditor.setSelectionRange(textEditor.value.length, textEditor.value.length);
    });
  }

  function commitTextEditor({ cancel = false } = {}) {
    if (!editingText) return;
    const current = editingText;
    editingText = null;
    const val = textEditor.value.replace(/\s+$/, '');
    textEditor.hidden = true;
    textEditor.value = '';

    if (!cancel) {
      if (current.id) {
        if (val.trim()) {
          scene.updateElement(current.id, { text: val });
          scene.select([current.id]);
        } else {
          scene.deleteElement(current.id);
        }
      } else if (val.trim()) {
        const measured = estimateTextSize(val, current.fontSize);
        scene.addElement({
          type: 'text',
          x: current.wx,
          y: current.wy,
          text: val,
          fontSize: current.fontSize,
          align: current.align,
          w: measured.w,
          h: measured.h,
          stroke: current.stroke,
          strokeWidth: defaults.strokeWidth,
          styleMode: defaults.styleMode,
        }, { select: true });
      }
      scheduleAutosave();
    }
    syncUI();
    scheduleRender();
  }

  textEditor.addEventListener('input', autoSizeTextEditor);
  textEditor.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      commitTextEditor({ cancel: true });
    } else if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      commitTextEditor({ cancel: false });
    }
  });
  textEditor.addEventListener('blur', () => {
    if (editingText) commitTextEditor({ cancel: false });
  });

  // Pointer interaction on infinite canvas
  function eraseAtPoint(wx, wy) {
    const hit = scene.hitTest(wx, wy, 10 / Math.max(0.3, scene.camera.zoom));
    if (hit) {
      scene.deleteElement(hit.id, { recordHistory: false });
      erasedDuringDrag = true;
    }
  }

  function startSinglePointerAction(e, screenPt) {
    const worldPt = scene.screenToWorld(screenPt.x, screenPt.y);
    startScreen = screenPt;
    lastScreen = screenPt;
    startWorld = worldPt;

    // Middle mouse, Spacebar, or Hand tool => Pan
    if (e.button === 1 || spacePanning || activeTool === 'hand') {
      mode = 'pan';
      canvas.dataset.cursor = 'grabbing';
      return;
    }

    if (e.button !== 0) return;

    if (activeTool === 'text') {
      const hit = scene.hitTest(worldPt.x, worldPt.y, 8 / Math.max(0.3, scene.camera.zoom));
      if (hit && hit.type === 'text') {
        openTextEditor({
          id: hit.id,
          wx: hit.x,
          wy: hit.y,
          text: hit.text,
          fontSize: hit.fontSize,
          stroke: hit.stroke,
          align: hit.align,
        });
      } else {
        openTextEditor({
          id: null,
          wx: maybeSnap(worldPt.x),
          wy: maybeSnap(worldPt.y),
          fontSize: defaults.fontSize,
          stroke: defaults.stroke,
          align: 'left',
        });
      }
      return;
    }

    if (activeTool === 'eraser') {
      mode = 'erase';
      erasedDuringDrag = false;
      eraserTrail = [worldPt];
      eraseAtPoint(worldPt.x, worldPt.y);
      scheduleRender();
      return;
    }

    if (activeTool === 'select') {
      const handleHit = scene.hitTestHandle(worldPt.x, worldPt.y, scene.camera.zoom, 11);
      if (handleHit) {
        mode = 'resize';
        resizeInfo = {
          id: handleHit.element.id,
          handle: handleHit.handle,
          origElement: cloneElement(handleHit.element),
          moved: false,
        };
        canvas.dataset.cursor = HANDLE_CURSORS[handleHit.handle] || 'default';
        return;
      }

      const hit = scene.hitTest(worldPt.x, worldPt.y, 9 / Math.max(0.3, scene.camera.zoom));
      if (hit) {
        if (e.shiftKey) {
          scene.toggleSelect(hit.id);
        } else if (!scene.selectedIds.has(hit.id)) {
          scene.select([hit.id]);
        }
        mode = 'drag';
        dragMoved = false;
        dragOrigMap = new Map(scene.getSelectedElements().map((el) => [el.id, cloneElement(el)]));
        canvas.dataset.cursor = 'move';
        syncUI();
        scheduleRender();
        return;
      }

      if (!e.shiftKey) scene.clearSelection();
      mode = 'marquee';
      marquee = { x1: worldPt.x, y1: worldPt.y, x2: worldPt.x, y2: worldPt.y };
      syncUI();
      scheduleRender();
      return;
    }

    // Drawing tools: pen, rect, ellipse, diamond, arrow, line
    mode = 'draw';
    const sx = activeTool === 'pen' ? worldPt.x : maybeSnap(worldPt.x);
    const sy = activeTool === 'pen' ? worldPt.y : maybeSnap(worldPt.y);
    const common = {
      stroke: defaults.stroke,
      strokeWidth: defaults.strokeWidth,
      fillMode: defaults.fillMode,
      dash: defaults.dash,
      styleMode: defaults.styleMode,
    };

    if (activeTool === 'pen') {
      draftElement = scene.createElement({
        ...common,
        type: 'pen',
        points: [{ x: sx, y: sy }],
      });
    } else if (activeTool === 'arrow' || activeTool === 'line') {
      draftElement = scene.createElement({
        ...common,
        type: activeTool,
        x: sx,
        y: sy,
        x2: sx,
        y2: sy,
      });
    } else {
      draftElement = scene.createElement({
        ...common,
        type: activeTool,
        x: sx,
        y: sy,
        w: 0,
        h: 0,
      });
    }
    syncUI();
    scheduleRender();
  }

  canvas.addEventListener('pointerdown', (e) => {
    if (editingText) commitTextEditor({ cancel: false });
    const pt = getCanvasCoords(e.clientX, e.clientY);
    activePointers.set(e.pointerId, pt);
    try {
      canvas.setPointerCapture(e.pointerId);
    } catch {}

    if (activePointers.size === 2) {
      // Transition cleanly into two-finger pinch-zoom + pan
      draftElement = null;
      marquee = null;
      eraserTrail = null;
      mode = 'pinch';
      const [p1, p2] = [...activePointers.values()];
      pinchPrev = {
        mx: (p1.x + p2.x) / 2,
        my: (p1.y + p2.y) / 2,
        dist: Math.max(10, Math.hypot(p2.x - p1.x, p2.y - p1.y)),
      };
      scheduleRender();
      return;
    }

    if (activePointers.size === 1) {
      startSinglePointerAction(e, pt);
    }
  });

  canvas.addEventListener('pointermove', (e) => {
    const pt = getCanvasCoords(e.clientX, e.clientY);

    if (activePointers.has(e.pointerId)) {
      activePointers.set(e.pointerId, pt);
    }

    if (mode === 'pinch' && activePointers.size >= 2) {
      const [p1, p2] = [...activePointers.values()];
      const mx = (p1.x + p2.x) / 2;
      const my = (p1.y + p2.y) / 2;
      const dist = Math.max(10, Math.hypot(p2.x - p1.x, p2.y - p1.y));
      if (pinchPrev) {
        scene.panBy(mx - pinchPrev.mx, my - pinchPrev.my);
        const factor = dist / pinchPrev.dist;
        scene.zoomAt(mx, my, scene.camera.zoom * factor);
      }
      pinchPrev = { mx, my, dist };
      syncUI();
      scheduleRender();
      return;
    }

    const worldPt = scene.screenToWorld(pt.x, pt.y);

    if (!mode) {
      // Hover cursor hint in select mode
      if (activeTool === 'select' && !spacePanning) {
        const handleHit = scene.hitTestHandle(worldPt.x, worldPt.y, scene.camera.zoom, 11);
        if (handleHit) {
          canvas.dataset.cursor = HANDLE_CURSORS[handleHit.handle] || 'default';
        } else if (scene.hitTest(worldPt.x, worldPt.y, 9 / Math.max(0.3, scene.camera.zoom))) {
          canvas.dataset.cursor = 'move';
        } else {
          canvas.dataset.cursor = 'default';
        }
      }
      return;
    }

    if (mode === 'pan' && lastScreen) {
      scene.panBy(pt.x - lastScreen.x, pt.y - lastScreen.y);
      lastScreen = pt;
      scheduleRender();
      return;
    }

    if (mode === 'erase') {
      eraserTrail.push(worldPt);
      if (eraserTrail.length > 24) eraserTrail.shift();
      eraseAtPoint(worldPt.x, worldPt.y);
      scheduleRender();
      return;
    }

    if (mode === 'drag' && startWorld && dragOrigMap) {
      const dx = worldPt.x - startWorld.x;
      const dy = worldPt.y - startWorld.y;
      if (Math.hypot(dx, dy) > 1.5 / scene.camera.zoom) {
        dragMoved = true;
      }
      scene.moveElements([...dragOrigMap.keys()], dx, dy, {
        recordHistory: false,
        snap: scene.snapToGrid,
        origMap: dragOrigMap,
      });
      scheduleRender();
      return;
    }

    if (mode === 'resize' && startWorld && resizeInfo) {
      const dx = worldPt.x - startWorld.x;
      const dy = worldPt.y - startWorld.y;
      resizeInfo.moved = true;
      scene.resizeElement(resizeInfo.id, resizeInfo.handle, dx, dy, {
        recordHistory: false,
        origElement: resizeInfo.origElement,
        preserveAspect: e.shiftKey,
        snap: scene.snapToGrid,
      });
      scheduleRender();
      return;
    }

    if (mode === 'marquee' && marquee) {
      marquee.x2 = worldPt.x;
      marquee.y2 = worldPt.y;
      const hits = scene.hitTestRect(
        marquee.x1,
        marquee.y1,
        marquee.x2 - marquee.x1,
        marquee.y2 - marquee.y1,
      );
      scene.select(hits.map((el) => el.id));
      syncUI();
      scheduleRender();
      return;
    }

    if (mode === 'draw' && draftElement && startWorld) {
      if (draftElement.type === 'pen') {
        const last = draftElement.points[draftElement.points.length - 1];
        const minDist = 2.2 / Math.max(0.35, scene.camera.zoom);
        if (!last || Math.hypot(worldPt.x - last.x, worldPt.y - last.y) >= minDist) {
          draftElement.points.push({ x: worldPt.x, y: worldPt.y });
        }
      } else if (draftElement.type === 'arrow' || draftElement.type === 'line') {
        let tx = maybeSnap(worldPt.x);
        let ty = maybeSnap(worldPt.y);
        if (e.shiftKey) {
          const dx = tx - draftElement.x;
          const dy = ty - draftElement.y;
          const dist = Math.hypot(dx, dy);
          const angle = Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) * (Math.PI / 4);
          tx = draftElement.x + Math.cos(angle) * dist;
          ty = draftElement.y + Math.sin(angle) * dist;
        }
        draftElement.x2 = tx;
        draftElement.y2 = ty;
      } else {
        const sx = maybeSnap(startWorld.x);
        const sy = maybeSnap(startWorld.y);
        let ex = maybeSnap(worldPt.x);
        let ey = maybeSnap(worldPt.y);
        let w = ex - sx;
        let h = ey - sy;
        if (e.shiftKey) {
          const side = Math.max(Math.abs(w), Math.abs(h));
          w = Math.sign(w || 1) * side;
          h = Math.sign(h || 1) * side;
        }
        draftElement.x = w < 0 ? sx + w : sx;
        draftElement.y = h < 0 ? sy + h : sy;
        draftElement.w = Math.abs(w);
        draftElement.h = Math.abs(h);
      }
      scheduleRender();
    }
  });

  function finishPointerGesture(e) {
    activePointers.delete(e.pointerId);
    try {
      canvas.releasePointerCapture(e.pointerId);
    } catch {}

    if (mode === 'pinch') {
      if (activePointers.size < 2) {
        mode = null;
        pinchPrev = null;
      }
      return;
    }

    if (mode === 'draw' && draftElement) {
      let valid = false;
      if (draftElement.type === 'pen') {
        valid = draftElement.points.length >= 1;
      } else if (draftElement.type === 'arrow' || draftElement.type === 'line') {
        valid = Math.hypot(draftElement.x2 - draftElement.x, draftElement.y2 - draftElement.y) >= 4;
      } else {
        valid = draftElement.w >= 4 || draftElement.h >= 4;
      }

      if (valid) {
        const selectNew = draftElement.type !== 'pen';
        scene.addElement(draftElement, { recordHistory: true, select: selectNew });
        scheduleAutosave();
      }
      draftElement = null;
    } else if (mode === 'drag' && dragMoved) {
      scene.pushHistory();
      scheduleAutosave();
    } else if (mode === 'resize' && resizeInfo?.moved) {
      scene.pushHistory();
      scheduleAutosave();
    } else if (mode === 'erase' && erasedDuringDrag) {
      scene.pushHistory();
      scheduleAutosave();
      showToast('已擦除图形');
    }

    mode = null;
    startScreen = null;
    startWorld = null;
    lastScreen = null;
    dragOrigMap = null;
    dragMoved = false;
    resizeInfo = null;
    marquee = null;
    eraserTrail = null;
    erasedDuringDrag = false;
    updateCursorDefault();
    syncUI();
    scheduleRender();
  }

  canvas.addEventListener('pointerup', finishPointerGesture);
  canvas.addEventListener('pointercancel', finishPointerGesture);

  // Double-click text to re-edit inline
  canvas.addEventListener('dblclick', (e) => {
    const pt = getCanvasCoords(e.clientX, e.clientY);
    const worldPt = scene.screenToWorld(pt.x, pt.y);
    const hit = scene.hitTest(worldPt.x, worldPt.y, 10 / Math.max(0.3, scene.camera.zoom));
    if (hit && hit.type === 'text') {
      openTextEditor({
        id: hit.id,
        wx: hit.x,
        wy: hit.y,
        text: hit.text,
        fontSize: hit.fontSize,
        stroke: hit.stroke,
        align: hit.align,
      });
    }
  });

  // Smooth wheel zoom toward cursor
  canvas.addEventListener('wheel', (e) => {
    e.preventDefault();
    const pt = getCanvasCoords(e.clientX, e.clientY);
    const clampedDelta = Math.max(-180, Math.min(180, e.deltaY));
    const factor = Math.exp(-clampedDelta * 0.0018);
    scene.zoomAt(pt.x, pt.y, scene.camera.zoom * factor);
    syncUI();
    scheduleRender();
  }, { passive: false });

  // Tool buttons
  for (const btn of toolButtons) {
    btn.addEventListener('click', () => setActiveTool(btn.dataset.tool));
  }

  // Style Mode (手绘质感 vs 精密矢量)
  for (const btn of styleButtons) {
    btn.addEventListener('click', () => {
      const nextStyle = btn.dataset.styleMode;
      defaults.styleMode = nextStyle;
      scene.setStyleMode(nextStyle, { applyToAllIfNoneSelected: true, recordHistory: true });
      scheduleAutosave();
      syncUI();
      scheduleRender();
      showToast(nextStyle === 'sketch' ? '已切换：手绘质感模式' : '已切换：精密矢量模式');
    });
  }

  // Color swatches
  for (const btn of swatchButtons) {
    btn.addEventListener('click', () => {
      const hex = btn.dataset.color;
      defaults.stroke = hex;
      if (scene.selectedIds.size > 0) {
        scene.updateElements([...scene.selectedIds], { stroke: hex });
        scheduleAutosave();
      }
      syncUI();
      scheduleRender();
    });
  }

  // Stroke widths
  for (const btn of widthButtons) {
    btn.addEventListener('click', () => {
      const sw = Number(btn.dataset.width);
      defaults.strokeWidth = sw;
      if (scene.selectedIds.size > 0) {
        scene.updateElements([...scene.selectedIds], { strokeWidth: sw });
        scheduleAutosave();
      }
      syncUI();
      scheduleRender();
    });
  }

  // Fill modes
  for (const btn of fillButtons) {
    btn.addEventListener('click', () => {
      const fm = btn.dataset.fill;
      defaults.fillMode = fm;
      if (scene.selectedIds.size > 0) {
        scene.updateElements([...scene.selectedIds], { fillMode: fm });
        scheduleAutosave();
      }
      syncUI();
      scheduleRender();
    });
  }

  // Dash styles
  for (const btn of dashButtons) {
    btn.addEventListener('click', () => {
      const dash = btn.dataset.dash;
      defaults.dash = dash;
      if (scene.selectedIds.size > 0) {
        scene.updateElements([...scene.selectedIds], { dash });
        scheduleAutosave();
      }
      syncUI();
      scheduleRender();
    });
  }

  // Layer order & element actions
  btnLayerFront?.addEventListener('click', () => {
    if (btnLayerFront.getAttribute('aria-disabled') === 'true') return;
    if (scene.bringToFront([...scene.selectedIds])) {
      scheduleAutosave();
      syncUI();
      scheduleRender();
      showToast('已置顶选中图层');
    }
  });

  btnLayerBack?.addEventListener('click', () => {
    if (btnLayerBack.getAttribute('aria-disabled') === 'true') return;
    if (scene.sendToBack([...scene.selectedIds])) {
      scheduleAutosave();
      syncUI();
      scheduleRender();
      showToast('已置底选中图层');
    }
  });

  btnDuplicate?.addEventListener('click', () => {
    if (btnDuplicate.getAttribute('aria-disabled') === 'true') return;
    const created = scene.duplicateSelected({ offset: 24 });
    if (created.length) {
      scheduleAutosave();
      syncUI();
      scheduleRender();
      showToast(`已复制 ${created.length} 项图形`);
    }
  });

  btnDelete?.addEventListener('click', () => {
    if (btnDelete.getAttribute('aria-disabled') === 'true') return;
    const removed = scene.deleteSelected();
    if (removed) {
      scheduleAutosave();
      syncUI();
      scheduleRender();
      showToast(`已删除 ${removed} 项图形`);
    }
  });

  // Theme & Snap toggles
  btnTheme?.addEventListener('click', () => {
    const next = scene.theme === 'dark' ? 'light' : 'dark';
    applyThemeToDocument(next);
    showToast(next === 'light' ? '已切换：暖纸白板' : '已切换：深钛暗板');
  });

  btnSnap?.addEventListener('click', () => {
    scene.snapToGrid = !scene.snapToGrid;
    scheduleAutosave();
    syncUI();
    showToast(scene.snapToGrid ? `网格吸附已开启 (${GRID_SIZE}px)` : '网格吸附已关闭');
  });

  // Mobile inspector drawer toggle
  function setInspectorOpen(open) {
    if (!inspector) return;
    inspector.dataset.open = String(open);
    btnInspectorToggle?.setAttribute('aria-expanded', String(open));
  }

  btnInspectorToggle?.addEventListener('click', () => {
    setInspectorOpen(inspector.dataset.open !== 'true');
  });

  btnInspectorClose?.addEventListener('click', () => setInspectorOpen(false));

  // History controls
  function performUndo() {
    if (scene.undo()) {
      scheduleAutosave();
      syncUI();
      scheduleRender();
      showToast('已撤销上一步');
    }
  }

  function performRedo() {
    if (scene.redo()) {
      scheduleAutosave();
      syncUI();
      scheduleRender();
      showToast('已重做操作');
    }
  }

  btnUndo?.addEventListener('click', () => {
    if (btnUndo.getAttribute('aria-disabled') === 'true') return;
    performUndo();
  });

  btnRedo?.addEventListener('click', () => {
    if (btnRedo.getAttribute('aria-disabled') === 'true') return;
    performRedo();
  });

  btnToastUndo?.addEventListener('click', performUndo);

  // Zoom controls
  document.getElementById('btn-zoom-in')?.addEventListener('click', () => {
    scene.zoomAt(viewportW / 2, viewportH / 2, Math.min(MAX_ZOOM, scene.camera.zoom * 1.25));
    syncUI();
    scheduleRender();
  });

  document.getElementById('btn-zoom-out')?.addEventListener('click', () => {
    scene.zoomAt(viewportW / 2, viewportH / 2, Math.max(MIN_ZOOM, scene.camera.zoom / 1.25));
    syncUI();
    scheduleRender();
  });

  zoomReadout?.addEventListener('click', () => {
    scene.zoomAt(viewportW / 2, viewportH / 2, 1);
    syncUI();
    scheduleRender();
    showToast('缩放已重置为 100%');
  });

  function fitCanvasView() {
    const insets = viewportW > 900
      ? { top: 88, right: 44, bottom: 84, left: 264 }
      : { top: 118, right: 20, bottom: 84, left: 20 };
    scene.fitToViewport(viewportW, viewportH, insets);
    syncUI();
    scheduleRender();
  }

  document.getElementById('btn-fit')?.addEventListener('click', () => {
    fitCanvasView();
    showToast('已缩放适应全图');
  });

  // Starter template & undoable Clear
  function handleLoadStarter() {
    scene.loadStarterTemplate({ recordHistory: true });
    fitCanvasView();
    scheduleAutosave();
    if (exportDialog?.open) exportDialog.close();
    setInspectorOpen(false);
    showToast('已载入示例架构图（可自由编辑）');
  }

  function handleClearCanvas() {
    if (scene.elements.length === 0) {
      showToast('画布当前已为空');
      return;
    }
    scene.clear({ recordHistory: true });
    scheduleAutosave();
    syncUI();
    scheduleRender();
    if (exportDialog?.open) exportDialog.close();
    showToast('已清空画布 · 按 Ctrl+Z 可立即恢复', { showUndo: true });
  }

  document.getElementById('btn-starter')?.addEventListener('click', handleLoadStarter);
  document.getElementById('btn-empty-starter')?.addEventListener('click', handleLoadStarter);
  document.getElementById('btn-inspector-starter')?.addEventListener('click', handleLoadStarter);
  document.getElementById('btn-dialog-starter')?.addEventListener('click', handleLoadStarter);
  document.getElementById('btn-clear')?.addEventListener('click', handleClearCanvas);
  document.getElementById('btn-dialog-clear')?.addEventListener('click', handleClearCanvas);

  // Export & Project Save/Load
  function setExportBgMode(withBg) {
    exportWithBackground = withBg;
    btnBgTheme?.setAttribute('aria-pressed', String(withBg));
    btnBgTransparent?.setAttribute('aria-pressed', String(!withBg));
  }

  btnBgTheme?.addEventListener('click', () => setExportBgMode(true));
  btnBgTransparent?.addEventListener('click', () => setExportBgMode(false));

  document.getElementById('btn-export-png')?.addEventListener('click', () => {
    const offscreen = renderExportCanvas(scene.elements, {
      theme: scene.theme,
      background: exportWithBackground,
      padding: 40,
      scale: 2,
    });
    const filename = `ink-board-${formatTimestamp()}.png`;
    if (typeof offscreen.toBlob === 'function') {
      offscreen.toBlob((blob) => {
        if (blob) downloadBlob(blob, filename);
      }, 'image/png');
    } else {
      const link = document.createElement('a');
      link.href = offscreen.toDataURL('image/png');
      link.download = filename;
      link.click();
    }
    if (exportDialog?.open) exportDialog.close();
    showToast('已导出 2× 高清 PNG');
  });

  document.getElementById('btn-export-svg')?.addEventListener('click', () => {
    const svgText = exportSceneToSvg(scene.elements, {
      theme: scene.theme,
      background: exportWithBackground,
      padding: 40,
    });
    const blob = new Blob([svgText], { type: 'image/svg+xml;charset=utf-8' });
    downloadBlob(blob, `ink-board-${formatTimestamp()}.svg`);
    if (exportDialog?.open) exportDialog.close();
    showToast('已导出独立 SVG 矢量图');
  });

  document.getElementById('btn-save-json')?.addEventListener('click', () => {
    const blob = new Blob([scene.toJSON()], { type: 'application/json;charset=utf-8' });
    downloadBlob(blob, `ink-board-${formatTimestamp()}.inkboard.json`);
    if (exportDialog?.open) exportDialog.close();
    showToast('已保存 .inkboard.json 工程文件');
  });

  document.getElementById('btn-open-json')?.addEventListener('click', () => {
    jsonFileInput?.click();
  });

  async function importProjectFile(file) {
    if (!file) return;
    try {
      const text = await file.text();
      scene.deserialize(text, { recordHistory: true });
      applyThemeToDocument(scene.theme);
      defaults.styleMode = scene.styleMode;
      fitCanvasView();
      saveToStorageNow();
      if (exportDialog?.open) exportDialog.close();
      showToast(`已载入工程：${file.name}`);
    } catch {
      showToast('文件解析失败：请确认是有效的 .inkboard.json 文件');
    }
  }

  jsonFileInput?.addEventListener('change', () => {
    const file = jsonFileInput.files?.[0];
    jsonFileInput.value = '';
    importProjectFile(file);
  });

  // Drag-and-drop JSON project loading
  window.addEventListener('dragover', (e) => {
    e.preventDefault();
  });
  window.addEventListener('drop', (e) => {
    e.preventDefault();
    const file = e.dataTransfer?.files?.[0];
    if (file && /\.json$/i.test(file.name)) {
      importProjectFile(file);
    }
  });

  // Keyboard shortcuts
  window.addEventListener('keydown', (e) => {
    if (isEditableTarget(e.target)) return;
    if (document.querySelector('dialog[open]')) return;

    const mod = e.ctrlKey || e.metaKey;
    const keyLower = e.key.toLowerCase();

    if (e.code === 'Space' && !e.repeat) {
      e.preventDefault();
      spacePanning = true;
      updateCursorDefault();
      return;
    }

    if (mod && keyLower === 'z') {
      e.preventDefault();
      if (e.shiftKey) performRedo();
      else performUndo();
      return;
    }

    if (mod && keyLower === 'y') {
      e.preventDefault();
      performRedo();
      return;
    }

    if (mod && keyLower === 'd') {
      e.preventDefault();
      const created = scene.duplicateSelected({ offset: 24 });
      if (created.length) {
        scheduleAutosave();
        syncUI();
        scheduleRender();
        showToast(`已复制 ${created.length} 项图形`);
      }
      return;
    }

    if (mod && keyLower === 'a') {
      e.preventDefault();
      setActiveTool('select');
      scene.selectAll();
      syncUI();
      scheduleRender();
      return;
    }

    if ((e.key === 'Delete' || e.key === 'Backspace') && scene.selectedIds.size > 0) {
      e.preventDefault();
      const removed = scene.deleteSelected();
      if (removed) {
        scheduleAutosave();
        syncUI();
        scheduleRender();
        showToast(`已删除 ${removed} 项图形`);
      }
      return;
    }

    if (e.key === 'Escape') {
      scene.clearSelection();
      setInspectorOpen(false);
      syncUI();
      scheduleRender();
      return;
    }

    if (!mod && !e.altKey) {
      if (TOOL_KEY_MAP[keyLower]) {
        e.preventDefault();
        setActiveTool(TOOL_KEY_MAP[keyLower]);
        return;
      }
      if (keyLower === 'g') {
        e.preventDefault();
        btnSnap?.click();
        return;
      }
      if (e.key === '0') {
        e.preventDefault();
        fitCanvasView();
        showToast('已缩放适应全图');
        return;
      }
      if (e.key === '1') {
        e.preventDefault();
        scene.zoomAt(viewportW / 2, viewportH / 2, 1);
        syncUI();
        scheduleRender();
        showToast('缩放已重置为 100%');
        return;
      }
      if (e.key === '=' || e.key === '+') {
        e.preventDefault();
        scene.zoomAt(viewportW / 2, viewportH / 2, Math.min(MAX_ZOOM, scene.camera.zoom * 1.2));
        syncUI();
        scheduleRender();
        return;
      }
      if (e.key === '-') {
        e.preventDefault();
        scene.zoomAt(viewportW / 2, viewportH / 2, Math.max(MIN_ZOOM, scene.camera.zoom / 1.2));
        syncUI();
        scheduleRender();
        return;
      }

      // Keyboard nudge when canvas has focus and items selected
      if (scene.selectedIds.size > 0 && ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.key)) {
        if (document.activeElement === canvas || document.activeElement === document.body) {
          e.preventDefault();
          const step = e.shiftKey ? 16 : (scene.snapToGrid ? scene.gridSize : 4);
          const dx = e.key === 'ArrowLeft' ? -step : (e.key === 'ArrowRight' ? step : 0);
          const dy = e.key === 'ArrowUp' ? -step : (e.key === 'ArrowDown' ? step : 0);
          scene.moveElements([...scene.selectedIds], dx, dy, { recordHistory: true });
          scheduleAutosave();
          syncUI();
          scheduleRender();
        }
      }
    }
  });

  window.addEventListener('keyup', (e) => {
    if (e.code === 'Space') {
      spacePanning = false;
      if (mode === 'pan' && activeTool !== 'hand') {
        mode = null;
      }
      updateCursorDefault();
    }
  });

  window.addEventListener('resize', resizeCanvas);
  window.addEventListener('pagehide', saveToStorageNow);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') saveToStorageNow();
  });

  // Initial hydrate from localStorage or starter template for first-time visitors
  resizeCanvas();
  let restored = false;
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved) {
      scene.deserialize(saved, { recordHistory: false });
      restored = true;
    }
  } catch {
    restored = false;
  }

  if (!restored) {
    scene.loadStarterTemplate({ recordHistory: false });
    saveToStorageNow();
  }

  defaults.styleMode = scene.styleMode;
  applyThemeToDocument(scene.theme);
  fitCanvasView();
  syncUI();
  scheduleRender();

  // Offline Service Worker registration
  if ('serviceWorker' in navigator && window.location.protocol !== 'file:') {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('./sw.js', { scope: './' }).catch(() => {});
    });
  }

  return { scene, fitCanvasView, setActiveTool };
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => initInkBoard(), { once: true });
  } else {
    initInkBoard();
  }
}
