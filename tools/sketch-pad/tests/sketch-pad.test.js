import test from 'node:test';
import assert from 'node:assert/strict';

import {
  expandSymmetryPoints, pointsToSvgPath, exportVectorSvg, createPixelGrid, floodFillGrid, exportPixelSvg,
  buildShowcaseMandalaStrokes, buildShowcasePixelShip,
  createStrokeHistory, renderCleanVectorCanvas, renderCleanPixelCanvas,
} from '../js/engine.js';

test('sketch-pad: radial symmetry expansion and quadratic SVG export work accurately', () => {
  const pts2 = expandSymmetryPoints(120, 100, 100, 100, 2);
  assert.equal(pts2.length, 2);
  assert.deepEqual(pts2[1], { x: 80, y: 100 });

  const pts8 = expandSymmetryPoints(140, 100, 100, 100, 8);
  assert.equal(pts8.length, 8);

  const d = pointsToSvgPath([{ x: 0, y: 0 }, { x: 10, y: 20 }, { x: 30, y: 10 }]);
  assert.ok(d.startsWith('M 0 0 Q 10 20'));

  const svg = exportVectorSvg([{ brush: 'neon', color: '#f6c76b', size: 4, symmetry: 4, points: [{ x: 120, y: 100 }, { x: 150, y: 130 }] }], 400, 300);
  assert.ok(svg.includes('<svg') && svg.includes('</svg>'));
  assert.equal((svg.match(/<path /g) || []).length, 8, '4 symmetry lanes x 2 neon glow+core paths');

  const demoStrokes = buildShowcaseMandalaStrokes(640, 480);
  assert.ok(demoStrokes.length >= 3);
  assert.ok(exportVectorSvg(demoStrokes, 640, 480).includes('<path '));
});

test('sketch-pad: pixel BFS flood fill fills bounded region and exports crisp SVG rects', () => {
  const g = createPixelGrid(4);
  // Draw vertical wall at x=2
  for (let y = 0; y < 4; y += 1) g[y * 4 + 2] = '#ffffff';
  const filled = floodFillGrid(g, 4, 0, 0, '#5cc8ff');
  assert.equal(filled[0], '#5cc8ff');
  assert.equal(filled[1], '#5cc8ff');
  assert.equal(filled[2], '#ffffff', 'wall stays intact');
  assert.equal(filled[3], '', 'right side of wall must stay untouched');

  const svg = exportPixelSvg(filled, 4);
  assert.ok(svg.includes('shape-rendering="crispEdges"'));
  assert.ok(svg.includes('fill="#5cc8ff"'));

  const ship = buildShowcasePixelShip(16);
  assert.equal(ship.length, 256);
  assert.ok(ship.filter(Boolean).length > 30, 'showcase pixel ship should populate sprite pixels');
});

test('sketch-pad: vector stroke history makes clear and demo replacement undoable and redoable', () => {
  const history = createStrokeHistory(20);
  const s1 = { brush: 'ink', color: '#f6c76b', size: 4, symmetry: 4, points: [{ x: 10, y: 10 }, { x: 20, y: 20 }] };
  const s2 = { brush: 'neon', color: '#5cc8ff', size: 3, symmetry: 2, points: [{ x: 30, y: 30 }, { x: 40, y: 40 }] };

  assert.equal(history.canUndo, false);
  history.add(s1);
  history.add(s2);
  assert.equal(history.strokes.length, 2);
  assert.equal(history.canUndo, true);

  // Clear is undoable and redoable
  assert.equal(history.clear(), true);
  assert.equal(history.strokes.length, 0);
  assert.equal(history.canUndo, true);
  assert.equal(history.undo(), true);
  assert.equal(history.strokes.length, 2, 'undo after clear must restore all previous strokes');
  assert.equal(history.redo(), true);
  assert.equal(history.strokes.length, 0, 'redo re-applies clear');
  history.undo();

  // Demo replace is undoable and redoable
  const demo = buildShowcaseMandalaStrokes(640, 480);
  history.replace(demo);
  assert.equal(history.strokes.length, demo.length);
  assert.equal(history.undo(), true);
  assert.equal(history.strokes.length, 2, 'undo after demo load must restore user strokes');
  assert.equal(history.redo(), true);
  assert.equal(history.strokes.length, demo.length);
});

test('sketch-pad: clean offscreen export renders strokes and pixels without guide axes, gridlines, or refImage', () => {
  let dashedCalls = 0;
  let drawImageCalls = 0;
  let strokeCalls = 0;
  let fillRectCalls = 0;

  const makeMockCtx = () => ({
    save: () => {},
    restore: () => {},
    setTransform: () => {},
    setLineDash: () => { dashedCalls += 1; },
    drawImage: () => { drawImageCalls += 1; },
    fillRect: () => { fillRectCalls += 1; },
    beginPath: () => {},
    moveTo: () => {},
    lineTo: () => {},
    quadraticCurveTo: () => {},
    stroke: () => { strokeCalls += 1; },
  });

  const strokes = [{ brush: 'ink', color: '#f6c76b', size: 4, symmetry: 8, points: [{ x: 100, y: 100 }, { x: 150, y: 120 }] }];
  renderCleanVectorCanvas(makeMockCtx(), strokes, 400, 300, '#0a0f1c', 2);
  assert.equal(dashedCalls, 0, 'clean vector export must not draw symmetry guide axes');
  assert.equal(drawImageCalls, 0, 'clean vector export must not draw tracing refImage');
  assert.equal(strokeCalls, 8, '8x symmetry stroke should draw exactly 8 artwork paths');

  strokeCalls = 0;
  fillRectCalls = 0;
  const grid = createPixelGrid(4);
  grid[0] = '#f6c76b';
  grid[5] = '#5cc8ff';
  renderCleanPixelCanvas(makeMockCtx(), grid, 4, 480, '#0a0f1c');
  assert.equal(strokeCalls, 0, 'clean pixel export must not stroke pixel gridlines');
  assert.equal(fillRectCalls, 3, 'clean pixel export draws backdrop + 2 painted cells only');
});
