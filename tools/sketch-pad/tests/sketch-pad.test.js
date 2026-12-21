import test from 'node:test';
import assert from 'node:assert/strict';

import {
  expandSymmetryPoints, pointsToSvgPath, exportVectorSvg, createPixelGrid, floodFillGrid, exportPixelSvg,
  buildShowcaseMandalaStrokes, buildShowcasePixelShip,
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
