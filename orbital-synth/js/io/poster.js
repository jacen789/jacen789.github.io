/**
 * Export an Orbital Titanium high-resolution PNG snapshot with physics & musical metadata.
 */
export function exportScenePoster(sourceCanvas, meta = {}, opts = {}) {
  if (!sourceCanvas) return null;
  const createCanvas = opts.createCanvas || (() => document.createElement('canvas'));
  const W = 1600;
  const H = 1000;
  const poster = createCanvas(W, H);
  const ctx = poster.getContext('2d');
  if (!ctx) return null;

  // Backdrop
  ctx.fillStyle = '#050a12';
  ctx.fillRect(0, 0, W, H);

  // Draw live simulation canvas fitted cleanly
  const sw = sourceCanvas.width || W;
  const sh = sourceCanvas.height || H;
  const scale = Math.max(W / sw, H / sh);
  const dw = sw * scale;
  const dh = sh * scale;
  ctx.drawImage(sourceCanvas, (W - dw) * 0.5, (H - dh) * 0.5, dw, dh);

  // Bottom vignette bar for clean typography
  const grad = ctx.createLinearGradient(0, H - 220, 0, H);
  grad.addColorStop(0, 'rgba(5, 10, 18, 0)');
  grad.addColorStop(0.55, 'rgba(5, 10, 18, 0.72)');
  grad.addColorStop(1, 'rgba(5, 10, 18, 0.94)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, H - 220, W, 220);

  // Subtle Titanium hairline border
  ctx.strokeStyle = 'rgba(226, 168, 75, 0.28)';
  ctx.lineWidth = 2;
  ctx.strokeRect(24, 24, W - 48, H - 48);

  // Left title block
  ctx.fillStyle = '#e2a84b';
  ctx.font = '700 16px "JetBrains Mono", monospace';
  ctx.fillText('ORBITAL SYNTH · YOSHIDA-4 SYMPLECTIC STUDIO', 56, H - 108);

  ctx.fillStyle = '#f8fafc';
  ctx.font = '800 36px "Plus Jakarta Sans", "PingFang SC", "Microsoft YaHei", sans-serif';
  ctx.fillText(`星轨共鸣 · ${meta.presetName || '自定义星系'}`, 56, H - 62);

  // Right telemetry block
  ctx.textAlign = 'right';
  ctx.fillStyle = '#7dd3fc';
  ctx.font = '600 18px "JetBrains Mono", monospace';
  ctx.fillText(
    `${meta.bodiesCount || 0} 天体 · ${meta.stringsCount || 0} 星弦 · ${meta.scaleName || '五声音阶'} (${meta.rootKey || 'D'})`,
    W - 56,
    H - 96
  );

  ctx.fillStyle = '#94a3b8';
  ctx.font = '500 16px "JetBrains Mono", monospace';
  const driftStr = Number.isFinite(meta.energyDrift) ? meta.energyDrift.toExponential(2) : '0.00e+0';
  ctx.fillText(`能量漂移 ΔE/E₀ = ${driftStr}  ·  jacen789.github.io/orbital-synth`, W - 56, H - 62);

  if (typeof poster.toBlob === 'function' && typeof document !== 'undefined') {
    poster.toBlob((blob) => {
      if (!blob) return;
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `orbital-synth-${Date.now()}.png`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1200);
    }, 'image/png');
  }

  return poster;
}
