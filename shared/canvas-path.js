// Game renderers append rounded rectangles with a single radius or four
// clockwise corner radii. Older WebViews support arcTo but lack roundRect.
export function roundedRect(ctx, x, y, width, height, radius) {
  if (typeof ctx.roundRect === 'function') {
    ctx.roundRect(x, y, width, height, radius);
    return;
  }
  if (width <= 0 || height <= 0) {
    ctx.rect(x, y, width, height);
    return;
  }
  const limit = Math.min(width, height) / 2;
  const [tl, tr, br, bl] = (Array.isArray(radius) ? radius : Array(4).fill(radius))
    .map(r => Math.min(r, limit));
  const right = x + width;
  const bottom = y + height;
  ctx.moveTo(x + tl, y);
  ctx.arcTo(right, y, right, bottom, tr);
  ctx.arcTo(right, bottom, x, bottom, br);
  ctx.arcTo(x, bottom, x, y, bl);
  ctx.arcTo(x, y, right, y, tl);
  ctx.closePath();
}

export function roundedRectPath(ctx, x, y, width, height, radius) {
  ctx.beginPath();
  roundedRect(ctx, x, y, width, height, radius);
}

export function fillRoundedRect(ctx, x, y, width, height, radius, fillStyle) {
  ctx.beginPath();
  roundedRect(ctx, x, y, width, height, radius);
  if (fillStyle !== undefined) ctx.fillStyle = fillStyle;
  ctx.fill();
}

export function strokeRoundedRect(ctx, x, y, width, height, radius, strokeStyle, lineWidth) {
  ctx.beginPath();
  roundedRect(ctx, x, y, width, height, radius);
  if (strokeStyle !== undefined) ctx.strokeStyle = strokeStyle;
  if (lineWidth !== undefined) ctx.lineWidth = lineWidth;
  ctx.stroke();
}
