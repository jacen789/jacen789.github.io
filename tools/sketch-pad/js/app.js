/**
 * 《星绘工坊 · SKETCH PAD》浏览器创作控制器（矢量对称 + 像素绘板 + PNG/SVG 导出）
 */

import {
  el, bindIds, bindTablist, createToast, downloadBlob, downloadText, handoffSend,
  resizeCanvasDpr, shareContent, bindGlobalDropAndPaste, isImeEvent, registerServiceWorker,
} from '../../../shared/app-kit.js';
import {
  PALETTE, createStrokeHistory, drawVectorStroke, renderCleanVectorCanvas, renderCleanPixelCanvas,
  exportVectorSvg, createPixelGrid, floodFillGrid, exportPixelSvg,
  buildShowcaseMandalaStrokes, buildShowcasePixelShip,
} from './engine.js';

function boot() {
  if (!document.getElementById('sketch-pad-app')) return;
  registerServiceWorker();

  const ui = bindIds('sp-', `
    modeTabs demoBtn undoBtn redoBtn clearBtn copyPng exportSvg exportPng
    vectorTools pixelTools sizeRange sizeVal pxMirror swatches colorInput
    sendPixel sendPdf clearRef shareBtn canvasWrap vectorCanvas pixelCanvas toast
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

  // Vector stroke history (snapshot stack makes clear & demo undoable)
  const vectorHistory = createStrokeHistory(60);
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

  function redrawVector() {
    if (!vCtx) return;
    vCtx.save();
    vCtx.setTransform(canvasDpr, 0, 0, canvasDpr, 0, 0);
    vCtx.fillStyle = bgColor;
    vCtx.fillRect(0, 0, canvasW, canvasH);

    // Optional reference image for tracing (preview only — excluded from clean exports)
    if (refImage) {
      const scale = Math.min(canvasW / refImage.width, canvasH / refImage.height) * 0.85;
      const rw = refImage.width * scale;
      const rh = refImage.height * scale;
      vCtx.save();
      vCtx.globalAlpha = 0.28;
      vCtx.drawImage(refImage, (canvasW - rw) * 0.5, (canvasH - rh) * 0.5, rw, rh);
      vCtx.restore();
    }

    // Subtle symmetry guide axes (preview only — excluded from clean exports)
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

    for (const s of vectorHistory.strokes) drawVectorStroke(vCtx, s, cx, cy, bgColor);
    if (activeStroke) drawVectorStroke(vCtx, activeStroke, cx, cy, bgColor);
    vCtx.restore();
  }

  function redrawPixel() {
    if (!pCtx) return;
    const dim = 480;
    if (ui.pixelCanvas.width !== dim || ui.pixelCanvas.height !== dim) {
      ui.pixelCanvas.width = dim;
      ui.pixelCanvas.height = dim;
    }
    renderCleanPixelCanvas(pCtx, pxGrid, pxSize, dim, bgColor);

    const cell = dim / pxSize;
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

  function createCleanExportCanvas() {
    const offscreen = document.createElement('canvas');
    if (mode === 'vector') {
      offscreen.width = Math.max(1, Math.round(canvasW * canvasDpr));
      offscreen.height = Math.max(1, Math.round(canvasH * canvasDpr));
      const ctx = offscreen.getContext('2d');
      renderCleanVectorCanvas(ctx, vectorHistory.strokes, canvasW, canvasH, bgColor, canvasDpr);
    } else {
      const dim = 480;
      offscreen.width = dim;
      offscreen.height = dim;
      const ctx = offscreen.getContext('2d');
      renderCleanPixelCanvas(ctx, pxGrid, pxSize, dim, bgColor);
    }
    return offscreen;
  }

  function syncUndoBtns() {
    if (mode === 'vector') {
      ui.undoBtn.disabled = !vectorHistory.canUndo;
      ui.redoBtn.disabled = !vectorHistory.canRedo;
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
    vectorHistory.add(activeStroke);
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
      if (!vectorHistory.undo()) return;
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
      if (!vectorHistory.redo()) return;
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
      if (vectorHistory.clear()) {
        redrawVector();
        showToast('画布已清空（可按 Ctrl+Z 撤销）');
      } else {
        showToast('画布已为空');
      }
    } else {
      pxUndo.push([...pxGrid]);
      pxGrid = createPixelGrid(pxSize);
      pxRedo = [];
      redrawPixel();
      showToast('画布已清空（可按 Ctrl+Z 撤销）');
    }
    syncUndoBtns();
  });

  ui.clearRef?.addEventListener('click', () => {
    if (!refImage) return;
    refImage = null;
    ui.clearRef.hidden = true;
    redrawVector();
    showToast('已清除临摹底图，笔迹已保留');
  });

  ui.exportSvg.addEventListener('click', () => {
    const svg = mode === 'vector'
      ? exportVectorSvg(vectorHistory.strokes, canvasW, canvasH, bgColor)
      : exportPixelSvg(pxGrid, pxSize, bgColor);
    downloadText(svg, `sketch-pad-${mode}.svg`, 'image/svg+xml;charset=utf-8');
    showToast('已导出矢量 SVG');
  });

  const exportCanvasBlob = (cb) => {
    const clean = createCleanExportCanvas();
    clean.toBlob((blob) => {
      clean.width = 0;
      if (blob) cb(blob);
    }, 'image/png');
  };

  ui.exportPng.addEventListener('click', () => {
    exportCanvasBlob((blob) => {
      downloadBlob(blob, `sketch-pad-${mode}.png`);
      showToast('已导出纯净高清 PNG');
    });
  });

  ui.demoBtn?.addEventListener('click', () => {
    if (mode === 'vector') {
      vectorHistory.replace(buildShowcaseMandalaStrokes(canvasW, canvasH));
      redrawVector();
      showToast('已载入 8× 星轨曼陀罗示范（可撤销）');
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
        showToast('已复制纯净高清 PNG 图像到剪贴板');
      } catch {
        downloadBlob(blob, `sketch-pad-${mode}.png`);
        showToast('当前环境不支持图像剪贴板，已改为下载 PNG');
      }
    });
  });

  const sendCanvasToTool = (target, href) => {
    const clean = createCleanExportCanvas();
    const dataUrl = clean.toDataURL('image/png');
    clean.width = 0;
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

  // Global image drop/paste to load a tracing reference layer (revokes object URL on both load & error)
  bindGlobalDropAndPaste({
    onFiles: (files) => {
      const imgFile = files.find((f) => f.type?.startsWith('image/'));
      if (!imgFile) return;
      const url = URL.createObjectURL(imgFile);
      const img = new Image();
      img.onload = () => {
        refImage = img;
        URL.revokeObjectURL(url);
        if (ui.clearRef) ui.clearRef.hidden = false;
        redrawVector();
        showToast('已载入透明临摹底图（不会混入导出）');
      };
      img.onerror = () => {
        URL.revokeObjectURL(url);
        showToast('参考图加载失败，请更换图片文件重试');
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
