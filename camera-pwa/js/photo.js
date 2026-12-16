export const LOOKS = Object.freeze([
  Object.freeze({ id: 'natural', label: '原彩', filter: 'none' }),
  Object.freeze({ id: 'mono', label: '黑白', filter: 'grayscale(1) contrast(1.2) brightness(1.02)' }),
  Object.freeze({ id: 'brass', label: '暖金', filter: 'sepia(0.24) contrast(1.08) saturate(1.1) brightness(1.02)' }),
]);

export const RATIOS = [null, 1, 4 / 3, 16 / 9];

export function frameFor(width, height, ratioIndex) {
  const ratio = RATIOS[ratioIndex];
  if (!ratio) return computeCoverCrop(width, height, width, height);
  return computeCoverCrop(width, height, width >= height ? ratio : 1, width >= height ? 1 : ratio);
}

/**
 * Compute source crop rectangle matching CSS `object-fit: cover` viewport aspect ratio
 * so exported photos match screen framing and composition guides 1:1.
 */
export function computeCoverCrop(videoWidth, videoHeight, viewWidth, viewHeight) {
  if (!videoWidth || !videoHeight) return { sx: 0, sy: 0, sw: 0, sh: 0 };
  if (!viewWidth || !viewHeight) {
    return { sx: 0, sy: 0, sw: videoWidth, sh: videoHeight };
  }
  const srcRatio = videoWidth / videoHeight;
  const viewRatio = viewWidth / viewHeight;
  if (Math.abs(srcRatio - viewRatio) < 1e-3) {
    return { sx: 0, sy: 0, sw: videoWidth, sh: videoHeight };
  }
  if (srcRatio > viewRatio) {
    const sw = Math.max(1, Math.round(videoHeight * viewRatio));
    const sx = Math.max(0, Math.round((videoWidth - sw) * 0.5));
    return { sx, sy: 0, sw, sh: videoHeight };
  }
  const sh = Math.max(1, Math.round(videoWidth / viewRatio));
  const sy = Math.max(0, Math.round((videoHeight - sh) * 0.5));
  return { sx: 0, sy, sw: videoWidth, sh };
}

function supportsCanvasFilter(ctx) {
  if (!ctx || !('filter' in ctx)) return false;
  try {
    const prev = ctx.filter;
    ctx.filter = 'grayscale(1)';
    const supported = ctx.filter === 'grayscale(1)';
    ctx.filter = prev || 'none';
    return supported;
  } catch {
    return false;
  }
}

export function applyPixelLook(ctx, width, height, lookId) {
  if (lookId === 'natural' || typeof ctx?.getImageData !== 'function' || typeof ctx?.putImageData !== 'function') {
    return false;
  }
  const imgData = ctx.getImageData(0, 0, width, height);
  const d = imgData.data;
  const clampByte = (v) => (v < 0 ? 0 : v > 255 ? 255 : v);

  if (lookId === 'mono') {
    for (let i = 0; i < d.length; i += 4) {
      const lum = 0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2];
      const v = clampByte(((lum - 127.5) * 1.2 + 127.5) * 1.02);
      d[i] = v;
      d[i + 1] = v;
      d[i + 2] = v;
    }
  } else if (lookId === 'brass') {
    const tone = (value, gray) => clampByte(((value * 1.1 - gray * .1 - 127.5) * 1.08 + 127.5) * 1.02);
    for (let i = 0; i < d.length; i += 4) {
      const r = d[i];
      const g = d[i + 1];
      const b = d[i + 2];
      const sr = r * 0.76 + (r * 0.393 + g * 0.769 + b * 0.189) * 0.24;
      const sg = g * 0.76 + (r * 0.349 + g * 0.686 + b * 0.168) * 0.24;
      const sb = b * 0.76 + (r * 0.272 + g * 0.534 + b * 0.131) * 0.24;
      const gray = sr * .213 + sg * .715 + sb * .072;
      d[i] = tone(sr, gray);
      d[i + 1] = tone(sg, gray);
      d[i + 2] = tone(sb, gray);
    }
  }
  ctx.putImageData(imgData, 0, 0);
  return true;
}

export function encodePhoto(source, crop, mirrored, look) {
  const { sx, sy, sw, sh } = crop;
  const canvas = document.createElement('canvas');
  canvas.width = sw;
  canvas.height = sh;
  const ctx = canvas.getContext('2d');
  const native = look.filter === 'none' || supportsCanvasFilter(ctx);
  ctx.fillStyle = 'white';
  ctx.fillRect(0, 0, sw, sh);
  if (native) ctx.filter = look.filter;
  if (mirrored) {
    ctx.translate(sw, 0);
    ctx.scale(-1, 1);
  }
  ctx.drawImage(source, sx, sy, sw, sh, 0, 0, sw, sh);
  if (!native) applyPixelLook(ctx, sw, sh, look.id);
  return new Promise((resolve, reject) => {
    canvas.toBlob(blob => {
      canvas.width = 0;
      if (blob) resolve(blob);
      else reject(new Error('无法编码照片'));
    }, 'image/jpeg', 0.94);
  });
}
