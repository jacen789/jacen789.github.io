/**
 * 《星绘工坊 · SKETCH PAD》浏览器创作控制器（矢量对称 + 像素绘板 + PNG/SVG 导出）
 */

import {
  el, bindIds, bindTablist, createToast, downloadBlob, downloadText, handoffSend,
  resizeCanvasDpr, shareContent, bindGlobalDropAndPaste, isImeEvent, registerServiceWorker,
} from '../../../shared/app-kit.js';
import {
  PALETTE, expandSymmetryPoints, exportVectorSvg, createPixelGrid, floodFillGrid, exportPixelSvg,
  buildShowcaseMandalaStrokes, buildShowcasePixelShip,
} from './engine.js';

function boot() {
  if (!document.getElementById('sketch-pad-app')) return;
  registerServiceWorker();

  const ui = bindIds('sp-', `
    modeTabs demoBtn undoBtn redoBtn clearBtn copyPng exportSvg exportPng
    vectorTools pixelTools sizeRange sizeVal pxMirror swatches colorInput
    sendPixel sendPdf shareBtn canvasWrap vectorCanvas pixelCanvas toast
  `);

  const showToast = createToast(ui.toast);
  const vCtx = ui.vectorCanvas.getContext('2d');
  const pCtx = ui.pixelCanvas.getContext('2d');

  let mode = 'vector'; // 'vector' | 'pixel'
  let brush = 'ink';
  let symmetry = 8;
  let brushSize = 4;
  let color = '#f6c76b';
  let bgColor = '#0a0f1c';
  let refImage = null;

  // Vector stroke history
  let strokes = [];
  let redoStrokes = [];
  let activeStroke = null;
  let canvasW = 800;
  let canvasH = 520;
  let canvasDpr = 1;

  // Pixel art state & history
  let pxSize = 16;
  let pxTool = 'draw';
  let pxGrid = createPixelGrid(pxSize);
  let pxUndo = [];
  let pxRedo = [];
  let pxDrawing = false;

  function renderSwatches() {
    ui.swatches.replaceChildren(
      ...PALETTE.map((hex) => el('button', {
        type: 'button',
        class: 'sp-swatch',
        style: { background: hex },
        'aria-label': `选择颜色 ${hex}`,
        'aria-pressed': String(color.toLowerCase() === hex.toLowerCase()),
        onClick: () => {
          color = hex;
          ui.colorInput.value = hex;
          renderSwatches();
        },
      })),
    );
  }

  function drawStroke(ctx, s, cx, cy) {
    if (!s.points.length) return;
    const replicas = expandSymmetryPoints(0, 0, 0, 0, s.symmetry).length;
    const lanes = Array.from({ length: replicas }, () => []);
    for (const pt of s.points) {
      const syms = expandSymmetryPoints(pt.x, pt.y, cx, cy, s.symmetry);
      syms.forEach((sp, idx) => lanes[idx].push(sp));
    }

    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = s.brush === 'eraser' ? bgColor : s.color;
    ctx.lineWidth = s.size;
    ctx.globalAlpha = s.brush === 'marker' ? 0.42 : 1;
    if (s.brush === 'neon') {
      ctx.shadowColor = s.color;
      ctx.shadowBlur = s.size * 3;
    }

    for (const lane of lanes) {
      ctx.beginPath();
      ctx.moveTo(lane[0].x, lane[0].y);
      if (lane.length === 1) {
        ctx.lineTo(lane[0].x + 0.1, lane[0].y);
      } else {
        for (let i = 1; i < lane.length - 1; i += 1) {
          const mx = (lane[i].x + lane[i + 1].x) * 0.5;
          const my = (lane[i].y + lane[i + 1].y) * 0.5;
          ctx.quadraticCurveTo(lane[i].x, lane[i].y, mx, my);
        }
        const last = lane[lane.length - 1];
        ctx.lineTo(last.x, last.y);
      }
      ctx.stroke();
    }
    ctx.restore();
  }

  function redrawVector() {
    if (!vCtx) return;
    vCtx.save();
    vCtx.setTransform(canvasDpr, 0, 0, canvasDpr, 0, 0);
    vCtx.fillStyle = bgColor;
    vCtx.fillRect(0, 0, canvasW, canvasH);

    // Optional reference image for tracing
    if (refImage) {
      const scale = Math.min(canvasW / refImage.width, canvasH / refImage.height) * 0.85;
      const rw = refImage.width * scale;
      const rh = refImage.height * scale;
      vCtx.save();
      vCtx.globalAlpha = 0.28;
      vCtx.drawImage(refImage, (canvasW - rw) * 0.5, (canvasH - rh) * 0.5, rw, rh);
      vCtx.restore();
    }

    // Subtle symmetry guide axes
    const cx = canvasW * 0.5;
    const cy = canvasH * 0.5;
    if (symmetry > 1) {
      vCtx.save();
      vCtx.strokeStyle = bgColor === '#f8f5ee' ? 'rgba(15, 23, 42, 0.1)' : 'rgba(148, 163, 184, 0.12)';
      vCtx.lineWidth = 1;
      vCtx.setLineDash([4, 6]);
      const rays = symmetry === 2 ? 2 : symmetry;
      const rad = Math.hypot(cx, cy);
      for (let i = 0; i < rays; i += 1) {
        const a = symmetry === 2 ? (Math.PI * 0.5 + i * Math.PI) : ((Math.PI * 2 * i) / rays);
        vCtx.beginPath();
        vCtx.moveTo(cx, cy);
        vCtx.lineTo(cx + Math.cos(a) * rad, cy + Math.sin(a) * rad);
        vCtx.stroke();
      }
      vCtx.setLineDash([]);
      vCtx.restore();
    }

    for (const s of strokes) drawStroke(vCtx, s, cx, cy);
    if (activeStroke) drawStroke(vCtx, activeStroke, cx, cy);
    vCtx.restore();
  }

  function redrawPixel() {
    if (!pCtx) return;
    const dim = 480;
    if (ui.pixelCanvas.width !== dim || ui.pixelCanvas.height !== dim) {
      ui.pixelCanvas.width = dim;
      ui.pixelCanvas.height = dim;
    }
    const cell = dim / pxSize;
    pCtx.fillStyle = bgColor;
    pCtx.fillRect(0, 0, dim, dim);

    for (let y = 0; y < pxSize; y += 1) {
      for (let x = 0; x < pxSize; x += 1) {
        const col = pxGrid[y * pxSize + x];
        if (col) {
          pCtx.fillStyle = col;
          pCtx.fillRect(x * cell, y * cell, cell, cell);
        }
      }
    }

    pCtx.strokeStyle = bgColor === '#f8f5ee' ? 'rgba(15, 23, 42, 0.1)' : 'rgba(148, 163, 184, 0.14)';
    pCtx.lineWidth = 1;
    for (let i = 1; i < pxSize; i += 1) {
      const pos = Math.round(i * cell) + 0.5;
      pCtx.beginPath();
      pCtx.moveTo(pos, 0);
      pCtx.lineTo(pos, dim);
      pCtx.moveTo(0, pos);
      pCtx.lineTo(dim, pos);
      pCtx.stroke();
    }
  }

  function syncUndoBtns() {
    if (mode === 'vector') {
      ui.undoBtn.disabled = strokes.length === 0;
      ui.redoBtn.disabled = redoStrokes.length === 0;
    } else {
      ui.undoBtn.disabled = pxUndo.length === 0;
      ui.redoBtn.disabled = pxRedo.length === 0;
    }
  }

  function fitVectorCanvas() {
    const rect = ui.canvasWrap.getBoundingClientRect();
    const sized = resizeCanvasDpr(ui.vectorCanvas, Math.max(240, rect.width), Math.max(240, rect.height));
    canvasW = sized.width;
    canvasH = sized.height;
    canvasDpr = sized.dpr;
    redrawVector();
  }

  // Vector canvas pointer handling
  function vectorPt(e) {
    const rect = ui.vectorCanvas.getBoundingClientRect();
    return { x: e.clientX - rect.left, y: e.clientY - rect.top };
  }

  ui.vectorCanvas.addEventListener('pointerdown', (e) => {
    ui.vectorCanvas.setPointerCapture?.(e.pointerId);
    activeStroke = { brush, color, size: brushSize, symmetry, points: [vectorPt(e)] };
    redrawVector();
  });

  ui.vectorCanvas.addEventListener('pointermove', (e) => {
    if (!activeStroke) return;
    const pt = vectorPt(e);
    const prev = activeStroke.points[activeStroke.points.length - 1];
    if (Math.hypot(pt.x - prev.x, pt.y - prev.y) >= 1.5) {
      activeStroke.points.push(pt);
      redrawVector();
    }
  });

  const endVectorStroke = () => {
    if (!activeStroke) return;
    strokes.push(activeStroke);
    if (strokes.length > 60) strokes.shift();
    redoStrokes = [];
    activeStroke = null;
    redrawVector();
    syncUndoBtns();
  };
  ui.vectorCanvas.addEventListener('pointerup', endVectorStroke);
  ui.vectorCanvas.addEventListener('pointercancel', endVectorStroke);

  // Pixel canvas pointer handling
  function applyPixelAt(e, isStart) {
    const rect = ui.pixelCanvas.getBoundingClientRect();
    const x = Math.floor(((e.clientX - rect.left) / rect.width) * pxSize);
    const y = Math.floor(((e.clientY - rect.top) / rect.height) * pxSize);
    if (x < 0 || y < 0 || x >= pxSize || y >= pxSize) return;

    if (pxTool === 'pick') {
      const picked = pxGrid[y * pxSize + x];
      if (picked) {
        color = picked;
        ui.colorInput.value = picked;
        renderSwatches();
        showToast(`已吸取颜色 ${picked}`);
      }
      return;
    }
    if (isStart) {
      pxUndo.push([...pxGrid]);
      if (pxUndo.length > 40) pxUndo.shift();
      pxRedo = [];
    }
    if (pxTool === 'fill') {
      pxGrid = floodFillGrid(pxGrid, pxSize, x, y, color);
      if (ui.pxMirror.checked) pxGrid = floodFillGrid(pxGrid, pxSize, pxSize - 1 - x, y, color);
    } else {
      const val = pxTool === 'erase' ? '' : color;
      pxGrid[y * pxSize + x] = val;
      if (ui.pxMirror.checked) pxGrid[y * pxSize + (pxSize - 1 - x)] = val;
    }
    redrawPixel();
    syncUndoBtns();
  }

  ui.pixelCanvas.addEventListener('pointerdown', (e) => {
    ui.pixelCanvas.setPointerCapture?.(e.pointerId);
    pxDrawing = true;
    applyPixelAt(e, true);
  });
  ui.pixelCanvas.addEventListener('pointermove', (e) => {
    if (!pxDrawing || pxTool === 'fill' || pxTool === 'pick') return;
    applyPixelAt(e, false);
  });
  const endPixel = () => { pxDrawing = false; };
  ui.pixelCanvas.addEventListener('pointerup', endPixel);
  ui.pixelCanvas.addEventListener('pointercancel', endPixel);

  // Mode tabs & controls
  const tabs = [...ui.modeTabs.querySelectorAll('[role="tab"]')];
  bindTablist(tabs, (tab) => {
    mode = tab.dataset.mode;
    const isVec = mode === 'vector';
    ui.vectorTools.hidden = !isVec;
    ui.pixelTools.hidden = isVec;
    ui.vectorCanvas.hidden = !isVec;
    ui.pixelCanvas.hidden = isVec;
    if (isVec) fitVectorCanvas();
    else redrawPixel();
    syncUndoBtns();
  });

  const bindToggleGroup = (selector, onPick) => {
    const btns = [...document.querySelectorAll(selector)];
    for (const btn of btns) {
      btn.addEventListener('click', () => {
        for (const b of btns) b.setAttribute('aria-pressed', String(b === btn));
        onPick(btn);
      });
    }
  };

  bindToggleGroup('[data-brush]', (b) => { brush = b.dataset.brush; });
  bindToggleGroup('[data-sym]', (b) => { symmetry = Number(b.dataset.sym) || 1; redrawVector(); });
  bindToggleGroup('[data-pxtool]', (b) => { pxTool = b.dataset.pxtool; });
  bindToggleGroup('[data-grid]', (b) => {
    pxSize = Number(b.dataset.grid) || 16;
    pxGrid = createPixelGrid(pxSize);
    pxUndo = [];
    pxRedo = [];
    redrawPixel();
    syncUndoBtns();
  });
  bindToggleGroup('[data-bg]', (b) => {
    bgColor = b.dataset.bg;
    redrawVector();
    redrawPixel();
  });

  ui.sizeRange.addEventListener('input', () => {
    brushSize = Number(ui.sizeRange.value) || 4;
    ui.sizeVal.textContent = `${brushSize} px`;
  });
  ui.colorInput.addEventListener('input', () => {
    color = ui.colorInput.value;
    renderSwatches();
  });

  function undo() {
    if (mode === 'vector') {
      if (!strokes.length) return;
      redoStrokes.push(strokes.pop());
      redrawVector();
    } else {
      if (!pxUndo.length) return;
      pxRedo.push([...pxGrid]);
      pxGrid = pxUndo.pop();
      redrawPixel();
    }
    syncUndoBtns();
  }

  function redo() {
    if (mode === 'vector') {
      if (!redoStrokes.length) return;
      strokes.push(redoStrokes.pop());
      redrawVector();
    } else {
      if (!pxRedo.length) return;
      pxUndo.push([...pxGrid]);
      pxGrid = pxRedo.pop();
      redrawPixel();
    }
    syncUndoBtns();
  }

  ui.undoBtn.addEventListener('click', undo);
  ui.redoBtn.addEventListener('click', redo);
  ui.clearBtn.addEventListener('click', () => {
    if (mode === 'vector') {
      strokes = [];
      redoStrokes = [];
      refImage = null;
      redrawVector();
    } else {
      pxUndo.push([...pxGrid]);
      pxGrid = createPixelGrid(pxSize);
      pxRedo = [];
      redrawPixel();
    }
    syncUndoBtns();
    showToast('画布已清空');
  });

  ui.exportSvg.addEventListener('click', () => {
    const svg = mode === 'vector'
      ? exportVectorSvg(strokes, canvasW, canvasH, bgColor)
      : exportPixelSvg(pxGrid, pxSize, bgColor);
    downloadText(svg, `sketch-pad-${mode}.svg`, 'image/svg+xml;charset=utf-8');
    showToast('已导出矢量 SVG');
  });

  const exportCanvasBlob = (cb) => {
    const target = mode === 'vector' ? ui.vectorCanvas : ui.pixelCanvas;
    target.toBlob((blob) => { if (blob) cb(blob); }, 'image/png');
  };

  ui.exportPng.addEventListener('click', () => {
    exportCanvasBlob((blob) => {
      downloadBlob(blob, `sketch-pad-${mode}.png`);
      showToast('已导出高清 PNG');
    });
  });

  ui.demoBtn?.addEventListener('click', () => {
    if (mode === 'vector') {
      strokes = buildShowcaseMandalaStrokes(canvasW, canvasH);
      redoStrokes = [];
      redrawVector();
      showToast('已载入 8× 星轨曼陀罗示范，可继续叠加创作');
    } else {
      pxUndo.push([...pxGrid]);
      pxGrid = buildShowcasePixelShip(pxSize);
      pxRedo = [];
      redrawPixel();
      showToast('已载入像素星舰示范，可直接上色改造');
    }
    syncUndoBtns();
  });

  ui.copyPng?.addEventListener('click', () => {
    exportCanvasBlob(async (blob) => {
      try {
        if (typeof ClipboardItem === 'undefined' || !navigator.clipboard?.write) {
          throw new Error('unsupported');
        }
        await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
        showToast('已复制高清 PNG 图像到剪贴板');
      } catch {
        downloadBlob(blob, `sketch-pad-${mode}.png`);
        showToast('当前环境不支持图像剪贴板，已改为下载 PNG');
      }
    });
  });

  const sendCanvasToTool = (target, href) => {
    const canvasEl = mode === 'vector' ? ui.vectorCanvas : ui.pixelCanvas;
    const dataUrl = canvasEl.toDataURL('image/png');
    if (handoffSend(target, { name: `sketch-pad-${mode}.png`, dataUrl })) {
      location.href = href;
    } else {
      showToast('当前环境禁止会话传递');
    }
  };
  ui.sendPixel?.addEventListener('click', () => sendCanvasToTool('pixel-lab', '../pixel-lab/'));
  ui.sendPdf?.addEventListener('click', () => sendCanvasToTool('pdf-forge', '../pdf-forge/'));

  ui.shareBtn.addEventListener('click', () => {
    exportCanvasBlob(async (blob) => {
      const file = new File([blob], `sketch-pad-${mode}.png`, { type: 'image/png' });
      const st = await shareContent({ title: '星绘工坊作品', text: '用星绘工坊创作的离线画作', files: [file], url: location.href });
      if (st === 'shared') showToast('已调起系统分享');
      else {
        downloadBlob(blob, `sketch-pad-${mode}.png`);
        showToast('已下载 PNG 图片便于分享');
      }
    });
  });

  // Global image drop to load a tracing reference layer
  bindGlobalDropAndPaste({
    onFiles: (files) => {
      const imgFile = files.find((f) => f.type?.startsWith('image/'));
      if (!imgFile) return;
      const url = URL.createObjectURL(imgFile);
      const img = new Image();
      img.onload = () => {
        refImage = img;
        URL.revokeObjectURL(url);
        redrawVector();
        showToast('已载入透明临摹底图');
      };
      img.src = url;
    },
  });

  window.addEventListener('keydown', (e) => {
    if (isImeEvent(e)) return;
    const mod = e.ctrlKey || e.metaKey;
    if (mod && e.key.toLowerCase() === 'z') {
      e.preventDefault();
      if (e.shiftKey) redo();
      else undo();
    } else if (mod && e.key.toLowerCase() === 'y') {
      e.preventDefault();
      redo();
    }
  });

  window.addEventListener('resize', () => {
    if (mode === 'vector') fitVectorCanvas();
  });

  renderSwatches();
  fitVectorCanvas();
  redrawPixel();
  syncUndoBtns();
}

if (typeof document !== 'undefined') boot();
