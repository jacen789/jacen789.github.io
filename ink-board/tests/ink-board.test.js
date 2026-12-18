import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  InkScene,
  MAX_HISTORY,
  PALETTE,
  SHAPE_TYPES,
  createStarterTemplate,
  getElementBounds,
  getResizeHandles,
  getSceneBounds,
  snapValue,
} from '../js/scene.js';
import {
  buildElementRenderPlan,
  exportSceneToSvg,
  resolveDisplayColor,
} from '../js/render.js';
import * as appModule from '../js/app.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const APP_ROOT = path.resolve(__dirname, '..');

test('adds all 7 shape types and computes accurate element and scene bounds', () => {
  const scene = new InkScene();
  const rect = scene.addElement({ type: 'rect', x: 20, y: 30, w: 120, h: 80, stroke: '#38bdf8', fillMode: 'translucent' });
  const ellipse = scene.addElement({ type: 'ellipse', x: 200, y: 40, w: 100, h: 60, stroke: '#2dd4bf' });
  const diamond = scene.addElement({ type: 'diamond', x: 350, y: 50, w: 100, h: 100, stroke: '#f4c375' });
  const arrow = scene.addElement({ type: 'arrow', x: 50, y: 200, x2: 220, y2: 260, stroke: '#f6f6f5' });
  const line = scene.addElement({ type: 'line', x: 10, y: 300, x2: 110, y2: 300, stroke: '#94a3b8', dash: 'dashed' });
  const pen = scene.addElement({
    type: 'pen',
    points: [{ x: 10, y: 10 }, { x: 45, y: 35 }, { x: 95, y: 20 }],
    stroke: '#f43f5e',
  });
  const text = scene.addElement({ type: 'text', x: 260, y: 210, text: '架构节点\nNode A', fontSize: 18, stroke: '#fb923c' });

  assert.equal(scene.elements.length, SHAPE_TYPES.length);
  assert.deepEqual(scene.elements.map((e) => e.type), [...SHAPE_TYPES]);

  assert.deepEqual(
    { x: getElementBounds(rect).x, y: getElementBounds(rect).y, w: getElementBounds(rect).w, h: getElementBounds(rect).h },
    { x: 20, y: 30, w: 120, h: 80 },
  );
  assert.equal(getElementBounds(ellipse).maxX, 300);
  assert.equal(getElementBounds(diamond).maxY, 150);
  assert.equal(getElementBounds(arrow).w, 170);
  assert.equal(getElementBounds(line).h, 0);
  assert.equal(getElementBounds(pen).minX, 10);
  assert.equal(getElementBounds(pen).maxX, 95);
  assert.ok(getElementBounds(text).w > 40);
  assert.ok(getElementBounds(text).h > 36);

  const sceneBounds = getSceneBounds(scene.elements);
  assert.ok(sceneBounds);
  assert.ok(sceneBounds.minX <= 10);
  assert.ok(sceneBounds.maxX >= 450);
  assert.ok(sceneBounds.maxY >= 300);

  const handles = getResizeHandles(getElementBounds(rect));
  assert.equal(handles.length, 8);
  assert.deepEqual(handles.map((h) => h.id), ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w']);
});

test('hit-tests rect, ellipse, diamond, arrow, line, pen, and text accurately with z-order priority', () => {
  const scene = new InkScene();
  const rect = scene.addElement({ type: 'rect', x: 0, y: 0, w: 120, h: 80, fillMode: 'none' });
  const ellipse = scene.addElement({ type: 'ellipse', x: 200, y: 0, w: 100, h: 100, fillMode: 'none' });
  const diamond = scene.addElement({ type: 'diamond', x: 400, y: 0, w: 100, h: 100, fillMode: 'none' });
  const arrow = scene.addElement({ type: 'arrow', x: 0, y: 200, x2: 160, y2: 200 });
  const pen = scene.addElement({
    type: 'pen',
    points: [{ x: 200, y: 200 }, { x: 260, y: 250 }, { x: 320, y: 210 }],
  });
  const text = scene.addElement({ type: 'text', x: 400, y: 200, text: 'Hello 白板', fontSize: 20 });

  // Rect center & edge hit; far miss
  assert.equal(scene.hitTest(60, 40)?.id, rect.id);
  assert.equal(scene.hitTest(0, 40)?.id, rect.id);
  assert.equal(scene.hitTest(-40, -40), null);

  // Ellipse interior hit, outside-corner miss!
  assert.equal(scene.hitTest(250, 50)?.id, ellipse.id);
  assert.equal(scene.hitTest(202, 2), null);

  // Diamond interior hit, outside-corner miss!
  assert.equal(scene.hitTest(450, 50)?.id, diamond.id);
  assert.equal(scene.hitTest(402, 2), null);

  // Arrow segment hit & miss
  assert.equal(scene.hitTest(80, 203)?.id, arrow.id);
  assert.equal(scene.hitTest(80, 240), null);

  // Pen stroke hit & miss
  assert.equal(scene.hitTest(230, 225)?.id, pen.id);
  assert.equal(scene.hitTest(230, 170), null);

  // Text hit & miss
  assert.equal(scene.hitTest(420, 212)?.id, text.id);
  assert.equal(scene.hitTest(650, 212), null);

  // Inner smaller shape inside larger unfilled container box wins hitTest!
  const outer = scene.addElement({ type: 'rect', x: 700, y: 0, w: 300, h: 200, fillMode: 'none' });
  const inner = scene.addElement({ type: 'rect', x: 780, y: 50, w: 80, h: 60, fillMode: 'translucent' });
  assert.equal(scene.hitTest(820, 80)?.id, inner.id);
  assert.equal(scene.hitTest(720, 20)?.id, outer.id);
});

test('moves and resizes all element types cleanly including arrow endpoints, pen scaling, and snap-to-grid', () => {
  const scene = new InkScene({ snapToGrid: true, gridSize: 24 });
  const rect = scene.addElement({ type: 'rect', x: 24, y: 24, w: 100, h: 60 });
  const arrow = scene.addElement({ type: 'arrow', x: 10, y: 10, x2: 110, y2: 10 });
  const pen = scene.addElement({ type: 'pen', points: [{ x: 0, y: 0 }, { x: 50, y: 50 }] });
  const text = scene.addElement({ type: 'text', x: 300, y: 300, text: 'Scale me', fontSize: 20 });

  scene.moveElements([rect.id, arrow.id, pen.id], 30, 15);
  assert.equal(scene.getElement(rect.id).x, 54);
  assert.equal(scene.getElement(rect.id).y, 39);
  assert.equal(scene.getElement(arrow.id).x2, 140);
  assert.equal(scene.getElement(pen.id).points[1].x, 80);

  // Resize rect from SE and NW
  scene.resizeElement(rect.id, 'se', 40, 20);
  assert.equal(scene.getElement(rect.id).w, 140);
  assert.equal(scene.getElement(rect.id).h, 80);

  scene.resizeElement(rect.id, 'nw', -10, -10);
  assert.equal(scene.getElement(rect.id).x, 44);
  assert.equal(scene.getElement(rect.id).w, 150);

  // Resize arrow endpoint directly
  scene.select([arrow.id]);
  const endHit = scene.hitTestHandle(140, 25, 1, 10);
  assert.equal(endHit?.handle, 'end');
  scene.resizeElement(arrow.id, 'end', 60, 40);
  assert.equal(scene.getElement(arrow.id).x2, 200);
  assert.equal(scene.getElement(arrow.id).y2, 65);

  // Resize pen proportionally
  scene.resizeElement(pen.id, 'se', 50, 50);
  const penAfter = scene.getElement(pen.id);
  assert.equal(penAfter.points[1].x, 130);
  assert.equal(penAfter.points[1].y, 115);

  // Resize text scales fontSize
  scene.resizeElement(text.id, 's', 0, 20);
  assert.ok(scene.getElement(text.id).fontSize > 20);

  // Snap helper
  assert.equal(snapValue(37, 24), 48);
  assert.equal(snapValue(11, 24), 0);
});

test('supports full 50-step undo/redo history including undoable clear', () => {
  const scene = new InkScene();
  const totalAdded = MAX_HISTORY + 5;
  for (let i = 0; i < totalAdded; i += 1) {
    scene.addElement({ type: 'rect', x: i * 10, y: 0, w: 30, h: 30 });
  }
  assert.equal(scene.elements.length, totalAdded);

  // Undo exactly 50 times
  let undoCount = 0;
  while (scene.undo()) {
    undoCount += 1;
  }
  assert.equal(undoCount, MAX_HISTORY);
  assert.equal(scene.elements.length, 5);
  assert.equal(scene.canUndo(), false);

  // Redo all 50 steps back
  let redoCount = 0;
  while (scene.redo()) {
    redoCount += 1;
  }
  assert.equal(redoCount, MAX_HISTORY);
  assert.equal(scene.elements.length, totalAdded);
  assert.equal(scene.canRedo(), false);

  // Undoable clear recovers full canvas instantaneously
  assert.equal(scene.clear(), true);
  assert.equal(scene.elements.length, 0);
  assert.equal(scene.undo(), true);
  assert.equal(scene.elements.length, totalAdded);
});

test('duplicates selection and reorders z-index layers cleanly', () => {
  const scene = new InkScene();
  const a = scene.addElement({ type: 'rect', id: 'a', x: 0, y: 0, w: 50, h: 50 });
  const b = scene.addElement({ type: 'ellipse', id: 'b', x: 20, y: 20, w: 50, h: 50 });
  const c = scene.addElement({ type: 'diamond', id: 'c', x: 40, y: 40, w: 50, h: 50 });

  assert.deepEqual(scene.elements.map((e) => e.id), ['a', 'b', 'c']);

  assert.equal(scene.bringToFront([a.id]), true);
  assert.deepEqual(scene.elements.map((e) => e.id), ['b', 'c', 'a']);

  assert.equal(scene.sendToBack([a.id]), true);
  assert.deepEqual(scene.elements.map((e) => e.id), ['a', 'b', 'c']);

  assert.equal(scene.bringForward([a.id]), true);
  assert.deepEqual(scene.elements.map((e) => e.id), ['b', 'a', 'c']);

  assert.equal(scene.sendBackward([c.id]), true);
  assert.deepEqual(scene.elements.map((e) => e.id), ['b', 'c', 'a']);

  scene.select([b.id]);
  const clones = scene.duplicateSelected({ offset: 30 });
  assert.equal(clones.length, 1);
  assert.notEqual(clones[0].id, b.id);
  assert.equal(clones[0].x, b.x + 30);
  assert.equal(clones[0].y, b.y + 30);
  assert.equal(scene.selectedIds.has(clones[0].id), true);
});

test('camera zoomAt preserves exact world coordinate under pointer and fitToViewport frames scene', () => {
  const scene = new InkScene();
  scene.addElement({ type: 'rect', x: 100, y: 100, w: 400, h: 200 });

  const cursorX = 320;
  const cursorY = 240;
  const beforeWorld = scene.screenToWorld(cursorX, cursorY);
  scene.zoomAt(cursorX, cursorY, 2.25);
  const afterWorld = scene.screenToWorld(cursorX, cursorY);

  assert.ok(Math.abs(beforeWorld.x - afterWorld.x) < 1e-6);
  assert.ok(Math.abs(beforeWorld.y - afterWorld.y) < 1e-6);

  scene.fitToViewport(1000, 600, 60);
  const center = scene.worldToScreen(300, 200);
  assert.ok(Math.abs(center.x - 500) < 2);
  assert.ok(Math.abs(center.y - 300) < 2);
});

test('JSON serialize/deserialize roundtrip preserves all elements and settings and rejects invalid payloads', () => {
  const scene = new InkScene({ theme: 'light', styleMode: 'crisp', snapToGrid: true });
  scene.loadStarterTemplate();
  const json = scene.toJSON();

  const restored = new InkScene();
  restored.deserialize(json);

  assert.equal(restored.theme, 'light');
  assert.equal(restored.styleMode, 'crisp');
  assert.equal(restored.snapToGrid, true);
  assert.equal(restored.elements.length, scene.elements.length);
  assert.deepEqual(restored.elements, scene.elements);

  assert.throws(() => restored.deserialize('{"format":"unknown","elements":[]}'), /Unsupported file format/);
  assert.throws(() => restored.deserialize('{"format":"ink-board"}'), /missing elements/);
});

test('starter template includes all 7 shape types and exports valid standalone SVG in sketch & crisp modes', () => {
  const starter = createStarterTemplate();
  assert.ok(starter.length >= 12);
  const types = new Set(starter.map((el) => el.type));
  for (const requiredType of SHAPE_TYPES) {
    assert.equal(types.has(requiredType), true, `Starter template should include ${requiredType}`);
  }

  // Deterministic sketch geometry produces identical path ops for same seed
  const sampleRect = starter.find((el) => el.type === 'rect');
  const planA = buildElementRenderPlan(sampleRect, 'sketch');
  const planB = buildElementRenderPlan(sampleRect, 'sketch');
  assert.equal(planA.strokes.length, 2);
  assert.deepEqual(planA, planB);

  const crispPlan = buildElementRenderPlan(sampleRect, 'crisp');
  assert.equal(crispPlan.strokes.length, 1);

  // Dark SVG with background
  const darkSvg = exportSceneToSvg(starter, { theme: 'dark', background: true });
  assert.ok(darkSvg.startsWith('<svg xmlns="http://www.w3.org/2000/svg"'));
  assert.ok(darkSvg.endsWith('</svg>'));
  assert.ok(darkSvg.includes('fill="#0c1017"'));
  assert.ok(darkSvg.includes('<title>'));
  assert.ok(darkSvg.includes('<text '));
  assert.ok(darkSvg.includes('<tspan '));
  assert.ok(darkSvg.includes('<path d="M'));

  // Light SVG auto-contrasts ivory #f6f6f5 to archival ink #1c2331 and warm paper #f7f4ec
  assert.equal(resolveDisplayColor('#f6f6f5', 'dark'), '#f6f6f5');
  assert.equal(resolveDisplayColor('#f6f6f5', 'light'), '#1c2331');

  const lightSvg = exportSceneToSvg(
    [
      { id: 't1', type: 'text', x: 10, y: 10, text: 'A < B & "C"', fontSize: 18, stroke: '#f6f6f5', styleMode: 'crisp' },
      { id: 'r1', type: 'rect', x: 0, y: 40, w: 80, h: 40, stroke: '#f6f6f5', fillMode: 'translucent', styleMode: 'sketch', seed: 7 },
    ],
    { theme: 'light', background: true },
  );
  assert.ok(lightSvg.includes('fill="#f7f4ec"'));
  assert.ok(lightSvg.includes('#1c2331'));
  assert.ok(lightSvg.includes('A &lt; B &amp; &quot;C&quot;'));

  // Transparent background omits backdrop rect
  const transparentSvg = exportSceneToSvg(starter, { theme: 'dark', background: false });
  assert.equal(transparentSvg.includes('fill="#0c1017"'), false);
});

test('app module imports cleanly in Node and ink-board obeys zero-build, no-purple, and SW precache rules', () => {
  assert.equal(appModule.STORAGE_KEY, 'ink_board_scene_v1');
  assert.equal(appModule.TOOLS.length, 10);
  assert.equal(PALETTE.length, 7);

  const bannedHexes = ['#667eea', '#764ba2', '#a855f7', '#c084fc', '#e879f9', '#818cf8', '#7c3aed', '#6366f1'];
  const checkFiles = [
    'index.html',
    'manifest.webmanifest',
    'sw.js',
    'css/ink-board.css',
    'js/scene.js',
    'js/render.js',
    'js/app.js',
    'icons/icon.svg',
  ];

  for (const rel of checkFiles) {
    const abs = path.join(APP_ROOT, rel);
    assert.equal(fs.existsSync(abs), true, `Missing required file ink-board/${rel}`);
    const content = fs.readFileSync(abs, 'utf8');
    const lower = content.toLowerCase();
    for (const hex of bannedHexes) {
      assert.equal(lower.includes(hex), false, `${rel} contains banned hex ${hex}`);
    }
    if (rel.endsWith('.js')) {
      assert.equal(/\.innerHTML\s*=\s*(['"])\1/.test(content), false, `${rel} must not use .innerHTML = ""`);
    }
  }

  const swSrc = fs.readFileSync(path.join(APP_ROOT, 'sw.js'), 'utf8');
  assert.ok(swSrc.includes("const CACHE_PREFIX = 'ink-board-';"));
  assert.ok(swSrc.includes('./cover.webp'));
  assert.equal(/\bcaches\.match\s*\(/.test(swSrc), false);
});
